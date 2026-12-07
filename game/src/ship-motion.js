// ShipMotion: the cutter's flight. Thrust adds velocity in the nose
// direction; releasing thrust keeps the velocity vector exactly, so turning
// the hull never turns the drift. Retrobraking opposes velocity and cannot
// reverse the ship. Fuel is counted in 1/600 units and the last powered
// tick is prorated: a tick that runs out of fuel thrusts only part-way.

const STEP = 1 / 60;
const TURN_RATE = (150 * Math.PI) / 180;
const THRUST_ACCEL = 96;
const BRAKE_ACCEL = 120;
const MAX_SPEED = 192;
const FUEL_UNITS = 600;
const BURN_THRUST = 4;
const BURN_BRAKE = 2.5;

// One fixed step of flight. cmd: { turn: -1|0|1, thrust, brake }.
// Returns what burned, in 1/600 fuel units, so the caller can log it.
function stepShip(ship, fuel, burnRate, cmd) {
  let burned = 0;
  if (cmd.turn !== 0) ship.angle += cmd.turn * TURN_RATE * STEP;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (cmd.brake && speed > 0) {
    const want = Math.round((BURN_BRAKE * FUEL_UNITS) / 60);
    burned = Math.min(want, fuel.now);
    const scale = want === 0 ? 0 : burned / want;
    const drop = Math.min(speed, BRAKE_ACCEL * STEP * scale);
    ship.vx -= (ship.vx / speed) * drop;
    ship.vy -= (ship.vy / speed) * drop;
  } else if (cmd.thrust && fuel.now > 0) {
    const want = Math.round((burnRate * FUEL_UNITS) / 60);
    burned = Math.min(want, fuel.now);
    const scale = want === 0 ? 0 : burned / want;
    const ax = Math.cos(ship.angle) * THRUST_ACCEL * STEP * scale;
    const ay = Math.sin(ship.angle) * THRUST_ACCEL * STEP * scale;
    ship.vx += ax;
    ship.vy += ay;
    const capped = Math.hypot(ship.vx, ship.vy);
    if (capped > MAX_SPEED) {
      ship.vx = (ship.vx / capped) * MAX_SPEED;
      ship.vy = (ship.vy / capped) * MAX_SPEED;
    }
  }
  ship.x += ship.vx * STEP;
  ship.y += ship.vy * STEP;
  // The system boundary is a rim, not a wall: project the ship back onto
  // it and remove only the outward part of the velocity.
  const r = Math.hypot(ship.x, ship.y);
  if (r > SYSTEM_RADIUS) {
    const nx = ship.x / r;
    const ny = ship.y / r;
    ship.x = nx * SYSTEM_RADIUS;
    ship.y = ny * SYSTEM_RADIUS;
    const outward = ship.vx * nx + ship.vy * ny;
    if (outward > 0) {
      ship.vx -= outward * nx;
      ship.vy -= outward * ny;
    }
  }
  return burned;
}

function shipSpeed(ship) {
  return Math.hypot(ship.vx, ship.vy);
}

function distanceTo(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

// Where the ship would stop if it braked now: the mark a pilot judges a
// fast approach by. Returns null when the ship is already still.
function stoppingPoint(ship) {
  const speed = shipSpeed(ship);
  if (speed < 1) return null;
  const stopTime = speed / BRAKE_ACCEL;
  const stopDist = speed * stopTime - 0.5 * BRAKE_ACCEL * stopTime * stopTime;
  return { x: ship.x + (ship.vx / speed) * stopDist, y: ship.y + (ship.vy / speed) * stopDist };
}
