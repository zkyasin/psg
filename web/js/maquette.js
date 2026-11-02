// Maquette « Et si… ? » : on fait glisser Warren, les lignes de passe se recalculent.
// Positions réelles StatsBomb 360 ; seul Warren bouge, tout le reste est figé.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';
import * as Wd from './world.js';
import * as Ln from './lanes.js';

// ---------------------------------------------------------------------------------------
// Paramètres d'URL (utiles pour les captures) : ?scene=1&ghost=1&zone=1&top=1&move=dx,dy&poster&instant

const qs = new URLSearchParams(location.search);
const OPT = {
  poster: qs.has('poster'),
  scene: Math.max(0, Number(qs.get('scene') || 0)),
  ghost: qs.get('ghost') === '1',
  zone: qs.get('zone') === '1',
  top: qs.get('top') === '1',
  move: qs.get('move') ? qs.get('move').split(',').map(Number) : null,
  data: qs.get('data'),
  event: qs.get('event'),
  instant: qs.has('instant') || qs.has('poster'),
  noDrift: qs.has('nodrift') || qs.has('poster'),
};
if (OPT.poster) document.body.classList.add('poster');
if (OPT.instant) document.body.classList.add('instant');

// Réceptions mises en avant (choisies pour la démonstration) :
// 10'41 (21 joueurs visibles), 8'11 (deux lignes déjà ouvertes), 9'54 (sous pression).
const FEATURED = ['17e57f63', 'ce64fa21', '01cc2dde'];

const $ = (id) => document.getElementById(id);
const dom = {
  viewport: $('viewport'),
  canvas: $('scene'),
  label: $('warren-label'),
  hint: $('drag-hint'),
  chip: $('chip-cmd'),
  picker: $('scene-picker'),
  metric: $('metric'),
  mLabel: $('m-label'),
  mValue: $('m-value'),
  mSuffix: $('m-suffix'),
  mFill: $('m-fill'),
  mTick: $('m-tick'),
  mFacts: $('m-facts'),
  mOption: $('m-option'),
  mOffset: $('m-offset'),
  reset: $('btn-reset'),
  tgGhost: $('tg-ghost'),
  tgZone: $('tg-zone'),
  tgTop: $('tg-top'),
  ghostInfo: $('ghost-info'),
  capNum: $('cap-num'),
  capText: $('cap-text'),
  poster: $('poster'),
};

// ---------------------------------------------------------------------------------------
// Mise en forme (français).

