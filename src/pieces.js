export const PIECE_NAMES = {
  p: '폰', n: '나이트', b: '비숍', r: '룩', q: '퀸', k: '킹', c: '크로노스', a: '크로노스(각성)'
};

const W = {
  base: '#f4efe6', light: '#fffaf1', mid: '#ddd2bc', stroke: '#3a2f22', accent: '#8a7a62'
};
const B = {
  base: '#5a534b', light: '#7a7268', mid: '#3f3a35', stroke: '#1d1a17', accent: '#b8aa94'
};

function pieceShell(c, inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="piece">
  <defs>
    <linearGradient id="gW" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0%" stop-color="${W.light}"/>
      <stop offset="100%" stop-color="${W.mid}"/>
    </linearGradient>
    <linearGradient id="gB" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0%" stop-color="${B.light}"/>
      <stop offset="100%" stop-color="${B.mid}"/>
    </linearGradient>
    <radialGradient id="glowGold" cx="50%" cy="35%" r="60%">
      <stop offset="0%" stop-color="#ffe7a8" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#ffb23a" stop-opacity="0"/>
    </radialGradient>
    <filter id="softShadow" x="-10%" y="-10%" width="130%" height="140%">
      <feDropShadow dx="0" dy="1.8" stdDeviation="1.8" flood-color="#000" flood-opacity="0.35"/>
    </filter>
  </defs>
  <g filter="url(#softShadow)">${inner(c === 'w' ? W : B, c === 'w' ? 'url(#gW)' : 'url(#gB)')}</g>
</svg>`;
}

function basePlate(p, fill) {
  return `
    <path d="M22 78h56l-4 10H26z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M28 70h44l-3 8H31z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M32 70c0-4 2-7 6-9h24c4 2 6 5 6 9" fill="${fill}" stroke="${p.stroke}" stroke-width="2.2" stroke-linejoin="round"/>`;
}

function king(p, fill) {
  return pieceShell(p === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <path d="M38 61l-4-18 16-7 16 7-4 18z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M44 40l-2-10h16l-2 10" fill="${fill}" stroke="${p.stroke}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M50 14v16M43 21h14" stroke="${p.stroke}" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M46 48h8" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="50" cy="34" r="2.5" fill="${p.accent}" />
  `);
}

function queen(pal, fill) {
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <path d="M36 61l-7-24 11 8 10-16 10 16 11-8-7 24z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="29" cy="36" r="3" fill="${fill}" stroke="${p.stroke}" stroke-width="1.8"/>
    <circle cx="40" cy="28" r="3" fill="${fill}" stroke="${p.stroke}" stroke-width="1.8"/>
    <circle cx="50" cy="24" r="3.2" fill="${fill}" stroke="${p.stroke}" stroke-width="1.8"/>
    <circle cx="60" cy="28" r="3" fill="${fill}" stroke="${p.stroke}" stroke-width="1.8"/>
    <circle cx="71" cy="36" r="3" fill="${fill}" stroke="${p.stroke}" stroke-width="1.8"/>
    <path d="M42 52h16" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
  `);
}

function rook(pal, fill) {
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <path d="M34 61V36h32v25z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 36V24h8v5h6v-5h8v5h6v-5h8v12z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M40 45h20M40 53h20" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
  `);
}

function bishop(pal, fill) {
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <path d="M50 20c8 4 14 11 14 19 0 7-4 13-10 16l-4 6-4-6c-6-3-10-9-10-16 0-8 6-15 14-19z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M50 16v-4" stroke="${p.stroke}" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="50" cy="11" r="2.6" fill="${fill}" stroke="${p.stroke}" stroke-width="1.8"/>
    <path d="M45 35l10 10M57 32l-14 14" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
    <path d="M44 57h12" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
  `);
}

function knight(pal, fill) {
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <path d="M66 61c0-10 2-20-4-28-4-6-10-9-18-10l-10 7 4 5-8 8 8 4-4 8 10 2 4 4z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M44 30l6-3 3 4" fill="none" stroke="${p.stroke}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="54" cy="35" r="2.2" fill="${p.stroke}"/>
    <path d="M36 48c4-2 9-2 13 0" fill="none" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
    <path d="M63 40l7 2-2 5" fill="none" stroke="${p.stroke}" stroke-width="2" stroke-linecap="round"/>
  `);
}

