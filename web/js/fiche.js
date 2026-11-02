// Fiche J+1 : tout ce qui est affiché vient de data/numbers.json et data/candidates.json.
import { describeChoice, sceneSvg } from './pitch2d.js';

// Paire mise en avant tant que la séance n'est pas figée.
const FEATURED = { scene: 'wze-1-2538-2a4e', rank: 1 };
const PROS = ['Vitinha', 'Pedri', 'Marco Verratti'];
const SHORT = { 'Marco Verratti': 'Verratti', 'Sergio Busquets': 'Busquets' };

const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const pct = (v) => `${nf1.format(v)} %`;
const clock = (m, s) => `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
const dateFr = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ROLES = {
  'Center Defensive Midfield': 'sentinelle',
  'Right Center Midfield': 'relayeur droit',
  'Left Center Midfield': 'relayeur gauche',
  'Center Midfield': 'milieu axial',
};

async function load(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} : ${res.status}`);
  return res.json();
}

function card(big, what, sub) {
  return `<div class="card"><div class="big">${big}</div><div class="what">${what}</div><div class="sub">${sub}</div></div>`;
}

/** Échelle horizontale 0-MAX % : le match, le suivant, la moyenne du joueur et des repères pros. */
function kpiChart({ match, next, mean }, pros, MAX = 60) {
  const X0 = 24, X1 = 576, AXIS = 50;
  const x = (v) => X0 + (Math.min(v, MAX) / MAX) * (X1 - X0);
  const t = (cls, xx, y, anchor, text) => `<text class="${cls}" x="${xx}" y="${y}" text-anchor="${anchor}">${text}</text>`;
  const parts = [
    `<line x1="${X0}" y1="${AXIS}" x2="${X1}" y2="${AXIS}" class="axis"/>`,
    t('scale', X0, AXIS + 24, 'start', '0 %'),
    t('scale', X1, AXIS + 24, 'end', `${MAX} %`),
  ];
  // Étiquettes des repères alternées (fin / début) pour ne pas se chevaucher quand les valeurs sont proches.
  const sorted = [...pros].sort((a, b) => a.value - b.value);
  sorted.forEach((p, i) => {
    const anchor = sorted.length > 1 && i === 0 ? 'end' : i === sorted.length - 1 ? 'start' : 'middle';
    const dx = anchor === 'end' ? 4 : anchor === 'start' ? -4 : 0;
    parts.push(`<line x1="${x(p.value)}" y1="${AXIS - 7}" x2="${x(p.value)}" y2="${AXIS + 7}" class="pro"/>`);
    parts.push(t('pro-label', x(p.value) + dx, AXIS + 44, anchor, `${SHORT[p.name] ?? p.name} ${nf1.format(p.value)}`));
  });
  parts.push(`<circle cx="${x(mean.value)}" cy="${AXIS}" r="6.5" class="mean"/>`);
  parts.push(t('mean-label', x(mean.value), AXIS + 24, 'middle', `ta moyenne ${pct(mean.value)}`));
  parts.push(`<circle cx="${x(match.value)}" cy="${AXIS}" r="8.5" class="match"/>`);
  parts.push(t('match-label', x(match.value) - 8, AXIS - 16, 'end', `${match.label} ${pct(match.value)}`));
  parts.push(`<rect x="${x(next.value) - 5.5}" y="${AXIS - 5.5}" width="11" height="11" transform="rotate(45 ${x(next.value)} ${AXIS})" class="next"/>`);
  parts.push(t('next-label', x(next.value) + 8, AXIS - 16, 'start', `${next.label} ${pct(next.value)}`));
  return `<svg viewBox="0 0 600 104" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Indicateur d'objectif sur le match, le match suivant, la moyenne et des repères">${parts.join('')}</svg>`;
}

function verdict(match, next, mean) {
  if (next >= mean) return 'objectif atteint';
  if (next - match >= 2) return 'en progrès, pas encore à ta moyenne';
  if (Math.abs(next - match) < 2) return 'stable : l’objectif reste d’actualité';
  return 'en recul : on le garde';
}

