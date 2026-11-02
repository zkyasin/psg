// Tests du modèle de lignes de passe. Lancer : node --test web/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  PARAMS,
  timeToReach,
  laneStatus,
  incomingStatus,
  bypassed,
  pointInPolygon,
  prepare,
  evaluatePosition,
  describeOption,
  idealZone,
  constrain,
  diffOpen,
} from '../js/lanes.js';

const A = [50, 34];
const T = [70, 34]; // 20 m droit devant

test('ligne sans adversaire : ouverte', () => {
  const st = laneStatus(A, T, []);
  assert.equal(st.open, true);
  assert.equal(st.length, 20);
});

test('adversaire sur la ligne à mi-chemin : coupée avant que le ballon ne lui arrive', () => {
  const st = laneStatus(A, T, [[60, 34]]);
  assert.equal(st.open, false);
  assert.equal(st.cutBy, 0);
  // Premier point où il arrive avant le ballon : s = 7,5 m (tOpp 0,467 s <= tBall 0,5 s).
  assert.deepEqual(st.cutAt, [57.5, 34]);
});

test('seuil du modèle à mi-chemin : 3 m de la ligne la coupent, 5 m non', () => {
  // À s = 10 m : tBall = 0,667 s ; il faut d <= 1,2 + 6 * (0,667 - 0,25) = 3,7 m.
  assert.equal(laneStatus(A, T, [[60, 37]]).open, false);
  assert.equal(laneStatus(A, T, [[60, 39]]).open, true);
});

test('adversaire en avance sur la trajectoire : coupe même à 4 m de côté, avant le receveur', () => {
  const st = laneStatus(A, T, [[66, 38]]);
  assert.equal(st.open, false);
  assert.ok(st.cutAt[0] > 60 && st.cutAt[0] < 70);
});

test('adversaire derrière le passeur : ne coupe pas', () => {
  assert.equal(laneStatus(A, T, [[45, 34.5]]).open, true);
});

test('adversaire au marquage, plus loin du ballon que le receveur : ligne ouverte', () => {
  assert.equal(laneStatus(A, T, [[71, 34]]).open, true);
  assert.equal(laneStatus(A, T, [[72, 36]]).open, true);
});

test('adversaire entre le receveur et le ballon, tout près : ligne coupée', () => {
  assert.equal(laneStatus(A, T, [[68.5, 34]]).open, false);
});

test('passe reçue : jugée à l’arrivée du ballon (rayon de contrôle)', () => {
  const P = [40, 34];
  const Cc = [55, 34];
  assert.equal(incomingStatus(P, Cc, [[47, 35]]).open, false); // à 1 m de la trajectoire
  assert.equal(incomingStatus(P, Cc, [[47, 36]]).open, true); // à 2 m
  assert.equal(incomingStatus(P, Cc, [[56, 34]]).open, false); // déjà sur le point de réception
});

test('position réelle : la réception a eu lieu', () => {
  const sit = prepare({
    receiver: { x: 50, y: 34 },
    ball_in: { from: [40, 34], to: [50, 34] },
    visible_area: null,
    players: [
      { x: 50, y: 34, teammate: true, actor: true, keeper: false },
      { x: 50.5, y: 34, teammate: false, actor: false, keeper: false },
    ],
  });
  assert.equal(evaluatePosition(sit.real, sit).received, true);
  assert.equal(evaluatePosition([45, 34], sit).received, true);
  assert.equal(evaluatePosition([50.8, 34.2], sit).received, false);
});

test("temps d'intervention", () => {
  assert.equal(timeToReach(0), PARAMS.reaction);
  assert.ok(Math.abs(timeToReach(7.2) - (0.25 + 6 / 6)) < 1e-12);
});

test('adversaires éliminés (définition « Packing »)', () => {
  const opps = [
    [55, 20], // entre les deux : éliminé
    [65, 50], // entre les deux : éliminé
    [75, 34], // derrière le receveur : non
    [45, 34], // derrière le passeur : non
  ];
  assert.equal(bypassed(A, T, opps), 2);
});

test('point dans polygone', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(pointInPolygon([5, 5], sq), true);
  assert.equal(pointInPolygon([15, 5], sq), false);
  assert.equal(pointInPolygon([5, 5], null), true);
});

