/**
 * Cultural motifs. Each one pairs a colour/typography token set (see index.css)
 * with a repeating SVG pattern and a small glyph used on profile badges.
 *
 * The drawings are original geometric studies *inspired by* widely shared
 * pattern traditions — they are not reproductions of sacred or restricted designs.
 */

// A diamond with stair-stepped edges: rows of width (n - |k| + ½) units, traced clockwise.
function steppedDiamond(cx, cy, n, unit) {
  const right = [];
  const left = [];
  for (let k = -n; k <= n; k += 1) {
    const w = (n - Math.abs(k) + 0.5) * unit;
    const top = cy + (k - 0.5) * unit;
    const bottom = cy + (k + 0.5) * unit;
    right.push(`${cx + w},${top}`, `${cx + w},${bottom}`);
    left.unshift(`${cx - w},${bottom}`, `${cx - w},${top}`);
  }
  return [...right, ...left].join(' ');
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' };

export const MOTIFS = {
  knot: {
    id: 'knot',
    name: 'Knotwork',
    tradition: 'Insular & Celtic interlace',
    blurb: 'Unbroken interlaced lines — continuity, kinship and paths that always return.',
    tile: [48, 48],
    pattern: (
      <g {...stroke} strokeWidth="1.5">
        <circle cx="24" cy="24" r="17" />
        <circle cx="0" cy="0" r="17" />
        <circle cx="48" cy="0" r="17" />
        <circle cx="0" cy="48" r="17" />
        <circle cx="48" cy="48" r="17" />
        <circle cx="24" cy="24" r="5" />
      </g>
    ),
    glyph: (
      <g {...stroke} strokeWidth="1.8">
        <circle cx="9" cy="9.5" r="5.5" />
        <circle cx="15" cy="9.5" r="5.5" />
        <circle cx="12" cy="14.7" r="5.5" />
      </g>
    ),
  },
  zellij: {
    id: 'zellij',
    name: 'Zellij',
    tradition: 'Islamic geometric tilework',
    blurb: 'Eight-fold stars that tile without end — order, unity and infinite extension.',
    tile: [48, 48],
    pattern: (
      <g {...stroke} strokeWidth="1.4">
        <rect x="10" y="10" width="28" height="28" />
        <rect x="10" y="10" width="28" height="28" transform="rotate(45 24 24)" />
        <path d="M0 4.2 4.2 0M43.8 0 48 4.2M0 43.8 4.2 48M43.8 48 48 43.8" />
        <path d="M24 0v4.2M24 43.8V48M0 24h4.2M43.8 24H48" />
        <circle cx="24" cy="24" r="4" />
      </g>
    ),
    glyph: (
      <g {...stroke} strokeWidth="1.7">
        <rect x="5.5" y="5.5" width="13" height="13" />
        <rect x="5.5" y="5.5" width="13" height="13" transform="rotate(45 12 12)" />
      </g>
    ),
  },
  sumi: {
    id: 'sumi',
    name: 'Ink & Wave',
    tradition: 'East Asian brush and wave motifs',
    blurb: 'Layered waves and a single brushed circle — calm strength and the beauty of the unfinished.',
    tile: [40, 20],
    pattern: (
      <g {...stroke} strokeWidth="1.3">
        <path d="M0 20a20 20 0 0 1 40 0M7 20a13 13 0 0 1 26 0M14 20a6 6 0 0 1 12 0" />
        <path d="M-20 10a20 20 0 0 1 40 0M-13 10a13 13 0 0 1 26 0M-6 10a6 6 0 0 1 12 0" />
        <path d="M20 10a20 20 0 0 1 40 0M27 10a13 13 0 0 1 26 0M34 10a6 6 0 0 1 12 0" />
      </g>
    ),
    glyph: (
      <g {...stroke}>
        <path d="M17.6 6.2A8 8 0 1 0 20 12" strokeWidth="2.6" />
        <path d="M20 12c0-1.2-.2-2.3-.7-3.3" strokeWidth="1.2" />
      </g>
    ),
  },
  andes: {
    id: 'andes',
    name: 'Stepped Weave',
    tradition: 'Andean textile geometry',
    blurb: 'Stepped diamonds from the loom — mountains, terraces and the meeting of worlds.',
    tile: [48, 48],
    pattern: (
      <g {...stroke} strokeWidth="1.4" strokeLinecap="square" strokeLinejoin="miter">
        <polygon points={steppedDiamond(24, 24, 3, 5)} />
        <rect x="20" y="20" width="8" height="8" />
        <path d="M0 0h5v5H0zM43 0h5v5h-5zM0 43h5v5H0zM43 43h5v5h-5z" />
      </g>
    ),
    glyph: (
      <g {...stroke} strokeWidth="1.7" strokeLinecap="square" strokeLinejoin="miter">
        <polygon points={steppedDiamond(12, 12, 2, 3.6)} />
        <rect x="10" y="10" width="4" height="4" />
      </g>
    ),
  },
  kolam: {
    id: 'kolam',
    name: 'Kolam',
    tradition: 'South Asian threshold drawings',
    blurb: 'Looping lines drawn around dots at the doorstep each dawn — welcome and good fortune.',
    tile: [36, 36],
    pattern: (
      <g {...stroke} strokeWidth="1.3">
        <path d="M0 18Q18 2 36 18Q18 34 0 18Z" />
        <path d="M18 0Q34 18 18 36Q2 18 18 0Z" />
        <circle cx="18" cy="18" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="0" cy="0" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="36" cy="0" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="0" cy="36" r="1.6" fill="currentColor" stroke="none" />
        <circle cx="36" cy="36" r="1.6" fill="currentColor" stroke="none" />
      </g>
    ),
    glyph: (
      <g {...stroke} strokeWidth="1.6">
        <path d="M3 12Q12 4 21 12Q12 20 3 12Z" />
        <path d="M12 3Q20 12 12 21Q4 12 12 3Z" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      </g>
    ),
  },
};

export const MOTIF_LIST = Object.values(MOTIFS);
export const DEFAULT_MOTIF = 'knot';
export const getMotif = (id) => MOTIFS[id] || MOTIFS[DEFAULT_MOTIF];
