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

/** Un chiffre clé façon fiche de stats : grand chiffre, puis libellé et repère. */
function figure(big, what, sub) {
  return `<div><dt>${big}</dt><dd><b class="what">${what}</b><span class="sub">${sub}</span></dd></div>`;
}

/** Une ligne de l'indicateur : nom, jauge (échelle 0-MAX %), valeur. */
function kpiRow(label, value, cls, MAX = 60, focus = false) {
  return `<li class="${focus ? 'is-focus' : ''}"><span>${label}</span>
    <span class="meter ${cls}"><span style="--v:${Math.min(value, MAX) / MAX}"></span></span>
    <span class="n">${pct(value)}</span></li>`;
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
    const swatch = (team) => (/nantes/i.test(team) ? '--c1:#f1c232;--c2:#1e7b4a;--c3:#f1c232' : '');
    document.getElementById('score').innerHTML = `
      <div class="fixture-meta"><span class="tag">Match analysé</span><span>${dateFr(m.match.date)}</span><b>${m.match.competition ?? ''}</b></div>
      <div class="fixture-teams">
        <div class="fixture-team"><i class="swatch" style="${swatch(home)}"></i><span class="name">${home}</span><span class="score">${sh}</span></div>
        <div class="fixture-team"><i class="swatch" style="${swatch(away)}"></i><span class="name">${away}</span><span class="score">${sa}</span></div>
      </div>`;
  }
  document.title = `Fiche J+1 · ${player.short} · ${m.match.label}`;
  const role = ROLES[m.roles[0]] ?? m.roles[0];
  document.getElementById('meta').textContent =
    `${m.match.label} · ${dateFr(m.match.date)} · ${role} · ${nf0.format(m.minutes)} min · ${player.age_at_match.years} ans`;

  // Ce que tu as bien fait : trois forces mesurées sur le match.
  const p = m.passes;
  const r = m.receptions;
  document.getElementById('strengths-tag').textContent = `/ ${m.match.label}`;
  document.getElementById('strengths').innerHTML = [
    figure(`${p.line_breaking_completed}`, 'passes qui éliminent au moins 2 adversaires',
      `${nf1.format(p.line_breaking_per90)} par 90 min · ta moyenne ${nf1.format(corpus.line_breaking_per90)}`),
    figure(`${r.pressed_kept}<small>/${r.pressed}</small>`, 'ballons gardés quand tu es pressé à la réception',
      `${nf0.format(r.pressed_kept_pct)} % de ballons conservés sous pression`),
    figure(`${p.completed}<small>/${p.attempted}</small>`, 'passes réussies',
      `${nf0.format(p.completion_pct)} % de réussite`),
  ].join('');

  // Objectif : l'indicateur (même modèle que la maquette 3D), la moyenne du joueur et des repères pros.
  const fo = numbers.forward_options;
  document.getElementById('kpi-def').textContent =
    `${kpi.label}. ${kpi.definition} Repères : même modèle, mêmes données, sur toutes leurs réceptions au milieu.`;
  const pros = PROS.map((name) => fo.players.find((b) => b.name === name)).filter(Boolean);
  document.getElementById('kpi').innerHTML = [
    `<li class="head"><span>Ligne vers l'avant ouverte : jouée</span><span></span><span class="n">%</span></li>`,
    kpiRow(`Warren · ${short(m.match.label)}`, kpi.match, 'alert', 60, true),
    kpiRow(`Warren · ${short(n.match.label)}`, kpi.next_match, 'focus'),
    kpiRow('Warren · tous ses matchs', fo.focus_corpus.share, 'focus-2'),
    ...pros.map((b) => kpiRow(SHORT[b.name] ?? b.name, b.share, '')),
  ].join('');
  const used = (r) => `${r.played_forward} fois sur ${r.with_open_forward_lane}`;
  document.getElementById('follow').innerHTML = `
    <div><span class="overline">Cible</span>Repasser au-dessus de ta moyenne : <b>${pct(fo.focus_corpus.share)}</b>
      (${used(fo.focus_corpus)}, sur tous tes matchs couverts). À Nantes : ${used(fo.match)}.</div>
    <div><span class="overline">Suivi · ${n.match.label}, ${dateFr(n.match.date)}</span><b>${pct(kpi.next_match)}</b>
      (${used(fo.next_match)}) : ${verdict(kpi.match, kpi.next_match, fo.focus_corpus.share)}.</div>`;

  // Même situation, un pro : la scène réelle et son jumeau recalé, en fantôme.
  const scene = scenes.scenes.find((s) => s.id === FEATURED.scene);
  const twin = scene.twins.find((t) => t.rank === FEATURED.rank) ?? scene.twins[0];
  document.getElementById('twin-tag').textContent = `/ ${twin.player}`;
  document.getElementById('twin-fig').innerHTML = sceneSvg(scene, { twin, span: 52, ratio: 0.62, id: 'fiche' });
  document.getElementById('twin-text').innerHTML = `
    <div class="when">${clock(scene.minute, scene.second)}</div>
    <p>${capital(describeChoice(scene.ball_out, 2))}.</p>
    <p><b>${twin.player}</b> (${twin.match.label}, ${twin.match.competition}, ${clock(twin.minute, twin.second)}),
      dans une situation très proche, ${describeChoice(twin.ball_out_aligned, 3)}.</p>
    <span class="tag ${twin.validated ? 'blue' : 'light'}">${twin.validated ? 'Jumeau validé à l’œil' : 'Jumeau proposé par le moteur'}</span>
    <div class="legend">
      <span><i style="background:#0d2a5c"></i>partenaires</span>
      <span><i style="background:#f1c232"></i>adversaires</span>
      <span><i style="border:1.5px dashed #9ec1ff;background:transparent"></i>${twin.player}, même situation recalée sur toi</span>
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
