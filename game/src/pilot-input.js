// PilotInput: keys and pointer gestures become pilot commands. Held keys
// steer every tick; E, Enter, Tab and the cockpit buttons fire once.
// Instruments consume their clicks before flight controls do: a click on a
// cockpit button never also plots a waypoint.

const FLIGHT_W = 880;

function createPilotInput(canvas) {
  const input = {
    keys: {},
    mouse: { x: 0, y: 0, primary: false, secondary: false, inside: false },
    scanQueued: false,
    dockQueued: false,
    actions: [],
  };

  // Map a pointer event to canvas units. The canvas element fills the
  // window while its 1200x750 bitmap is letterboxed inside it
  // (object-fit: contain), so the map runs through the displayed content
  // rect, not the element rect. A pointer in the letterbox bars maps to
  // null and is ignored.
  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / 1200, rect.height / 750);
    const dispW = 1200 * scale;
    const dispH = 750 * scale;
    const offX = rect.left + (rect.width - dispW) / 2;
    const offY = rect.top + (rect.height - dispH) / 2;
    const x = (event.clientX - offX) / scale;
    const y = (event.clientY - offY) / scale;
    if (x < 0 || x > 1200 || y < 0 || y > 750) return null;
    return { x, y };
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' || event.key === ' ' || event.key.indexOf('Arrow') === 0) event.preventDefault();
    if (event.repeat) return;
    input.keys[event.key.toLowerCase()] = true;
    if (event.key === 'e' || event.key === 'E') input.scanQueued = true;
    if (event.key === 'Enter') input.actions.push('enter');
    if (event.key === 'Escape') input.actions.push('pause');
    if (event.key === 'm' || event.key === 'M') input.actions.push('mute');
    if (event.key === 'Tab') input.actions.push('cycle');
    if (event.key === 'r' || event.key === 'R') input.actions.push('retry');
    if (event.key === 'n' || event.key === 'N') input.actions.push('newchart');
  });
  window.addEventListener('keyup', (event) => {
    input.keys[event.key.toLowerCase()] = false;
  });
  window.addEventListener('blur', () => {
    input.keys = {};
    input.mouse.primary = false;
    input.mouse.secondary = false;
    if (typeof input.onBlur === 'function') input.onBlur();
  });

  canvas.addEventListener('pointerdown', (event) => {
    const p = canvasPoint(event);
    if (p === null) return;
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.inside = true;
    if (event.button === 0) input.mouse.primary = true;
    if (event.button === 2) input.mouse.secondary = true;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    const p = canvasPoint(event);
    if (p === null) {
      input.mouse.inside = false;
      return;
    }
    input.mouse.x = p.x;
    input.mouse.y = p.y;
    input.mouse.inside = true;
  });
  canvas.addEventListener('pointerup', (event) => {
    const wasClick = event.button === 0 && input.mouse.primary;
    if (event.button === 0) input.mouse.primary = false;
    if (event.button === 2) input.mouse.secondary = false;
    const p = canvasPoint(event);
    if (wasClick && p !== null) handleClick(input, p.x, p.y);
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  return input;
}

// One click: a cockpit button first, else a chart contact to plot, else
// nothing (holding the pointer in empty space steers, it does not click).
function handleClick(input, x, y) {
  for (let i = 0; i < COCKPIT_BUTTONS.length; i += 1) {
    const b = COCKPIT_BUTTONS[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
      input.actions.push(b.action);
      return;
    }
  }
  input.actions.push('click:' + Math.round(x) + ',' + Math.round(y));
}

// The command for one fixed tick, from held keys and the pointer.
function readCommand(input, mission) {
  const k = input.keys;
  const cmd = { turn: 0, thrust: false, brake: false, scan: false, dock: false };
  if (k['a'] || k['arrowleft']) cmd.turn -= 1;
  if (k['d'] || k['arrowright']) cmd.turn += 1;
  if (k['w'] || k['arrowup']) cmd.thrust = true;
  if (k['s'] || k['arrowdown']) cmd.brake = true;
  if (input.scanQueued) {
    cmd.scan = true;
    input.scanQueued = false;
  }
  if (input.dockQueued) {
    cmd.dock = true;
    input.dockQueued = false;
  }
  // Hold the primary pointer in empty flight space: turn toward it, burn
  // when the nose is near the bearing. Secondary pointer brakes.
  if (input.mouse.primary && VIEW.ready && input.mouse.x < FLIGHT_W) {
    const shipScreen = worldToScreen(mission.ship.x, mission.ship.y);
    const want = Math.atan2(input.mouse.y - shipScreen.y, input.mouse.x - shipScreen.x);
    let diff = want - mission.ship.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (diff > 0.06) cmd.turn = 1;
    else if (diff < -0.06) cmd.turn = -1;
    if (Math.abs(diff) < 0.5) cmd.thrust = true;
  }
  if (input.mouse.secondary) cmd.brake = true;
  if (cmd.brake) cmd.thrust = false;
  return cmd;
}

// Drain the one-shot actions queued since the last frame.
function drainActions(input) {
  const out = input.actions;
  input.actions = [];
  return out;
}
