// ReplayFlight: the screenshot scenes behind ?shot=start|play|scan|end.
// Each one plays the real rules forward from a fresh world, steered only
// by legal pilot commands, and freezes at a named event. The same seed
// always gives the same frame: no teleports, no invented log entries, no
// alternate HUD. A scene that cannot reach its event fails loudly, so a
// bad capture is never mistaken for a good one.

const REPLAY_TICK_CAP = 60 * 300;

function createReplay(waypoints) {
  return { waypoints, index: 0, poweredTicks: 0, scanAttempts: {}, mode: 'fly' };
}

// Steer toward a point with an arrive behaviour: fast far away, slow close
// in, braking late and hard when the ship is carrying too much speed for
// the distance. The brake is strong, so a late stop beats a long gentle
// deceleration: the ship holds cruise speed until the stopping distance
// says it is time to kill it.
function steerToward(mission, tx, ty, cruise) {
  const ship = mission.ship;
  const dx = tx - ship.x;
  const dy = ty - ship.y;
  const dist = Math.hypot(dx, dy);
  const speed = shipSpeed(ship);
  const cmd = { turn: 0, thrust: false, brake: false, scan: false, dock: false };
  if (dist < 1) return cmd;
  const stopDist = (speed * speed) / (2 * BRAKE_ACCEL);
  if (speed > 45 && stopDist > dist - 60) {
    cmd.brake = true;
    return cmd;
  }
  const want = Math.min(cruise, Math.max(20, dist * 0.9));
  const dvx = (dx / dist) * want - ship.vx;
  const dvy = (dy / dist) * want - ship.vy;
  const dv = Math.hypot(dvx, dvy);
  if (dv < 6) return cmd;
  const wantAngle = Math.atan2(dvy, dvx);
  let diff = wantAngle - ship.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (diff > 0.05) cmd.turn = 1;
  else if (diff < -0.05) cmd.turn = -1;
  if (Math.abs(diff) < 0.45) cmd.thrust = true;
  return cmd;
}

// One autopilot tick for the current waypoint. Returns the pilot command.
function autopilotCommand(mission) {
  const replay = mission.replay;
  const cmd = { turn: 0, thrust: false, brake: false, scan: false, dock: false };
  // A lock in progress: coast. Power would break it.
  if (mission.scan.mode === 'locking') return cmd;
  if (replay.index >= replay.waypoints.length) return cmd;
  const target = replay.waypoints[replay.index];
  // The plotted target follows the waypoint, so the bearing, the waypoint
  // line, and the log all agree about where the cutter is going.
  mission.selectedId = target === 'quay' ? null : target;
  if (target === 'quay') {
    const d = distanceTo(mission.ship.x, mission.ship.y, QUAY.x, QUAY.y);
    const speed = shipSpeed(mission.ship);
    if (d <= DOCK_RANGE - 10 && speed <= DOCK_MAX_SPEED - 2) {
      cmd.dock = true;
      return cmd;
    }
    return steerToward(mission, QUAY.x, QUAY.y, 170);
  }
  const site = siteById(mission.system, target);
  if (site === null || site.filed) {
    replay.index += 1;
    return cmd;
  }
  const d = distanceTo(mission.ship.x, mission.ship.y, site.x, site.y);
  const speed = shipSpeed(mission.ship);
  // Close and slow: start the lock. Count attempts; a site that will not
  // lock after three tries is a failed replay, not a silent pass. The
  // drift during a 2-second lock stays inside the 180-unit envelope.
  if (d <= 130 && speed <= 18) {
    const tries = (replay.scanAttempts[site.id] || 0) + 1;
    replay.scanAttempts[site.id] = tries;
    if (tries > 3) throw new Error('replay: ' + site.id + ' would not lock after 3 approaches');
    cmd.scan = true;
    return cmd;
  }
  return steerToward(mission, site.x, site.y, 185);
}

// Drive the mission until `done(mission)` is true, or the tick cap is hit.
function driveUntil(mission, done) {
  let ticks = 0;
  while (!done(mission)) {
    if (ticks >= REPLAY_TICK_CAP) throw new Error('replay: tick cap reached');
    if (mission.phase !== 'playing') throw new Error('replay: mission ended early (' + mission.phase + ')');
    const cmd = autopilotCommand(mission);
    if (cmd.thrust) mission.replay.poweredTicks += 1;
    stepMission(mission, cmd);
    ticks += 1;
  }
  return ticks;
}

// Coast (no input) until `done(mission)` is true.
function coastUntil(mission, done) {
  let ticks = 0;
  const idle = { turn: 0, thrust: false, brake: false, scan: false, dock: false };
  while (!done(mission)) {
    if (ticks >= REPLAY_TICK_CAP) throw new Error('replay: coast cap reached');
    if (mission.phase !== 'playing') throw new Error('replay: mission ended early (' + mission.phase + ')');
    stepMission(mission, idle);
    ticks += 1;
  }
  return ticks;
}

function siteFiled(mission, id) {
  const site = siteById(mission.system, id);
  return site !== null && site.filed;
}

// Set `mission` to the named scene and return the screen to draw over it.
// start: the tick-zero briefing. play: 30 powered ticks out of Riven Bell
// toward Far Needle. scan: 12 ticks after Far Needle's scan resolves.
// end: the first successful docking tick. Any other name is the briefing.
function stageShot(name, mission) {
  if (name !== 'play' && name !== 'scan' && name !== 'end') {
    return { screen: 'briefing' };
  }
  mission.replay = createReplay(['rime', 'bell', 'needle']);
  launchMission(mission);
  if (name === 'play') {
    driveUntil(mission, (m) => siteFiled(m, 'bell'));
    mission.replay.poweredTicks = 0;
    mission.replay.index = 2;
    driveUntil(mission, (m) => m.replay.poweredTicks >= 30);
    return { screen: 'playing' };
  }
  if (name === 'scan') {
    driveUntil(mission, (m) => siteFiled(m, 'needle'));
    const resolvedTick = mission.scan.resolvedTick;
    coastUntil(mission, (m) => m.tick - resolvedTick >= 12);
    return { screen: 'playing' };
  }
  // end: finish the reference flight and dock home.
  driveUntil(mission, (m) => siteFiled(m, 'needle'));
  mission.replay = createReplay(['quay']);
  driveUntil(mission, (m) => m.phase === 'docked');
  return { screen: 'docked' };
}