async function main() {
  const [numbers, scenes] = await Promise.all([load('data/numbers.json'), load('data/candidates.json')]);
  const { player, match: m, next_match: n, kpi } = numbers;
  const corpus = numbers.kpi_benchmarks.focus_corpus;
  const short = (label) => label.replace(/ \d+-\d+ /, '–');

  document.getElementById('name').textContent = player.short;
  const [, home, sh, sa, away] = m.match.label.match(/^(.+?) (\d+)-(\d+) (.+)$/) ?? [];
  if (home) {
    document.getElementById('score').innerHTML = `<span class="comp">${m.match.competition ?? ''}</span>
      <div class="row"><b class="display">${home}</b><b class="display">${sh}</b></div>
      <div class="row"><b class="display">${away}</b><b class="display">${sa}</b></div>`;
  }
  document.title = `Fiche J+1 · ${player.short} · ${m.match.label}`;
  const role = ROLES[m.roles[0]] ?? m.roles[0];
  document.getElementById('meta').textContent =
    `${m.match.label} · ${dateFr(m.match.date)} · ${role} · ${nf0.format(m.minutes)} min · ${player.age_at_match.years} ans`;

  // Ce que tu as bien fait : trois forces mesurées sur le match.
  const p = m.passes;
  const r = m.receptions;
  document.getElementById('strengths').innerHTML = [
    card(`${p.line_breaking_completed}`, 'passes qui éliminent au moins 2 adversaires',
      `${nf1.format(p.line_breaking_per90)} par 90 min · ta moyenne ${nf1.format(corpus.line_breaking_per90)}`),
    card(`${r.pressed_kept}<small>/${r.pressed}</small>`, 'ballons gardés quand tu es pressé à la réception',
      `${nf0.format(r.pressed_kept_pct)} % de ballons conservés sous pression`),
    card(`${p.completed}<small>/${p.attempted}</small>`, 'passes réussies',
      `${nf0.format(p.completion_pct)} % de réussite`),
  ].join('');

  // Objectif : l'indicateur (même modèle que la maquette 3D), la moyenne du joueur et des repères pros.
  const fo = numbers.forward_options;
  document.getElementById('kpi-label').textContent = kpi.label;
  document.getElementById('kpi-def').textContent =
    `${kpi.definition} Repères : même modèle, mêmes données, sur toutes leurs réceptions au milieu.`;
  const pros = PROS.map((name) => fo.players.find((b) => b.name === name))
    .filter(Boolean).map((b) => ({ name: b.name, value: b.share }));
  document.getElementById('kpi-chart').innerHTML = kpiChart({
    match: { label: short(m.match.label), value: kpi.match },
    next: { label: short(n.match.label), value: kpi.next_match },
    mean: { value: fo.focus_corpus.share },
  }, pros);
  const used = (r) => `${r.played_forward} fois sur ${r.with_open_forward_lane}`;
  document.getElementById('follow').innerHTML = `
    <div><span class="tag">Cible</span><br>Repasser au-dessus de ta moyenne : <b>${pct(fo.focus_corpus.share)}</b>
      (${used(fo.focus_corpus)}, sur tous tes matchs couverts). À Nantes : ${used(fo.match)}.</div>
    <div><span class="tag">Suivi · ${n.match.label}, ${dateFr(n.match.date)}</span><br><b>${pct(kpi.next_match)}</b>
      (${used(fo.next_match)}) : ${verdict(kpi.match, kpi.next_match, fo.focus_corpus.share)}.</div>`;

  // Même situation, un pro : la scène réelle et son jumeau recalé, en fantôme.
  const scene = scenes.scenes.find((s) => s.id === FEATURED.scene);
  const twin = scene.twins.find((t) => t.rank === FEATURED.rank) ?? scene.twins[0];
  document.getElementById('twin-fig').innerHTML = sceneSvg(scene, { twin, span: 52, ratio: 0.62, id: 'fiche' });
  document.getElementById('twin-text').innerHTML = `
    <div class="when">${clock(scene.minute, scene.second)}</div>
    <p>${capital(describeChoice(scene.ball_out, 2))}.</p>
    <p><b>${twin.player}</b> (${twin.match.label}, ${twin.match.competition}, ${clock(twin.minute, twin.second)}),
      dans une situation très proche, ${describeChoice(twin.ball_out_aligned, 3)}.</p>
    <span class="badge${twin.validated ? ' ok' : ''}">${twin.validated ? 'jumeau validé à l’œil' : 'jumeau proposé par le moteur, validation en cours'}</span>
    <div class="legend">
      <span><i style="background:#1d2b4f"></i>partenaires</span>
      <span><i style="background:#f1c232"></i>adversaires</span>
      <span><i style="border:1.5px dashed #a9bde3;background:transparent"></i>${twin.player}, même situation recalée sur toi</span>
      <span>flèche blanche : ton choix · pointillés bleus : le sien</span>
    </div>`;

  document.getElementById('foot').textContent =
    `${numbers.attribution}. Positions : photo 360 au moment de chaque action (joueurs filmés uniquement, ` +
    `partenaires anonymes). Bibliothèque de comparaison : ${nf0.format(numbers.library.situations)} réceptions de ` +
    `${numbers.library.players.length} milieux. Tous les chiffres sont générés par le moteur Studio J+1.`;
}

document.getElementById('print')?.addEventListener('click', () => window.print());
main().catch((err) => {
  document.getElementById('sheet').insertAdjacentHTML('afterbegin', `<p class="error">Chargement impossible : ${err.message}</p>`);
});
