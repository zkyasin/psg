// Construction de la maquette 3D : socle du terrain, figurines, arcs, rubans, zone idéale.
// Repère des données (contrat v1) : mètres, x 0 -> 105 vers le but adverse, y 0 -> 68.
// Repère 3D : X = x - 52,5 ; Z = y - 34 ; Y vers le haut.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const L = 105;
export const W = 68;
export const M = 6; // marge de pelouse autour des lignes
export const FIG = 2.0; // figurines agrandies pour la lisibilité (les distances restent réelles)

export const C = {
  bg: 0x0a1730, // nuit : fond et brouillard
  grassA: '#2f8a4c',
  grassB: '#287a42',
  soil: 0x153522,
  plinth: 0x13264a, // socle bleu nuit
  table: 0x0b1934,
  board: 0x10254d, // panneaux autour du terrain
  boardTop: 0xda291c, // liseré rouge
  ink: 0x0a1730, // traits des actions réelles
  white: 0xffffff,
  red: 0xda291c,
  gold: 0xffc23d,
  ghost: 0x9cc3ff,
  ghostOpp: 0xd3dae6,
};

const KITS = {
  psg: { shirt: 0x16306a, shorts: 0x0b1a3a, socks: 0x16306a, band: 0xda291c },
  opp: { shirt: 0xf5c518, shorts: 0x0f7a3d, socks: 0xf5c518, band: 0x0f7a3d },
  keeperOwn: { shirt: 0x22b3a3, shorts: 0x0b1a3a, socks: 0x22b3a3, band: 0x0b1a3a },
  keeperOpp: { shirt: 0x8e6cc6, shorts: 0x2d2350, socks: 0x8e6cc6, band: 0x2d2350 },
};

export function toWorld(x, y, h = 0) {
  return new THREE.Vector3(x - L / 2, h, y - W / 2);
}

export function toPitch(v) {
  return [v.x + L / 2, v.z + W / 2];
}

// ---------------------------------------------------------------------------------------
// Textures dessinées sur canvas, dans le même repère que les schémas StatsBomb
// (origine en haut à gauche, x vers la droite, y vers le bas).

function pitchCanvas(pxPerM) {
  const cw = Math.round((L + 2 * M) * pxPerM);
  const ch = Math.round((W + 2 * M) * pxPerM);
  const cnv = document.createElement('canvas');
  cnv.width = cw;
  cnv.height = ch;
  const g = cnv.getContext('2d');
  const P = (v) => (v + M) * pxPerM;

  // Bandes de tonte perpendiculaires aux lignes de touche.
  const n = 18;
  const bw = L / n;
  for (let i = -2; i <= n + 1; i++) {
    g.fillStyle = (i + 2) % 2 ? C.grassA : C.grassB;
    g.fillRect(P(i * bw), 0, bw * pxPerM + 1, ch);
  }
  // Grain discret.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < (cw * ch) / 90; k++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(10,40,15,0.07)';
    g.fillRect(rnd() * cw, rnd() * ch, 1.4, 1.4);
  }

  // Lignes.
  g.strokeStyle = 'rgba(255,255,255,0.98)';
  g.lineWidth = Math.max(1.6, 0.16 * pxPerM);
  g.lineJoin = 'round';
  const line = (x1, y1, x2, y2) => {
    g.beginPath();
    g.moveTo(P(x1), P(y1));
    g.lineTo(P(x2), P(y2));
    g.stroke();
  };
  const rect = (x, y, w, h) => g.strokeRect(P(x), P(y), w * pxPerM, h * pxPerM);
  const arc = (x, y, r, a0, a1) => {
    g.beginPath();
    g.arc(P(x), P(y), r * pxPerM, a0, a1);
    g.stroke();
  };
  const dot = (x, y, r) => {
    g.beginPath();
    g.arc(P(x), P(y), r * pxPerM, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.98)';
    g.fill();
  };
  rect(0, 0, L, W);
  line(L / 2, 0, L / 2, W);
  arc(L / 2, W / 2, 9.15, 0, Math.PI * 2);
  dot(L / 2, W / 2, 0.25);
  const boxW = 40.32;
  const gaW = 18.32;
  const a = Math.acos((16.5 - 11) / 9.15);
  rect(0, (W - boxW) / 2, 16.5, boxW);
  rect(L - 16.5, (W - boxW) / 2, 16.5, boxW);
  rect(0, (W - gaW) / 2, 5.5, gaW);
  rect(L - 5.5, (W - gaW) / 2, 5.5, gaW);
  dot(11, W / 2, 0.22);
  dot(L - 11, W / 2, 0.22);
  arc(11, W / 2, 9.15, -a, a);
  arc(L - 11, W / 2, 9.15, Math.PI - a, Math.PI + a);
  arc(0, 0, 1, 0, Math.PI / 2);
  arc(L, 0, 1, Math.PI / 2, Math.PI);
  arc(L, W, 1, Math.PI, Math.PI * 1.5);
  arc(0, W, 1, Math.PI * 1.5, Math.PI * 2);
  return cnv;
}

