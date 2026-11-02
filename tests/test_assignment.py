"""L'algorithme hongrois trouve le même optimum que l'énumération exhaustive."""
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio.assignment import brute_force, hungarian  # noqa: E402


class HungarianTest(unittest.TestCase):
    def check(self, cost):
        total, assignment = hungarian(cost)
        self.assertAlmostEqual(total, brute_force(cost), places=9)
        used = [j for j in assignment if j >= 0]
        self.assertEqual(len(used), len(set(used)), "une colonne affectée deux fois")
        self.assertEqual(len(used), min(len(cost), len(cost[0])))
        self.assertAlmostEqual(total, sum(cost[i][j] for i, j in enumerate(assignment) if j >= 0), places=9)

    def test_random_real_matrices(self):
        rng = random.Random(7)
        for _ in range(400):
            n, m = rng.randint(1, 6), rng.randint(1, 6)
            self.check([[rng.uniform(0, 30) for _ in range(m)] for _ in range(n)])

    def test_matrices_with_ties(self):
        rng = random.Random(11)
        for _ in range(300):
            n, m = rng.randint(1, 6), rng.randint(1, 6)
            self.check([[float(rng.randint(0, 3)) for _ in range(m)] for _ in range(n)])

    def test_known_example(self):
        total, assignment = hungarian([[4, 1, 3], [2, 0, 5], [3, 2, 2]])
        self.assertEqual(total, 5)
        self.assertEqual(assignment, [1, 0, 2])

    def test_empty(self):
        self.assertEqual(hungarian([]), (0.0, []))


if __name__ == "__main__":
    unittest.main()
