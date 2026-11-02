// Mini-terrain 2D en SVG : une scène (photo 360) et, en option, son jumeau en fantôme.
// Coordonnées du contrat v1 : mètres, x de 0 à 105 vers le but adverse, y de 0 à 68.

const L = 105;
const W = 68;

const C = {
  grass: '#226b42',
  stripe: '#277348',
  line: 'rgba(255,255,255,0.82)',
  mate: '#0d2a5c',
  opp: '#f1c232',
  oppStroke: '#5a4a10',
  keeper: '#ece6d6',
  ghost: '#9ec1ff',
  choice: '#ffffff',
  view: 'rgba(255,255,255,0.075)',
};

const f = (v) => Math.round(v * 100) / 100;

function pitchLines() {
  const pa = 40.32;   // largeur de la surface de réparation
  const ga = 18.32;   // largeur de la surface de but
  const lines = [
    `<rect x="0" y="0" width="${L}" height="${W}"/>`,
    `<line x1="${L / 2}" y1="0" x2="${L / 2}" y2="${W}"/>`,
    `<circle cx="${L / 2}" cy="${W / 2}" r="9.15"/>`,
    `<rect x="0" y="${f((W - pa) / 2)}" width="16.5" height="${pa}"/>`,
    `<rect x="${L - 16.5}" y="${f((W - pa) / 2)}" width="16.5" height="${pa}"/>`,
    `<rect x="0" y="${f((W - ga) / 2)}" width="5.5" height="${ga}"/>`,
    `<rect x="${L - 5.5}" y="${f((W - ga) / 2)}" width="5.5" height="${ga}"/>`,
  ];
  // Arcs de surface : la partie du cercle de 9,15 m autour du point de penalty hors de la surface.
  const arc = (spot, dir) => {
    const dx = 16.5 - 11;
    const dy = Math.sqrt(9.15 * 9.15 - dx * dx);
    const x = spot + dir * dx;
    return `<path d="M ${f(x)} ${f(W / 2 - dy)} A 9.15 9.15 0 0 ${dir > 0 ? 1 : 0} ${f(x)} ${f(W / 2 + dy)}"/>`;
  };
  lines.push(arc(11, 1), arc(L - 11, -1));
  return `<g fill="none" stroke="${C.line}" stroke-width="0.22">${lines.join('')}</g>`;
}

function stripes(x0, x1) {
  const out = [];
  const step = L / 18;
  for (let i = 0; i < 18; i += 2) {
    const x = i * step;
    if (x + step < x0 || x > x1) continue;
    out.push(`<rect x="${f(x)}" y="-10" width="${f(step)}" height="${W + 20}" fill="${C.stripe}"/>`);
  }
  return out.join('');
}

function arrow(from, to, { color, dashed = false, width = 0.32, marker = null }) {
  const dash = dashed ? ' stroke-dasharray="0.9 0.7"' : '';
  const end = marker ? ` marker-end="url(#${marker})"` : '';
  return `<line x1="${f(from[0])}" y1="${f(from[1])}" x2="${f(to[0])}" y2="${f(to[1])}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${dash}${end}/>`;
}

function choice(out, color, dashed, marker) {
  if (!out) return '';
  let s = '';
  if (out.carry) s += arrow(out.carry.from, out.carry.to, { color, dashed: true, width: 0.2 });
  s += arrow(out.from, out.to, { color, dashed, marker, width: 0.34 });
  return s;
}

/**
 * Rend une scène en SVG, cadrée autour du receveur.
 * @param {object} scene  scène du contrat v1
 * @param {object} [opts]
 * @param {object} [opts.twin]   jumeau à superposer en fantôme (coordonnées *_aligned)
 * @param {number} [opts.span]   largeur du cadre en mètres
 * @param {number} [opts.ratio]  hauteur / largeur du cadre
 * @param {string} [opts.id]     préfixe unique pour les identifiants SVG
 */
