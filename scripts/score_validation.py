#!/usr/bin/env python3
"""Score de la recherche de jumeaux, d'après les réponses de la planche de validation.

Usage : python3 -I scripts/score_validation.py [validation/answers.json]
Affiche le taux de réceptions avec au moins un jumeau pertinent dans le top 3
et la précision@3, et les écrit dans out/validation/score.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio.config import OUT_DIR, VALIDATION_ANSWERS  # noqa: E402
from studio.validation import load_answers, score  # noqa: E402


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else VALIDATION_ANSWERS
    result = score(load_answers(path))
    target = OUT_DIR / "validation" / "score.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{result['queries']} réceptions jugées · au moins un bon jumeau dans le top 3 : "
          f"{result['hit_rate_at_3']} · précision@3 : {result['precision_at_3']}")
    print("Relancer scripts/build_all.py pour reporter le score dans out/numbers.json.")


if __name__ == "__main__":
    main()