const nf1 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtM = (v) => `${nf1.format(v)} m`;
const fmtS = (v) => `${nf1.format(v)} s`;
const WORDS = ['Aucune', 'Une', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix'];
const word = (n) => WORDS[n] || String(n);
const clock = (s) => `${s.minute}'${String(s.second).padStart(2, '0')}`;
const dateFr = (iso) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T12:00:00Z`),
  );
const plural = (n, one, many) => (n > 1 ? many : one);

// ---------------------------------------------------------------------------------------
// État.

const state = {
  doc: null,
  index: 0,
  s: null,
  sit: null,
  real: null,
  cur: null,
  zone: null,
  pos: [0, 0],
  ghost: OPT.ghost,
  zoneOn: OPT.zone,
  top: OPT.top,
  t0: 0,
  live: false,
  lanesAlpha: 0,
  caption: 'build',
  dragging: false,
  everDragged: false,
  twin: 0,
};

// ---------------------------------------------------------------------------------------
// Données : candidates.json (moteur) si présent, sinon l'échantillon de développement.

async function loadDoc() {
  const tries = OPT.data === 'sample' ? ['data/sample_scene.json'] : ['data/candidates.json', 'data/sample_scene.json'];
  for (const path of tries) {
    try {
      const r = await fetch(path, { cache: 'no-cache' });
      if (!r.ok) continue;
      const d = await r.json();
      if (d && Array.isArray(d.scenes) && d.scenes.length) return d;
    } catch (e) {
      /* fichier absent : on essaie le suivant */
    }
  }
  throw new Error('Aucune scène disponible');
}

// ---------------------------------------------------------------------------------------
// Rendu.

let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: dom.canvas,
    antialias: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: OPT.poster,
  });
} catch (e) {
  renderer = null;
}

const small = Math.min(window.innerWidth, window.innerHeight) < 600;
const scene = new THREE.Scene();
scene.background = new THREE.Color(Wd.C.bg);
scene.fog = new THREE.Fog(Wd.C.bg, 240, 560);
const camera = new THREE.PerspectiveCamera(24, 1, 20, 900);

let composer = null;
let tiltPasses = [];
let dio = null;

function bandShader(src) {
  return {
    name: `${src.name}Band`,
    uniforms: { ...THREE.UniformsUtils.clone(src.uniforms), band: { value: 0.06 } },
    vertexShader: src.vertexShader,
    fragmentShader: src.fragmentShader
      .replace('uniform float r;', 'uniform float r;\nuniform float band;')
      .replace('abs( r - vUv.y )', 'max( 0.0, abs( r - vUv.y ) - band )'),
  };
}

function setupRenderer() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, OPT.poster ? 2 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;

  // Lumière de stade : ciel blanc, rebond sombre et vert, projecteur franc (ombres plus marquées).
  scene.add(new THREE.HemisphereLight(0xffffff, 0x1d3a2a, 1.05));
  const sun = new THREE.DirectionalLight(0xffffff, 2.75);
  sun.position.set(-36, 82, 34);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -78, right: 78, top: 58, bottom: -58, near: 10, far: 260 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  scene.add(sun.target);

  const halfOk =
    renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
  const rt = new THREE.WebGLRenderTarget(1, 1, {
    type: halfOk ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples: 4,
  });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  const iterations = small ? 1 : 2;
  for (let i = 0; i < iterations; i++) {
    tiltPasses.push(new ShaderPass(bandShader(HorizontalTiltShiftShader)));
    tiltPasses.push(new ShaderPass(bandShader(VerticalTiltShiftShader)));
  }
  tiltPasses.forEach((p) => composer.addPass(p));
  composer.addPass(new OutputPass());

  dio = Wd.buildDiorama({ pxPerM: small ? 16 : 22, anisotropy: renderer.capabilities.getMaxAnisotropy() });
  scene.add(dio.group);
}

function resize() {
  const r = dom.viewport.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  if (!renderer) return;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------------------
// Caméra : plongée oblique au téléobjectif, légère dérive, bascule « vue tactique ».

const rig = {
  cur: { target: new THREE.Vector3(), az: -0.42, el: 0.74, dist: 160, blur: 0 },
  goal: { target: new THREE.Vector3(), az: -0.42, el: 0.66, dist: 112, blur: 1 },
  base: { az: -0.42, el: 0.66, dist: 112 },
};

function frameScene(s) {
  const recv = Wd.toWorld(s.receiver.x, s.receiver.y);
  let cx = 0;
  let cz = 0;
  let n = 0;
  let R = 14;
  for (const p of s.players) {
    const d = Math.hypot(p.x - s.receiver.x, p.y - s.receiver.y);
    if (d > 30) continue;
    const w = Wd.toWorld(p.x, p.y);
    cx += w.x;
    cz += w.z;
    n++;
    R = Math.max(R, d);
  }
  const cen = n ? new THREE.Vector3(cx / n, 0, cz / n) : recv.clone();
  const target = recv.clone().lerp(cen, 0.3);
  target.y = 0;
  rig.base.dist = THREE.MathUtils.clamp(R * 2.9, 74, 112) * (camera.aspect < 1.5 ? 0.86 : 1);
  rig.goal.target.copy(target);
  applyView();
}

function applyView() {
  if (state.top) {
    rig.goal.az = 0;
    rig.goal.el = 1.5;
    rig.goal.dist = rig.base.dist * 1.12;
    rig.goal.blur = 0;
  } else {
    rig.goal.az = rig.base.az;
    rig.goal.el = rig.base.el;
    rig.goal.dist = rig.base.dist;
    rig.goal.blur = 1;
  }
}

function updateRig(dt, t) {
  const k = 1 - Math.exp(-dt * 3.2);
  const c = rig.cur;
  const g = rig.goal;
  const drift = OPT.noDrift || state.top || state.dragging ? 0 : 0.045 * Math.sin(t * 0.13);
  c.target.lerp(g.target, k);
  c.az += (g.az + drift - c.az) * k;
  c.el += (g.el - c.el) * k;
  c.dist += (g.dist - c.dist) * k;
  c.blur += (g.blur - c.blur) * k;
  const ce = Math.cos(c.el);
  camera.position.set(
    c.target.x + c.dist * ce * Math.sin(c.az),
    c.target.y + c.dist * Math.sin(c.el),
    c.target.z + c.dist * ce * Math.cos(c.az),
  );
  camera.lookAt(c.target);
}

function snapRig() {
  const c = rig.cur;
  const g = rig.goal;
  c.target.copy(g.target);
  c.az = g.az;
  c.el = g.el;
  c.dist = g.dist;
  c.blur = g.blur;
}

const tmpV = new THREE.Vector3();
const tmpSize = new THREE.Vector2();
function updateTilt() {
  if (!tiltPasses.length) return;
  tmpV.copy(Wd.toWorld(state.pos[0], state.pos[1], 1.4)).project(camera);
  const r = THREE.MathUtils.clamp((tmpV.y + 1) / 2, 0.15, 0.85);
  const size = renderer.getDrawingBufferSize(tmpSize);
  const amount = 3.6 * rig.cur.blur * renderer.getPixelRatio();
  for (const p of tiltPasses) {
    p.uniforms.r.value = r;
    p.uniforms.band.value = 0.07;
    if (p.uniforms.h) p.uniforms.h.value = (amount * 2) / size.x;
    if (p.uniforms.v) p.uniforms.v.value = (amount * 2) / size.y;
  }
}

// ---------------------------------------------------------------------------------------
// Scène courante.

let sg = null; // groupe des objets propres à la scène
const S = {}; // références vers les objets animés

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.isMesh || o.isInstancedMesh) {
      if (o.userData.ownGeometry && o.geometry) o.geometry.dispose();
      if (o.userData.ownMaterial && o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    }
  });
}

function own(obj, geometry = true) {
  obj.traverse((o) => {
    if (o.isMesh || o.isInstancedMesh) {
      o.userData.ownMaterial = true;
      o.userData.ownGeometry = geometry;
    }
  });
  return obj;
}

function loadScene(i) {
  const doc = state.doc;
  state.index = (i + doc.scenes.length) % doc.scenes.length;
  const s = doc.scenes[state.index];
  state.s = s;
  state.sit = Ln.prepare(s);
  state.real = Ln.evaluatePosition(state.sit.real, state.sit);
  state.zone = Ln.idealZone(state.sit);
  state.pos = [...state.sit.real];
  state.cur = state.real;
  state.live = false;
  state.lanesAlpha = 0;
  state.caption = 'build';
  state.t0 = performance.now() / 1000 - (OPT.instant ? 30 : 0);
  state.lastShown = -1;
  state.twin = 0;

  renderPicker();
  renderChip();
  renderGhostInfo();

  if (!renderer) {
    goLive();
    return;
  }

  if (sg) {
    scene.remove(sg);
    disposeGroup(sg);
  }
  sg = new THREE.Group();
  scene.add(sg);

  // Zone visible : le gazon hors champ est désaturé.
  const oldMask = dio.uniforms.visMask.value;
  dio.uniforms.visMask.value = Wd.visibleMaskTexture(s.visible_area);
  if (oldMask) oldMask.dispose();

  // Figurines, Warren d'abord puis par distance (apparition une à une).
  S.figs = [];
  S.oppFigs = [];
  for (const p of s.players) {
    const f = Wd.figurine(Wd.kitFor(p));
    f.position.copy(Wd.toWorld(p.x, p.y));
    f.userData.p = p;
    f.userData.d = Math.hypot(p.x - s.receiver.x, p.y - s.receiver.y);
    f.scale.setScalar(1e-4);
    sg.add(f);
    S.figs.push(f);
    if (p.actor) S.warren = f;
    else if (!p.teammate) S.oppFigs.push(f); // même ordre que sit.opps
  }
  S.figs.sort((a, b) => (b.userData.p.actor ? 1 : 0) - (a.userData.p.actor ? 1 : 0) || a.userData.d - b.userData.d);
  S.figs.forEach((f, k) => (f.userData.t = 0.35 + k * 0.075));
  S.buildEnd = 0.35 + (S.figs.length - 1) * 0.075 + 0.4;

  // Anneaux rouges sous les adversaires qui coupent une ligne vers l'avant.
  S.cutRings = S.oppFigs.map((f) => {
    const r = own(Wd.flatRing(1.15, 1.45, Wd.C.red, 0.85));
    r.position.x = f.position.x;
    r.position.z = f.position.z;
    r.visible = false;
    sg.add(r);
    return r;
  });

  // Warren : halo, anneau, zone de saisie invisible.
  S.halo = own(Wd.halo(3.4));
  S.ring = own(Wd.flatRing(1.3, 1.62, 0xffffff, 0.95));
  S.hit = new THREE.Mesh(
    new THREE.CylinderGeometry(small ? 3.4 : 2.4, small ? 3.4 : 2.4, 4, 16).translate(0, 2, 0),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  S.hit.userData.ownGeometry = true;
  sg.add(S.halo, S.ring, S.hit);

  // Position réelle (visible quand Warren est déplacé) et vecteur de déplacement.
  S.realRing = own(Wd.dashedRing(1.45, Wd.C.ink, 0.55));
  S.realRing.position.x = Wd.toWorld(...state.sit.real).x;
  S.realRing.position.z = Wd.toWorld(...state.sit.real).z;
  S.realRing.visible = false;
  sg.add(S.realRing);
  S.moveLine = own(Wd.ribbon(new THREE.MeshBasicMaterial({ color: Wd.C.ink, transparent: true, opacity: 0.35, depthWrite: false })), false);
  S.moveLine.visible = false;
  sg.add(S.moveLine);

  // Passes réelles : reçue (passeur -> Warren) et action suivante.
  S.arcs = [];
  if (s.ball_in && s.ball_in.from) {
    const a = Wd.arcMesh(Wd.passCurve(s.ball_in.from, s.ball_in.to), { color: Wd.C.ink, radius: 0.085, opacity: 0.8 });
    a.userData.setProgress(0);
    own(a);
    sg.add(a);
    S.arcs.push(a);
    S.arcIn = a;
  }
  if (s.ball_out) {
    const from = s.ball_out.from;
    const cStart = s.ball_out.carry ? s.ball_out.carry.from : [s.receiver.x, s.receiver.y];
    const carry = Math.hypot(from[0] - cStart[0], from[1] - cStart[1]);
    if (carry > 1) {
      const dots = Wd.dottedCurve(Wd.groundLine(cStart, from), {
        color: Wd.C.ink,
        opacity: 0.6,
        spacing: 0.75,
        size: 0.11,
      });
      dots.visible = false;
      own(dots);
      sg.add(dots);
      S.carry = dots;
    } else S.carry = null;
    const out = Wd.arcMesh(Wd.passCurve(from, s.ball_out.to, 0.9), { color: Wd.C.ink, radius: 0.09, opacity: 0.8 });
    out.userData.setProgress(0);
    own(out);
    sg.add(out);
    S.arcs.push(out);
    S.arcOut = out;
  }

  // Ballon au pied du receveur.
  S.ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }),
  );
  S.ball.castShadow = true;
  S.ball.userData.ownGeometry = true;
  S.ball.userData.ownMaterial = true;
  S.ball.visible = false;
  sg.add(S.ball);

  // Rubans : un par partenaire visible, plus la meilleure option (chevrons) et la passe reçue.
  S.solid = Wd.solidTexture();
  S.dash = Wd.dashTexture();
  S.ribbons = state.sit.mates.map(() => {
    const m = own(
      Wd.ribbon(new THREE.MeshBasicMaterial({ map: S.solid, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })),
      false,
    );
    m.userData.dash = S.dash.clone();
    m.userData.dash.needsUpdate = true;
    sg.add(m);
    return m;
  });
  S.chevTex = Wd.chevronTexture();
  S.best = own(
    Wd.ribbon(new THREE.MeshBasicMaterial({ map: S.chevTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })),
    false,
  );
  S.best.position.y = 0.06;
  S.best.renderOrder = 6;
  S.glow = own(
    Wd.ribbon(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })),
    false,
  );
  S.incoming = own(
    Wd.ribbon(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })),
    false,
  );
  S.glow.renderOrder = 5;
  sg.add(S.glow, S.best, S.incoming);

  // Zone idéale.
  S.zone = own(Wd.zoneMesh(state.zone, Math.max(1, state.zone.max)));
  S.zone.visible = state.zoneOn;
  sg.add(S.zone);
  S.zoneBest = own(Wd.flatRing(0.7, 0.9, 0xffffff, 0.9, 0.05));
  if (state.zone.best) S.zoneBest.position.copy(Wd.toWorld(state.zone.best.x, state.zone.best.y, 0.05));
  S.zoneBest.visible = state.zoneOn && !!state.zone.best;
  sg.add(S.zoneBest);

  // Fantôme du pro.
  S.ghost = buildGhost(s);
  if (S.ghost) {
    S.ghost.visible = state.ghost;
    sg.add(S.ghost);
  }

  frameScene(s);
  if (OPT.instant) snapRig();
  else {
    rig.cur.target.copy(rig.goal.target);
    rig.cur.dist = rig.goal.dist * 1.35;
    rig.cur.el = rig.goal.el + 0.12;
  }
  placeWarren();
  updateLanes();
  setCaption('build');
  renderMetricBuild(0);
}

function currentTwin() {
  const tw = state.s && state.s.twins;
  return tw && tw.length ? tw[state.twin % tw.length] : null;
}

function buildGhost(s) {
  const t = currentTwin();
  if (!t) return null;
  const g = new THREE.Group();
  for (const p of t.players_aligned) {
    if (p.actor) continue;
    const m = Wd.ghostFigurine(p.teammate);
    m.position.copy(Wd.toWorld(p.x, p.y));
    g.add(m);
  }
  if (t.ball_out_aligned) {
    const curve = Wd.passCurve(t.ball_out_aligned.from, t.ball_out_aligned.to, 0.9);
    const dots = Wd.dottedCurve(curve, { color: Wd.C.ghost, opacity: 0.95, spacing: 0.8, size: 0.16, arrow: true });
    own(dots);
    g.add(dots);
  }
  const ring = Wd.dashedRing(1.95, Wd.C.ghost, 0.9, 26, 0.18);
  const w = Wd.toWorld(s.receiver.x, s.receiver.y);
  ring.position.x = w.x;
  ring.position.z = w.z;
  own(ring);
  g.add(ring);
  return g;
}

function placeWarren() {
  if (!renderer) return;
  const w = Wd.toWorld(state.pos[0], state.pos[1]);
  S.warren.position.x = w.x;
  S.warren.position.z = w.z;
  for (const o of [S.halo, S.ring, S.hit]) {
    o.position.x = w.x;
    o.position.z = w.z;
  }
  S.ball.position.set(w.x + 0.95, 0.34, w.z + 0.55);
  const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
  const moved = d > 0.3;
  S.realRing.visible = moved;
  S.moveLine.visible = moved && d > 2.2;
  if (S.moveLine.visible) Wd.placeRibbon(S.moveLine, state.sit.real, state.pos, 0.12, 1.3, 0.045);
  if (S.arcIn) S.arcIn.userData.material.opacity = moved ? 0.25 : 0.8;
  if (S.arcOut) S.arcOut.userData.material.opacity = moved ? 0.2 : 0.75;
  if (S.carry) S.carry.userData.material.opacity = moved ? 0.15 : 0.6;
}

function updateLanes() {
  if (!renderer) return;
  const ev = state.cur;
  const a = state.lanesAlpha;
  const cutters = new Set();
  for (const lane of ev.lanes) {
    const rb = S.ribbons[lane.k];
    const fwd = lane.forward && lane.inRange;
    rb.visible = lane.inRange && a > 0.001 && !(ev.best && ev.received && ev.best.k === lane.k);
    if (fwd && !lane.open && lane.cutBy >= 0) cutters.add(lane.cutBy);
    if (!rb.visible) continue;
    const width = fwd ? (lane.open ? 0.8 : 0.42) : lane.open ? 0.34 : 0.26;
    const len = Wd.placeRibbon(rb, state.pos, lane.target, width, 1.7, 0.05 + lane.k * 0.0015);
    if (lane.open) rb.material.map = S.solid;
    else {
      rb.material.map = rb.userData.dash;
      rb.userData.dash.repeat.set(Math.max(1, len / 1.5), 1);
    }
    rb.material.color.set(lane.open ? 0xffffff : Wd.C.red);
    rb.material.opacity = a * (fwd ? (lane.open ? 0.95 : 0.6) : lane.open ? 0.34 : 0.2);
  }
  S.cutRings.forEach((r, k) => {
    r.visible = a > 0.5 && cutters.has(k);
    r.material.opacity = 0.85 * a;
  });
  if (ev.best && ev.received) {
    const l = Wd.placeRibbon(S.best, state.pos, ev.best.target, 1.25, 1.8, 0.065);
    S.chevTex.repeat.set(Math.max(1, l / 2.5), 1);
    S.best.material.opacity = a;
    S.best.visible = true;
    Wd.placeRibbon(S.glow, state.pos, ev.best.target, 3.0, 1.8, 0.058);
    S.glow.material.opacity = 0.28 * a;
    S.glow.visible = true;
  } else {
    S.best.visible = false;
    S.glow.visible = false;
  }
  const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
  if (state.sit.passer && d > 0.3) {
    Wd.placeRibbon(S.incoming, state.sit.passer, state.pos, 0.42, 1.3, 0.052);
    S.incoming.material.color.set(ev.received ? 0xffffff : Wd.C.red);
    S.incoming.material.opacity = (ev.received ? 0.55 : 0.75) * a;
    S.incoming.visible = true;
  } else S.incoming.visible = false;
}

// ---------------------------------------------------------------------------------------
// Panneau et légendes.

function renderChip() {
  const s = state.s;
  dom.chip.innerHTML = `<b>Studio J+1</b> ${s.receiver.name} · ${s.match.label} · ${dateFr(s.match.date)} · ${clock(s)}`;
}

function renderPicker() {
  const n = state.doc.scenes.length;
  if (n < 2) {
    dom.picker.innerHTML = '';
    return;
  }
  const s = state.s;
  dom.picker.innerHTML =
    `<button type="button" class="nav" data-step="-1" aria-label="Réception précédente">‹</button>` +
    `<span class="cur${s.under_pressure ? ' pressure' : ''}" title="${s.under_pressure ? 'Réception sous pression' : 'Réception'}">` +
    `${clock(s)} <i>${state.index + 1}/${n}</i></span>` +
    `<button type="button" class="nav" data-step="1" aria-label="Réception suivante">›</button>`;
}

function renderGhostInfo() {
  const t = currentTwin();
  if (!t) {
    dom.tgGhost.disabled = true;
    dom.ghostInfo.textContent = '';
    return;
  }
  dom.tgGhost.disabled = false;
  const status = t.validated ? 'validé à l’œil' : t.dev ? 'jumeau provisoire' : 'à valider';
  const n = state.s.twins.length;
  const nav = n > 1 ? ` <button type="button" class="twin-next" aria-label="Jumeau suivant">${(state.twin % n) + 1}/${n} ›</button>` : '';
  dom.ghostInfo.innerHTML = `<span class="g-dot"></span>Fantôme : <b>${t.player}</b> · ${t.match.label} · ${t.minute}' · ${status}${nav}`;
  dom.ghostInfo.hidden = !state.ghost;
}

