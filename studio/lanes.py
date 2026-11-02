"""Lignes de passe : modèle « temps d'interception », identique à web/js/lanes.js.

Le ballon part du porteur à vitesse constante ; le receveur vient au-devant du ballon. On parcourt
la trajectoire tous les `sampleStep` mètres : un adversaire coupe la ligne en un point s'il y arrive
au plus tard avec le ballon ET strictement avant le receveur. Physique simplifiée inspirée de
Spearman et al. (2017), « Physics-Based Modeling of Pass Probabilities in Soccer ».

Le même calcul tourne dans la maquette (JavaScript) ; tests/test_lanes.py vérifie la parité des
deux implémentations sur toutes les scènes publiées.
"""
from __future__ import annotations

import math
from typing import Dict, Iterable, List, Sequence, Tuple

Point = Tuple[float, float]

PARAMS: Dict[str, float] = {
    "vBall": 15,          # m/s, vitesse du ballon
    "vPlayer": 6,         # m/s, vitesse de course d'un joueur
    "reaction": 0.25,     # s, temps de réaction
    "controlRadius": 1.2,  # m, rayon d'intervention d'un joueur
    "sampleStep": 0.5,    # m, pas d'échantillonnage le long de la trajectoire
    "forwardMin": 3,      # m, gain minimal pour une ligne « vers l'avant »
    "breakMin": 2,        # adversaires éliminés pour une passe « entre les lignes »
    "maxPass": 40,        # m, au-delà ce n'est plus une passe au sol courte ou moyenne
    "sideBand": 6,        # m, écart latéral en deçà duquel l'option est « dans l'axe »
}


def time_to_reach(dist: float, p: Dict[str, float] = PARAMS) -> float:
    """Temps (s) pour qu'un joueur situé à `dist` mètres intervienne."""
    return p["reaction"] + max(0.0, dist - p["controlRadius"]) / p["vPlayer"]


def lane_open(a: Point, t: Point, opponents: Sequence[Point], p: Dict[str, float] = PARAMS) -> bool:
    """La passe A -> T arrive-t-elle sans qu'un adversaire ne la coupe ?"""
    vx, vy = t[0] - a[0], t[1] - a[1]
    length = math.sqrt(vx * vx + vy * vy)
    if length < 1e-9:
        return True
    steps = max(1, math.ceil(length / p["sampleStep"]))
    for k in range(steps + 1):
        s = length * k / steps
        px, py = a[0] + vx * k / steps, a[1] + vy * k / steps
        t_ball = s / p["vBall"]
        t_recv = time_to_reach(length - s, p)
        for o in opponents:
            dx, dy = o[0] - px, o[1] - py
            t_opp = time_to_reach(math.sqrt(dx * dx + dy * dy), p)
            if t_opp <= t_ball and t_opp < t_recv:
                return False
    return True


def bypassed(a: Point, t: Point, outfield: Iterable[Point]) -> int:
    """Adversaires de champ éliminés par la passe A -> T, à la façon du « Packing »."""
    return sum(1 for o in outfield if a[0] < o[0] <= t[0])


def forward_lanes(players: Sequence[dict], receiver: Point, p: Dict[str, float] = PARAMS) -> List[dict]:
    """Lignes vers l'avant depuis le receveur, vers chaque partenaire visible, avec leur statut."""
    opponents = [(q["x"], q["y"]) for q in players if not q["teammate"]]
    outfield = [(q["x"], q["y"]) for q in players if not q["teammate"] and not q.get("keeper")]
    lanes = []
    for q in players:
        if not q["teammate"] or q.get("actor"):
            continue
        target = (q["x"], q["y"])
        progress = target[0] - receiver[0]
        dx, dy = target[0] - receiver[0], target[1] - receiver[1]
        if progress < p["forwardMin"] or math.sqrt(dx * dx + dy * dy) > p["maxPass"]:
            continue
        lanes.append({"target": target, "progress": progress, "open": lane_open(receiver, target, opponents, p),
                      "bypassed": bypassed(receiver, target, outfield)})
    return lanes


def played_forward(out: dict, p: Dict[str, float] = PARAMS) -> bool:
    """L'action suivante est-elle une passe vers l'avant (gain d'au moins `forwardMin`) ?"""
    return bool(out) and out["type"] == "Pass" and out["to"][0] - out["from"][0] >= p["forwardMin"]


def forward_option_use(situations: Iterable) -> Dict[str, object]:
    """Réceptions où au moins une ligne vers l'avant était ouverte, et part de celles jouées vers l'avant.

    `situations` : objets avec `players`, `receiver` et `ball_out` (studio.situations.Situation).
    """
    total = with_open = played = 0
    for s in situations:
        total += 1
        if any(lane["open"] for lane in forward_lanes(s.players, s.receiver)):
            with_open += 1
            if played_forward(s.ball_out):
                played += 1
    return {"receptions": total, "with_open_forward_lane": with_open, "played_forward": played,
            "share": round(100 * played / with_open, 1) if with_open else None}
