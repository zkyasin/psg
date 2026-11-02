#!/usr/bin/env python3
"""Refait tout le kit depuis data/ : situations, jumeaux, codage XML, chiffres, scènes, planche.

Usage : python3 -I scripts/build_all.py [--p1-offset S] [--p2-offset S]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from studio import config, data  # noqa: E402
from studio.coding import CODES, code_actions  # noqa: E402
from studio.lanes import PARAMS as LANE_PARAMS, forward_option_use  # noqa: E402
from studio.numbers import add_tallies, benchmark_tallies, kpi_benchmarks, kpi_block, match_numbers  # noqa: E402
from studio.scenes import candidates_document, scene_record  # noqa: E402
from studio.session import session_themes  # noqa: E402
from studio.situations import extract_receptions  # noqa: E402
from studio.sportscode import build_xml, check_xml, default_offsets  # noqa: E402
from studio.twins import (CLOSENESS_SCALE, K_OPPONENTS, K_TEAMMATES, MAX_SHIFT, OUT_OF_VIEW, RADIUS,  # noqa: E402
                          UNMATCHED, WEIGHTS, TwinIndex)
from studio.validation import load_answers, pick_queries, score, sheet_html  # noqa: E402

MIN_RECEPTIONS = 40  # un joueur entre dans la bibliothèque avec au moins 40 réceptions au milieu


def age(birth: str, on: str) -> dict:
    b, d = date.fromisoformat(birth), date.fromisoformat(on)
    years = d.year - b.year - ((d.month, d.day) < (b.month, b.day))
    last_birthday = b.replace(year=b.year + years)
    next_birthday = b.replace(year=b.year + years + 1)
    return {"years": years, "days": (d - last_birthday).days, "days_to_next_birthday": (next_birthday - d).days}


def write_json(path: Path, payload) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--p1-offset", type=float, help="temps vidéo (s) du coup d'envoi de la 1re période")
    parser.add_argument("--p2-offset", type=float, help="temps vidéo (s) du coup d'envoi de la 2e période")
    args = parser.parse_args()
    out = config.OUT_DIR
    started = time.perf_counter()

    # 1. Situations : toutes les réceptions de milieux, sur tout le corpus.
    matches = {m.match_id: m for m in data.corpus_matches()}
    pool, focus = [], defaultdict(list)
    tallies, benchmark_seconds = defaultdict(dict), 0.0
    for match in matches.values():
        events, frames = data.load_events(match.match_id), data.load_frames(match.match_id)
        lineups = data.load_lineups(match.match_id)
        names = data.display_names(lineups)
        for s in extract_receptions(events, frames, match_id=match.match_id, competition=match.competition,
                                    team=match.focus_team, names=names):
            (focus[match.match_id] if s.player_id == config.FOCUS_PLAYER_ID else pool).append(s)
        # Repères : mêmes indicateurs d'objectif pour tous les milieux de l'équipe (chronométré à part).
        tick = time.perf_counter()
        for pid, row in benchmark_tallies(events, frames, lineups, match.focus_team).items():
            add_tallies(tallies[pid], row)
        benchmark_seconds += time.perf_counter() - tick
    per_player = Counter(s.player_id for s in pool)
    pool = [s for s in pool if per_player[s.player_id] >= MIN_RECEPTIONS]
    extracted = time.perf_counter() - benchmark_seconds
    index = TwinIndex(pool)
    indexed = time.perf_counter()

    # 2. Jumeaux pour chaque réception du match analysé.
    queries = sorted(focus[config.MATCH_ID], key=lambda s: (s.period, s.timestamp))
    results = {q.event_id: index.search(q) for q in queries}
    searched = time.perf_counter()

    # Lignes vers l'avant ouvertes (modèle de la maquette) : jouées ou non, par Warren et par les pros.
    by_player = defaultdict(list)
    for s in pool:
        by_player[(s.player_id, s.player)].append(s)
    forward_options = {
        "definition": ("Réceptions où au moins une ligne de passe vers l'avant (gain d'au moins "
                       f"{LANE_PARAMS['forwardMin']} m, passe d'au plus {LANE_PARAMS['maxPass']} m) était ouverte "
                       "selon le modèle de temps d'interception, et part de ces réceptions suivies d'une passe "
                       "vers l'avant."),
        "params": LANE_PARAMS,
        "match": forward_option_use(queries),
        "next_match": forward_option_use(focus[config.NEXT_MATCH_ID]),
        "focus_corpus": forward_option_use(s for situations in focus.values() for s in situations),
        "players": sorted((dict(forward_option_use(v), id=pid, name=name) for (pid, name), v in by_player.items()),
                          key=lambda r: -r["receptions"]),
    }
    forward_options["seconds"] = round(time.perf_counter() - searched, 2)

    validation = None
    validated = set()
    if config.VALIDATION_ANSWERS.exists():
        answers = load_answers(config.VALIDATION_ANSWERS)
        validation = score(answers)
        validated = {t for q in answers.values() for t, ok in q.items() if ok}

    # 3. Codage et XML Sportscode des deux matchs.
    numbers_by_match, xml_files, code_counts = {}, {}, {}
    for match_id in (config.MATCH_ID, config.NEXT_MATCH_ID):
        match = matches[match_id]
        events, frames = data.load_events(match_id), data.load_frames(match_id)
        lineups = data.load_lineups(match_id)
        names = data.display_names(lineups)
        offsets = default_offsets(events)
        if match_id == config.MATCH_ID:
            offsets.update({k: v for k, v in ((1, args.p1_offset), (2, args.p2_offset)) if v is not None})
        actions = code_actions(events, frames, config.FOCUS_PLAYER_ID, names)
        xml = build_xml(actions, CODES, config.FOCUS_PLAYER_CODE, offsets)
        counts = check_xml(xml)
        teams = match.label.replace(f" {match.home_score}-{match.away_score} ", "-")
        path = out / "sportscode" / f"{config.FOCUS_PLAYER_CODE}_{teams}_{match.date}.xml"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(xml, encoding="ascii")
        served = config.WEB_DATA_DIR / "sportscode" / path.name  # copie téléchargeable depuis la page
        served.parent.mkdir(parents=True, exist_ok=True)
        served.write_text(xml, encoding="ascii")
        xml_files[match_id] = {"path": str(path.relative_to(config.ROOT)), "instances": sum(counts.values()),
                               "video_offsets_s": offsets}
        code_counts[match_id] = counts
        numbers_by_match[match_id] = match_numbers(match, config.FOCUS_PLAYER_ID, events, frames, lineups)
        if match_id == config.MATCH_ID:
            themes = session_themes(queries, events, frames, config.FOCUS_PLAYER_ID)

    # 4. Scènes pour la maquette 3D.
    scenes = [scene_record(q, matches[config.MATCH_ID], results[q.event_id], matches, validated) for q in queries]
    write_json(config.WEB_DATA_DIR / "candidates.json", candidates_document(scenes))

    # 5. Planche de validation.
    picked = pick_queries(queries, 20)
    labels = {mid: m.label for mid, m in matches.items()}
    sheet = sheet_html(picked, results, matches[config.MATCH_ID].label, labels, config.ATTRIBUTION)
    sheet_path = out / "validation" / "index.html"
    sheet_path.parent.mkdir(parents=True, exist_ok=True)
    sheet_path.write_text(sheet, encoding="utf-8")
    if validation is not None:
        write_json(out / "validation" / "score.json", validation)

    # 6. La source unique des chiffres.
    first, second = numbers_by_match[config.MATCH_ID], numbers_by_match[config.NEXT_MATCH_ID]
    library_players = Counter((s.player_id, s.player) for s in pool)
    teams_of = defaultdict(set)
    for s in pool:
        teams_of[s.player_id].add(data.short_team(s.team))
    by_competition = defaultdict(lambda: {"matches": set(), "situations": 0})
    for s in pool:
        by_competition[s.competition]["matches"].add(s.match_id)
        by_competition[s.competition]["situations"] += 1
    prefix = f"{config.FOCUS_PLAYER_CODE} - "
    numbers = {
        "version": 1,
        "attribution": config.ATTRIBUTION,
        "player": {"id": config.FOCUS_PLAYER_ID, "name": config.FOCUS_PLAYER_NAME, "short": config.FOCUS_PLAYER_SHORT,
                   "team": "PSG", "birth_date": config.FOCUS_PLAYER_BIRTH_DATE,
                   "age_at_match": age(config.FOCUS_PLAYER_BIRTH_DATE, first["match"]["date"])},
        "match": first,
        "next_match": second,
        # Indicateur de l'objectif « Oser vers l'avant » : le même modèle que la maquette 3D.
        "kpi": {"key": "forward_use", "unit": "%",
                "label": "Quand une ligne vers l'avant est ouverte, part des fois où tu joues vers l'avant",
                "definition": forward_options["definition"],
                "match": forward_options["match"]["share"], "next_match": forward_options["next_match"]["share"]},
        "kpi_alternatives": [kpi_block("forward_share", first, second),
                             kpi_block("line_breaking_per90", first, second)],
        "kpi_benchmarks": {
            "note": ("Mêmes définitions et mêmes données (photos 360), sur tous les matchs du corpus "
                     "joués au milieu."),
            "focus_corpus": kpi_benchmarks({config.FOCUS_PLAYER_ID: tallies[config.FOCUS_PLAYER_ID]},
                                           {config.FOCUS_PLAYER_ID: config.FOCUS_PLAYER_SHORT})[0],
            "players": kpi_benchmarks({pid: tallies[pid] for pid, _ in library_players if pid in tallies},
                                      {pid: name for pid, name in library_players}),
            "seconds": round(benchmark_seconds, 2),
        },
        "forward_options": forward_options,
        "codes": [{"key": c.key, "sportscode": prefix + c.name, "label": c.label, "objective": c.objective,
                   "rule": c.rule, "color": "#%02X%02X%02X" % c.color,
                   "match": code_counts[config.MATCH_ID].get(prefix + c.name, 0),
                   "next_match": code_counts[config.NEXT_MATCH_ID].get(prefix + c.name, 0)} for c in CODES],
        "library": {
            "situations": len(pool),
            "min_receptions_per_player": MIN_RECEPTIONS,
            "players": [{"id": pid, "name": name, "teams": sorted(teams_of[pid]), "situations": n}
                        for (pid, name), n in library_players.most_common()],
            "competitions": [{"label": label, "matches": len(v["matches"]), "situations": v["situations"]}
                             for label, v in sorted(by_competition.items())],
        },
        "search": {
            "queries": len(queries),
            "queries_pressed": sum(1 for q in queries if q.under_pressure),
            "twins_per_query": 3,
            "extract_seconds": round(extracted - started, 2),
            "index_seconds": round(indexed - extracted, 2),
            "search_seconds": round(searched - indexed, 2),
            "ms_per_query": round(1000 * (searched - indexed) / max(1, len(queries)), 1),
            "parameters": {"k_opponents": K_OPPONENTS, "k_teammates": K_TEAMMATES, "radius_m": RADIUS,
                           "max_shift_m": MAX_SHIFT, "closeness_scale_m": CLOSENESS_SCALE,
                           "unmatched_penalty_m": UNMATCHED, "out_of_view_factor": OUT_OF_VIEW, "weights": WEIGHTS},
            "best_distance": {"min": round(min(r[0].distance.total for r in results.values()), 2),
                              "median": round(sorted(r[0].distance.total for r in results.values())[len(results) // 2], 2),
                              "max": round(max(r[0].distance.total for r in results.values()), 2)},
        },
        "validation": validation,
        "session_themes": themes,
        "files": {"xml_match": xml_files[config.MATCH_ID], "xml_next_match": xml_files[config.NEXT_MATCH_ID],
                  "scenes": "web/data/candidates.json", "validation_sheet": str(sheet_path.relative_to(config.ROOT))},
    }
    write_json(out / "numbers.json", numbers)
    write_json(config.WEB_DATA_DIR / "numbers.json", numbers)  # copie servie avec la page, même contenu

    total = time.perf_counter() - started
    print(f"Bibliothèque : {len(pool)} situations de {len(library_players)} milieux "
          f"({numbers['search']['extract_seconds']} s d'extraction, {numbers['search']['index_seconds']} s d'index)")
    print(f"Recherche : {len(queries)} réceptions x 3 jumeaux en {numbers['search']['search_seconds']} s "
          f"({numbers['search']['ms_per_query']} ms par réception)")
    for match_id, info in xml_files.items():
        print(f"XML : {info['path']} ({info['instances']} instances)")
    print(f"Scènes : web/data/candidates.json ({len(scenes)} scènes) · planche : {numbers['files']['validation_sheet']}")
    print(f"Chiffres : out/numbers.json · total {total:.1f} s")


if __name__ == "__main__":
    main()