function renderMetricBuild(nShown) {
  dom.metric.classList.add('building');
  dom.mLabel.innerHTML = 'Mise en place · <b>positions StatsBomb 360</b>';
  dom.mValue.textContent = String(nShown);
  dom.mSuffix.textContent = plural(nShown, 'joueur visible', 'joueurs visibles');
  const total = 22;
  dom.mFill.style.width = `${(100 * nShown) / total}%`;
  dom.mTick.style.left = `${(100 * state.s.players.length) / total}%`;
  dom.mFacts.textContent = `à l'instant où ${state.s.receiver.short} reçoit le ballon · ${clock(state.s)}`;
  dom.mOption.textContent = '—';
  dom.mOffset.textContent = 'Décalage 0,0 m';
}

function renderMetric() {
  const ev = state.cur;
  dom.metric.classList.remove('building');
  dom.mLabel.innerHTML = "Lignes de passe vers l'avant · <b>zone visible</b>";
  if (dom.mValue.textContent !== String(ev.forwardOpen)) {
    dom.mValue.textContent = String(ev.forwardOpen);
    dom.mValue.classList.remove('bump');
    void dom.mValue.offsetWidth;
    dom.mValue.classList.add('bump');
  }
  dom.mSuffix.textContent = ev.forwardTotal ? `sur ${ev.forwardTotal}` : 'aucun partenaire devant';
  const max = Math.max(1, ev.forwardTotal, state.real.forwardTotal, state.zone.max);
  dom.mFill.style.width = `${(100 * ev.forwardOpen) / max}%`;
  dom.mTick.style.left = `${(100 * state.real.forwardOpen) / max}%`;
  const parts = [];
  parts.push(Number.isFinite(ev.nearest) ? `adversaire le plus proche ${fmtM(ev.nearest)}` : 'aucun adversaire visible');
  if (Number.isFinite(ev.timeToPlay)) parts.push(`temps pour jouer ${fmtS(ev.timeToPlay)}`);
  dom.mFacts.innerHTML = parts.join(' · ') + (ev.received ? '' : ' · <em class="warn">la passe vers lui serait coupée</em>');
  dom.mOption.textContent = ev.received ? Ln.describeOption(ev.best, state.pos) : 'Réception impossible ici';
  const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
  dom.mOffset.textContent = `Décalage ${fmtM(d)}`;
  dom.reset.disabled = d < 0.3;
}

