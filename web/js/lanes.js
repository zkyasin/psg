// Lignes de passe : modèle « temps d'interception ».
// Physique simplifiée, inspirée de Spearman et al. (2017), « Physics-Based Modeling of
// Pass Probabilities in Soccer », MIT Sloan Sports Analytics Conference.
//
// Hypothèses, toutes explicites :
//  - passe au sol à vitesse constante (vBall) ;
//  - chaque adversaire réagit après `reaction` secondes, puis court en ligne droite
//    à vPlayer et coupe le ballon dès qu'il arrive à moins de `controlRadius` ;
//  - seules les positions visibles dans le freeze-frame StatsBomb 360 sont connues ;
//  - « Et si » : quand on déplace le receveur, tout le reste est figé.
//
// Les positions sont prises à l'instant de la réception. Elles servent donc telles quelles
// pour les passes que Warren peut jouer ensuite (modèle complet ci-dessous). Pour la passe
// qu'il reçoit, le ballon est déjà arrivé : on la juge coupée seulement si un adversaire se
// trouve à moins de `controlRadius` de sa trajectoire (incomingStatus). À la position réelle,
// la réception est un fait : elle est toujours considérée comme réussie.
//
// Repère : mètres, x de 0 à 105 vers le but adverse, y de 0 à 68 (y = 0 : côté gauche
// de l'équipe qui attaque). Aucun accès au DOM : module testable avec `node --test`.

export const PARAMS = Object.freeze({
  vBall: 15, // m/s, vitesse du ballon
  vPlayer: 6, // m/s, vitesse de course d'un joueur
  reaction: 0.25, // s, temps de réaction
  controlRadius: 1.2, // m, rayon d'intervention d'un joueur
  sampleStep: 0.5, // m, pas d'échantillonnage le long de la trajectoire
  forwardMin: 3, // m, gain minimal pour une ligne « vers l'avant »
  breakMin: 2, // adversaires éliminés pour une passe « entre les lignes »
  maxPass: 40, // m, au-delà ce n'est plus une passe au sol courte ou moyenne
  sideBand: 6, // m, écart latéral en deçà duquel l'option est « dans l'axe »
});

export const PITCH = Object.freeze({ length: 105, width: 68 });

/** Temps (s) pour qu'un joueur situé à `dist` mètres intervienne. */
export function timeToReach(dist, p = PARAMS) {
  return p.reaction + Math.max(0, dist - p.controlRadius) / p.vPlayer;
}

/**
 * Statut d'une ligne de passe A -> T face aux adversaires.
 * Le ballon part de A à vBall ; le receveur, en T, vient au-devant du ballon. On parcourt la
 * trajectoire tous les `sampleStep` mètres : un adversaire coupe la ligne au point P s'il y arrive
 * au plus tard avec le ballon (tOpp <= tBall) ET strictement avant le receveur (tOpp < tRecv).
 * Le premier arrivé contrôle le ballon. Même calcul, à l'identique, dans studio/lanes.py
 * (test de parité Python / JavaScript) : racines carrées explicites, mêmes points d'échantillonnage.
 */
export function laneStatus(A, T, opponents, p = PARAMS) {
  const vx = T[0] - A[0];
  const vy = T[1] - A[1];
  const length = Math.sqrt(vx * vx + vy * vy);
  if (length < 1e-9) return { open: true, length: 0, cutBy: -1, cutAt: null, margin: Infinity };
  const steps = Math.max(1, Math.ceil(length / p.sampleStep));
  let cut = null;
  let margin = Infinity; // > 0 : le ballon ou le receveur passe avant chaque adversaire
  for (let k = 0; k <= steps; k++) {
    const s = (length * k) / steps;
    const px = A[0] + (vx * k) / steps;
    const py = A[1] + (vy * k) / steps;
    const tBall = s / p.vBall;
    const tRecv = timeToReach(length - s, p);
    for (let i = 0; i < opponents.length; i++) {
      const dx = opponents[i][0] - px;
      const dy = opponents[i][1] - py;
      const tOpp = timeToReach(Math.sqrt(dx * dx + dy * dy), p);
      const m = Math.max(tOpp - tBall, tOpp - tRecv);
      if (m < margin) margin = m;
      if (cut === null && tOpp <= tBall && tOpp < tRecv) cut = { i, s, at: [px, py] };
    }
  }
  return {
    open: cut === null,
    length,
    cutBy: cut ? cut.i : -1,
    cutAt: cut ? cut.at : null,
    margin,
  };
}

