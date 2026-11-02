"""Recherche de « jumeaux » : les situations de pros les plus proches d'une situation donnée.

Chaque réception est résumée par une empreinte centrée sur le receveur :
les adversaires et partenaires proches (positions relatives), la position
sur le terrain, la pression et la direction de la passe reçue. Deux empreintes
se comparent en appariant les joueurs un à un (algorithme hongrois) : un
joueur sans équivalent coûte une pénalité, réduite si son absence s'explique
par le cadre de la caméra (hors de la zone visible de l'autre photo).
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Dict, List, Optional, Sequence, Tuple

from .assignment import hungarian
from .pitch import Point, angle_gap, contains, distance, heading, mirror
from .situations import Situation

K_OPPONENTS = 6         # adversaires retenus autour du receveur
K_TEAMMATES = 4         # partenaires retenus autour du receveur
RADIUS = 25.0           # m : au-delà, un joueur ne compte pas dans l'empreinte
MAX_SHIFT = 15.0        # m : préfiltre, les deux receveurs à moins de 15 m l'un de l'autre
CLOSENESS_SCALE = 10.0  # m : un joueur à 10 m pèse deux fois moins qu'un joueur au contact
UNMATCHED = 8.0         # pénalité (m) d'un joueur sans équivalent
OUT_OF_VIEW = 0.35      # facteur de pénalité si l'absence tient au cadre de la caméra
PRESSURE_CAP = 10.0     # m : écart maximal compté sur la distance au plus proche adversaire
UNKNOWN_ANGLE = math.pi / 2

WEIGHTS = {"location": 0.4, "opponents": 1.0, "teammates": 0.6, "angle": 2.5, "pressure": 0.5, "mirror": 0.75}


@dataclass(frozen=True)
class Neighbour:
    dx: float
    dy: float
    weight: float  # proximité au receveur, dans ]0, 1]


@dataclass(frozen=True)
class Signature:
    """Empreinte d'une situation, éventuellement vue en miroir."""

    location: Point
    opponents: Tuple[Neighbour, ...]
    teammates: Tuple[Neighbour, ...]
    nearest_opponent: float
    pass_angle: Optional[float]
    visible_area: Tuple[Point, ...]
    mirrored: bool


@dataclass(frozen=True)
class Distance:
    """Distance entre deux situations et le détail de ses termes (déjà pondérés)."""

    total: float
    location: float
    opponents: float
    teammates: float
    angle: float
    pressure: float
    mirror: float

    def as_dict(self) -> Dict[str, float]:
        return {k: round(getattr(self, k), 2) for k in
                ("total", "location", "opponents", "teammates", "angle", "pressure", "mirror")}


@dataclass(frozen=True)
class Twin:
    situation: Situation
    distance: Distance
    mirrored: bool


def closeness(d: float) -> float:
    return 1.0 / (1.0 + d / CLOSENESS_SCALE)


def signature(s: Situation, mirrored: bool = False) -> Signature:
    """Empreinte de la situation s (en miroir si demandé)."""
    flip: Callable[[Point], Point] = mirror if mirrored else (lambda p: p)
    rx, ry = flip(s.receiver)
    opponents, teammates = [], []
    for p in s.players:
        if p["actor"]:
            continue
        x, y = flip((p["x"], p["y"]))
        d = math.hypot(x - rx, y - ry)
        if d <= RADIUS:
            (teammates if p["teammate"] else opponents).append((d, x - rx, y - ry))
    opponents.sort()
    teammates.sort()
    angle = None
    if s.ball_in.get("known"):
        a, b = flip(s.ball_in["from"]), flip(s.ball_in["to"])
        if distance(a, b) > 0.5:
            angle = heading(a, b)
    return Signature(
        location=(rx, ry),
        opponents=tuple(Neighbour(dx, dy, closeness(d)) for d, dx, dy in opponents[:K_OPPONENTS]),
        teammates=tuple(Neighbour(dx, dy, closeness(d)) for d, dx, dy in teammates[:K_TEAMMATES]),
        nearest_opponent=min(s.nearest_opponent, RADIUS),
        pass_angle=angle,
        visible_area=tuple(flip(p) for p in s.visible_area),
        mirrored=mirrored)


def _absence_penalty(p: Neighbour, other: Signature) -> float:
    """Coût d'un joueur sans équivalent : plein si l'endroit était filmé dans l'autre photo."""
    spot = (other.location[0] + p.dx, other.location[1] + p.dy)
    seen = contains(other.visible_area, spot) if len(other.visible_area) >= 3 else True
    return UNMATCHED * p.weight * (1.0 if seen else OUT_OF_VIEW)


