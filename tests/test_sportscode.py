"""Export Sportscode : ASCII strict, structure valide, mêmes décomptes que les chiffres publiés."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio import config, data  # noqa: E402
from studio.coding import CODES, code_actions  # noqa: E402
from studio.numbers import match_numbers  # noqa: E402
from studio.sportscode import ascii_safe, build_xml, check_xml, default_offsets  # noqa: E402

HAS_DATA = (config.DATA_DIR / "events" / f"{config.MATCH_ID}.json").exists()


class AsciiTest(unittest.TestCase):
    def test_ascii_safe_strips_accents_and_xml_characters(self):
        self.assertEqual(ascii_safe("Réception & « relais » <rapide>"), "Reception relais rapide")

    def test_check_rejects_ampersand(self):
        with self.assertRaises(AssertionError):
            check_xml('<?xml version="1.0"?><file><ALL_INSTANCES/><ROWS/></file><!-- & -->')


@unittest.skipUnless(HAS_DATA, "données StatsBomb absentes : lancer scripts/download_data.py")
class MatchXmlTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.match = {m.match_id: m for m in data.corpus_matches()}[config.MATCH_ID]
        cls.events = data.load_events(config.MATCH_ID)
        cls.frames = data.load_frames(config.MATCH_ID)
        cls.lineups = data.load_lineups(config.MATCH_ID)
        names = data.display_names(cls.lineups)
        cls.actions = code_actions(cls.events, cls.frames, config.FOCUS_PLAYER_ID, names)
        cls.offsets = default_offsets(cls.events)
        cls.xml = build_xml(cls.actions, CODES, config.FOCUS_PLAYER_CODE, cls.offsets)

    def test_structure_is_valid(self):
        counts = check_xml(self.xml)
        self.assertTrue(self.xml.isascii())
        self.assertEqual(self.xml.count("<row>"), len(CODES))
        self.assertGreater(sum(counts.values()), 0)

    def test_instance_counts_match_published_numbers(self):
        counts = check_xml(self.xml)
        numbers = match_numbers(self.match, config.FOCUS_PLAYER_ID, self.events, self.frames, self.lineups)
        for code in CODES:
            name = f"{config.FOCUS_PLAYER_CODE} - {ascii_safe(code.name)}"
            self.assertEqual(counts.get(name, 0), numbers["codes"][code.key], code.key)

    def test_second_half_starts_after_the_first(self):
        self.assertGreater(self.offsets[2], 45 * 60)


if __name__ == "__main__":
    unittest.main()