/** Distance d'un point au segment [A, B], avec le point le plus proche. */
function segmentDistance(O, A, B) {
  const vx = B[0] - A[0];
  const vy = B[1] - A[1];
  const L2 = vx * vx + vy * vy;
  const t = L2 > 0 ? Math.min(1, Math.max(0, ((O[0] - A[0]) * vx + (O[1] - A[1]) * vy) / L2)) : 0;
  const px = A[0] + vx * t;
  const py = A[1] + vy * t;
  return { d: Math.hypot(O[0] - px, O[1] - py), at: [px, py], t };
}

/**
 * Passe reçue P -> C, jugée avec les positions à l'arrivée du ballon : coupée si un
 * adversaire est déjà à moins de `controlRadius` de la trajectoire.
 */
export function incomingStatus(P, C, opponents, p = PARAMS) {
  let cut = null;
  for (let i = 0; i < opponents.length; i++) {
    const r = segmentDistance(opponents[i], P, C);
    if (r.d <= p.controlRadius && (cut === null || r.t < cut.t)) cut = { i, t: r.t, at: r.at };
  }
  return { open: cut === null, cutBy: cut ? cut.i : -1, cutAt: cut ? cut.at : null };
}

/**
 * Adversaires éliminés par une passe A -> T, à la façon du « Packing » :
 * un adversaire (gardien exclu) est éliminé s'il était entre le ballon et son but avant la
 * passe (O.x > A.x) et ne l'est plus après (O.x <= T.x). Seuls les joueurs visibles comptent.
 */
export function bypassed(A, T, outfieldOpponents) {
  let n = 0;
  for (const O of outfieldOpponents) if (O[0] > A[0] && O[0] <= T[0]) n++;
  return n;
}

