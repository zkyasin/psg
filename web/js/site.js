// Page d'accueil : tous les chiffres viennent de data/numbers.json, les scènes de data/candidates.json,
// la sélection de la séance de data/session.json. Le modèle de lignes est celui de la maquette.
import { evaluatePosition, prepare } from './lanes.js';
import { describeChoice, sceneSvg } from './pitch2d.js';

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const clock = (m, s) => `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
const dateFr = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const $ = (id) => document.getElementById(id);

// Scène de la maquette dans l'ouverture : « Oser vers l'avant », 25'38, fantôme de Pedri.
const STAGE_URL = 'maquette.html?event=2a4e1043&ghost=1&embed';
const BAR_PROS = ['Vitinha', 'Pedri', 'Sergio Busquets', 'Marco Verratti'];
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

/** Remplace {m.passes.completed} ou {fo.match.share} par la valeur lue dans le contexte. */
function fill(template, ctx) {
  return template.replace(/\{([\w.]+)\}/g, (_, path) => {
    const v = path.split('.').reduce((o, k) => (o == null ? o : o[k]), ctx);
    return typeof v === 'number' ? nf0.format(v) : String(v ?? '?');
  });
}

function nearestOpponent(scene) {
  let best = Infinity;
  for (const p of scene.players) {
    if (p.teammate) continue;
    best = Math.min(best, Math.hypot(p.x - scene.receiver.x, p.y - scene.receiver.y));
  }
  return best;
}

// ---------- Ouverture ----------
function renderHero(n) {
  const set = (key, text) => document.querySelectorAll(`[data-n="${key}"]`).forEach((el) => { el.textContent = text; });
  set('age', n.player.age_at_match.years);
  const [, home, scoreHome, scoreAway, away] = n.match.match.label.match(/^(.+?) (\d+)-(\d+) (.+)$/) ?? [];
  set('team-home', home ?? '');
  set('team-away', away ?? '');
  set('score-home', scoreHome ?? '');
  set('score-away', scoreAway ?? '');
  set('competition', n.match.match.competition ?? '');
  set('match-date', new Date(`${n.match.match.date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
  set('role', ROLES[n.match.roles[0]] ?? n.match.roles[0]);
  set('minutes', nf0.format(n.match.minutes));
  set('actions', nf0.format(n.match.actions));
  set('library', nf0.format(n.library.situations));
  set('speed', `${nf1.format(n.search.ms_per_query / 1000)} s`);
  set('xml', nf0.format(n.files.xml_match.instances));

  $('hero-play').addEventListener('click', (ev) => {
    ev.preventDefault();
    $('showcase').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('showcase-play').click();
  });
  $('showcase-play').addEventListener('click', () => {
    if ($('showcase').classList.contains('live')) return;
    const frame = document.createElement('iframe');
    frame.src = STAGE_URL;
    frame.title = 'Maquette 3D Et si… ?';
    frame.loading = 'eager';
    frame.style.height = window.innerWidth < 900 ? '1250px' : '860px';
    $('showcase').prepend(frame);
    $('showcase').classList.add('live');
  });
  // La maquette annonce sa hauteur : l'iframe s'y ajuste (pas de double défilement).
  window.addEventListener('message', (ev) => {
    if (ev.data?.type !== 'studio-j1-height') return;
    const frame = $('showcase').querySelector('iframe');
    if (frame) frame.style.height = `${Math.ceil(ev.data.height)}px`;
  });
}

// ---------- Séance ----------
function buildSteps(session) {
  const steps = [];
  session.themes.forEach((theme, t) => {
    theme.steps.forEach((step, k) => steps.push({ kind: 'action', t, k, theme, step }));
    steps.push({ kind: 'question', t, theme });
  });
  return steps;
}

