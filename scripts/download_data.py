#!/usr/bin/env python3
"""Télécharge les données StatsBomb Open Data nécessaires sous data/statsbomb (fichiers déjà présents ignorés).

Usage : python3 -I scripts/download_data.py [--workers 8]
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio.config import CORPUS, DATA_DIR, STATSBOMB_RAW  # noqa: E402


def fetch(url: str, target: Path) -> str:
    if target.exists():
        return "déjà là"
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_suffix(target.suffix + ".part")
    with urllib.request.urlopen(url, timeout=180) as response, open(partial, "wb") as fh:
        while True:
            chunk = response.read(1 << 20)
            if not chunk:
                break
            fh.write(chunk)
    partial.replace(target)
    return "téléchargé"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()

    for comp in CORPUS:
        rel = f"matches/{comp.competition_id}/{comp.season_id}.json"
        print(rel, fetch(f"{STATSBOMB_RAW}/{rel}", DATA_DIR / rel))

    jobs = []
    for comp in CORPUS:
        with open(DATA_DIR / "matches" / str(comp.competition_id) / f"{comp.season_id}.json", encoding="utf-8") as fh:
            for m in json.load(fh):
                if comp.team in (m["home_team"]["home_team_name"], m["away_team"]["away_team_name"]):
                    for kind in ("events", "three-sixty", "lineups"):
                        jobs.append((f"{STATSBOMB_RAW}/{kind}/{m['match_id']}.json",
                                     DATA_DIR / kind / f"{m['match_id']}.json"))
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        results = list(pool.map(lambda job: fetch(*job), jobs))
    print(f"{len(jobs)} fichiers : {results.count('téléchargé')} téléchargés, {results.count('déjà là')} déjà là")


if __name__ == "__main__":
    main()