/** Point dans un polygone (lancer de rayon). */
export function pointInPolygon(pt, poly) {
  if (!poly || poly.length < 3) return true;
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function onPitch(pt) {
  return pt[0] >= 0 && pt[0] <= PITCH.length && pt[1] >= 0 && pt[1] <= PITCH.width;
}

/** Sépare partenaires et adversaires d'une scène (contrat v1). Le receveur est exclu. */
export function prepare(scene) {
  const mates = [];
  const opps = [];
  const outfield = [];
  for (const pl of scene.players) {
    if (pl.actor) continue;
    const pt = [pl.x, pl.y];
    if (pl.teammate) mates.push(pt);
    else {
      opps.push(pt);
      if (!pl.keeper) outfield.push(pt);
    }
  }
  return {
    mates,
    opps,
    outfield,
    passer: scene.ball_in && scene.ball_in.from ? scene.ball_in.from : null,
    real: [scene.receiver.x, scene.receiver.y],
    area: scene.visible_area || null,
  };
}

/** Classement des options : entre les lignes, puis adversaires éliminés, puis gain vers l'avant. */
export function pickBest(lanes) {
  let best = null;
  for (const l of lanes) {
    if (
      best === null ||
      (Number(l.breaksLines) - Number(best.breaksLines) ||
        l.bypassed - best.bypassed ||
        l.progress - best.progress) > 0
    ) {
      best = l;
    }
  }
  return best;
}

/** Évalue toutes les lignes depuis la position A du receveur. */
export function evaluatePosition(A, sit, p = PARAMS) {
  const lanes = sit.mates.map((T, k) => {
    const st = laneStatus(A, T, sit.opps, p);
    const progress = T[0] - A[0];
    const nBy = bypassed(A, T, sit.outfield);
    return {
      k,
      target: T,
      ...st,
      progress,
      forward: progress >= p.forwardMin,
      inRange: st.length <= p.maxPass,
      bypassed: nBy,
      breaksLines: nBy >= p.breakMin,
    };
  });
  const forward = lanes.filter((l) => l.forward && l.inRange);
  const forwardOpen = forward.filter((l) => l.open);
  let nearest = Infinity;
  for (const O of sit.opps) nearest = Math.min(nearest, Math.hypot(O[0] - A[0], O[1] - A[1]));
  const atReal = Math.hypot(A[0] - sit.real[0], A[1] - sit.real[1]) < 0.3;
  const incoming = sit.passer && !atReal ? incomingStatus(sit.passer, A, sit.opps, p) : null;
  return {
    position: A,
    lanes,
    forwardOpen: forwardOpen.length,
    forwardTotal: forward.length,
    openKeys: forwardOpen.map((l) => l.k),
    best: pickBest(forwardOpen),
    nearest,
    timeToPlay: Number.isFinite(nearest) ? timeToReach(nearest, p) : Infinity,
    received: incoming ? incoming.open : true,
    incoming,
    atReal,
  };
}

/** Texte de l'option clé, du point de vue du joueur qui attaque vers x croissant. */
export function describeOption(best, A, p = PARAMS) {
  if (!best) return "Aucune ligne vers l'avant";
  const dy = best.target[1] - A[1];
  const side = dy < -p.sideBand ? 'côté gauche' : dy > p.sideBand ? 'côté droit' : "dans l'axe";
  return `${best.breaksLines ? 'Entre les lignes' : "Vers l'avant"}, ${side}`;
}

/**
 * « Zone idéale » : grille autour de la position réelle. Valeur d'une case = nombre de lignes
 * ouvertes vers l'avant depuis cette case, si la passe du passeur vers la case est elle-même
 * ouverte (incomingStatus) ; sinon 0. Cases hors zone visible ou hors terrain : non évaluées.
 */
export function idealZone(sit, { radius = 10, step = 1 } = {}, p = PARAMS) {
  const [x0, y0] = sit.real;
  const n = Math.round(radius / step);
  const cells = [];
  let max = 0;
  let best = null;
  for (let i = -n; i <= n; i++) {
    for (let j = -n; j <= n; j++) {
      const dx = i * step;
      const dy = j * step;
      const r = Math.hypot(dx, dy);
      if (r > radius + 1e-9) continue;
      const C = [x0 + dx, y0 + dy];
      const valid = onPitch(C) && pointInPolygon(C, sit.area);
      let value = 0;
      let received = false;
      if (valid) {
        received = !sit.passer || r < 0.3 || incomingStatus(sit.passer, C, sit.opps, p).open;
        if (received) value = evaluatePosition(C, sit, p).forwardOpen;
      }
      const cell = { i, j, x: C[0], y: C[1], r, value, valid, received };
      cells.push(cell);
      if (value > max || (value === max && value > 0 && best && r < best.r)) {
        max = value;
        best = cell;
      }
    }
  }
  return { cells, max, best, n, step, radius, center: [x0, y0] };
}

/**
 * Contraint une position glissée : au plus `maxDist` mètres de la position réelle, sur le
 * terrain et dans la zone visible. Si la cible sort de la zone, on garde le dernier point
 * valide sur le segment (recherche par dichotomie).
 */
export function constrain(prev, target, sit, maxDist = 10) {
  const [rx, ry] = sit.real;
  let tx = target[0];
  let ty = target[1];
  const d = Math.hypot(tx - rx, ty - ry);
  if (d > maxDist) {
    tx = rx + ((tx - rx) * maxDist) / d;
    ty = ry + ((ty - ry) * maxDist) / d;
  }
  const ok = (pt) => onPitch(pt) && pointInPolygon(pt, sit.area);
  if (ok([tx, ty])) return [tx, ty];
  let a = ok(prev) ? prev : sit.real;
  let b = [tx, ty];
  for (let it = 0; it < 20; it++) {
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (ok(mid)) a = mid;
    else b = mid;
  }
  return a;
}

/** Ensembles de lignes vers l'avant ouvertes / fermées entre deux évaluations. */
export function diffOpen(before, after) {
  const b = new Set(before.openKeys);
  const a = new Set(after.openKeys);
  return {
    opened: [...a].filter((k) => !b.has(k)).length,
    closed: [...b].filter((k) => !a.has(k)).length,
  };
}
