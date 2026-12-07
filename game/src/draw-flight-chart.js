// DrawFlightChart: the flight view, the left 880 units of the canvas.
// Space, stars, the system rim, planets with their own silhouettes, the
// cutter with its plume and trail, the scan's rings and waveform, and the
// waypoint line. Nothing here changes mission state; every flicker comes
// from the mission tick, so the same tick always paints the same frame.

const VIEW = { x: 0, y: 0, scale: 0.52, ready: false };
const FLIGHT_H = 750;

function worldToScreen(wx, wy) {
  return { x: (wx - VIEW.x) * VIEW.scale + FLIGHT_W / 2, y: (wy - VIEW.y) * VIEW.scale + FLIGHT_H / 2 };
}

function screenToWorld(sx, sy) {
  return { x: (sx - FLIGHT_W / 2) / VIEW.scale + VIEW.x, y: (sy - FLIGHT_H / 2) / VIEW.scale + VIEW.y };
}

function updateView(mission) {
  // Close to a charted site the camera moves in, so a contact, its label,
  // and the scan waveform read at judging size. The scale is a function
  // of mission state only, so a frozen scene paints the same frame.
  let nearest = Infinity;
  for (let i = 0; i < mission.system.sites.length; i += 1) {
    const site = mission.system.sites[i];
    if (!site.revealed) continue;
    nearest = Math.min(nearest, distanceTo(mission.ship.x, mission.ship.y, site.x, site.y));
  }
  VIEW.scale = nearest <= 400 ? 0.78 : 0.52;
  // In the briefing the cutter sits right of the panel, so it stays visible.
  VIEW.x = mission.phase === 'briefing' ? mission.ship.x - 480 : mission.ship.x;
  VIEW.y = mission.ship.y;
  VIEW.ready = true;
}

function drawFlightChart(ctx, mission) {
  updateView(mission);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, FLIGHT_W, FLIGHT_H);
  ctx.clip();
  ctx.fillStyle = '#05070d';
  ctx.fillRect(0, 0, FLIGHT_W, FLIGHT_H);

  // Stars, fixed in world space; bright ones get a cross flare.
  for (let i = 0; i < mission.system.stars.length; i += 1) {
    const s = mission.system.stars[i];
    const p = worldToScreen(s.x, s.y);
    if (p.x < -4 || p.x > FLIGHT_W + 4 || p.y < -4 || p.y > FLIGHT_H + 4) continue;
    const twinkle = 0.75 + 0.25 * Math.sin(mission.tick * 0.05 + i);
    ctx.globalAlpha = twinkle;
    ctx.fillStyle = '#dfe8ff';
    ctx.fillRect(p.x, p.y, s.size, s.size);
    if (s.bright) {
      ctx.strokeStyle = '#dfe8ff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x - 4, p.y);
      ctx.lineTo(p.x + 4, p.y);
      ctx.moveTo(p.x, p.y - 4);
      ctx.lineTo(p.x, p.y + 4);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // The system rim.
  const rim = worldToScreen(0, 0);
  ctx.strokeStyle = 'rgba(127, 180, 220, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(rim.x, rim.y, SYSTEM_RADIUS * VIEW.scale, 0, Math.PI * 2);
  ctx.stroke();

  drawWaypoint(ctx, mission);
  drawQuay(ctx, mission);
  for (let i = 0; i < mission.system.sites.length; i += 1) {
    const site = mission.system.sites[i];
    if (!site.revealed) continue;
    drawSite(ctx, mission, site);
  }
  drawTrail(ctx, mission);
  drawScanEffects(ctx, mission);
  drawShip(ctx, mission);
  drawOffscreenMarker(ctx, mission);
  ctx.restore();
}

function drawWaypoint(ctx, mission) {
  const selected = mission.selectedId === 'quay' ? QUAY
    : mission.selectedId === null ? null : siteById(mission.system, mission.selectedId);
  if (selected === null || (selected !== QUAY && !selected.revealed)) return;
  const a = worldToScreen(mission.ship.x, mission.ship.y);
  const b = worldToScreen(selected.x, selected.y);
  ctx.strokeStyle = 'rgba(232, 179, 74, 0.55)';
  ctx.lineWidth = 1;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(232, 179, 74, 0.9)';
  ctx.beginPath();
  ctx.arc(b.x, b.y, selected.radius * VIEW.scale + 6, 0, Math.PI * 2);
  ctx.stroke();
}

// When the selected contact is off the flight area, mark it at the edge
// with its name and range, so the bearing never just runs offscreen.
function drawOffscreenMarker(ctx, mission) {
  const target = mission.selectedId === 'quay' ? QUAY
    : mission.selectedId === null ? null : siteById(mission.system, mission.selectedId);
  if (target === null || (target !== QUAY && !target.revealed)) return;
  const p = worldToScreen(target.x, target.y);
  if (p.x >= -10 && p.x <= FLIGHT_W + 10 && p.y >= -10 && p.y <= FLIGHT_H + 10) return;
  // Sit on the ship-to-target ray where it leaves the flight area, so
  // steering toward the marker is steering on the true bearing. The ship
  // is always at the centre of the view, so the ray starts there.
  const shipP = worldToScreen(mission.ship.x, mission.ship.y);
  const dx = p.x - shipP.x;
  const dy = p.y - shipP.y;
  const m = 30;
  const minX = m;
  const maxX = FLIGHT_W - m;
  const minY = m;
  const maxY = FLIGHT_H - m;
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (maxX - shipP.x) / dx);
  else if (dx < 0) t = Math.min(t, (minX - shipP.x) / dx);
  if (dy > 0) t = Math.min(t, (maxY - shipP.y) / dy);
  else if (dy < 0) t = Math.min(t, (minY - shipP.y) / dy);
  const cx = shipP.x + dx * t;
  const cy = shipP.y + dy * t;
  const ang = Math.atan2(dy, dx);
  const d = distanceTo(mission.ship.x, mission.ship.y, target.x, target.y);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.fillStyle = '#e8b34a';
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-8, -8);
  ctx.lineTo(-8, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const label = target.name + ' · ' + Math.round(d) + 'u';
  ctx.fillStyle = '#e8b34a';
  ctx.font = 'bold 11px monospace';
  if (cx > FLIGHT_W - 190) {
    ctx.textAlign = 'right';
    ctx.fillText(label, cx - 16, cy - 10);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(label, cx + 16, cy - 10);
  }
  ctx.textAlign = 'left';
}

