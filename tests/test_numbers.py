"""Cohérence des chiffres : bornes logiques, valeurs de référence, source unique."""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio import config, data  # noqa: E402
from studio.numbers import add_tallies, kpi_benchmarks, match_numbers  # noqa: E402


class BenchmarkTest(unittest.TestCase):
    def test_benchmarks_use_the_objective_definitions(self):
        total = {}
        add_tallies(total, {"attempted": 30, "completed": 25, "progressive_completed": 2,
                            "line_breaking_completed": 5, "minutes_midfield": 90.0})
        add_tallies(total, {"attempted": 20, "completed": 15, "progressive_completed": 2,
                            "line_breaking_completed": 4, "minutes_midfield": 90.0})
        row = kpi_benchmarks({7: total}, {7: "Milieu"})[0]
        self.assertEqual((row["matches"], row["passes_completed"]), (2, 40))
        self.assertEqual(row["forward_share"], 10.0)        # 4 / 40
        self.assertEqual(row["line_breaking_per90"], 4.5)   # 9 passes en 180 min


HAS_DATA = all((config.DATA_DIR / "events" / f"{m}.json").exists() for m in (config.MATCH_ID, config.NEXT_MATCH_ID))


@unittest.skipUnless(HAS_DATA, "données StatsBomb absentes : lancer scripts/download_data.py")
class NumbersTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        matches = {m.match_id: m for m in data.corpus_matches()}
        cls.numbers = {}
        for match_id in (config.MATCH_ID, config.NEXT_MATCH_ID):
            cls.numbers[match_id] = match_numbers(matches[match_id], config.FOCUS_PLAYER_ID,
                                                  data.load_events(match_id), data.load_frames(match_id),
                                                  data.load_lineups(match_id))

    def test_logical_bounds(self):
        for n in self.numbers.values():
            p, r = n["passes"], n["receptions"]
            self.assertLessEqual(n["actions_with_360"], n["actions"])
            self.assertLessEqual(n["actions"], n["events_total"])
            self.assertLessEqual(p["completed"], p["attempted"])
            self.assertLessEqual(p["progressive_completed"], p["completed"])
            self.assertLessEqual(p["line_breaking_completed"], p["completed"])
            self.assertLessEqual(p["under_pressure_completed"], p["under_pressure_attempted"])
            self.assertLessEqual(r["pressed_kept"], r["pressed"])
            self.assertLessEqual(r["pressed"], r["successful"])
            self.assertLessEqual(n["minutes_midfield"], n["minutes"])
            self.assertLessEqual(n["minutes"], 100)
            self.assertLessEqual(n["midfield_passing"]["completed"], p["completed"])

    def test_reference_values_of_the_analysed_match(self):
        n = self.numbers[config.MATCH_ID]
        self.assertEqual(n["match"]["label"], "PSG 4-2 Nantes")
        self.assertEqual((n["actions"], n["actions_with_360"]), (302, 274))
        self.assertEqual((n["passes"]["attempted"], n["passes"]["completed"]), (89, 87))
        self.assertEqual(n["defending"]["pressures"], 33)

    def test_published_file_matches_a_fresh_computation(self):
        path = config.OUT_DIR / "numbers.json"
        if not path.exists():
            self.skipTest("out/numbers.json absent : lancer scripts/build_all.py")
        published = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(published["match"], self.numbers[config.MATCH_ID])
        self.assertEqual(published["next_match"], self.numbers[config.NEXT_MATCH_ID])


if __name__ == "__main__":
    unittest.main()
