"""Modèle de lignes de passe : cas de référence, et parité Python (studio/lanes.py) / JavaScript (web/js/lanes.js)."""
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from studio.lanes import PARAMS, forward_lanes, lane_open  # noqa: E402

NODE = shutil.which("node")
SCENES = ROOT / "web" / "data" / "candidates.json"


class LaneModelTest(unittest.TestCase):
    def test_reference_cases(self):
        a, t = (50, 34), (70, 34)                     # passe de 20 m droit devant
        self.assertTrue(lane_open(a, t, []))
        self.assertFalse(lane_open(a, t, [(60, 34)]))   # sur la trajectoire
        self.assertFalse(lane_open(a, t, [(60, 37)]))   # 3 m à côté, à mi-chemin : rejoint à temps
        self.assertTrue(lane_open(a, t, [(60, 39)]))    # 5 m à côté : trop tard
        self.assertTrue(lane_open(a, t, [(71, 34)]))    # au marquage, derrière le receveur
        self.assertFalse(lane_open(a, t, [(68.5, 34)]))  # devant le receveur, tout près


@unittest.skipUnless(NODE and SCENES.exists(), "node ou web/data/candidates.json absent")
class ParityTest(unittest.TestCase):
    def test_same_parameters_and_same_lanes_on_every_scene(self):
        run = subprocess.run([NODE, str(ROOT / "tests" / "js" / "lanes_dump.mjs"), str(SCENES)],
                             capture_output=True, text=True, check=True)
        js = json.loads(run.stdout)
        self.assertEqual({k: float(v) for k, v in js["params"].items()}, {k: float(v) for k, v in PARAMS.items()})
        scenes = json.loads(SCENES.read_text(encoding="utf-8"))["scenes"]
        self.assertEqual(len(scenes), len(js["scenes"]))
        for scene in scenes:
            lanes = forward_lanes(scene["players"], (scene["receiver"]["x"], scene["receiver"]["y"]))
            expected = js["scenes"][scene["id"]]
            self.assertEqual(len(lanes), expected["forwardTotal"], scene["id"])
            self.assertEqual(sum(lane["open"] for lane in lanes), expected["forwardOpen"], scene["id"])


if __name__ == "__main__":
    unittest.main()