function pawn(pal, fill) {
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <circle cx="50" cy="30" r="9" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4"/>
    <path d="M42 40h16l-3 8 7 13H38l7-13z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M45 50h10" stroke="${p.accent}" stroke-width="2" stroke-linecap="round"/>
  `);
}

function chronoBase(pal, fill) {
  // Knight-like body + hourglass emblem
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    ${basePlate(p, fill)}
    <path d="M66 61c0-10 2-20-4-28-4-6-10-9-18-10l-10 7 4 5-8 8 8 4-4 8 10 2 4 4z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M44 30l6-3 3 4" fill="none" stroke="${p.stroke}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="54" cy="35" r="2.2" fill="${p.stroke}"/>
    <path d="M63 40l7 2-2 5" fill="none" stroke="${p.stroke}" stroke-width="2" stroke-linecap="round"/>
    <!-- hourglass badge -->
    <g transform="translate(0,2)">
      <path d="M41 46h18l-6 7 6 7H41l6-7z" fill="${pal === 'w' ? '#efe3c8' : '#8a8072'}" stroke="${p.stroke}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M45 49h10M46 57h8" stroke="${p.accent}" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M50 53l2.5 3h-5z" fill="${p.stroke}" opacity="0.7"/>
    </g>
  `);
}

function chronoAwakened(pal, fill) {
  // Rook-like body + glowing hourglass + aura
  return pieceShell(pal === W ? 'w' : 'b', (p, fill) => `
    <ellipse cx="50" cy="52" rx="28" ry="24" fill="url(#glowGold)" opacity="0.9"/>
    <circle cx="50" cy="48" r="30" fill="none" stroke="#f3c86a" stroke-width="2.2" opacity="0.9"/>
    <circle cx="50" cy="48" r="34" fill="none" stroke="#ffe6a8" stroke-width="1" opacity="0.55"/>
    ${basePlate(p, fill)}
    <path d="M34 61V36h32v25z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M32 36V24h8v5h6v-5h8v5h6v-5h8v12z" fill="${fill}" stroke="${p.stroke}" stroke-width="2.4" stroke-linejoin="round"/>
    <!-- glowing hourglass centerpiece -->
    <g>
      <path d="M42 42h16l-6 8 6 8H42l6-8z" fill="#fff1c9" stroke="#7a4a12" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M45 45h10M45 55h10" stroke="#c07a1a" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M50 50l3 4h-6z" fill="#f0a83a"/>
      <path d="M50 46l-2.5 2.5h5z" fill="#f0a83a" opacity="0.8"/>
      <circle cx="50" cy="50" r="1.2" fill="#d06a10"/>
    </g>
    <!-- energy sparks -->
    <path d="M28 30l2 4 4 1-4 1-2 4-1-4-4-1 4-1z" fill="#ffd98a"/>
    <path d="M72 28l1.6 3.2 3.2.8-3.2.8-1.6 3.2-.8-3.2-3.2-.8 3.2-.8z" fill="#ffd98a"/>
  `);
}

export function getPieceSVG(piece, color) {
  // piece: 'k','q','r','b','n','p','c','a' (lowercase)
  const pal = color === 'w' ? W : B;
  const fill = color === 'w' ? 'url(#gW)' : 'url(#gB)';
  switch (piece.toLowerCase()) {
    case 'k': return king(pal, fill);
    case 'q': return queen(pal, fill);
    case 'r': return rook(pal, fill);
    case 'b': return bishop(pal, fill);
    case 'n': return knight(pal, fill);
    case 'p': return pawn(pal, fill);
    case 'c': return chronoBase(pal, fill);
    case 'a': return chronoAwakened(pal, fill);
    default: return pawn(pal, fill);
  }
}

export function pieceGlyph(piece) {
  // fallback text
  const map = { k:'K', q:'Q', r:'R', b:'B', n:'N', p:'P', c:'C', a:'A' };
  return map[piece.toLowerCase()] || '?';
}