function setCaption(key) {
  state.caption = key;
  const s = state.s;
  const ev = state.cur;
  const real = state.real;
  let num = '02';
  let html = '';
  if (key === 'build') {
    num = '01';
    html = `<b>La photo.</b> ${s.players.length} joueurs visibles à l'instant où ${s.receiver.short} reçoit, ${clock(s)}.`;
  } else if (key === 'real') {
    num = '02';
    const n = real.forwardOpen;
    const txt = n === 0 ? "aucune ligne de passe vers l'avant" : n === 1 ? "une seule ligne de passe vers l'avant" : `${n} lignes de passe vers l'avant`;
    html = `<b>La réalité.</b> À la réception, ${txt}.`;
  } else if (key === 'zone') {
    num = '03';
    const z = state.zone;
    if (!z.best || z.max <= real.forwardOpen) html = `<b>La zone idéale.</b> Il était déjà au meilleur endroit à 10 m à la ronde.`;
    else
      html = `<b>La zone idéale.</b> À ${fmtM(z.best.r)} de sa position, jusqu'à ${z.max} ${plural(z.max, 'ligne', 'lignes')} vers l'avant.`;
  } else if (key === 'moved') {
    num = '04';
    const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
    let change;
    if (!ev.received) change = 'Mais la passe vers toi serait coupée.';
    else {
      const { opened, closed } = Ln.diffOpen(real, ev);
      const o = `${word(opened)} ${plural(opened, "ligne s'ouvre", "lignes s'ouvrent")}`;
      const c = `${word(closed)} ${plural(closed, 'ligne se ferme', 'lignes se ferment')}`;
      if (opened && !closed) change = `${o}.`;
      else if (closed && !opened) change = `${c}.`;
      else if (opened && closed) change = `${o}, ${c.charAt(0).toLowerCase()}${c.slice(1)}.`;
      else change = 'Rien ne change.';
    }
    html = `<b>Tu te décales de ${fmtM(d)}.</b> ${change}`;
  } else if (key === 'ghost') {
    num = '05';
    const t = currentTwin();
    if (t) {
      let choice = 'pas de passe enregistrée';
      const bo = t.ball_out_aligned;
      if (bo) {
        const dx = bo.to[0] - bo.from[0];
        choice = dx >= 3 ? `passe vers l'avant (+${Math.round(dx)} m)` : dx <= -3 ? 'passe en retrait' : 'passe latérale';
        if (bo.outcome && bo.outcome !== 'complete') choice += ' (manquée)';
      }
      html = `<b>Le fantôme.</b> Même situation chez ${t.player} (${t.match.label}) : ${choice}.`;
    }
  }
  dom.capNum.textContent = num;
  dom.capText.innerHTML = html;
}

