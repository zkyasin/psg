"""Affectation de coût minimal (algorithme hongrois), en Python pur.

Sert à apparier un à un les joueurs de deux situations : chaque adversaire
de la situation A est associé à l'adversaire de la situation B qui lui
correspond le mieux, de sorte que la somme des écarts soit minimale.
"""
from __future__ import annotations

import itertools
from typing import List, Sequence, Tuple

Matrix = Sequence[Sequence[float]]


def hungarian(cost: Matrix) -> Tuple[float, List[int]]:
    """Affectation de coût minimal pour une matrice n x m.

    Retourne (coût total, affectation) où affectation[i] est la colonne
    attribuée à la ligne i, ou -1 si la ligne reste libre (quand n > m).
    Version à potentiels de Kuhn-Munkres, en O(n^2 m).
    """
    n = len(cost)
    if n == 0:
        return 0.0, []
    m = len(cost[0])
    if m == 0:
        return 0.0, [-1] * n
    if n > m:
        total, cols = hungarian([list(col) for col in zip(*cost)])
        rows = [-1] * n
        for j, i in enumerate(cols):
            if i >= 0:
                rows[i] = j
        return total, rows

    inf = float("inf")
    u = [0.0] * (n + 1)      # potentiels des lignes
    v = [0.0] * (m + 1)      # potentiels des colonnes
    owner = [0] * (m + 1)    # owner[j] = ligne (1..n) affectée à la colonne j, 0 si libre
    way = [0] * (m + 1)
    for i in range(1, n + 1):
        owner[0] = i
        j0 = 0
        minv = [inf] * (m + 1)
        used = [False] * (m + 1)
        while True:
            used[j0] = True
            i0 = owner[j0]
            row = cost[i0 - 1]
            delta, j1 = inf, 0
            for j in range(1, m + 1):
                if not used[j]:
                    reduced = row[j - 1] - u[i0] - v[j]
                    if reduced < minv[j]:
                        minv[j] = reduced
                        way[j] = j0
                    if minv[j] < delta:
                        delta, j1 = minv[j], j
            for j in range(m + 1):
                if used[j]:
                    u[owner[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if owner[j0] == 0:
                break
        while j0:  # remonte le chemin augmentant
            j1 = way[j0]
            owner[j0] = owner[j1]
            j0 = j1

    assignment = [-1] * n
    for j in range(1, m + 1):
        if owner[j]:
            assignment[owner[j] - 1] = j - 1
    return sum(cost[i][assignment[i]] for i in range(n)), assignment


def brute_force(cost: Matrix) -> float:
    """Même problème par énumération exhaustive (référence pour les tests)."""
    n = len(cost)
    if n == 0 or len(cost[0]) == 0:
        return 0.0
    if n > len(cost[0]):
        cost = [list(col) for col in zip(*cost)]
        n = len(cost)
    m = len(cost[0])
    return min(sum(cost[i][cols[i]] for i in range(n)) for cols in itertools.permutations(range(m), n))