export function sceneSvg(scene, { twin = null, span: minSpan = 50, ratio = 0.6, id = 'p' } = {}) {
  const r = scene.receiver;
  // Cadre : centré sur le receveur et les deux choix (le sien et celui du jumeau), avec une marge.
  const keys = [[r.x, r.y], scene.ball_out?.to, twin?.ball_out_aligned?.to].filter(Boolean);
  const xs = keys.map((p) => p[0]);
  const ys = keys.map((p) => p[1]);
  const span = Math.min(L + 8, Math.max(minSpan, Math.max(...xs) - Math.min(...xs) + 16,
    (Math.max(...ys) - Math.min(...ys) + 12) / ratio));
  const h = span * ratio;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const x0 = Math.min(Math.max(cx - span / 2, -4), L + 4 - span);
  const y0 = Math.min(Math.max(cy - h / 2, -4), W + 4 - h);
  const mk = `${id}-arrow`;
  const mkGhost = `${id}-arrow-ghost`;

  const view = scene.visible_area?.length
    ? `<polygon points="${scene.visible_area.map((p) => p.map(f).join(',')).join(' ')}" fill="${C.view}" stroke="rgba(255,255,255,0.35)" stroke-width="0.15" stroke-dasharray="0.8 0.6"/>`
    : '';

  const ghost = twin
    ? twin.players_aligned
        .filter((p) => !p.actor)
        .map((p) => `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="0.95" fill="none" stroke="${C.ghost}" stroke-width="0.2" stroke-dasharray="0.45 0.35" opacity="${p.teammate ? 0.95 : 0.75}"/>`)
        .join('') + choice(twin.ball_out_aligned, C.ghost, true, mkGhost)
    : '';

  const players = scene.players
    .filter((p) => !p.actor)
    .map((p) => {
      const fill = p.keeper ? C.keeper : p.teammate ? C.mate : C.opp;
      const stroke = p.teammate ? '#ffffff' : C.oppStroke;
      return `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="0.95" fill="${fill}" stroke="${stroke}" stroke-width="0.2"/>`;
    })
    .join('');

  const ballIn = scene.ball_in?.known !== false && scene.ball_in
    ? arrow(scene.ball_in.from, scene.ball_in.to, { color: 'rgba(255,255,255,0.55)', dashed: true, width: 0.16 })
    : '';

  const receiver = `<circle cx="${f(r.x)}" cy="${f(r.y)}" r="2.1" fill="none" stroke="#ffffff" stroke-width="0.18" opacity="0.7"/>`
    + `<circle cx="${f(r.x)}" cy="${f(r.y)}" r="1.15" fill="#ffffff" stroke="${C.mate}" stroke-width="0.35"/>`;

  const label = `<text x="${f(r.x)}" y="${f(r.y - 2.9)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="1.55" font-weight="600" fill="#ffffff">${r.short}</text>`;

  const twinLabel = twin && twin.ball_out_aligned
    ? `<text x="${f(twin.ball_out_aligned.to[0])}" y="${f(twin.ball_out_aligned.to[1] + 3)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="1.4" font-weight="600" fill="${C.ghost}">${twin.player}</text>`
    : '';

  return `<svg viewBox="${f(x0)} ${f(y0)} ${f(span)} ${f(h)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Positions des joueurs visibles au moment de la réception">
  <defs>
    <marker id="${mk}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${C.choice}"/></marker>
    <marker id="${mkGhost}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${C.ghost}"/></marker>
    <clipPath id="${id}-clip"><rect x="${f(x0)}" y="${f(y0)}" width="${f(span)}" height="${f(h)}"/></clipPath>
  </defs>
  <g clip-path="url(#${id}-clip)">
    <rect x="${f(x0 - 1)}" y="${f(y0 - 1)}" width="${f(span + 2)}" height="${f(h + 2)}" fill="${C.grass}"/>
    ${stripes(x0, x0 + span)}
    ${pitchLines()}
    ${view}
    ${ghost}
    ${ballIn}
    ${players}
    ${choice(scene.ball_out, C.choice, false, mk)}
    ${receiver}
    ${label}
    ${twinLabel}
  </g>
</svg>`;
}

/** Décrit une action réelle en mots simples, à la 2e ou à la 3e personne. */
export function describeChoice(out, person = 2) {
  if (!out) return person === 2 ? 'tu gardes le ballon' : 'garde le ballon';
  const v = person === 2
    ? { carry: 'tu conduis', pass: 'tu joues', then: 'puis tu joues', lose: 'tu perds le ballon' }
    : { carry: 'conduit', pass: 'joue', then: 'puis joue', lose: 'perd le ballon' };
  const parts = [];
  if (out.carry) {
    const gain = out.carry.to[0] - out.carry.from[0];
    if (gain >= 2) parts.push(`${v.carry} ${Math.round(gain)} m vers l'avant`);
  }
  if (out.type === 'Pass') {
    const dx = out.to[0] - out.from[0];
    let where = "à côté";
    if (dx >= 10) where = `vers l'avant (+${Math.round(dx)} m)`;
    else if (dx >= 5) where = `un peu vers l'avant (+${Math.round(dx)} m)`;
    else if (dx <= -5) where = `en retrait (${Math.round(dx)} m)`;
    parts.push(`${parts.length ? v.then : v.pass} ${where}`);
  } else if (out.outcome && !['complete', 'kept'].includes(out.outcome)) {
    parts.push(v.lose);
  }
  return parts.join(' ') || (person === 2 ? 'tu gardes le ballon' : 'garde le ballon');
}