function goLive() {
  state.live = true;
  renderMetric();
  const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
  if (d > 0.3) setCaption('moved');
  else if (state.ghost) setCaption('ghost');
  else if (state.zoneOn) setCaption('zone');
  else setCaption('real');
}

// ---------------------------------------------------------------------------------------
// Interaction : glisser Warren.

const raycaster = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();
const hitPoint = new THREE.Vector3();

function toNdc(ev) {
  const r = dom.canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
}

function overWarren(ev) {
  toNdc(ev);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObject(S.hit, false).length > 0;
}

function moveTo(target) {
  state.pos = Ln.constrain(state.pos, target, state.sit, 10);
  state.cur = Ln.evaluatePosition(state.pos, state.sit);
  placeWarren();
  updateLanes();
  if (state.live) {
    renderMetric();
    const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
    setCaption(d > 0.3 ? 'moved' : 'real');
  }
}

function bindInteraction() {
  const c = dom.canvas;
  let press = null;
  c.addEventListener('pointerdown', (ev) => {
    if (!state.live) return;
    if (!overWarren(ev)) {
      press = { x: ev.clientX, y: ev.clientY };
      return;
    }
    state.dragging = true;
    state.everDragged = true;
    dom.hint.classList.add('gone');
    c.setPointerCapture(ev.pointerId);
    c.style.cursor = 'grabbing';
    ev.preventDefault();
  });
  c.addEventListener('pointermove', (ev) => {
    if (state.dragging) {
      toNdc(ev);
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(ground, hitPoint)) moveTo(Wd.toPitch(hitPoint));
    } else if (state.live && ev.pointerType === 'mouse') {
      c.style.cursor = overWarren(ev) ? 'grab' : '';
    }
  });
  const end = (ev) => {
    if (press && ev.type === 'pointerup' && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) < 6) {
      toNdc(ev);
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(ground, hitPoint)) {
        state.everDragged = true;
        dom.hint.classList.add('gone');
        animateTo(Wd.toPitch(hitPoint));
      }
    }
    press = null;
    if (!state.dragging) return;
    state.dragging = false;
    c.style.cursor = '';
    if (c.hasPointerCapture(ev.pointerId)) c.releasePointerCapture(ev.pointerId);
  };
  c.addEventListener('pointerup', end);
  c.addEventListener('pointercancel', end);

  dom.viewport.addEventListener('keydown', (ev) => {
    if (!state.live) return;
    const step = ev.shiftKey ? 2 : 0.5;
    const map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = map[ev.key];
    if (!m) return;
    ev.preventDefault();
    dom.hint.classList.add('gone');
    moveTo([state.pos[0] + m[0], state.pos[1] + m[1]]);
  });

  dom.reset.addEventListener('click', () => animateBack());
  dom.picker.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-step]');
    if (b) loadScene(state.index + Number(b.dataset.step));
  });
  dom.ghostInfo.addEventListener('click', (ev) => {
    if (!ev.target.closest('.twin-next')) return;
    state.twin = (state.twin + 1) % Math.max(1, state.s.twins.length);
    if (S.ghost) {
      scene.remove(S.ghost);
      sg.remove(S.ghost);
      disposeGroup(S.ghost);
    }
    S.ghost = buildGhost(state.s);
    if (S.ghost) {
      S.ghost.visible = state.ghost;
      sg.add(S.ghost);
    }
    renderGhostInfo();
    if (state.live && state.ghost) setCaption('ghost');
  });
  dom.tgGhost.addEventListener('click', () => {
    state.ghost = !state.ghost;
    dom.tgGhost.setAttribute('aria-pressed', String(state.ghost));
    if (S.ghost) S.ghost.visible = state.ghost;
    dom.ghostInfo.hidden = !state.ghost;
    if (state.live) setCaption(state.ghost ? 'ghost' : currentBaseCaption());
  });
  dom.tgZone.addEventListener('click', () => {
    state.zoneOn = !state.zoneOn;
    dom.tgZone.setAttribute('aria-pressed', String(state.zoneOn));
    if (S.zone) S.zone.visible = state.zoneOn;
    if (S.zoneBest) S.zoneBest.visible = state.zoneOn && !!state.zone.best;
    if (state.live) setCaption(state.zoneOn ? 'zone' : currentBaseCaption());
  });
  dom.tgTop.addEventListener('click', () => {
    state.top = !state.top;
    dom.tgTop.setAttribute('aria-pressed', String(state.top));
    applyView();
  });
}

