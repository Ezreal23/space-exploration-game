// SeededSystem: the star system is built from one seed, and nothing else.
// The same seed always builds the same chart. Three separate integer-hash
// streams (layout, surface art, stars) keep an art edit from moving a
// planet, and a layout edit from repainting the sky.

const SYSTEM_RADIUS = 3200;
const DEFAULT_SEED = 417;

// Small seeded generator (mulberry32): the same seed gives the same numbers.
function createSeededRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One integer hash stream: stream 0 lays the system out, 1 paints surfaces,
// 2 hangs the stars. A stream is a function of (seed, stream, index).
function hashStream(seed, stream, index) {
  let h = (seed | 0) ^ Math.imul(stream + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

// Build the system for a seed: sites placed from the catalog with a common
// rotation and mirror, up to 3% radius and 4 degrees of angle variation per
// site, and a seeded swap of the two middle placement slots (Pleat and
// Afterdial trade their nominal angle and distance). That swap changes which
// detour buys time and which saves fuel: on swapped seeds the time site sits
// on the near, low road and the burn site on the far, high road, and
// vice versa.
function createSystem(seed) {
  const rotation = hashStream(seed, 0, 0) * Math.PI * 2;
  const mirror = hashStream(seed, 0, 1) < 0.5 ? 1 : -1;
  const swapMiddles = hashStream(seed, 0, 2) < 0.5;
  const slots = SITE_DEFS.map((def) => ({ angleDeg: def.angleDeg, dist: def.dist }));
  if (swapMiddles) {
    const held = slots[2];
    slots[2] = slots[3];
    slots[3] = held;
  }

  const sites = SITE_DEFS.map((def, index) => {
    const angleVar = (hashStream(seed, 0, 10 + index) - 0.5) * 2 * degToRad(4);
    const distVar = 1 + (hashStream(seed, 0, 20 + index) - 0.5) * 2 * 0.03;
    const angle = mirror * degToRad(slots[index].angleDeg) + angleVar + rotation;
    const dist = slots[index].dist * distVar;
    return {
      id: def.id,
      name: def.name,
      kind: def.kind,
      x: Math.cos(angle) * dist,
      y: Math.sin(angle) * dist,
      radius: def.radius,
      color: def.color,
      dark: def.dark,
      points: def.points,
      pitch: def.pitch,
      silhouette: def.silhouette,
      finding: def.finding,
      effect: def.effect,
      effectValue: def.effectValue,
      hidden: !!def.hidden,
      revealed: !def.hidden,
      filed: false,
      artSeed: Math.floor(hashStream(seed, 1, index) * 1000000),
    };
  });

  // Background stars: fixed world positions, drawn with the camera.
  const stars = [];
  for (let i = 0; i < 240; i += 1) {
    const a = hashStream(seed, 2, i * 3) * Math.PI * 2;
    const r = Math.sqrt(hashStream(seed, 2, i * 3 + 1)) * (SYSTEM_RADIUS + 400);
    stars.push({
      x: Math.cos(a) * r,
      y: Math.sin(a) * r,
      size: 0.6 + hashStream(seed, 2, i * 3 + 2) * 1.5,
      bright: hashStream(seed, 2, i * 3 + 2) > 0.94,
    });
  }
  return { seed, sites, stars, rotation, mirror, swapMiddles };
}

function siteById(system, id) {
  for (let i = 0; i < system.sites.length; i += 1) {
    if (system.sites[i].id === id) return system.sites[i];
  }
  return null;
}
