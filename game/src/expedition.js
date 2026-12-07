// Expedition: the mission itself. Owns the clock, the fuel, the discovery
// ledger, docking, and the terminal states. Briefing and pause consume
// neither fuel nor time; only playing ticks do. A scan that completes and a
// docking that qualifies are resolved before the last clock tick expires.

const CLOCK_START = 72;
const FUEL_START = 58;
const FUEL_MAX = 72;
const DOCK_RANGE = 120;
const DOCK_MAX_SPEED = 30;
const TRAIL_SAMPLE_TICKS = 3;
const TRAIL_MAX = 400;

// A fresh mission for a seed. The cutter starts docked at Latch Quay,
// pointed at the first moon, with the clock and fuel the plan allows.
function createMission(seed) {
  const system = createSystem(seed);
  const first = system.sites[0];
  const angle = Math.atan2(first.y - QUAY.y, first.x - QUAY.x);
  return {
    seed,
    system,
    tick: 0,
    elapsed: 0,
    phase: 'briefing',
    clockLimit: CLOCK_START,
    clockLeft: CLOCK_START,
    fuel: { now: FUEL_START * FUEL_UNITS, max: FUEL_MAX * FUEL_UNITS },
    burnRate: BURN_THRUST,
    ship: { x: QUAY.x, y: QUAY.y, vx: 0, vy: 0, angle },
    sites: system.sites,
    selectedId: system.sites[0].id,
    scan: { mode: 'idle', siteId: null, progress: 0, ping: -1000, message: '', resolvedTick: 0 },
    log: [],
    points: 0,
    discoveries: 0,
    trail: [],
    result: null,
    recallArmed: false,
    recallArmTick: 0,
    muted: false,
    thrusting: false,
    stats: { thrustTicks: 0, brakeTicks: 0, pings: 0, locksBroken: 0 },
  };
}

function missionReset(mission) {
  const fresh = createMission(mission.seed);
  fresh.muted = mission.muted;
  return fresh;
}

function nextSeedMission(mission) {
  const fresh = createMission((mission.seed + 1) >>> 0);
  fresh.muted = mission.muted;
  return fresh;
}

// Launch from the briefing: the clock starts only here.
function launchMission(mission) {
  if (mission.phase !== 'briefing') return;
  mission.phase = 'playing';
}

// One fixed tick of a playing mission. cmd: { turn, thrust, brake, scan, dock }.
function stepMission(mission, cmd) {
  if (mission.phase !== 'playing') return;
  mission.tick += 1;
  mission.elapsed += STEP;
  mission.clockLeft -= STEP;
  mission.thrusting = !!cmd.thrust && mission.fuel.now > 0;
  if (cmd.thrust) mission.stats.thrustTicks += 1;
  if (cmd.brake) mission.stats.brakeTicks += 1;
  const burned = stepShip(mission.ship, mission.fuel, mission.burnRate, cmd);
  mission.fuel.now -= burned;
  if (cmd.scan) {
    mission.stats.pings += 1;
    pingScan(mission);
  }
  const wasLocking = mission.scan.mode === 'locking';
  stepScan(mission, cmd);
  if (wasLocking && mission.scan.mode === 'idle') mission.stats.locksBroken += 1;
  settleScan(mission);
  if (mission.tick % TRAIL_SAMPLE_TICKS === 0) {
    mission.trail.push({ x: mission.ship.x, y: mission.ship.y });
    if (mission.trail.length > TRAIL_MAX) mission.trail.shift();
  }
  // Docking and the clock: a qualifying dock on the last tick still counts.
  if (cmd.dock) tryDock(mission);
  if (mission.phase === 'playing' && mission.clockLeft <= 0) {
    mission.phase = 'lost';
    mission.result = {
      rank: 'Lost to the clock',
      reason: 'The carrier reached zero with ' + mission.discoveries + ' discover' +
        (mission.discoveries === 1 ? 'y' : 'ies') + ' filed.',
    };
  }
}

// Try to dock at Latch Quay. Needs three discoveries, range 120, speed 30.
// An early attempt reports what is missing; it never refills the tank.
function tryDock(mission) {
  const d = distanceTo(mission.ship.x, mission.ship.y, QUAY.x, QUAY.y);
  const speed = shipSpeed(mission.ship);
  if (d > DOCK_RANGE) {
    mission.scan.message = 'Too far from Latch Quay to dock: ' + Math.round(d) + ' units out.';
    return false;
  }
  if (speed > DOCK_MAX_SPEED) {
    mission.scan.message = 'Too fast to dock: ' + Math.round(speed) + ' units/s. Brake to 30 or less.';
    return false;
  }
  if (mission.discoveries < WIN_DISCOVERIES) {
    mission.scan.message = 'The chart needs ' + (WIN_DISCOVERIES - mission.discoveries) +
      ' more discover' + (WIN_DISCOVERIES - mission.discoveries === 1 ? 'y' : 'ies') + ' before docking.';
    return false;
  }
  mission.phase = 'docked';
  mission.result = {
    rank: rankForPoints(mission.points),
    reason: mission.discoveries + ' discoveries filed, ' + mission.points + ' points, ' +
      (mission.fuel.now / FUEL_UNITS).toFixed(1) + ' fuel and ' +
      Math.max(0, Math.ceil(mission.clockLeft)) + 's on the clock to spare.',
  };
  return true;
}

// Confirm a distress recall: the mission ends lost, keeping the ledger.
function recallMission(mission) {
  if (mission.phase !== 'playing' && mission.phase !== 'paused') return;
  mission.phase = 'lost';
  mission.result = {
    rank: 'Distress recall',
    reason: 'The cutter came home early with ' + mission.discoveries + ' discover' +
      (mission.discoveries === 1 ? 'y' : 'ies') + ' filed.',
  };
}

// Cycle the selected contact through the revealed sites and then Latch
// Quay, so the return trip can be targeted from the keyboard too.
function cycleTarget(mission) {
  const contacts = mission.system.sites.filter((s) => s.revealed);
  contacts.push(QUAY);
  if (contacts.length === 0) return;
  const at = contacts.findIndex((s) => s.id === mission.selectedId);
  mission.selectedId = contacts[(at + 1) % contacts.length].id;
}

// Arm a distress recall: the first click only arms it, the second confirms.
// An arm older than three seconds of flight lapses on its own.
function armRecall(mission) {
  if (mission.phase !== 'playing' || mission.recallArmed) return false;
  mission.recallArmed = true;
  mission.recallArmTick = mission.tick;
  return true;
}

function disarmRecallIfStale(mission) {
  if (mission.recallArmed && mission.tick - mission.recallArmTick > 180) mission.recallArmed = false;
}

function pauseMission(mission) {
  if (mission.phase === 'playing') mission.phase = 'paused';
}

function resumeMission(mission) {
  if (mission.phase === 'paused') mission.phase = 'playing';
}