function currentBaseCaption() {
  const d = Math.hypot(state.pos[0] - state.sit.real[0], state.pos[1] - state.sit.real[1]);
  return d > 0.3 ? 'moved' : 'real';
}

let backAnim = null;
function animateBack() {
  animateTo([...state.sit.real]);
}

function animateTo(target) {
  const from = [...state.pos];
  const to = Ln.constrain(state.pos, target, state.sit, 10);
  const t0 = performance.now();
  backAnim = (now) => {
    const k = Math.min(1, (now - t0) / 420);
    const e = 1 - Math.pow(1 - k, 3);
    moveTo([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]);
    if (k >= 1) backAnim = null;
  };
}

// ---------------------------------------------------------------------------------------
// Boucle.

const easeOutBack = (x) => {
  const c1 = 1.6;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

let last = performance.now() / 1000;
function frame(nowMs) {
  const now = nowMs / 1000;
  const dt = Math.min(0.05, Math.max(0, now - last));
  last = now;
  const t = now - state.t0;

  if (backAnim) backAnim(nowMs);

  // Apparition des figurines.
  let shown = 0;
  for (const f of S.figs) {
    const k = THREE.MathUtils.clamp((t - f.userData.t) / 0.38, 0, 1);
    if (k > 0) shown++;
    f.scale.setScalar(Wd.FIG * Math.max(1e-4, easeOutBack(k)));
  }
  if (!state.live) {
    if (shown !== state.lastShown) {
      state.lastShown = shown;
      renderMetricBuild(shown);
    }
    const kA = THREE.MathUtils.clamp((t - S.buildEnd - 0.1) / 0.8, 0, 1);
    for (const a of S.arcs) a.userData.setProgress(kA);
    if (S.carry) S.carry.visible = kA > 0.4;
    S.ball.visible = shown > 0;
    const kL = THREE.MathUtils.clamp((t - S.buildEnd - 0.7) / 0.5, 0, 1);
    if (kL !== state.lanesAlpha) {
      state.lanesAlpha = kL;
      updateLanes();
    }
    if (kL >= 1) {
      goLive();
      if (OPT.move) {
        state.everDragged = true;
        moveTo([state.sit.real[0] + OPT.move[0], state.sit.real[1] + (OPT.move[1] || 0)]);
      }
    }
  }
  if (S.halo) {
    const pulse = 1 + 0.08 * Math.sin(now * 2.4);
    S.halo.scale.setScalar(pulse);
    S.ring.material.opacity = 0.75 + 0.2 * Math.sin(now * 2.4);
  }
  if (S.chevTex) S.chevTex.offset.x = -((now * 0.9) % 1);

  // Le gazon hors zone visible s'assombrit progressivement.
  dio.uniforms.outsideDim.value += (1 - dio.uniforms.outsideDim.value) * (1 - Math.exp(-dt * 2.5));

  updateRig(dt, now);
  updateTilt();
  updateLabel();
  composer.render(dt);
  requestAnimationFrame(frame);
}

function updateLabel() {
  if (!S.warren) return;
  const p = Wd.toWorld(state.pos[0], state.pos[1], 4.6).project(camera);
  const r = dom.canvas.getBoundingClientRect();
  const x = ((p.x + 1) / 2) * r.width;
  const y = ((1 - p.y) / 2) * r.height;
  const vis = S.warren.scale.x > 0.5;
  dom.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  dom.label.style.opacity = vis ? '1' : '0';
  dom.hint.style.transform = `translate(${x.toFixed(1)}px, ${(y + 6).toFixed(1)}px) translate(-50%, 0)`;
  dom.hint.style.opacity = vis && state.live && !state.everDragged && !OPT.poster ? '1' : '0';
}

// ---------------------------------------------------------------------------------------
// Démarrage.

function defaultIndex(doc) {
  const find = (prefix) => doc.scenes.findIndex((s) => String(s.event_id).startsWith(prefix));
  if (OPT.event) {
    const i = find(OPT.event);
    if (i >= 0) return i;
  }
  if (qs.has('scene')) return Math.min(OPT.scene, doc.scenes.length - 1);
  for (const f of FEATURED) {
    const i = find(f);
    if (i >= 0) return i;
  }
  return 0;
}

function fallback(reason) {
  document.body.classList.add('no-webgl');
  dom.poster.hidden = false;
  if (reason) console.warn(reason);
}

async function main() {
  try {
    state.doc = await loadDoc();
  } catch (e) {
    dom.capText.textContent = 'Données indisponibles.';
    fallback(e);
    return;
  }
  dom.tgGhost.setAttribute('aria-pressed', String(state.ghost));
  dom.tgZone.setAttribute('aria-pressed', String(state.zoneOn));
  dom.tgTop.setAttribute('aria-pressed', String(state.top));
  if (!renderer) {
    fallback('WebGL indisponible');
    loadScene(defaultIndex(state.doc));
    return;
  }
  dom.poster.hidden = true;
  setupRenderer();
  resize();
  new ResizeObserver(resize).observe(dom.viewport);
  bindInteraction();
  applyView();
  loadScene(defaultIndex(state.doc));
  requestAnimationFrame(frame);
}

main();