/** Masque de la zone visible (blanc dedans, noir dehors, bords adoucis). */
export function visibleMaskTexture(polygon, pxPerM = 6) {
  const cw = Math.round((L + 2 * M) * pxPerM);
  const ch = Math.round((W + 2 * M) * pxPerM);
  const src = document.createElement('canvas');
  src.width = cw;
  src.height = ch;
  const g = src.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, cw, ch);
  if (polygon && polygon.length >= 3) {
    g.fillStyle = '#fff';
    g.beginPath();
    polygon.forEach(([x, y], i) => {
      const px = (x + M) * pxPerM;
      const py = (y + M) * pxPerM;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.closePath();
    g.fill();
  } else {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cw, ch);
  }
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const o = out.getContext('2d');
  o.filter = `blur(${Math.round(pxPerM * 1.2)}px)`;
  o.drawImage(src, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function gridTexture(size = 64, step = 8, alpha = 0.55) {
  const cnv = document.createElement('canvas');
  cnv.width = cnv.height = size;
  const g = cnv.getContext('2d');
  g.strokeStyle = `rgba(255,255,255,${alpha})`;
  g.lineWidth = 1;
  for (let i = 0; i <= size; i += step) {
    g.beginPath();
    g.moveTo(i + 0.5, 0);
    g.lineTo(i + 0.5, size);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i + 0.5);
    g.lineTo(size, i + 0.5);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(cnv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function radialTexture(stops) {
  const cnv = document.createElement('canvas');
  cnv.width = cnv.height = 128;
  const g = cnv.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, c] of stops) grd.addColorStop(o, c);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cnv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function dashTexture() {
  const cnv = document.createElement('canvas');
  cnv.width = 64;
  cnv.height = 8;
  const g = cnv.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 38, 8);
  const t = new THREE.CanvasTexture(cnv);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function solidTexture() {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export function chevronTexture() {
  // Tapis blanc avec chevrons rouges : la meilleure option « défile » vers le partenaire.
  const cnv = document.createElement('canvas');
  cnv.width = 96;
  cnv.height = 48;
  const g = cnv.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 96, 48);
  g.strokeStyle = '#da291c';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(38, 12);
  g.lineTo(56, 24);
  g.lineTo(38, 36);
  g.stroke();
  const t = new THREE.CanvasTexture(cnv);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------------------
// Socle du terrain et décor.

export function buildDiorama({ pxPerM = 22, anisotropy = 4 } = {}) {
  const group = new THREE.Group();
  const grassTex = new THREE.CanvasTexture(pitchCanvas(pxPerM));
  grassTex.colorSpace = THREE.SRGBColorSpace;
  grassTex.anisotropy = anisotropy;

  // Le gazon désature et assombrit ce qui est hors de la zone visible (masque injecté).
  const uniforms = {
    visMask: { value: visibleMaskTexture(null) },
    outsideDim: { value: 0 },
  };
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95, metalness: 0 });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.visMask = uniforms.visMask;
    shader.uniforms.outsideDim = uniforms.outsideDim;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D visMask;\nuniform float outsideDim;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float visK = texture2D( visMask, vMapUv ).r;
        vec3 lumK = vec3( dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ) );
        vec3 outsideK = mix( diffuseColor.rgb, lumK, 0.72 ) * 0.74;
        diffuseColor.rgb = mix( diffuseColor.rgb, outsideK, ( 1.0 - visK ) * outsideDim );`,
      );
  };
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(L + 2 * M, W + 2 * M).rotateX(-Math.PI / 2), grassMat);
  grass.receiveShadow = true;
  grass.name = 'grass';
  group.add(grass);

  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(L + 2 * M, 0.7, W + 2 * M),
    new THREE.MeshStandardMaterial({ color: C.soil, roughness: 1 }),
  );
  soil.position.y = -0.35 - 0.12; // dessus 12 cm sous le gazon : pas de scintillement
  soil.receiveShadow = true;
  group.add(soil);

  const plinth = new THREE.Mesh(
    new RoundedBoxGeometry(L + 2 * M + 2.4, 3.2, W + 2 * M + 2.4, 4, 0.9),
    new THREE.MeshStandardMaterial({ color: C.plinth, roughness: 0.85 }),
  );
  plinth.position.y = -0.7 - 1.6 + 0.02;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: C.table, roughness: 1 }),
  );
  table.position.y = -3.9;
  table.receiveShadow = true;
  group.add(table);

  group.add(buildGoal(0, -1));
  group.add(buildGoal(L, 1));
  for (const [x, y] of [[0, 0], [L, 0], [0, W], [L, W]]) group.add(cornerFlag(x, y));
  group.add(boards());
  return { group, grass, uniforms };
}

function buildGoal(xLine, dir) {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const r = 0.09;
  const H = 2.44;
  const half = 7.32 / 2;
  const depth = 2.0;
  const post = new THREE.CylinderGeometry(r, r, H, 10);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(post, white);
    p.position.copy(toWorld(xLine, W / 2 + s * half, H / 2));
    p.castShadow = true;
    g.add(p);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 7.32 + 2 * r, 10), white);
  bar.rotation.x = Math.PI / 2;
  bar.position.copy(toWorld(xLine, W / 2, H));
  bar.castShadow = true;
  g.add(bar);
  const net = new THREE.MeshBasicMaterial({
    map: gridTexture(),
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  net.map.repeat.set(6, 4);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(7.32, H), net);
  back.position.copy(toWorld(xLine + dir * depth, W / 2, H / 2));
  back.rotation.y = Math.PI / 2;
  g.add(back);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(depth, 7.32), net);
  top.rotation.x = -Math.PI / 2;
  top.position.copy(toWorld(xLine + (dir * depth) / 2, W / 2, H));
  g.add(top);
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(depth, H), net);
    side.position.copy(toWorld(xLine + (dir * depth) / 2, W / 2 + s * half, H / 2));
    g.add(side);
  }
  return g;
}

function cornerFlag(x, y) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8),
    new THREE.MeshStandardMaterial({ color: 0xf7f7f2, roughness: 0.5 }),
  );
  pole.position.copy(toWorld(x, y, 0.85));
  pole.castShadow = true;
  g.add(pole);
  const flag = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.42),
    new THREE.MeshStandardMaterial({ color: C.red, side: THREE.DoubleSide, roughness: 0.8 }),
  );
  flag.position.copy(toWorld(x, y, 1.48)).add(new THREE.Vector3(0.3, 0, 0));
  flag.castShadow = true;
  g.add(flag);
  return g;
}

function boards() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: C.board, roughness: 0.7 });
  const top = new THREE.MeshStandardMaterial({ color: C.boardTop, roughness: 0.7 });
  const add = (x, y, len, alongX) => {
    const geo = alongX ? new THREE.BoxGeometry(len, 0.9, 0.14) : new THREE.BoxGeometry(0.14, 0.9, len);
    const b = new THREE.Mesh(geo, mat);
    b.position.copy(toWorld(x, y, 0.45));
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
    const capGeo = alongX ? new THREE.BoxGeometry(len, 0.06, 0.16) : new THREE.BoxGeometry(0.16, 0.06, len);
    const cap = new THREE.Mesh(capGeo, top);
    cap.position.copy(toWorld(x, y, 0.93));
    g.add(cap);
  };
  add(L / 2, -4.2, 92, true);
  add(L / 2, W + 4.2, 92, true);
  add(-4.4, 12, 18, false);
  add(-4.4, W - 12, 18, false);
  add(L + 4.4, 12, 18, false);
  add(L + 4.4, W - 12, 18, false);
  return g;
}

// ---------------------------------------------------------------------------------------
// Figurines.

const GEO = (() => {
  const base = new THREE.CylinderGeometry(0.42, 0.47, 0.09, 28).translate(0, 0.045, 0);
  const legL = new THREE.CylinderGeometry(0.075, 0.068, 0.62, 10).translate(-0.11, 0.09 + 0.31, 0);
  const legR = legL.clone().translate(0.22, 0, 0);
  const shorts = new THREE.CylinderGeometry(0.205, 0.235, 0.27, 16).translate(0, 0.84, 0);
  const torso = new THREE.CapsuleGeometry(0.215, 0.42, 6, 16).translate(0, 1.15, 0);
  const band = new THREE.CylinderGeometry(0.222, 0.222, 0.075, 24, 1, true).translate(0, 1.22, 0);
  const head = new THREE.SphereGeometry(0.152, 20, 14).translate(0, 1.72, 0);
  const legs = mergeGeometries([legL, legR]);
  const ghost = mergeGeometries([base, legL, legR, shorts, torso, head].map((g) => g.clone().toNonIndexed()));
  return { base, legs, shorts, torso, band, head, ghost };
})();

const matCache = new Map();
function mat(color, opts = {}) {
  const key = `${color}-${JSON.stringify(opts)}`;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, ...opts }));
  }
  return matCache.get(key);
}

export function kitFor(p) {
  if (p.keeper) return p.teammate ? KITS.keeperOwn : KITS.keeperOpp;
  return p.teammate ? KITS.psg : KITS.opp;
}

/** Figurine low-poly : socle, jambes, short, maillot avec bande, tête. */
export function figurine(kit) {
  const g = new THREE.Group();
  const parts = [
    [GEO.base, mat(0xf2f4f7, { roughness: 0.45 })],
    [GEO.legs, mat(kit.socks)],
    [GEO.shorts, mat(kit.shorts)],
    [GEO.torso, mat(kit.shirt)],
    [GEO.band, mat(kit.band, { side: THREE.DoubleSide })],
    [GEO.head, mat(0xe3d9cc, { roughness: 0.55 })],
  ];
  for (const [geo, m] of parts) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  g.scale.setScalar(FIG);
  return g;
}

const ghostMats = {
  mate: new THREE.MeshStandardMaterial({ color: C.ghost, transparent: true, opacity: 0.5, roughness: 0.6, depthWrite: false }),
  opp: new THREE.MeshStandardMaterial({ color: C.ghostOpp, transparent: true, opacity: 0.36, roughness: 0.6, depthWrite: false }),
};

export function ghostFigurine(isMate) {
  const m = new THREE.Mesh(GEO.ghost, isMate ? ghostMats.mate : ghostMats.opp);
  m.scale.setScalar(FIG);
  m.renderOrder = 3;
  return m;
}

// ---------------------------------------------------------------------------------------
// Marqueurs au sol.

export function flatRing(inner, outer, color, opacity = 1, y = 0.04) {
  const m = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 64).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
  m.position.y = y;
  m.renderOrder = 2;
  return m;
}

export function halo(radius, color = 'rgba(255,255,255,0.55)') {
  const tex = radialTexture([
    [0, color],
    [0.55, color.replace(/[\d.]+\)$/, '0.22)')],
    [1, color.replace(/[\d.]+\)$/, '0)')],
  ]);
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  m.position.y = 0.03;
  m.renderOrder = 1;
  return m;
}

export function dashedRing(radius, color, opacity = 0.7, dashes = 22, width = 0.14) {
  const parts = [];
  const step = (Math.PI * 2) / dashes;
  for (let i = 0; i < dashes; i++) {
    parts.push(new THREE.RingGeometry(radius - width / 2, radius + width / 2, 6, 1, i * step, step * 0.55));
  }
  const geo = mergeGeometries(parts).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.position.y = 0.045;
  m.renderOrder = 2;
  return m;
}

// ---------------------------------------------------------------------------------------
// Arcs de passe (réels), pointillés et flèches.

export function passCurve(from, to, lift = 1) {
  const a = toWorld(from[0], from[1], 0.35);
  const b = toWorld(to[0], to[1], 0.35);
  const len = a.distanceTo(b);
  const mid = a.clone().lerp(b, 0.5);
  mid.y = (1.0 + 0.085 * len) * lift;
  return new THREE.QuadraticBezierCurve3(a, mid, b);
}

/** Tube le long d'une courbe, avec tête de flèche ; `setProgress(t)` le dessine de 0 à 1. */
export function arcMesh(curve, { color = C.ink, radius = 0.09, opacity = 0.9, arrow = true } = {}) {
  const group = new THREE.Group();
  const tubular = 80;
  const radial = 8;
  const geo = new THREE.TubeGeometry(curve, tubular, radius, radial, false);
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const tube = new THREE.Mesh(geo, material);
  tube.renderOrder = 4;
  group.add(tube);
  let head = null;
  if (arrow) {
    head = new THREE.Mesh(new THREE.ConeGeometry(radius * 3.4, radius * 10, 16), material);
    head.renderOrder = 4;
    group.add(head);
  }
  const total = geo.index.count;
  const per = radial * 6;
  group.userData.setProgress = (t) => {
    const k = Math.max(0, Math.min(1, t));
    geo.setDrawRange(0, Math.floor(k * tubular) * per);
    if (head) {
      head.visible = k > 0.02;
      const u = Math.max(0.001, k);
      const p = curve.getPointAt(Math.min(1, u));
      const tan = curve.getTangentAt(Math.min(1, u)).normalize();
      head.position.copy(p);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
    }
  };
  group.userData.material = material;
  group.userData.total = total;
  group.userData.setProgress(1);
  return group;
}

/** Pointillés (petites sphères) le long d'une courbe, avec flèche optionnelle. */
export function dottedCurve(curve, { color = C.ink, opacity = 0.85, spacing = 0.9, size = 0.13, arrow = false } = {}) {
  const group = new THREE.Group();
  const len = curve.getLength();
  const n = Math.max(2, Math.floor(len / spacing));
  const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 10, 8), material, n);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt(arrow ? (i / n) * 0.96 : i / (n - 1));
    m4.makeTranslation(p.x, p.y, p.z);
    inst.setMatrixAt(i, m4);
  }
  inst.renderOrder = 4;
  group.add(inst);
  if (arrow) {
    const head = new THREE.Mesh(new THREE.ConeGeometry(size * 2.6, size * 7, 14), material);
    head.position.copy(curve.getPointAt(1));
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangentAt(1).normalize());
    head.renderOrder = 4;
    group.add(head);
  }
  group.userData.material = material;
  return group;
}

export function groundLine(from, to) {
  return new THREE.LineCurve3(toWorld(from[0], from[1], 0.12), toWorld(to[0], to[1], 0.12));
}

// ---------------------------------------------------------------------------------------
// Rubans de lignes de passe (plan unitaire orienté et étiré).

const RIBBON_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

export function ribbon(material) {
  const m = new THREE.Mesh(RIBBON_GEO, material);
  m.renderOrder = 2;
  m.position.y = 0.05;
  return m;
}

/** Pose un ruban de A vers B (coordonnées terrain), raccourci de `trim` mètres aux deux bouts. */
export function placeRibbon(mesh, A, B, width, trim = 1.1, y = 0.05) {
  const dx = B[0] - A[0];
  const dz = B[1] - A[1];
  const len = Math.hypot(dx, dz);
  const ux = dx / (len || 1);
  const uz = dz / (len || 1);
  const t0 = Math.min(trim, len * 0.3);
  const t1 = Math.min(trim, len * 0.3);
  const a = [A[0] + ux * t0, A[1] + uz * t0];
  const b = [B[0] - ux * t1, B[1] - uz * t1];
  const l = Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1]));
  const mid = toWorld((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, y);
  mesh.position.copy(mid);
  mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
  mesh.scale.set(l, 1, width);
  return l;
}

// ---------------------------------------------------------------------------------------
// Zone idéale : champ doux posé au sol.

export function zoneTexture(zone, max) {
  const n = zone.n;
  const size = 2 * n + 1;
  const small = document.createElement('canvas');
  small.width = small.height = size;
  const s = small.getContext('2d');
  const img = s.createImageData(size, size);
  for (const c of zone.cells) {
    if (!c.valid || c.value <= 0) continue;
    const k = c.value / Math.max(1, max);
    const px = c.i + n;
    const py = c.j + n;
    const o = (py * size + px) * 4;
    // Rampe or pâle -> ambre, opaque : lisible sur la pelouse verte.
    img.data[o] = 255;
    img.data[o + 1] = Math.round(222 - 52 * k);
    img.data[o + 2] = Math.round(110 - 90 * k);
    img.data[o + 3] = Math.round(70 + 165 * k);
  }
  s.putImageData(img, 0, 0);
  const res = 256;
  const big = document.createElement('canvas');
  big.width = big.height = res;
  const g = big.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.filter = 'blur(7px)';
  const pad = res / size / 2;
  g.drawImage(small, -pad * 0.0, -pad * 0.0, res, res);
  g.filter = 'none';
  // Bord circulaire adouci.
  g.globalCompositeOperation = 'destination-in';
  const grd = g.createRadialGradient(res / 2, res / 2, res * 0.38, res / 2, res / 2, res * 0.5);
  grd.addColorStop(0, 'rgba(0,0,0,1)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, res, res);
  const tex = new THREE.CanvasTexture(big);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function zoneMesh(zone, max) {
  const side = (2 * zone.n + 1) * zone.step;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(side, side).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: zoneTexture(zone, max),
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    }),
  );
  m.position.copy(toWorld(zone.center[0], zone.center[1], 0.03));
  m.renderOrder = 1;
  return m;
}
