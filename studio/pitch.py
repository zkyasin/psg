"""Géométrie du terrain : conversion StatsBomb vers mètres et outils de base.

Repère StatsBomb : terrain de 120 x 80, l'équipe qui agit attaque vers x = 120,
y = 0 est la ligne de touche à sa gauche. On travaille en mètres sur 105 x 68
en gardant la même orientation.
"""
from __future__ import annotations

import math
from typing import List, Sequence, Tuple

Point = Tuple[float, float]

SB_LENGTH, SB_WIDTH = 120.0, 80.0
LENGTH, WIDTH = 105.0, 68.0
SX, SY = LENGTH / SB_LENGTH, WIDTH / SB_WIDTH

# Surface de réparation adverse telle que StatsBomb la définit (x >= 102, 18 <= y <= 62).
BOX_X = 102 * SX
BOX_Y = (18 * SY, 62 * SY)


def to_metres(p: Sequence[float]) -> Point:
    """Point StatsBomb (x, y) en mètres."""
    return (p[0] * SX, p[1] * SY)


def polygon_to_metres(flat: Sequence[float]) -> List[Point]:
    """Zone visible StatsBomb (liste plate x1, y1, x2, y2, ...) en sommets métriques."""
    pts = [(flat[i] * SX, flat[i + 1] * SY) for i in range(0, len(flat) - 1, 2)]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts.pop()
    return pts


def distance(a: Point, b: Point) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def heading(a: Point, b: Point) -> float:
    """Direction de a vers b, en radians."""
    return math.atan2(b[1] - a[1], b[0] - a[0])


def angle_gap(a: float, b: float) -> float:
    """Écart entre deux directions, dans [0, pi]."""
    d = abs(a - b) % (2 * math.pi)
    return min(d, 2 * math.pi - d)


def mirror(p: Point) -> Point:
    """Symétrie gauche/droite du terrain (pour l'équipe qui attaque)."""
    return (p[0], WIDTH - p[1])


def contains(polygon: Sequence[Point], p: Point) -> bool:
    """Le point p est-il dans le polygone ? (lancer de rayon)"""
    inside = False
    x, y = p
    j = len(polygon) - 1
    for i in range(len(polygon)):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        if (yi > y) != (yj > y) and x < xi + (y - yi) * (xj - xi) / (yj - yi):
            inside = not inside
        j = i
    return inside


def segment_distance(p: Point, a: Point, b: Point) -> float:
    """Distance du point p au segment [a, b]."""
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    length2 = dx * dx + dy * dy
    if length2 == 0:
        return distance(p, a)
    t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / length2))
    return math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)


def in_box(p: Point) -> bool:
    """Le point est-il dans la surface de réparation adverse ?"""
    return p[0] >= BOX_X and BOX_Y[0] <= p[1] <= BOX_Y[1]


def is_progressive(start: Point, end: Point) -> bool:
    """Gain d'au moins 10 m vers le but adverse, ou entrée dans la surface."""
    return end[0] - start[0] >= 10.0 or (in_box(end) and not in_box(start))


def third(x: float) -> str:
    """Tiers du terrain (dans le sens du jeu de l'équipe qui agit)."""
    if x < LENGTH / 3:
        return "Tiers défensif"
    if x < 2 * LENGTH / 3:
        return "Tiers médian"
    return "Tiers offensif"


def corridor(y: float) -> str:
    """Couloir, vu par l'équipe qui attaque (y = 0 à sa gauche)."""
    if y < WIDTH / 3:
        return "Couloir gauche"
    if y > 2 * WIDTH / 3:
        return "Couloir droit"
    return "Axe"
