"""Recherche de jumeaux sur des situations synthétiques : invariances, miroir, élagage."""
import math
import random
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio import twins  # noqa: E402
from studio.pitch import WIDTH  # noqa: E402
from studio.situations import Situation  # noqa: E402

FULL_VIEW = [(0.0, 0.0), (105.0, 0.0), (105.0, 68.0), (0.0, 68.0)]


def make(event_id, receiver, others, *, match_id=1, player_id=1, pressed=False, passer=(30.0, 34.0),
         visible=FULL_VIEW):
    players = [{"x": receiver[0], "y": receiver[1], "teammate": True, "actor": True, "keeper": False}]
    players += [{"x": x, "y": y, "teammate": mate, "actor": False, "keeper": False} for x, y, mate in others]
    return Situation(event_id=event_id, match_id=match_id, competition="test", team="T", player_id=player_id,
                     player=f"P{player_id}", position="Center Midfield", period=1, minute=1, second=0,
                     timestamp=60.0, play_pattern="Regular Play", under_pressure=pressed,
                     under_pressure_at_receipt=pressed, receiver=receiver, players=players,
                     visible_area=list(visible), ball_in={"from": passer, "to": receiver, "known": True},
                     ball_out=None)


def shifted(s, dx, dy, event_id, **kw):
    others = [(p["x"] + dx, p["y"] + dy, p["teammate"]) for p in s.players if not p["actor"]]
    return make(event_id, (s.receiver[0] + dx, s.receiver[1] + dy), others,
                passer=(s.ball_in["from"][0] + dx, s.ball_in["from"][1] + dy), **kw)


BASE = make("a", (50.0, 30.0), [(55.0, 31.0, False), (48.0, 36.0, False), (60.0, 25.0, False),
                                 (44.0, 28.0, True), (62.0, 40.0, True)])


class TwinDistanceTest(unittest.TestCase):
    def test_identical_situation_has_zero_distance(self):
        sig = twins.signature(BASE)
        self.assertAlmostEqual(twins.situation_distance(sig, sig).total, 0.0, places=9)

    def test_translation_only_costs_the_location_term(self):
        moved = shifted(BASE, 3.0, 2.0, "b")
        d = twins.situation_distance(twins.signature(BASE), twins.signature(moved))
        self.assertAlmostEqual(d.opponents + d.teammates + d.angle + d.pressure, 0.0, places=9)
        self.assertAlmostEqual(d.total, twins.WEIGHTS["location"] * math.hypot(3.0, 2.0), places=9)

    def test_mirrored_situation_is_found_with_the_mirror_penalty(self):
        others = [(p["x"], WIDTH - p["y"], p["teammate"]) for p in BASE.players if not p["actor"]]
        flipped = make("m", (BASE.receiver[0], WIDTH - BASE.receiver[1]), others, match_id=2, player_id=2,
                       passer=(BASE.ball_in["from"][0], WIDTH - BASE.ball_in["from"][1]))
        found = twins.TwinIndex([flipped]).search(BASE, k=1)
        self.assertEqual(len(found), 1)
        self.assertTrue(found[0].mirrored)
        self.assertAlmostEqual(found[0].distance.total, twins.WEIGHTS["mirror"], places=9)

    def test_absence_out_of_camera_view_costs_less(self):
        extra = make("x", BASE.receiver, [(p["x"], p["y"], p["teammate"]) for p in BASE.players if not p["actor"]]
                     + [(58.0, 38.0, False)])
        narrow = [(0.0, 0.0), (56.0, 0.0), (56.0, 68.0), (0.0, 68.0)]  # (58, 38) hors champ
        seen = twins.situation_distance(twins.signature(extra), twins.signature(BASE))
        unseen = twins.situation_distance(twins.signature(extra), twins.signature(
            make("n", BASE.receiver, [(p["x"], p["y"], p["teammate"]) for p in BASE.players if not p["actor"]],
                 visible=narrow)))
        self.assertGreater(seen.opponents, 0.0)
        self.assertAlmostEqual(unseen.opponents, seen.opponents * twins.OUT_OF_VIEW, places=9)

    def test_aligner_puts_the_twin_receiver_on_the_target(self):
        other = shifted(BASE, 7.0, -4.0, "c", match_id=3, player_id=3)
        twin = twins.TwinIndex([other]).search(BASE, k=1)[0]
        f = twins.aligner(twin, BASE.receiver)
        x, y = f(other.receiver)
        self.assertAlmostEqual(x, BASE.receiver[0])
        self.assertAlmostEqual(y, BASE.receiver[1])


class TwinSearchTest(unittest.TestCase):
    def test_pruned_search_equals_exhaustive_search(self):
        rng = random.Random(3)
        pool = []
        for i in range(250):
            rx, ry = rng.uniform(35, 70), rng.uniform(10, 58)
            others = [(rx + rng.uniform(-20, 20), ry + rng.uniform(-15, 15), rng.random() < 0.4) for _ in range(9)]
            pool.append(make(f"p{i}", (rx, ry), others, match_id=10 + i, player_id=i % 12,
                             passer=(rx - rng.uniform(5, 25), ry + rng.uniform(-15, 15))))
        index = twins.TwinIndex(pool)
        for query in pool[:15]:
            got = index.search(query, k=3, exclude_same_match=True)
            q = twins.signature(query)
            best = {}
            for idx, pair in enumerate(index.signatures):
                cand = pool[idx]
                if cand.match_id == query.match_id or cand.under_pressure != query.under_pressure:
                    continue
                for sig in pair:
                    if math.dist(q.location, sig.location) <= twins.MAX_SHIFT:
                        d = twins.situation_distance(q, sig).total
                        if cand.player_id not in best or d < best[cand.player_id]:
                            best[cand.player_id] = d
            expected = sorted(best.values())[:3]
            self.assertEqual([round(t.distance.total, 9) for t in got], [round(d, 9) for d in expected])
            self.assertEqual(len({t.situation.player_id for t in got}), len(got))


if __name__ == "__main__":
    unittest.main()