function renderSession(session, scenes, numbers) {
  const byId = new Map(scenes.scenes.map((s) => [s.id, s]));
  const ctx = { m: numbers.match, fo: numbers.forward_options };
  const steps = buildSteps(session);
  let current = 0;

  $('tabs').innerHTML = session.themes.map((th, t) => `
    <button class="tab${th.tone === 'positif' ? '' : ' progress'}" role="tab" data-t="${t}">
      <small>${String(t + 1).padStart(2, '0')} · ${th.tone}</small><b>${th.title}</b>
    </button>`).join('');
  $('tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (tab) show(steps.findIndex((s) => s.t === Number(tab.dataset.t)));
  });

  $('dots').innerHTML = steps.map((s, i) =>
    `${i > 0 && steps[i - 1].t !== s.t ? '<span class="sep"></span>' : ''}<button type="button" data-i="${i}" aria-label="Étape ${i + 1}"></button>`).join('');
  $('dots').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b) show(Number(b.dataset.i));
  });
  $('prev').addEventListener('click', () => show(current - 1));
  $('next').addEventListener('click', () => show(current + 1));
  $('session').addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowRight') show(current + 1);
    if (ev.key === 'ArrowLeft') show(current - 1);
  });

  function actionText(step, scene) {
    const twin = step.step.twin ? scene.twins.find((t) => t.rank === step.step.twin) : null;
    const pressure = nearestOpponent(scene);
    let model = '';
    if (step.theme.key === 'oser_vers_l_avant') {
      const ev = evaluatePosition([scene.receiver.x, scene.receiver.y], prepare(scene));
      model = `<p class="model">Selon le modèle, <b>${ev.forwardOpen} ligne${ev.forwardOpen > 1 ? 's' : ''} vers l'avant</b>
        ${ev.forwardOpen > 1 ? 'étaient ouvertes' : 'était ouverte'} à la réception.</p>`;
    }
    const twinHtml = twin ? `
      <p><b>${twin.player}</b> (${twin.match.label}, ${twin.match.competition}), dans une situation très proche,
        ${describeChoice(twin.ball_out_aligned, 3)}.</p>
      <span class="badge${twin.validated ? ' ok' : ''}">${twin.validated ? 'jumeau validé à l’œil' : 'jumeau proposé par le moteur'}</span>` : '';
    return `
      <div class="step">
        <div class="when">${clock(scene.minute, scene.second)}<small>action ${step.k + 1} / ${step.theme.steps.length}
          · adversaire le plus proche à ${nf1.format(pressure)} m</small></div>
        <p>${capital(describeChoice(scene.ball_out, 2))}.</p>
        ${model}
        ${twinHtml}
        <div class="legend">
          <span><i style="background:#1d2b4f"></i>partenaires</span>
          <span><i style="background:#f1c232"></i>adversaires</span>
          ${twin ? `<span><i style="border:1.5px dashed #a9bde3"></i>${twin.player}, recalé sur Warren</span>` : ''}
          <span>zone claire : champ de la caméra</span>
        </div>
      </div>`;
  }

  function show(i) {
    current = (i + steps.length) % steps.length;
    const step = steps[current];
    const theme = step.theme;
    document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('on', Number(el.dataset.t) === step.t));
    document.querySelectorAll('#dots button').forEach((el) => el.classList.toggle('on', Number(el.dataset.i) === current));

    const head = `
      <div class="tone${theme.tone === 'positif' ? '' : ' progress'}">Thème ${step.t + 1} · ${theme.tone}</div>
      <h3>${theme.title}</h3>
      <p class="message">${fill(theme.message, ctx)}</p>`;

    if (step.kind === 'question') {
      const link = theme.key === 'oser_vers_l_avant'
        ? '<a class="btn" href="#showcase" data-play>Essaie dans la maquette 3D</a>' : '';
      $('pitch').innerHTML = `<div class="question"><small>La question pour toi</small><p>${theme.question}</p>${link}</div>`;
      $('session-text').innerHTML = `${head}<div class="step"><p class="model">À la fin de chaque thème, une question ouverte :
        le joueur explique ce qu'il a vu, avant qu'on lui montre.</p></div>`;
      $('pitch').querySelector('[data-play]')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        $('showcase').scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('showcase-play').click();
      });
      return;
    }
    const scene = byId.get(step.step.scene);
    const twin = step.step.twin ? scene.twins.find((t) => t.rank === step.step.twin) : null;
    $('pitch').innerHTML = sceneSvg(scene, { twin, span: 54, ratio: 0.6, id: `s${current}` });
    $('session-text').innerHTML = head + actionText(step, scene);
  }

  $('session').tabIndex = 0;
  show(0);
}

