// EchoScan: the survey ping. A tap of the scan key always answers. At
// distance it returns a bearing and range; near a charted, unfiled site it
// starts a lock. A lock needs 120 consecutive quiet ticks inside 180 units
// at 42 units/s or less; thrust, braking, or leaving the envelope cancels
// it with a reason. Completing a lock files the finding once; scanning a
// filed site only replays its signature.

const SCAN_RANGE = 180;
const SCAN_MAX_SPEED = 42;
const LOCK_TICKS = 120;

// The nearest charted, unfiled site to the ship, or null. Hidden sites do
// not answer until something reveals them.
function nearestUnfiledSite(mission) {
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < mission.system.sites.length; i += 1) {
    const site = mission.system.sites[i];
    if (site.filed || !site.revealed) continue;
    const d = distanceTo(mission.ship.x, mission.ship.y, site.x, site.y);
    if (d < bestDist || (d === bestDist && best !== null && site.id < best.id)) {
      best = site;
      bestDist = d;
    }
  }
  return best === null ? null : { site: best, dist: bestDist };
}

// A site the ship could lock onto right now, preferring the selected
// contact, otherwise the nearest. Null when nothing is in the envelope.
function lockTarget(mission) {
  const speed = shipSpeed(mission.ship);
  if (speed > SCAN_MAX_SPEED) return null;
  const selected = mission.selectedId === null ? null : siteById(mission.system, mission.selectedId);
  if (selected !== null && !selected.filed && selected.revealed) {
    const d = distanceTo(mission.ship.x, mission.ship.y, selected.x, selected.y);
    if (d <= SCAN_RANGE) return { site: selected, dist: d };
  }
  const near = nearestUnfiledSite(mission);
  if (near !== null && near.dist <= SCAN_RANGE) return near;
  return null;
}

// Answer one ping. A lock wins when one is available; otherwise a filed
// selected site replays its signature, and a near site at too much speed
// says so instead of reporting a one-unit range.
function pingScan(mission) {
  const scan = mission.scan;
  if (scan.mode === 'locking') return;
  const target = lockTarget(mission);
  if (target !== null) {
    scan.mode = 'locking';
    scan.siteId = target.site.id;
    scan.progress = 0;
    scan.message = 'Locking onto ' + target.site.name + ' — hold still.';
    return;
  }
  const selected = mission.selectedId === null ? null : siteById(mission.system, mission.selectedId);
  if (selected !== null && selected.filed && selected.revealed) {
    const entry = mission.log.find((e) => e.site === selected.name);
    scan.message = selected.name + ' (filed): ' + (entry ? entry.text : selected.finding);
    scan.ping = mission.tick;
    return;
  }
  const near = nearestUnfiledSite(mission);
  if (near === null) {
    scan.message = 'No unfiled signal on the chart.';
    scan.ping = mission.tick;
    return;
  }
  const speed = shipSpeed(mission.ship);
  if (near.dist <= SCAN_RANGE && speed > SCAN_MAX_SPEED) {
    scan.message = near.site.name + ': too fast to lock — brake to 42 units/s or less.';
    scan.ping = mission.tick;
    return;
  }
  const bearing = Math.atan2(near.site.y - mission.ship.y, near.site.x - mission.ship.x);
  const deg = Math.round(((bearing * 180) / Math.PI + 360) % 360);
  scan.message = near.site.name + ': bearing ' + deg + '°, range ' + Math.round(near.dist) + ' units.';
  scan.ping = mission.tick;
}

// One tick of an active lock. Thrust or braking cancels it; so does leaving
// the envelope. A completed lock files the finding and stamps the ledger.
function stepScan(mission, cmd) {
  const scan = mission.scan;
  if (scan.mode !== 'locking') return;
  const site = siteById(mission.system, scan.siteId);
  if (site === null || site.filed) {
    scan.mode = 'idle';
    scan.message = 'Lock lost: the contact is gone.';
    return;
  }
  if (cmd.thrust || cmd.brake) {
    scan.mode = 'idle';
    scan.message = 'Lock broken: the cutter moved under power.';
    return;
  }
  const d = distanceTo(mission.ship.x, mission.ship.y, site.x, site.y);
  if (d > SCAN_RANGE || shipSpeed(mission.ship) > SCAN_MAX_SPEED) {
    scan.mode = 'idle';
    scan.message = d <= SCAN_RANGE
      ? 'Lock broken: too fast — brake to 42 units/s or less.'
      : 'Lock broken: out of the survey envelope.';
    return;
  }
  scan.progress += 1;
  if (scan.progress >= LOCK_TICKS) resolveScan(mission, site);
}

// File a completed scan: points, the site's effect, and the ledger entry.
function resolveScan(mission, site) {
  site.filed = true;
  mission.discoveries += 1;
  mission.points += site.points;
  let effectText = '';
  if (site.effect === 'fuel') {
    const gain = Math.min(site.effectValue * FUEL_UNITS, mission.fuel.max - mission.fuel.now);
    mission.fuel.now += gain;
    effectText = ' Fuel +' + (gain / FUEL_UNITS).toFixed(1) + '.';
  } else if (site.effect === 'time') {
    mission.clockLimit += site.effectValue;
    mission.clockLeft += site.effectValue;
    effectText = ' Delayed carrier: +' + site.effectValue + ' seconds on the clock.';
  } else if (site.effect === 'burn') {
    mission.burnRate = site.effectValue;
    effectText = ' Sail harmonic: burn is now ' + site.effectValue + ' fuel/s.';
  } else if (site.effect === 'reveal') {
    const needle = siteById(mission.system, site.effectValue);
    if (needle !== null) needle.revealed = true;
    effectText = ' Far Needle is on the chart now.';
  }
  mission.log.push({
    time: mission.elapsed,
    site: site.name,
    text: site.finding + effectText,
    points: site.points,
  });
  mission.scan.mode = 'resolved';
  mission.scan.siteId = site.id;
  mission.scan.progress = LOCK_TICKS;
  mission.scan.message = site.name + ' filed. +' + site.points + ' point' + (site.points > 1 ? 's' : '') + '.' + effectText;
  mission.scan.resolvedTick = mission.tick;
}

// After a resolved scan has shown for a while, the scanner goes idle again.
function settleScan(mission) {
  if (mission.scan.mode === 'resolved' && mission.tick - mission.scan.resolvedTick > 150) {
    mission.scan.mode = 'idle';
    mission.scan.message = '';
  }
}
