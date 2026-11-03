// Page d'accueil : tous les chiffres viennent de data/numbers.json, les scènes de data/candidates.json,
// la sélection de la séance de data/session.json. Le modèle de lignes est celui de la maquette.
import { evaluatePosition, prepare } from './lanes.js';
import { describeChoice, sceneSvg } from './pitch2d.js';

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const clock = (m, s) => `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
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

// ---------- Ouverture et matchs ----------
const SWATCH = {
  PSG: ['#0e1b36', '#e30613', '#0e1b36'],
  Nantes: ['#f1c232', '#1e7b4a', '#f1c232'],
  Brest: ['#e30613', '#ffffff', '#e30613'],
};
const swatch = (team) => {
  const [c1, c2, c3] = SWATCH[team] ?? ['#99b3c6', '#4f6f87', '#99b3c6'];
  return `<span class="swatch" style="--c1:${c1};--c2:${c2};--c3:${c3}" aria-hidden="true"></span>`;
};
const dateShort = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function fixtureCard(tag, info, link, href) {
  const [, home, sh, sa, away] = info.label.match(/^(.+?) (\d+)-(\d+) (.+)$/) ?? [];
  return `
    <article class="fixture">
      <div class="fixture-meta overline"><span class="tag">${tag}</span><b>${dateShort(info.date)}</b><span>${info.competition ?? ''}</span></div>
      <div class="fixture-teams">
        <div class="fixture-team">${swatch(home)}<span class="name">${home}</span><span class="score">${sh}</span></div>
        <div class="fixture-team">${swatch(away)}<span class="name">${away}</span><span class="score">${sa}</span></div>
      </div>
      <a class="more" href="${href}">${link}</a>
    </article>`;
}

function renderHero(n) {
  const m = n.match;
  const role = ROLES[m.roles[0]] ?? m.roles[0];
  $('fixtures').innerHTML = [
    fixtureCard('Match analysé', m.match, 'La séance J+1', '#seance'),
    fixtureCard('Match de suivi', n.next_match.match, 'La fiche J+1', 'fiche.html'),
    `<article class="fixture">
      <div class="fixture-meta overline"><span class="tag">Le joueur</span><b>${n.player.age_at_match.years} ans</b><span>${role} · ${nf0.format(m.minutes)} min</span></div>
      <div class="fixture-teams">
        <div class="player">${n.player.name}</div>
        <div class="kpi"><b>${nf1.format(n.kpi.match)}&nbsp;%</b><span>des lignes vers l'avant ouvertes jouées vers l'avant à Nantes</span></div>
      </div>
      <a class="more" href="#avant">Oser vers l'avant</a>
    </article>`,
  ].join('');

  const xml = n.files.xml_match.path.split('/').pop();
  document.querySelectorAll('[data-xml]').forEach((a) => { a.href = `data/sportscode/${xml}`; });

  $('figures').innerHTML = [
    [nf0.format(m.actions), 'actions codées automatiquement'],
    [nf0.format(n.library.situations), 'situations de milieux pros indexées'],
    [`${nf1.format(n.search.ms_per_query / 1000)} s`, 'pour trouver les 3 situations les plus proches'],
    [nf0.format(n.files.xml_match.instances), 'séquences exportées pour Sportscode'],
  ].map(([b, t]) => `<div><dt>${b}</dt><dd>${t}</dd></div>`).join('');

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
  const twinOf = (step, scene) => (step.step.twin ? scene.twins.find((t) => t.rank === step.step.twin) : null);
  let current = 0;

  $('tabs').innerHTML = session.themes.map((th, t) => `
    <button type="button" role="tab" data-t="${t}" class="${th.tone === 'positif' ? '' : 'progress'}">
      <span class="overline">${String(t + 1).padStart(2, '0')} · ${th.tone}</span><span class="name">${th.title}</span>
    </button>`).join('');
  $('tabs').addEventListener('click', (ev) => {
    const tab = ev.target.closest('button');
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

  // Rangée de cartes façon actualités : les six actions de la séance.
  $('actions').innerHTML = steps.map((step, i) => {
    if (step.kind !== 'action') return '';
    const scene = byId.get(step.step.scene);
    const twin = twinOf(step, scene);
    return `
      <button type="button" class="news-card" data-i="${i}">
        <div class="news-media">${sceneSvg(scene, { twin, span: 50, ratio: 0.5625, id: `c${i}` })}</div>
        <div class="news-body">
          <span class="overline">Thème ${step.t + 1} · ${step.theme.title}</span>
          <span class="card-title">${clock(scene.minute, scene.second)} · ${capital(describeChoice(scene.ball_out, 2))}</span>
          <span class="timestamp">${twin ? `Même situation : ${twin.player}` : `Adversaire le plus proche à ${nf1.format(nearestOpponent(scene))} m`}</span>
        </div>
      </button>`;
  }).join('');
  $('actions').addEventListener('click', (ev) => {
    const card = ev.target.closest('.news-card');
    if (!card) return;
    show(Number(card.dataset.i));
    $('session').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function actionText(step, scene) {
    const twin = twinOf(step, scene);
    let model = '';
    if (step.theme.key === 'oser_vers_l_avant') {
      const ev = evaluatePosition([scene.receiver.x, scene.receiver.y], prepare(scene));
      model = `<p class="body-3">Selon le modèle, <b>${ev.forwardOpen} ligne${ev.forwardOpen > 1 ? 's' : ''} vers l'avant</b>
        ${ev.forwardOpen > 1 ? 'étaient ouvertes' : 'était ouverte'} à la réception.</p>`;
    }
    const twinHtml = twin ? `
      <p class="body-3"><b>${twin.player}</b> (${twin.match.label}, ${twin.match.competition}), dans une situation très proche,
        ${describeChoice(twin.ball_out_aligned, 3)}.</p>
      <span><span class="tag ${twin.validated ? 'blue' : 'light'}">${twin.validated ? 'Jumeau validé à l’œil' : 'Jumeau proposé par le moteur'}</span></span>` : '';
    return `
      <div class="step">
        <div class="when"><b>${clock(scene.minute, scene.second)}</b><span class="timestamp">action ${step.k + 1} / ${step.theme.steps.length}
          · adversaire le plus proche à ${nf1.format(nearestOpponent(scene))} m</span></div>
        <p class="body-3">${capital(describeChoice(scene.ball_out, 2))}.</p>
        ${model}
        ${twinHtml}
        <div class="legend timestamp">
          <span><i style="background:#0d2a5c"></i>partenaires</span>
          <span><i style="background:#f1c232"></i>adversaires</span>
          ${twin ? `<span><i style="border:1.5px dashed #9ec1ff"></i>${twin.player}, recalé sur Warren</span>` : ''}
          <span>zone claire : champ de la caméra</span>
        </div>
      </div>`;
  }

  function show(i) {
    current = (i + steps.length) % steps.length;
    const step = steps[current];
    const theme = step.theme;
    $('tabs').querySelectorAll('button').forEach((el) => {
      const on = Number(el.dataset.t) === step.t;
      el.classList.toggle('on', on);
      el.setAttribute('aria-selected', String(on));
    });
    $('dots').querySelectorAll('button').forEach((el) => el.classList.toggle('on', Number(el.dataset.i) === current));
    $('actions').querySelectorAll('.news-card').forEach((el) => el.classList.toggle('on', Number(el.dataset.i) === current));

    const head = `
      <span class="overline tone${theme.tone === 'positif' ? '' : ' progress'}">Thème ${step.t + 1} · ${theme.tone}</span>
      <h3 class="headline-3">${theme.title}</h3>
      <p class="body-3 message">${fill(theme.message, ctx)}</p>`;

    if (step.kind === 'question') {
      const link = theme.key === 'oser_vers_l_avant' ? '<a class="btn" href="#et-si" data-play>Essaie dans la maquette 3D</a>' : '';
      $('pitch').innerHTML = `<div class="question on-dark"><span class="overline">La question pour toi</span><p class="q">${theme.question}</p>${link}</div>`;
      $('session-text').innerHTML = `${head}<div class="step"><p class="body-3">À la fin de chaque thème, une question ouverte :
        le joueur explique ce qu'il a vu, avant qu'on lui montre.</p></div>`;
      $('pitch').querySelector('[data-play]')?.addEventListener('click', (ev) => {
        ev.preventDefault();
        $('showcase').scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('showcase-play').click();
      });
      return;
    }
    const scene = byId.get(step.step.scene);
    $('pitch').innerHTML = sceneSvg(scene, { twin: twinOf(step, scene), span: 54, ratio: 0.6, id: `s${current}` });
    $('session-text').innerHTML = head + actionText(step, scene);
  }

  $('session').tabIndex = 0;
  show(0);
}

// ---------- Oser vers l'avant : jauges ----------
function renderBars(numbers) {
  const fo = numbers.forward_options;
  const rows = [
    { label: 'Warren · PSG–Nantes', r: fo.match, cls: 'is-focus', meter: 'alert' },
    { label: 'Warren · tous ses matchs', r: fo.focus_corpus, cls: '', meter: 'focus' },
    ...BAR_PROS.map((name) => fo.players.find((p) => p.name === name)).filter(Boolean)
      .map((p) => ({ label: p.name, r: p, cls: '', meter: '' })),
  ];
  const max = 60;
  $('bars-title').textContent = "Ligne vers l'avant ouverte : part des fois où il la joue";
  $('bars').innerHTML = rows.map(({ label, r, cls, meter }) => `
    <div class="${cls}">
      <span>${label}</span>
      <span class="meter ${meter}"><span style="--v:${(r.share / max).toFixed(3)}"></span></span>
      <span class="n">${nf1.format(r.share)} %</span>
    </div>`).join('');
  $('bars-note').textContent = `Même modèle et mêmes données pour tous : réceptions au milieu, photos 360. Warren à Nantes : `
    + `${fo.match.played_forward} passes vers l'avant sur ${fo.match.with_open_forward_lane} réceptions avec une ligne ouverte. `
    + `C'est l'objectif de sa fiche.`;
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
  ].map(([b, t], i) => `<li><span class="overline">Étape 0${i + 1}</span><b>${b}</b><span>${t}</span></li>`).join('');

  $('facts').innerHTML = [
    [`${nf1.format(s.extract_seconds)} s`, 'extraction de toutes les situations'],
    [`${nf1.format(s.index_seconds)} s`, "construction de l'index"],
    [`${nf0.format(s.ms_per_query)} ms`, 'recherche du top 3, exacte'],
    [nf0.format(numbers.match.actions), 'actions de Warren codées sur le match'],
  ].map(([b, t]) => `<div><dt>${b}</dt><dd>${t}</dd></div>`).join('');

  const v = numbers.validation;
  if (v) {
    $('validation-text').textContent = `sur ${v.queries} recherches jugées, ${nf0.format(100 * v.hit_rate_at_3)} % ont au moins un bon `
      + `jumeau dans le top 3 (précision ${nf0.format(100 * v.precision_at_3)} %)`;
  }

  const rows = numbers.codes.filter((c) => c.match + c.next_match > 0);
  $('codes').innerHTML = '<div class="head"><span></span><span>Code</span><span class="n">Nantes</span><span class="n">Brest</span></div>'
    + rows.map((c) => `<div title="${c.rule.replace(/"/g, '&quot;')}"><i style="background:${c.color};${c.color === '#FFFFFF' ? 'box-shadow:inset 0 0 0 1px #ccd9e2' : ''}"></i>
      <span>${c.label}</span><span class="n">${c.match}</span><span class="n">${c.next_match}</span></div>`).join('');

  const files = [numbers.files.xml_match, numbers.files.xml_next_match];
  $('downloads').innerHTML = files.map((f) => {
    const name = f.path.split('/').pop();
    return `<a class="btn blue" href="data/sportscode/${name}" download><span class="icon icon-download"></span>XML · ${name.replace(/^WZE_|\.xml$/g, '').replace(/_/g, ' ')}</a>`;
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
    `<p class="container" style="color:#e30613">Chargement impossible : ${err.message}</p>`);
});