// ---------- Et si : barres ----------
function renderBars(numbers) {
  const fo = numbers.forward_options;
  const rows = [
    { label: 'Warren · PSG–Nantes', r: fo.match, cls: 'me' },
    { label: 'Warren · tous ses matchs', r: fo.focus_corpus, cls: 'me-mean' },
    ...BAR_PROS.map((name) => fo.players.find((p) => p.name === name)).filter(Boolean)
      .map((p) => ({ label: p.name, r: p, cls: '' })),
  ];
  const max = 60;
  $('bars-title').textContent = "Ligne vers l'avant ouverte : part des fois où il la joue";
  $('bars').innerHTML = rows.map(({ label, r, cls }) => `
    <div class="bar ${cls}">
      <span>${label}</span>
      <span class="track"><span class="fill" style="width:${(100 * r.share) / max}%"></span></span>
      <span class="val">${nf1.format(r.share)} %</span>
    </div>`).join('');
  $('bars-note').textContent = `Même modèle et mêmes données pour tous : réceptions au milieu, photos 360. Warren à Nantes :
    ${fo.match.played_forward} passes vers l'avant sur ${fo.match.with_open_forward_lane} réceptions avec une ligne ouverte.
    C'est l'objectif de sa fiche.`;
}

// ---------- Sous le capot ----------
function renderEngine(numbers) {
  const lib = numbers.library;
  const matches = lib.competitions.reduce((a, c) => a + c.matches, 0);
  const s = numbers.search;
  $('pipeline').innerHTML = [
    ['Données ouvertes', `StatsBomb 360 : ${matches} matchs, positions des joueurs visibles à chaque action.`],
    ['Situations', `${nf0.format(lib.situations)} réceptions de ${lib.players.length} milieux pros, et les ${s.queries} de Warren.`],
    ['Moteur', 'Codage par objectif, recherche de jumeaux, modèle de lignes de passe.'],
    ['Livrables', 'XML Sportscode, séance, fiche J+1, maquette 3D.'],
  ].map(([b, t], i) => `<li><span class="n">0${i + 1}</span><b>${b}</b><span>${t}</span></li>`).join('');

  $('facts').innerHTML = [
    [`${nf1.format(s.extract_seconds)} s`, 'extraction de toutes les situations'],
    [`${nf1.format(s.index_seconds)} s`, "construction de l'index"],
    [`${nf0.format(s.ms_per_query)} ms`, 'recherche du top 3, exacte'],
    [`${nf0.format(numbers.match.actions)}`, 'actions de Warren codées sur le match'],
  ].map(([b, t]) => `<div><b>${b}</b><span>${t}</span></div>`).join('');

  const v = numbers.validation;
  if (v) {
    $('validation-text').textContent = `sur ${v.queries} recherches jugées, ${nf0.format(100 * v.hit_rate_at_3)} % ont au moins un bon `
      + `jumeau dans le top 3 (précision ${nf0.format(100 * v.precision_at_3)} %)`;
  }

  const rows = numbers.codes.filter((c) => c.match + c.next_match > 0);
  $('codes').innerHTML = `<div class="code head"><span></span><span>Code</span><span class="n">Nantes</span><span class="n">Brest</span></div>`
    + rows.map((c) => `<div class="code" title="${c.rule.replace(/"/g, '&quot;')}"><i style="background:${c.color};${c.color === '#FFFFFF' ? 'border:1px solid #ccc' : ''}"></i>
      <span>${c.label}</span><span class="n">${c.match}</span><span class="n">${c.next_match}</span></div>`).join('');

  const files = [numbers.files.xml_match, numbers.files.xml_next_match];
  $('downloads').innerHTML = files.map((f) => {
    const name = f.path.split('/').pop();
    return `<a class="btn blue" href="data/sportscode/${name}" download>XML · ${name.replace(/^WZE_|\.xml$/g, '').replace(/_/g, ' ')}</a>`;
  }).join('');

  $('attribution').textContent = `${numbers.attribution}. Positions issues des photos 360, joueurs filmés uniquement.`;
}

async function main() {
  const [numbers, scenes, session] = await Promise.all([
    load('data/numbers.json'), load('data/candidates.json'), load('data/session.json'),
  ]);
  renderHero(numbers);
  renderSession(session, scenes, numbers);
  renderBars(numbers);
  renderEngine(numbers);
}

main().catch((err) => {
  document.querySelector('main').insertAdjacentHTML('afterbegin',
    `<p class="wrap" style="color:#c8452f">Chargement impossible : ${err.message}</p>`);
});
