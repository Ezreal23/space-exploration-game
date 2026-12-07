// verify-flight.mjs: rule tests for Starfall Drift, run in Node with no
// browser. The game's rule files are classic scripts, so they are loaded
// into one shared vm context, the way a browser loads them in order.
// Usage: node tools/verify-flight.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');
const RULE_FILES = [
  'site-catalog.js',
  'seeded-system.js',
  'ship-motion.js',
  'echo-scan.js',
  'expedition.js',
  'replay-flight.js',
];

function loadContext() {
  const ctx = vm.createContext({ console });
  for (const file of RULE_FILES) {
    const code = readFileSync(join(root, 'game', 'src', file), 'utf8');
    vm.runInContext(code, ctx, { filename: file });
  }
  return ctx;
}

const ctx = loadContext();
const G = vm.runInContext('this', ctx);
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail ?? '' });
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
}
function fresh(seed) {
  return vm.runInContext(`createMission(${seed})`, ctx);
}
function step(m, cmd) {
  const code = `stepMission(__m, ${JSON.stringify(cmd)})`;
  ctx.__m = m;
  vm.runInContext(code, ctx);
  delete ctx.__m;
}
const IDLE = { turn: 0, thrust: false, brake: false, scan: false, dock: false };
function launch(m) {
  ctx.__m = m;
  vm.runInContext('launchMission(__m)', ctx);
  delete ctx.__m;
}
function call(fn, m) {
  ctx.__m = m;
  const out = vm.runInContext(fn + '(__m)', ctx);
  delete ctx.__m;
  return out;
}
function runReplay(m, waypoints) {
  ctx.__m = m;
  ctx.__w = waypoints;
  const out = vm.runInContext(
    `(() => { __m.replay = createReplay(__w); launchMission(__m);
       let t = 0;
       while (__m.phase === 'playing' && t < 60 * 300) {
         const c = autopilotCommand(__m);
         stepMission(__m, c); t += 1;
         if (__m.phase === 'docked') break;
       }
       return { ticks: t, phase: __m.phase, fuel: __m.fuel.now, clock: __m.clockLeft,
                points: __m.points, discoveries: __m.discoveries }; })()`,
    ctx,
  );
  delete ctx.__m;
  delete ctx.__w;
  return out;
}

