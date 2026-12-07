// DrawCockpit: the instrument strip on the right 320 units of the canvas,
// and the briefing, pause, and result overlays. The strip holds the system
// map, the fuel and clock figures, the selected bearing, the newest
// findings, and the buttons. Buttons are recorded in COCKPIT_BUTTONS as
// they are drawn, so a click on one never also plots a waypoint.

const COCKPIT_X = 880;
const COCKPIT_W = 320;
const COCKPIT_BUTTONS = [];

function drawButton(ctx, action, x, y, w, h, label, enabled) {
  ctx.fillStyle = enabled === false ? '#1a2230' : '#223349';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = enabled === false ? '#334155' : '#7fb4dc';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.fillStyle = enabled === false ? '#5b6b7d' : '#e8eef4';
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 4);
  ctx.textAlign = 'left';
  COCKPIT_BUTTONS.push({ action, x, y, w, h, enabled: enabled !== false });
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i += 1) {
    const next = line === '' ? words[i] : line + ' ' + words[i];
    if (ctx.measureText(next).width > maxWidth && line !== '') {
      lines.push(line);
      line = words[i];
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines;
}

function drawCockpit(ctx, mission) {
  COCKPIT_BUTTONS.length = 0;
  ctx.save();
  ctx.fillStyle = '#0a0f18';
  ctx.fillRect(COCKPIT_X, 0, COCKPIT_W, FLIGHT_H);
  ctx.strokeStyle = '#223349';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(COCKPIT_X + 0.5, 0);
  ctx.lineTo(COCKPIT_X + 0.5, FLIGHT_H);
  ctx.stroke();

  ctx.fillStyle = '#e8b34a';
  ctx.font = 'bold 15px monospace';
  ctx.fillText('STARFALL DRIFT', COCKPIT_X + 16, 26);
  ctx.fillStyle = '#8fa8bd';
  ctx.font = '11px monospace';
  ctx.fillText('SURVEY CUTTER · SEED ' + mission.seed, COCKPIT_X + 16, 44);

  drawMiniMap(ctx, mission);

  // Fuel and clock: the two figures every route decision weighs.
  const fuel = mission.fuel.now / FUEL_UNITS;
  const fuelMax = mission.fuel.max / FUEL_UNITS;
  ctx.fillStyle = '#e8eef4';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('FUEL ' + fuel.toFixed(1) + ' / ' + fuelMax.toFixed(0), COCKPIT_X + 16, 268);
  ctx.fillStyle = '#1a2230';
  ctx.fillRect(COCKPIT_X + 16, 276, 288, 10);
  ctx.fillStyle = fuel < 12 ? '#e05c5c' : '#7fd4c0';
  ctx.fillRect(COCKPIT_X + 16, 276, Math.max(0, 288 * (fuel / fuelMax)), 10);
  const clockLeft = Math.max(0, mission.clockLeft);
  const mm = Math.floor(clockLeft / 60);
  const ss = Math.floor(clockLeft % 60);
  ctx.fillStyle = clockLeft < 15 ? '#e05c5c' : '#e8eef4';
  ctx.fillText('CLOCK T-' + String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0'), COCKPIT_X + 16, 308);
  ctx.fillStyle = '#8fa8bd';
  ctx.font = '11px monospace';
  ctx.fillText('BURN ' + mission.burnRate.toFixed(1) + '/s · ' + mission.points + ' PTS · ' + mission.discoveries + ' FILED',
    COCKPIT_X + 16, 326);

  // Selected contact: bearing and range, or the next thing to reach.
  const selected = mission.selectedId === 'quay' ? QUAY
    : mission.selectedId === null ? null : siteById(mission.system, mission.selectedId);
  ctx.fillStyle = '#e8eef4';
  ctx.font = 'bold 12px monospace';
  if (selected !== null && (selected === QUAY || selected.revealed)) {
    const d = distanceTo(mission.ship.x, mission.ship.y, selected.x, selected.y);
    const bearing = Math.atan2(selected.y - mission.ship.y, selected.x - mission.ship.x);
    const deg = Math.round(((bearing * 180) / Math.PI + 360) % 360);
    ctx.fillText('TARGET ' + selected.name.toUpperCase(), COCKPIT_X + 16, 352);
    ctx.fillStyle = '#8fa8bd';
    ctx.font = '11px monospace';
    ctx.fillText('bearing ' + deg + '° · range ' + Math.round(d) +
      (selected === QUAY ? ' · dock' : ' · +' + selected.points + ' pt' + (selected.points > 1 ? 's' : '')),
      COCKPIT_X + 16, 368);
  } else {
    ctx.fillText('TARGET —', COCKPIT_X + 16, 352);
  }

  // The scanner's last word, wrapped to two lines. With two of three
  // filed and no fresh word, the choice is the next line — but only offer
  // Far Needle while it is on the chart and still unfiled.
  ctx.fillStyle = '#7fd4c0';
  ctx.font = '11px monospace';
  const needle = siteById(mission.system, 'needle');
  const twoOfThree = mission.discoveries === 2
    ? (needle !== null && needle.revealed && !needle.filed
      ? '2 of 3 filed — one more to dock: a near site, or Far Needle (+4)?'
      : '2 of 3 filed — one more to dock: fly to any unfiled site.')
    : 'Press E to ping the scanner.';
  const scanText = mission.scan.message || twoOfThree;
  const msgLines = wrapText(ctx, scanText, 288);
  for (let i = 0; i < Math.min(2, msgLines.length); i += 1) {
    ctx.fillText(msgLines[i], COCKPIT_X + 16, 392 + i * 14);
  }

  // The discovery log: the newest two findings in full, three body lines
  // each, so a finding is never cut off mid-thought. The block is sized
  // for two three-line entries above the buttons.
  ctx.fillStyle = '#e8eef4';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('LOG — ' + mission.log.length + ' FILED', COCKPIT_X + 16, 432);
  ctx.font = '11px monospace';
  let logY = 448;
  const recent = mission.log.slice(-2);
  for (let i = 0; i < recent.length; i += 1) {
    ctx.fillStyle = '#8fd6a0';
    const head = recent[i].site + ' +' + recent[i].points + 'pt';
    ctx.fillText(head, COCKPIT_X + 16, logY);
    logY += 14;
    ctx.fillStyle = '#aebfce';
    const body = wrapText(ctx, recent[i].text, 288);
    for (let j = 0; j < Math.min(3, body.length); j += 1) {
      ctx.fillText(body[j], COCKPIT_X + 16, logY);
      logY += 13;
    }
    logY += 2;
  }
  if (recent.length === 0) {
    ctx.fillStyle = '#5b6b7d';
    ctx.fillText('Nothing filed yet. Fly to a site and scan it.', COCKPIT_X + 16, logY);
  }

  // Buttons. SCAN and DOCK only mean something while playing.
  const playing = mission.phase === 'playing';
  drawButton(ctx, 'scan', COCKPIT_X + 16, 560, 136, 34, 'SCAN  [E]', playing);
  drawButton(ctx, 'dock', COCKPIT_X + 164, 560, 140, 34, 'DOCK  [Enter]', playing);
  drawButton(ctx, 'pause', COCKPIT_X + 16, 602, 136, 34, mission.phase === 'paused' ? 'RESUME' : 'PAUSE', mission.phase === 'playing' || mission.phase === 'paused');
  drawButton(ctx, 'mute', COCKPIT_X + 164, 602, 140, 34, mission.muted ? 'UNMUTE [M]' : 'MUTE [M]', true);
  drawButton(ctx, 'recall', COCKPIT_X + 16, 644, 288, 30,
    mission.recallArmed ? 'CONFIRM RECALL?' : 'DISTRESS RECALL', playing);
  ctx.fillStyle = '#5b6b7d';
  ctx.font = '11px monospace';
  ctx.fillText('W thrust · A/D turn · S brake · Tab target', COCKPIT_X + 16, 700);
  ctx.fillText('Click a contact to plot it. Hold click to fly.', COCKPIT_X + 16, 716);
  ctx.restore();

  if (mission.phase === 'briefing') drawBriefing(ctx, mission);
  if (mission.phase === 'paused') drawPaused(ctx, mission);
  if (mission.phase === 'docked' || mission.phase === 'lost') drawResult(ctx, mission);
}

function drawMiniMap(ctx, mission) {
  const mx = COCKPIT_X + 16;
  const my = 52;
  const mw = 288;
  const mh = 176;
  const scale = Math.min(mw, mh) / ((SYSTEM_RADIUS + 300) * 2);
  const cx = mx + mw / 2;
  const cy = my + mh / 2;
  ctx.fillStyle = '#05070d';
  ctx.fillRect(mx, my, mw, mh);
  ctx.strokeStyle = '#223349';
  ctx.strokeRect(mx + 0.5, my + 0.5, mw - 1, mh - 1);
  ctx.strokeStyle = 'rgba(127, 180, 220, 0.3)';
  ctx.beginPath();
  ctx.arc(cx, cy, SYSTEM_RADIUS * scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#9fb4c8';
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < mission.system.sites.length; i += 1) {
    const site = mission.system.sites[i];
    if (!site.revealed) continue;
    const px = cx + site.x * scale;
    const py = cy + site.y * scale;
    ctx.fillStyle = site.filed ? '#8fd6a0' : site.color;
    ctx.beginPath();
    ctx.arc(px, py, site.filed ? 4 : 5, 0, Math.PI * 2);
    ctx.fill();
    if (mission.selectedId === site.id) {
      ctx.strokeStyle = '#e8b34a';
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (mission.selectedId === 'quay') {
    ctx.strokeStyle = '#e8b34a';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.stroke();
  }
  const sp = { x: cx + mission.ship.x * scale, y: cy + mission.ship.y * scale };
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(sp.x, sp.y, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8fa8bd';
  ctx.font = '10px monospace';
  ctx.fillText('SYSTEM MAP', mx + 4, my + 12);
}

function overlayPanel(ctx, title, rect) {
  const r = rect ?? { x: 240, y: 130, w: 720, h: 490, dim: 0.82 };
  ctx.save();
  ctx.fillStyle = 'rgba(5, 7, 13, ' + r.dim + ')';
  ctx.fillRect(0, 0, 1200, 750);
  ctx.fillStyle = '#0d1522';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = '#7fb4dc';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  ctx.fillStyle = '#e8b34a';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(title, r.x + r.w / 2, r.y + 50);
  ctx.textAlign = 'left';
  return r.x + r.w / 2;
}

function drawBriefing(ctx, mission) {
  // The panel sits on the left; the camera puts the docked cutter right of
  // it, so the start shot shows the ship, the quay, and the chart.
  const cx = overlayPanel(ctx, 'STARFALL DRIFT', { x: 24, y: 70, w: 400, h: 600, dim: 0.45 });
  ctx.fillStyle = '#e8eef4';
  ctx.font = '14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('A survey cutter, one system,', cx, 170);
  ctx.fillText('72 seconds on the clock.', cx, 192);
  ctx.fillText('File three discoveries,', cx, 214);
  ctx.fillText('then dock at Latch Quay.', cx, 236);
  ctx.font = '12px monospace';
  ctx.fillStyle = '#aebfce';
  const lines = [
    'W / Up — thrust (4 fuel/s)',
    'A / D — turn · S / Down — brake',
    'E — scan: locks in 2 quiet seconds',
    'near a site, files the finding',
    'Tab — cycle target',
    'Click a contact to plot it',
    'Hold click to fly toward it',
    'Five sites on the chart.',
    'Far sites pay more — and cost more time.',
  ];
  for (let i = 0; i < lines.length; i += 1) ctx.fillText(lines[i], cx, 272 + i * 19);
  ctx.textAlign = 'left';
  drawButton(ctx, 'launch', cx - 120, 540, 240, 44, 'LAUNCH  [Enter]', true);
  ctx.fillStyle = '#5b6b7d';
  ctx.font = '11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('Seed ' + mission.seed + ' — Retry keeps it, New Chart moves on.', cx, 610);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawPaused(ctx, mission) {
  overlayPanel(ctx, 'PAUSED');
  ctx.fillStyle = '#e8eef4';
  ctx.font = '15px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('The clock is holding. The drift is not — mind your velocity.', 600, 220);
  ctx.textAlign = 'left';
  drawButton(ctx, 'pause', 480, 300, 240, 44, 'RESUME  [Esc]', true);
  drawButton(ctx, 'retry', 330, 370, 200, 40, 'RETRY  [R]', true);
  drawButton(ctx, 'newchart', 570, 370, 200, 40, 'NEW CHART  [N]', true);
  ctx.restore();
}

function drawResult(ctx, mission) {
  const won = mission.phase === 'docked';
  // A filed chart lands on the left, like the briefing, so the flight view
  // keeps Latch Quay and the return leg in sight. A lost run stays centred.
  const rect = won ? { x: 24, y: 70, w: 400, h: 600, dim: 0.82 } : undefined;
  const cx = overlayPanel(ctx, won ? mission.result.rank.toUpperCase() : 'MISSION OVER', rect);
  const narrow = won;
  const maxW = narrow ? 352 : 640;
  let y = (rect ? rect.y : 130) + 90;
  ctx.fillStyle = won ? '#8fd6a0' : '#e05c5c';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(won ? 'Chart filed.' : mission.result.rank, cx, y);
  y += 30;
  ctx.fillStyle = '#e8eef4';
  ctx.font = '14px monospace';
  const reasonLines = wrapText(ctx, mission.result.reason, maxW);
  for (let i = 0; i < reasonLines.length; i += 1) {
    ctx.fillText(reasonLines[i], cx, y);
    y += 20;
  }
  y += 10;
  // The full ledger, not the resource totals the cockpit already shows.
  ctx.fillStyle = '#aebfce';
  ctx.font = '13px monospace';
  const ledger = mission.log.length === 0 ? 'No findings filed.'
    : mission.log.map((e) => e.site + ' +' + e.points + 'pt').join(' · ');
  const ledgerLines = wrapText(ctx, 'Ledger: ' + ledger, maxW);
  for (let i = 0; i < ledgerLines.length; i += 1) {
    ctx.fillText(ledgerLines[i], cx, y);
    y += 18;
  }
  y += 8;
  const route = 'Route: ' + (mission.log.map((e) => e.site).join(' → ') || '—') + (won ? ' → Latch Quay' : '');
  const routeLines = wrapText(ctx, route, maxW);
  for (let i = 0; i < routeLines.length; i += 1) {
    ctx.fillText(routeLines[i], cx, y);
    y += 18;
  }
  y += 8;
  const stats = 'Seed ' + mission.seed + ' · ' + mission.stats.thrustTicks + ' thrust ticks · ' +
    mission.stats.pings + ' pings · ' + mission.stats.locksBroken + ' locks broken';
  const statLines = wrapText(ctx, stats, maxW);
  for (let i = 0; i < statLines.length; i += 1) {
    ctx.fillText(statLines[i], cx, y);
    y += 18;
  }
  y += 26;
  ctx.textAlign = 'left';
  if (narrow) {
    drawButton(ctx, 'retry', cx - 100, y, 200, 44, 'RETRY  [R]', true);
    drawButton(ctx, 'newchart', cx - 100, y + 56, 200, 44, 'NEW CHART  [N]', true);
    y += 56 + 44 + 30;
  } else {
    drawButton(ctx, 'retry', cx - 270, y, 200, 44, 'RETRY  [R]', true);
    drawButton(ctx, 'newchart', cx + 70, y, 200, 44, 'NEW CHART  [N]', true);
    y += 44 + 30;
  }
  ctx.fillStyle = '#5b6b7d';
  ctx.font = '11px monospace';
  ctx.textAlign = 'center';
  const footLines = wrapText(ctx, 'File three discoveries and dock home before the carrier runs out.', maxW);
  for (let i = 0; i < footLines.length; i += 1) {
    ctx.fillText(footLines[i], cx, y + i * 14);
  }
  ctx.textAlign = 'left';
  ctx.restore();
}