function drawQuay(ctx, mission) {
  const p = worldToScreen(QUAY.x, QUAY.y);
  const r = QUAY.radius * VIEW.scale;
  ctx.strokeStyle = '#9fb4c8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.moveTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
    ctx.lineTo(p.x + Math.cos(a) * (r + 7), p.y + Math.sin(a) * (r + 7));
  }
  ctx.stroke();
  ctx.fillStyle = '#c8d6e2';
  ctx.font = '11px monospace';
  ctx.fillText('LATCH QUAY', p.x + r + 8, p.y + 4);
}

function seededArt(site, index) {
  return hashStream(site.artSeed, 3, index);
}

function drawSite(ctx, mission, site) {
  const p = worldToScreen(site.x, site.y);
  const r = site.radius * VIEW.scale;
  if (p.x < -r - 60 || p.x > FLIGHT_W + r + 60 || p.y < -r - 60 || p.y > FLIGHT_H + r + 60) return;
  ctx.save();
  ctx.translate(p.x, p.y);
  const filed = site.filed;
  ctx.globalAlpha = filed ? 1 : 0.92;
  if (site.silhouette === 'cracked-disc') {
    ctx.fillStyle = site.color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = site.dark;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i += 1) {
      const a = seededArt(site, i) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.15, Math.sin(a) * r * 0.15);
      ctx.lineTo(Math.cos(a + 0.5) * r * 0.95, Math.sin(a + 0.5) * r * 0.95);
      ctx.stroke();
    }
  } else if (site.silhouette === 'split-halves') {
    // Two basalt halves with a visible dark rift between them, each face
    // lit on its outer rim so the pair reads as two faces, not one disc.
    const gap = r * 0.45;
    ctx.fillStyle = site.color;
    ctx.beginPath();
    ctx.arc(-gap / 2, 0, r * 0.96, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(gap / 2, 0, r * 0.96, -Math.PI / 2, Math.PI / 2);
    ctx.fill();
    ctx.strokeStyle = '#f2e3cd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(-gap / 2, 0, r * 0.96, Math.PI * 0.7, Math.PI * 1.3);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gap / 2, 0, r * 0.96, -Math.PI * 0.3, Math.PI * 0.3);
    ctx.stroke();
    ctx.fillStyle = '#e8d9c4';
    ctx.beginPath();
    ctx.arc(-gap / 2 - r * 0.35, -r * 0.3, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(gap / 2 + r * 0.35, r * 0.25, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff9a5c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(0, r * 0.9);
    ctx.stroke();
  } else if (site.silhouette === 'folded-rings') {
    ctx.fillStyle = site.color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = site.dark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.7, r * 0.42, -0.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = site.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.35, r * 0.34, -0.45, 0, Math.PI * 2);
    ctx.stroke();
  } else if (site.silhouette === 'broken-dial') {
    ctx.fillStyle = site.color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0.5, Math.PI * 2 - 0.5);
    ctx.lineTo(0, 0);
    ctx.fill();
    ctx.strokeStyle = site.dark;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI * 2) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8);
      ctx.lineTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
      ctx.stroke();
    }
  } else {
    // thin-needle: a tapered archive spire with stacked lit bands and a
    // bright tip, so the archive reads as a built thing, not a line.
    const w = r * 0.55;
    ctx.fillStyle = site.dark;
    ctx.beginPath();
    ctx.moveTo(-w, r * 1.5);
    ctx.lineTo(-w * 0.45, -r * 1.7);
    ctx.lineTo(w * 0.45, -r * 1.7);
    ctx.lineTo(w, r * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = site.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = '#e8d9ff';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i += 1) {
      const y = -r * 1.1 + i * r * 0.9;
      const bw = w * (1 - i * 0.18);
      ctx.beginPath();
      ctx.moveTo(-bw, y);
      ctx.lineTo(bw, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -r * 1.7, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Seeded craters on the round bodies, kept inside the disc. The split
  // halves carry their own lit faces instead.
  if (site.silhouette === 'cracked-disc' || site.silhouette === 'folded-rings') {
    ctx.fillStyle = site.dark;
    for (let i = 0; i < 4; i += 1) {
      const a = seededArt(site, 20 + i) * Math.PI * 2;
      const d = seededArt(site, 30 + i) * r * 0.55;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // Label, and a filed mark the log can point at. When the cutter sits
  // on the label, the label moves to the far side of the site instead.
  const shipP = worldToScreen(mission.ship.x, mission.ship.y);
  const flip = Math.hypot(shipP.x - (p.x + r + 6), shipP.y - (p.y - r - 4)) < 60;
  ctx.fillStyle = filed ? '#8fd6a0' : '#e8eef4';
  ctx.font = 'bold 12px monospace';
  if (flip) {
    ctx.textAlign = 'right';
    ctx.fillText(site.name + (filed ? ' ✓' : ''), p.x - r - 6, p.y - r - 4);
    if (!filed) {
      ctx.fillStyle = '#e8b34a';
      ctx.font = '11px monospace';
      ctx.fillText('+' + site.points + ' pt' + (site.points > 1 ? 's' : ''), p.x - r - 6, p.y - r + 10);
    }
    ctx.textAlign = 'left';
  } else {
    ctx.fillText(site.name + (filed ? ' ✓' : ''), p.x + r + 6, p.y - r - 4);
    if (!filed) {
      ctx.fillStyle = '#e8b34a';
      ctx.font = '11px monospace';
      ctx.fillText('+' + site.points + ' pt' + (site.points > 1 ? 's' : ''), p.x + r + 6, p.y - r + 10);
    }
  }
}

function drawTrail(ctx, mission) {
  const trail = mission.trail;
  if (trail.length < 2) return;
  for (let i = 1; i < trail.length; i += 1) {
    const a = worldToScreen(trail[i - 1].x, trail[i - 1].y);
    const b = worldToScreen(trail[i].x, trail[i].y);
    ctx.strokeStyle = 'rgba(140, 200, 255,' + (0.05 + (0.35 * i) / trail.length).toFixed(3) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // The predicted stopping point, so a fast approach can be judged.
  const stop = stoppingPoint(mission.ship);
  if (stop !== null && shipSpeed(mission.ship) > 40) {
    const p = worldToScreen(stop.x, stop.y);
    ctx.strokeStyle = 'rgba(255, 170, 90, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(p.x - 5, p.y - 5);
    ctx.lineTo(p.x + 5, p.y + 5);
    ctx.moveTo(p.x + 5, p.y - 5);
    ctx.lineTo(p.x - 5, p.y + 5);
    ctx.stroke();
  }
}

function drawScanEffects(ctx, mission) {
  const scan = mission.scan;
  // The outgoing ping: one ring that grows and fades for 40 ticks.
  if (mission.tick - scan.ping < 40 && scan.ping >= 0) {
    const age = mission.tick - scan.ping;
    const p = worldToScreen(mission.ship.x, mission.ship.y);
    ctx.strokeStyle = 'rgba(127, 212, 192,' + (0.8 - age / 50).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10 + age * 6 * VIEW.scale * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (scan.mode === 'locking' || scan.mode === 'resolved') {
    const site = siteById(mission.system, scan.siteId);
    if (site === null) return;
    const p = worldToScreen(site.x, site.y);
    const r = site.radius * VIEW.scale;
    const frac = scan.mode === 'locking' ? scan.progress / LOCK_TICKS : 1;
    // The returning waveform: noisy while the lock firms up, a clean note
    // once the finding is filed. It stays visible after the resolve. The
    // archive answers with a stepped square trace, not a sine.
    const isArchive = site.kind === 'archive';
    ctx.strokeStyle = '#c9f5e8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = -70; x <= 70; x += 4) {
      const wobble = (1 - frac) * 10 * Math.sin(x * 0.4 + mission.tick * 0.3);
      const y = isArchive
        ? (Math.sin((x / 70) * Math.PI * 2) >= 0 ? 8 : -8) + (1 - frac) * 6 * Math.sin(x * 0.4 + mission.tick * 0.3)
        : Math.sin((x / 70) * Math.PI * 2) * 8 + wobble;
      if (x === -70) ctx.moveTo(p.x + x, p.y + r + 34 + y);
      else ctx.lineTo(p.x + x, p.y + r + 34 + y);
    }
    ctx.stroke();
    if (scan.mode === 'locking') {
      ctx.strokeStyle = '#7fd4c0';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 14, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.stroke();
      // Two returning traces, closing in as the lock firms up.
      const shipP = worldToScreen(mission.ship.x, mission.ship.y);
      for (let i = 0; i < 2; i += 1) {
        const t = frac + i * 0.12;
        const mx = shipP.x + (p.x - shipP.x) * Math.min(1, t);
        const my = shipP.y + (p.y - shipP.y) * Math.min(1, t);
        ctx.strokeStyle = 'rgba(127, 212, 192, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(shipP.x, shipP.y);
        ctx.lineTo(mx, my);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = 'rgba(143, 214, 160, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function drawShip(ctx, mission) {
  const ship = mission.ship;
  const p = worldToScreen(ship.x, ship.y);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(ship.angle);
  ctx.scale(1.3, 1.3);
  // Thrust plume: length flickers with the tick, so it reads as fire.
  if (mission.thrusting && mission.phase === 'playing') {
    const flick = 10 + (mission.tick % 5) * 2;
    const grad = ctx.createLinearGradient(-8, 0, -8 - flick, 0);
    grad.addColorStop(0, 'rgba(255, 190, 90, 0.95)');
    grad.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-8, -3.5);
    ctx.lineTo(-8 - flick, 0);
    ctx.lineTo(-8, 3.5);
    ctx.closePath();
    ctx.fill();
  }
  // The cutter: a pale stylus nose, a dark hull, a copper flywheel aft.
  ctx.fillStyle = '#dfe6ee';
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(-6, -6);
  ctx.lineTo(-12, -3);
  ctx.lineTo(-12, 3);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2c3a4a';
  ctx.beginPath();
  ctx.moveTo(2, 0);
  ctx.lineTo(-8, -4);
  ctx.lineTo(-12, 0);
  ctx.lineTo(-8, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#b87333';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-8, 0, 4, 0, Math.PI * 2);
  ctx.stroke();
  // Nose direction, distinct from the velocity trail.
  ctx.strokeStyle = 'rgba(223, 230, 238, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(24, 0);
  ctx.stroke();
  ctx.restore();
}