// 1. Drift: releasing thrust keeps the velocity vector exactly.
{
  const m = fresh(417);
  launch(m);
  for (let i = 0; i < 60; i += 1) step(m, { turn: 0, thrust: true, brake: false, scan: false, dock: false });
  const vx = m.ship.vx;
  const vy = m.ship.vy;
  for (let i = 0; i < 60; i += 1) step(m, IDLE);
  check('drift keeps velocity after thrust release', m.ship.vx === vx && m.ship.vy === vy,
    `v=(${vx.toFixed(1)},${vy.toFixed(1)}) after, (${m.ship.vx.toFixed(1)},${m.ship.vy.toFixed(1)}) coasted`);
}
// 2. Braking reaches zero and never reverses the ship.
{
  const m = fresh(417);
  launch(m);
  for (let i = 0; i < 90; i += 1) step(m, { turn: 0, thrust: true, brake: false, scan: false, dock: false });
  let reversed = false;
  let prevSpeed = G.shipSpeed(m.ship);
  for (let i = 0; i < 300; i += 1) {
    const before = { x: m.ship.vx, y: m.ship.vy };
    step(m, { turn: 0, thrust: false, brake: true, scan: false, dock: false });
    const dot = before.x * m.ship.vx + before.y * m.ship.vy;
    if (dot < -1e-9) reversed = true;
    prevSpeed = G.shipSpeed(m.ship);
  }
  check('brake reaches zero without reversing', !reversed && G.shipSpeed(m.ship) === 0,
    'final speed ' + G.shipSpeed(m.ship).toFixed(3));
}
// 3. Fuel is counted in 1/600 units and the last powered tick is prorated.
{
  const m = fresh(417);
  launch(m);
  m.fuel.now = 20;
  const speedBefore = G.shipSpeed(m.ship);
  step(m, { turn: 0, thrust: true, brake: false, scan: false, dock: false });
  const speedAfter = G.shipSpeed(m.ship);
  check('fuel prorates the last powered tick', m.fuel.now === 0 && speedAfter > speedBefore &&
    speedAfter - speedBefore < 1.6, 'burned 20 units, dv=' + (speedAfter - speedBefore).toFixed(3));
}
// 4. A lock completes when still, breaks on thrust, and never pays twice.
{
  const m = fresh(417);
  launch(m);
  const rime = G.siteById(m.system, 'rime');
  m.ship.x = rime.x - 50;
  m.ship.y = rime.y;
  m.ship.vx = 0;
  m.ship.vy = 0;
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  check('scan starts a lock in the envelope', m.scan.mode === 'locking', m.scan.message);
  step(m, { turn: 0, thrust: true, brake: false, scan: false, dock: false });
  check('thrust breaks a lock', m.scan.mode === 'idle' && m.stats.locksBroken === 1, m.scan.message);
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  for (let i = 0; i < 120; i += 1) step(m, IDLE);
  check('a quiet lock files the finding', m.scan.mode === 'resolved' && rime.filed && m.points === 1,
    m.scan.message);
  const fuelAfter = m.fuel.now;
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  for (let i = 0; i < 130; i += 1) step(m, IDLE);
  check('rescanning never pays twice', m.points === 1 && m.fuel.now === fuelAfter,
    'points ' + m.points);
}
// 5. A hidden site does not answer before it is revealed.
{
  const m = fresh(417);
  launch(m);
  const needle = G.siteById(m.system, 'needle');
  m.ship.x = needle.x - 50;
  m.ship.y = needle.y;
  m.ship.vx = 0;
  m.ship.vy = 0;
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  check('Far Needle stays silent until revealed', m.scan.mode === 'idle' && !needle.revealed,
    m.scan.message);
}
// 6. Docking on the last tick still counts; docking early reports what is missing.
{
  const m = fresh(417);
  launch(m);
  m.clockLeft = 0.05;
  m.ship.x = 50;
  m.ship.y = 0;
  m.ship.vx = 0;
  m.ship.vy = 0;
  m.discoveries = 3;
  step(m, { turn: 0, thrust: false, brake: false, scan: false, dock: true });
  check('a qualifying dock beats the last clock tick', m.phase === 'docked', m.phase);
  const m2 = fresh(417);
  launch(m2);
  m2.ship.x = 50;
  m2.ship.y = 0;
  step(m2, { turn: 0, thrust: false, brake: false, scan: false, dock: true });
  check('an early dock reports what is missing', m2.phase === 'playing' && /more discover/.test(m2.scan.message),
    m2.scan.message);
}
// 7. Afterdial buys 18 seconds; the clock expires into a loss.
{
  const m = fresh(417);
  launch(m);
  const after = G.siteById(m.system, 'afterdial');
  m.ship.x = after.x - 50;
  m.ship.y = after.y;
  m.ship.vx = 0;
  m.ship.vy = 0;
  const limitBefore = m.clockLimit;
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  for (let i = 0; i < 120; i += 1) step(m, IDLE);
  check('Afterdial extends the clock by 18s', m.clockLimit === limitBefore + 18,
    'limit ' + limitBefore + ' -> ' + m.clockLimit);
  const m3 = fresh(417);
  launch(m3);
  for (let i = 0; i < 72 * 60 + 5; i += 1) step(m3, IDLE);
  check('the clock expiring ends the mission lost', m3.phase === 'lost', m3.phase);
}
// 8. Zero fuel: turning, coasting, scanning, and docking still work.
{
  const m = fresh(417);
  launch(m);
  m.fuel.now = 0;
  m.discoveries = 3;
  const angleBefore = m.ship.angle;
  step(m, { turn: 1, thrust: true, brake: false, scan: false, dock: false });
  check('zero fuel still turns', m.ship.angle > angleBefore, '');
  m.ship.x = 50;
  m.ship.y = 0;
  step(m, { turn: 0, thrust: false, brake: false, scan: false, dock: true });
  check('zero fuel still docks', m.phase === 'docked', m.phase);
}
// 9. Retry resets every reward, input, and timer.
{
  const m = fresh(417);
  launch(m);
  for (let i = 0; i < 600; i += 1) step(m, { turn: 0, thrust: true, brake: false, scan: false, dock: false });
  const r = G.missionReset(m);
  check('retry resets the mission', r.phase === 'briefing' && r.points === 0 && r.fuel.now === 58 * 600 &&
    r.tick === 0 && r.log.length === 0 && r.seed === 417, 'phase ' + r.phase);
}
// 10. Determinism: the same seed twice gives the same flight.
{
  const a = fresh(417);
  const b = fresh(417);
  const ra = runReplay(a, ['rime', 'bell', 'needle', 'quay']);
  const rb = runReplay(b, ['rime', 'bell', 'needle', 'quay']);
  check('the reference route is deterministic', JSON.stringify(ra) === JSON.stringify(rb) &&
    a.trail.length === b.trail.length, JSON.stringify(ra));
}
// 11. The reference route (Rime, Bell, Needle, dock) completes on seed 417.
{
  const m = fresh(417);
  const r = runReplay(m, ['rime', 'bell', 'needle', 'quay']);
  check('reference route completes on seed 417', r.phase === 'docked' && r.points === 6 && r.discoveries === 3,
    JSON.stringify(r) + ' elapsed=' + (r.ticks / 60).toFixed(1) + 's');
}
// 12. Seed sweep: placement sane and the reference route completes.
{
  const seeds = [];
  for (let i = 0; i < 256; i += 1) seeds.push(i);
  seeds.push(0, 4294967295, 417);
  let bad = 0;
  let slowest = 0;
  let leastFuel = Infinity;
  for (const seed of seeds) {
    const m = fresh(seed);
    let placementOk = true;
    for (const s of m.system.sites) {
      const r = Math.hypot(s.x, s.y);
      if (r > 3200 || r < 500) placementOk = false;
    }
    const r = runReplay(m, ['rime', 'bell', 'needle', 'quay']);
    slowest = Math.max(slowest, r.ticks);
    leastFuel = Math.min(leastFuel, r.fuel);
    if (!placementOk || r.phase !== 'docked') {
      bad += 1;
      if (bad <= 5) console.log('  seed ' + seed + ' failed: ' + JSON.stringify(r));
    }
  }
  check('seed sweep: 258 seeds place and complete', bad === 0,
    bad + ' bad; slowest ' + (slowest / 60).toFixed(1) + 's; least fuel ' + (leastFuel / 600).toFixed(1));
}

