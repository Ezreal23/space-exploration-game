// SiteCatalog: every place worth reaching in the Starfall Drift system.
// One entry per site: where it sits on the nominal chart, what a survey
// finds there, what that finding is worth, and how it looks and sounds.
// The finding text is what the discovery log records, word for word.

const SITE_DEFS = [
  {
    id: 'rime',
    name: 'Rime Spool',
    kind: 'moon',
    angleDeg: -24,
    dist: 800,
    radius: 34,
    color: '#bfe3f2',
    dark: '#5d89a3',
    points: 1,
    pitch: 523,
    silhouette: 'cracked-disc',
    finding: 'Fractured ice moon. Propellant ice restores fuel.',
    effect: 'fuel',
    effectValue: 18,
  },
  {
    id: 'bell',
    name: 'Riven Bell',
    kind: 'planet',
    angleDeg: 38,
    dist: 1050,
    radius: 52,
    color: '#c9b8a6',
    dark: '#6e5f52',
    points: 1,
    pitch: 392,
    silhouette: 'split-halves',
    finding: 'Two basalt halves return the same note. Their bearing resolves Far Needle.',
    effect: 'reveal',
    effectValue: 'needle',
  },
  {
    id: 'pleat',
    name: 'Saffron Pleat',
    kind: 'ringed',
    angleDeg: 6,
    dist: 1650,
    radius: 46,
    color: '#e8b34a',
    dark: '#8a6420',
    points: 2,
    pitch: 440,
    silhouette: 'folded-rings',
    finding: 'A folded ring around an ochre planet. Its sail harmonic lowers the burn rate.',
    effect: 'burn',
    effectValue: 3,
  },
  {
    id: 'afterdial',
    name: 'Afterdial',
    kind: 'station',
    angleDeg: -70,
    dist: 1900,
    radius: 40,
    color: '#7fd4c0',
    dark: '#3d7a6c',
    points: 2,
    pitch: 330,
    silhouette: 'broken-dial',
    finding: 'A broken timing array returns a delayed carrier. The clock gains time.',
    effect: 'time',
    effectValue: 18,
  },
  {
    id: 'needle',
    name: 'Far Needle',
    kind: 'archive',
    angleDeg: 40,
    dist: 2850,
    radius: 26,
    color: '#c9a7f5',
    dark: '#6a4d99',
    points: 4,
    pitch: 262,
    silhouette: 'thin-needle',
    finding: 'A narrow archive on the dark rim holds the last recording of the star.',
    effect: 'none',
    effectValue: 0,
    hidden: true,
  },
];

// The quay the cutter launches from and must dock at. It is not a site:
// it grants no points and is never scanned.
const QUAY = { id: 'quay', name: 'Latch Quay', x: 0, y: 0, radius: 30 };

// Points needed to file a chart, and the rank each point total earns.
const WIN_DISCOVERIES = 3;
const RANK_FILED = 6;
const RANK_DEEP = 10;

function rankForPoints(points) {
  if (points >= RANK_DEEP) return 'Full Atlas';
  if (points >= RANK_FILED) return 'Deep Chart';
  return 'Filed';
}