def matching_cost(a: Sequence[Neighbour], b: Sequence[Neighbour], sig_a: Signature, sig_b: Signature) -> float:
    """Coût de l'appariement optimal entre deux groupes de joueurs (hongrois)."""
    n, m = len(a), len(b)
    size = max(n, m)
    if size == 0:
        return 0.0
    miss_a = [_absence_penalty(p, sig_b) for p in a]
    miss_b = [_absence_penalty(q, sig_a) for q in b]
    matrix = []
    for i in range(size):
        row = []
        for j in range(size):
            if i < n and j < m:
                p, q = a[i], b[j]
                pair = math.hypot(p.dx - q.dx, p.dy - q.dy) * (p.weight + q.weight) / 2
                row.append(min(pair, miss_a[i] + miss_b[j]))  # apparier ne coûte jamais plus qu'ignorer
            elif i < n:
                row.append(miss_a[i])
            elif j < m:
                row.append(miss_b[j])
            else:
                row.append(0.0)
        matrix.append(row)
    return hungarian(matrix)[0]


def _context_terms(a: Signature, b: Signature) -> Tuple[float, float, float, float]:
    """Termes bon marché (position, angle, pression, miroir), déjà pondérés."""
    location = WEIGHTS["location"] * distance(a.location, b.location)
    if a.pass_angle is None or b.pass_angle is None:
        gap = UNKNOWN_ANGLE
    else:
        gap = angle_gap(a.pass_angle, b.pass_angle)
    angle = WEIGHTS["angle"] * gap
    pressure = WEIGHTS["pressure"] * min(abs(a.nearest_opponent - b.nearest_opponent), PRESSURE_CAP)
    mirror_cost = WEIGHTS["mirror"] if a.mirrored != b.mirrored else 0.0
    return location, angle, pressure, mirror_cost


def situation_distance(a: Signature, b: Signature) -> Distance:
    location, angle, pressure, mirror_cost = _context_terms(a, b)
    opponents = WEIGHTS["opponents"] * matching_cost(a.opponents, b.opponents, a, b)
    teammates = WEIGHTS["teammates"] * matching_cost(a.teammates, b.teammates, a, b)
    total = location + opponents + teammates + angle + pressure + mirror_cost
    return Distance(total, location, opponents, teammates, angle, pressure, mirror_cost)


class TwinIndex:
    """Bibliothèque de situations de pros, interrogeable par ressemblance."""

    def __init__(self, pool: Sequence[Situation]):
        self.pool = list(pool)
        self.signatures = [(signature(s, False), signature(s, True)) for s in self.pool]

    def search(self, query: Situation, k: int = 3, exclude_same_match: bool = True) -> List[Twin]:
        """Les k situations les plus proches, de k joueurs différents si possible.

        Préfiltre : même indicateur de pression StatsBomb et receveurs à moins
        de MAX_SHIFT mètres (miroir compris). Les situations retenues sont évaluées par
        borne inférieure croissante : on s'arrête dès que la borne dépasse le
        k-ième meilleur score, ce qui garantit le même résultat qu'un calcul
        exhaustif.
        """
        q = signature(query)
        candidates = []
        for idx, pair in enumerate(self.signatures):
            other = self.pool[idx]
            if other.under_pressure != query.under_pressure:
                continue
            if exclude_same_match and other.match_id == query.match_id:
                continue
            for sig in pair:
                if distance(q.location, sig.location) <= MAX_SHIFT:
                    candidates.append((sum(_context_terms(q, sig)), idx, sig.mirrored))
        candidates.sort(key=lambda c: c[0])

        best: Dict[int, Tuple[float, int, bool, Distance]] = {}
        evaluated: List[Tuple[float, int, bool, Distance]] = []
        threshold = math.inf
        for bound, idx, mirrored in candidates:
            if bound >= threshold:
                break
            d = situation_distance(q, self.signatures[idx][1 if mirrored else 0])
            row = (d.total, idx, mirrored, d)
            evaluated.append(row)
            player = self.pool[idx].player_id
            if player not in best or d.total < best[player][0]:
                best[player] = row
                if len(best) >= k:
                    threshold = sorted(r[0] for r in best.values())[k - 1]

        chosen = sorted(best.values(), key=lambda r: r[0])[:k]
        if len(chosen) < k:  # pas assez de joueurs différents : on complète
            taken = {r[1] for r in chosen}
            for row in sorted(evaluated, key=lambda r: r[0]):
                if len(chosen) == k:
                    break
                if row[1] not in taken:
                    chosen.append(row)
                    taken.add(row[1])
        return [Twin(self.pool[idx], d, mirrored) for _, idx, mirrored, d in chosen]


def aligner(twin: Twin, target: Point) -> Callable[[Point], Point]:
    """Transformation qui pose le receveur du jumeau sur `target` (miroir éventuel puis translation)."""
    flip: Callable[[Point], Point] = mirror if twin.mirrored else (lambda p: p)
    rx, ry = flip(twin.situation.receiver)
    tx, ty = target

    def transform(p: Point) -> Point:
        x, y = flip(p)
        return (x - rx + tx, y - ry + ty)

    return transform