// 13. The seeded swap trades the middle placement slots, not just order.
{
  let swapped = null;
  let plain = null;
  for (let s = 0; s < 200 && (swapped === null || plain === null); s += 1) {
    const m = fresh(s);
    if (m.system.swapMiddles && swapped === null) swapped = m;
    if (!m.system.swapMiddles && plain === null) plain = m;
  }
  const dist = (m, id) => {
    const s = G.siteById(m.system, id);
    return Math.hypot(s.x, s.y);
  };
  check('the seeded swap trades the middle placement slots',
    dist(swapped, 'pleat') > 1800 && dist(swapped, 'pleat') < 2000 &&
    dist(plain, 'pleat') > 1550 && dist(plain, 'pleat') < 1750 &&
    dist(swapped, 'afterdial') > 1550 && dist(swapped, 'afterdial') < 1750 &&
    dist(plain, 'afterdial') > 1800 && dist(plain, 'afterdial') < 2000,
    `swapped seed ${swapped.seed}: pleat ${dist(swapped, 'pleat').toFixed(0)}u, afterdial ${dist(swapped, 'afterdial').toFixed(0)}u; ` +
    `plain seed ${plain.seed}: pleat ${dist(plain, 'pleat').toFixed(0)}u, afterdial ${dist(plain, 'afterdial').toFixed(0)}u`);
}
// 14. A too-fast ping beside a site says to brake, not a one-unit range.
{
  const m = fresh(417);
  launch(m);
  const rime = G.siteById(m.system, 'rime');
  m.ship.x = rime.x - 50;
  m.ship.y = rime.y;
  m.ship.vx = 50;
  m.ship.vy = 0;
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  check('a too-fast ping says to brake, not a one-unit range',
    m.scan.mode === 'idle' && /brake to 42/.test(m.scan.message), m.scan.message);
}
// 15. Pinging a filed site replays its finding instead of pointing away.
{
  const m = fresh(417);
  launch(m);
  const rime = G.siteById(m.system, 'rime');
  m.ship.x = rime.x - 50;
  m.ship.y = rime.y;
  m.ship.vx = 0;
  m.ship.vy = 0;
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  for (let i = 0; i < 120; i += 1) step(m, IDLE);
  step(m, { turn: 0, thrust: false, brake: false, scan: true, dock: false });
  check('pinging a filed site replays its finding',
    /Rime Spool \(filed\): Fractured ice moon/.test(m.scan.message), m.scan.message);
}
// 16. Tab cycles the revealed sites and then Latch Quay.
{
  const m = fresh(417);
  const seen = [m.selectedId];
  for (let i = 0; i < 5; i += 1) {
    call('cycleTarget', m);
    seen.push(m.selectedId);
  }
  check('Tab cycles sites and then Latch Quay',
    JSON.stringify(seen) === JSON.stringify(['rime', 'bell', 'pleat', 'afterdial', 'quay', 'rime']),
    seen.join(' -> '));
}
// 17. A recall arm lapses after three seconds of flight.
{
  const m = fresh(417);
  launch(m);
  const armed = call('armRecall', m);
  for (let i = 0; i < 100; i += 1) step(m, IDLE);
  call('disarmRecallIfStale', m);
  const stillArmed = m.recallArmed;
  for (let i = 0; i < 100; i += 1) step(m, IDLE);
  call('disarmRecallIfStale', m);
  check('a recall arm lapses after three seconds',
    armed === true && stillArmed === true && m.recallArmed === false,
    'armed ' + armed + ', at 100 ticks ' + stillArmed + ', at 200 ticks ' + m.recallArmed);
}
// 18. Input: pointer mapping runs through the letterbox, and blur clears.
{
  const handlers = { window: {}, canvas: {} };
  const winStub = { addEventListener: (type, fn) => { handlers.window[type] = fn; } };
  const canvasStub = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1920, height: 1080 }),
    addEventListener: (type, fn) => { handlers.canvas[type] = fn; },
    setPointerCapture: () => {},
  };
  const ictx = vm.createContext({ console, window: winStub, COCKPIT_BUTTONS: [] });
  vm.runInContext(readFileSync(join(root, 'game', 'src', 'pilot-input.js'), 'utf8'), ictx, { filename: 'pilot-input.js' });
  ictx.__canvas = canvasStub;
  const input = vm.runInContext('createPilotInput(__canvas)', ictx);
  // The visual centre of the LAUNCH button at 1920x1080: the 1200x750
  // bitmap is pillarboxed (scale 1.44, 96px bars), so client (419, 809)
  // is canvas (224, 562).
  handlers.canvas.pointerdown({ clientX: 419, clientY: 809, button: 0, pointerId: 1 });
  const mappedX = input.mouse.x;
  const mappedY = input.mouse.y;
  ictx.COCKPIT_BUTTONS.push({ action: 'launch', x: 104, y: 540, w: 240, h: 44 });
  handlers.canvas.pointerup({ clientX: 419, clientY: 809, button: 0, pointerId: 1 });
  check('a letterboxed click maps to the button it visibly hits',
    Math.abs(mappedX - 224) < 2 && Math.abs(mappedY - 562) < 2 && input.actions.includes('launch'),
    `mapped (${mappedX.toFixed(1)}, ${mappedY.toFixed(1)}), actions ${JSON.stringify(input.actions)}`);
  // A pointer in the letterbox bar is ignored, not a click.
  const before = input.actions.length;
  handlers.canvas.pointerdown({ clientX: 50, clientY: 500, button: 0, pointerId: 2 });
  handlers.canvas.pointerup({ clientX: 50, clientY: 500, button: 0, pointerId: 2 });
  check('a click in the letterbox bar does nothing',
    input.actions.length === before && input.mouse.primary === false,
    'actions ' + input.actions.length);
  // Blur clears held keys and calls the hook.
  let blurred = false;
  input.onBlur = () => { blurred = true; };
  input.keys['w'] = true;
  handlers.window.blur();
  check('blur clears held controls and calls the hook',
    input.keys['w'] === undefined && blurred === true, 'blurred ' + blurred);
  // Enter queues the launch action; E queues a scan.
  handlers.window.keydown({ key: 'Enter', repeat: false, preventDefault: () => {} });
  handlers.window.keydown({ key: 'e', repeat: false, preventDefault: () => {} });
  check('Enter queues a launch action and E queues a scan',
    input.actions.includes('enter') && input.scanQueued === true,
    'actions ' + JSON.stringify(input.actions) + ', scanQueued ' + input.scanQueued);
}

const failed = results.filter((r) => !r.ok).length;
console.log('\n' + (results.length - failed) + '/' + results.length + ' passed');
process.exitCode = failed === 0 ? 0 : 1;
