"""Export XML au format Hudl Sportscode (timeline : instances + rangées).

Chaque action codée devient une instance [t - avant ; t + après], où t est
le temps vidéo de l'action : décalage du coup d'envoi de la période + horodatage
StatsBomb dans la période. Le fichier est en ASCII strict, sans « & » ni
guillemets, car l'import Sportscode tolère mal l'échappement.
"""
from __future__ import annotations

import re
import unicodedata
import xml.etree.ElementTree as ET
from typing import Dict, List, Sequence

from .coding import CODES_BY_KEY, Code, CodedAction
from .situations import timestamp_seconds

HALF_TIME_BREAK = 15 * 60.0


def ascii_safe(text: object) -> str:
    """Texte sans accents ni caractères spéciaux XML."""
    plain = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", re.sub(r"[&<>\"']", " ", plain)).strip()


def default_offsets(events: List[dict]) -> Dict[int, float]:
    """Temps vidéo des coups d'envoi si la vidéo démarre au coup d'envoi.

    Seconde période = durée réelle de la première (événement Half End) + 15 min
    de pause. À remplacer par les vrais repères de la vidéo utilisée.
    """
    first_half = max((timestamp_seconds(ev["timestamp"]) for ev in events
                      if ev["type"]["name"] == "Half End" and ev["period"] == 1), default=45 * 60.0)
    return {1: 0.0, 2: round(first_half + HALF_TIME_BREAK, 2)}


def build_xml(actions: Sequence[CodedAction], codes: Sequence[Code], prefix: str,
              offsets: Dict[int, float], before: float = 5.0, after: float = 3.0) -> str:
    """Document XML Sportscode : une instance par (action, code), une rangée par code."""
    instances = []
    for action in actions:
        if action.period not in offsets:
            continue
        t = offsets[action.period] + action.timestamp
        for key in action.codes:
            instances.append((max(0.0, t - before), t + after, CODES_BY_KEY[key], action))
    instances.sort(key=lambda row: (row[0], row[2].key))

    lines = ['<?xml version="1.0" encoding="utf-8"?>', "<file>",
             "  <SORT_INFO><sort_type>sort order</sort_type></SORT_INFO>", "  <ALL_INSTANCES>"]
    for number, (start, end, code, action) in enumerate(instances, 1):
        lines.append(f"    <instance><ID>{number}</ID><start>{start:.2f}</start><end>{end:.2f}</end>"
                     f"<code>{ascii_safe(f'{prefix} - {code.name}')}</code>")
        for group, text in [("Objectif", code.objective)] + list(action.labels):
            lines.append(f"      <label><group>{ascii_safe(group)}</group><text>{ascii_safe(text)}</text></label>")
        lines.append(f"      <free_text>{ascii_safe(action.free_text)}</free_text></instance>")
    lines += ["  </ALL_INSTANCES>", "  <ROWS>"]
    for order, code in enumerate(codes, 1):
        r, g, b = (channel * 257 for channel in code.color)  # 8 bits -> 16 bits
        lines.append(f"    <row><sort_order>{order}</sort_order><code>{ascii_safe(f'{prefix} - {code.name}')}</code>"
                     f"<R>{r}</R><G>{g}</G><B>{b}</B></row>")
    lines += ["  </ROWS>", "</file>", ""]
    return "\n".join(lines)


def check_xml(text: str) -> Dict[str, int]:
    """Vérifie la structure attendue par Sportscode ; renvoie le nombre d'instances par code."""
    assert text.isascii(), "le fichier doit être en ASCII strict"
    assert "&" not in text, "pas de « & » dans le fichier"
    root = ET.fromstring(text)
    assert root.tag == "file"
    instances = root.find("ALL_INSTANCES")
    rows = root.find("ROWS")
    assert instances is not None and rows is not None
    row_codes = [row.findtext("code") for row in rows.iter("row")]
    assert len(row_codes) == len(set(row_codes)), "rangées en double"
    for row in rows.iter("row"):
        for channel in ("R", "G", "B"):
            assert 0 <= int(row.findtext(channel)) <= 65535
    ids, counts = set(), {}
    for inst in instances.iter("instance"):
        number = inst.findtext("ID")
        assert number not in ids, "identifiant en double"
        ids.add(number)
        assert float(inst.findtext("start")) < float(inst.findtext("end"))
        code = inst.findtext("code")
        assert code in row_codes, f"code sans rangée : {code}"
        for label in inst.iter("label"):
            assert label.findtext("group") and label.findtext("text")
        counts[code] = counts.get(code, 0) + 1
    return counts