const tiny = {
  receiver: { x: 50, y: 34 },
  ball_in: { from: [40, 34], to: [50, 34] },
  visible_area: [[20, 0], [90, 0], [90, 68], [20, 68]],
  players: [
    { x: 50, y: 34, teammate: true, actor: true, keeper: false },
    { x: 40, y: 34, teammate: true, actor: false, keeper: false }, // passeur
    { x: 70, y: 34, teammate: true, actor: false, keeper: false }, // devant, axe
    { x: 68, y: 20, teammate: true, actor: false, keeper: false }, // devant, côté gauche
    { x: 60, y: 34, teammate: false, actor: false, keeper: false }, // coupe l'axe
    { x: 63, y: 30, teammate: false, actor: false, keeper: false },
    { x: 104, y: 34, teammate: false, actor: false, keeper: true },
  ],
};

test('prepare : receveur exclu, gardien exclu des éliminés', () => {
  const sit = prepare(tiny);
  assert.equal(sit.mates.length, 3);
  assert.equal(sit.opps.length, 3);
  assert.equal(sit.outfield.length, 2);
  assert.deepEqual(sit.real, [50, 34]);
  assert.deepEqual(sit.passer, [40, 34]);
});

test('évaluation : lignes vers l’avant, meilleure option, pression', () => {
  const sit = prepare(tiny);
  const ev = evaluatePosition(sit.real, sit);
  assert.equal(ev.forwardTotal, 2);
  const axis = ev.lanes.find((l) => l.target[0] === 70);
  assert.equal(axis.open, false);
  assert.equal(ev.received, true);
  assert.ok(Math.abs(ev.nearest - Math.hypot(10, 0)) < 1e-9);
  const left = ev.lanes.find((l) => l.target[1] === 20);
  if (left.open) {
    assert.equal(ev.best.k, left.k);
    assert.match(describeOption(ev.best, sit.real), /côté gauche$/);
  } else {
    assert.equal(ev.best, null);
    assert.equal(describeOption(ev.best, sit.real), "Aucune ligne vers l'avant");
  }
});

test('zone idéale : grille bornée au rayon, max >= valeur réelle', () => {
  const sit = prepare(tiny);
  const z = idealZone(sit, { radius: 10, step: 1 });
  assert.ok(z.cells.every((c) => c.r <= 10 + 1e-9));
  const center = z.cells.find((c) => c.i === 0 && c.j === 0);
  assert.ok(z.max >= center.value);
  assert.equal(z.cells.length, 317); // points entiers dans un disque de rayon 10
});

test('contrainte de déplacement : rayon 10 m et zone visible', () => {
  const sit = prepare(tiny);
  const far = constrain(sit.real, [80, 34], sit, 10);
  assert.ok(Math.abs(Math.hypot(far[0] - 50, far[1] - 34) - 10) < 1e-9);
  const outside = constrain(sit.real, [50, 34 + 9], { ...sit, area: [[40, 20], [60, 20], [60, 38], [40, 38]] }, 10);
  assert.ok(outside[1] <= 38 + 1e-6 && outside[1] > 37.9);
});

test('diffOpen : lignes ouvertes / fermées', () => {
  assert.deepEqual(diffOpen({ openKeys: [1, 2] }, { openKeys: [2, 3, 4] }), { opened: 2, closed: 1 });
});

test('échantillon : contrat v1 respecté et modèle exécutable', () => {
  const path = fileURLToPath(new URL('../data/sample_scene.json', import.meta.url));
  const doc = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(doc.version, 1);
  assert.ok(doc.scenes.length >= 1);
  for (const s of doc.scenes) {
    for (const k of ['id', 'match', 'event_id', 'period', 'minute', 'second', 'receiver', 'under_pressure', 'players', 'visible_area', 'ball_in', 'ball_out', 'twins']) {
      assert.ok(k in s, `champ manquant : ${k}`);
    }
    assert.equal(s.players.filter((p) => p.actor).length, 1);
    for (const p of s.players) {
      assert.ok(p.x >= -1 && p.x <= 106 && p.y >= -1 && p.y <= 69, 'coordonnées en mètres 105 x 68');
    }
    const sit = prepare(s);
    const ev = evaluatePosition(sit.real, sit);
    assert.ok(ev.forwardOpen <= ev.forwardTotal);
    for (const t of s.twins) {
      for (const k of ['player', 'team', 'match', 'event_id', 'minute', 'second', 'distance', 'mirrored', 'players_aligned', 'visible_area_aligned', 'ball_in_aligned', 'ball_out_aligned', 'validated']) {
        assert.ok(k in t, `champ jumeau manquant : ${k}`);
      }
      const actor = t.players_aligned.find((p) => p.actor);
      assert.ok(Math.hypot(actor.x - s.receiver.x, actor.y - s.receiver.y) < 0.05, 'jumeau aligné sur le receveur');
    }
  }
});
