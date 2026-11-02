"""Chiffres d'un joueur sur un match : la source unique de tout ce qui est affiché."""
from __future__ import annotations

from typing import Dict, List, Optional

from .coding import (CODES, RULES, bypassed_opponents, is_completed_pass, is_open_play_pass, is_pass,
                     is_progressive_pass, is_recovery, match_context)
from .data import MatchInfo
from .pitch import is_progressive, to_metres
from .situations import ADMIN_TYPES, LOSS_TYPES, is_midfield_role, next_action, timestamp_seconds

# Début de chaque période sur l'horloge du match (secondes), comme dans les compositions StatsBomb.
PERIOD_CLOCK_START = {1: 0, 2: 45 * 60, 3: 90 * 60, 4: 105 * 60, 5: 120 * 60}


def _clock(text: str) -> int:
    minutes, seconds = text.split(":")
    return int(minutes) * 60 + int(seconds)


def period_lengths(events: List[dict]) -> Dict[int, float]:
    """Durée réelle de chaque période (secondes), d'après les événements Half End."""
    return {ev["period"]: timestamp_seconds(ev["timestamp"]) for ev in events if ev["type"]["name"] == "Half End"}


def minutes_played(positions: List[dict], lengths: Dict[int, float]) -> Dict[str, float]:
    """Minutes jouées, au total et dans un rôle de milieu, d'après les compositions."""
    last = max(lengths)
    total = midfield = 0.0
    for spell in positions:
        first_period, last_period = spell["from_period"], spell["to_period"] or last
        start = _clock(spell["from"]) - PERIOD_CLOCK_START[first_period]
        end = (_clock(spell["to"]) - PERIOD_CLOCK_START[last_period]) if spell["to"] else lengths[last_period]
        for period in range(first_period, last_period + 1):
            if period not in lengths:
                continue
            a = max(start if period == first_period else 0.0, 0.0)
            b = min(end if period == last_period else lengths[period], lengths[period])
            seconds = max(0.0, b - a)
            total += seconds
            if is_midfield_role(spell["position"]):
                midfield += seconds
    return {"total": round(total / 60, 1), "midfield": round(midfield / 60, 1)}


def _pct(part: int, whole: int) -> Optional[float]:
    return round(100 * part / whole, 1) if whole else None


def _per90(count: int, minutes: float) -> Optional[float]:
    return round(90 * count / minutes, 2) if minutes else None


def midfield_passing(events: List[dict], frames: Dict[str, dict], player_id: int) -> Dict[str, int]:
    """Passes jouées dans un rôle de milieu : la base des indicateurs d'objectif."""
    passes = [ev for ev in events if ev.get("player", {}).get("id") == player_id and is_pass(ev)
              and is_midfield_role(ev.get("position", {}).get("name", ""))]
    completed = [ev for ev in passes if is_completed_pass(ev)]
    return {
        "attempted": len(passes),
        "completed": len(completed),
        "progressive_completed": sum(1 for ev in passes if is_progressive_pass(ev)),
        "line_breaking_completed": sum(1 for ev in completed if is_open_play_pass(ev)
                                       and (bypassed_opponents(ev, frames.get(ev["id"])) or 0) >= 2),
    }


# Indicateurs d'objectif possibles pour la feuille de route (calculés au milieu uniquement).
KPIS = {
    "forward_share": {
        "label": "Part des passes réussies qui font avancer le jeu",
        "definition": ("Passes réussies jouées au milieu, hors coups de pied arrêtés, avec un gain d'au moins "
                       "10 m vers le but ou une entrée dans la surface, rapportées à toutes ses passes réussies "
                       "au milieu."),
        "unit": "%",
    },
    "line_breaking_per90": {
        "label": "Passes qui éliminent au moins 2 adversaires, pour 90 minutes au milieu",
        "definition": ("Passes réussies hors coups de pied arrêtés qui dépassent au moins 2 adversaires visibles "
                       "sur la photo 360, ramenées à 90 minutes jouées au milieu."),
        "unit": "/90 min",
    },
}


def kpi_value(key: str, numbers: dict) -> Optional[float]:
    passing, minutes = numbers["midfield_passing"], numbers["minutes_midfield"]
    if key == "forward_share":
        return _pct(passing["progressive_completed"], passing["completed"])
    if key == "line_breaking_per90":
        return _per90(passing["line_breaking_completed"], minutes)
    raise KeyError(key)


def kpi_block(key: str, first: dict, second: dict) -> dict:
    """Un indicateur, sa valeur sur le match analysé puis sur le match suivant."""
    return dict(KPIS[key], key=key, match=kpi_value(key, first), next_match=kpi_value(key, second))


def benchmark_tallies(events: List[dict], frames: Dict[str, dict], lineups: List[dict],
                      team: str) -> Dict[int, Dict[str, float]]:
    """Passes et minutes au milieu de chaque joueur d'une équipe sur un match : la base des repères."""
    lengths = period_lengths(events)
    tallies = {}
    for side in lineups:
        if side["team_name"] != team:
            continue
        for player in side["lineup"]:
            if not player.get("positions"):
                continue
            minutes = minutes_played(player["positions"], lengths)["midfield"]
            if minutes <= 0:
                continue
            row = midfield_passing(events, frames, player["player_id"])
            row["minutes_midfield"] = minutes
            tallies[player["player_id"]] = row
    return tallies


def add_tallies(total: Dict[str, float], row: Dict[str, float]) -> None:
    """Cumule les compteurs d'un match dans le total d'un joueur."""
    for key, value in row.items():
        total[key] = total.get(key, 0) + value
    total["matches"] = total.get("matches", 0) + 1


def kpi_benchmarks(totals: Dict[int, Dict[str, float]], names: Dict[int, str]) -> List[dict]:
    """Repères : les indicateurs d'objectif, même définition et mêmes données, pour d'autres milieux."""
    rows = []
    for pid, total in totals.items():
        numbers = {"midfield_passing": total, "minutes_midfield": total["minutes_midfield"]}
        row = {"id": pid, "name": names[pid], "matches": total["matches"],
               "minutes_midfield": round(total["minutes_midfield"], 1), "passes_completed": total["completed"]}
        row.update({key: kpi_value(key, numbers) for key in KPIS})
        rows.append(row)
    return sorted(rows, key=lambda r: -r["minutes_midfield"])


def match_numbers(match: MatchInfo, player_id: int, events: List[dict], frames: Dict[str, dict],
                  lineups: List[dict]) -> dict:
    """Tous les chiffres d'un joueur sur un match."""
    spells = next(p["positions"] for team in lineups for p in team["lineup"] if p["player_id"] == player_id)
    minutes = minutes_played(spells, period_lengths(events))
    mine = [(i, ev) for i, ev in enumerate(events) if ev.get("player", {}).get("id") == player_id]
    actions = [(i, ev) for i, ev in mine if ev["type"]["name"] not in ADMIN_TYPES]

    passes = [ev for _, ev in actions if is_pass(ev)]
    completed = [ev for ev in passes if is_completed_pass(ev)]
    line_breaking = [ev for ev in completed if is_open_play_pass(ev)
                     and (bypassed_opponents(ev, frames.get(ev["id"])) or 0) >= 2]
    under_pressure = [ev for ev in passes if ev.get("under_pressure")]

    ctx = match_context(events, player_id)
    receipts = [(i, ev) for i, ev in actions if ev["type"]["name"] == "Ball Receipt*" and "ball_receipt" not in ev]
    pressured = [(i, ev) for i, ev in receipts if ev["id"] in ctx.pressed_receipts]
    kept = 0
    for i, _ in pressured:
        after = next_action(events, i)
        if after is not None and after["type"] not in LOSS_TYPES and after["outcome"] in ("complete", "kept"):
            kept += 1

    carries = [ev for _, ev in actions if ev["type"]["name"] == "Carry"]
    progressive_carries = [ev for ev in carries
                           if is_progressive(to_metres(ev["location"]), to_metres(ev["carry"]["end_location"]))]
    pressures = [ev for _, ev in actions if ev["type"]["name"] == "Pressure"]
    losses = [ev for _, ev in actions if ev["type"]["name"] in LOSS_TYPES]
    failed = [ev for ev in passes if "outcome" in ev["pass"]]
    codes = {code.key: sum(1 for _, ev in actions if RULES[code.key](ev, frames.get(ev["id"]), ctx)) for code in CODES}

    return {
        "match": match.as_dict(),
        "minutes": minutes["total"],
        "minutes_midfield": minutes["midfield"],
        "roles": [spell["position"] for spell in spells],
        "events_total": len(mine),
        "actions": len(actions),
        "actions_with_360": sum(1 for _, ev in actions if ev["id"] in frames),
        "passes": {
            "attempted": len(passes),
            "completed": len(completed),
            "completion_pct": _pct(len(completed), len(passes)),
            "progressive_completed": sum(1 for ev in passes if is_progressive_pass(ev)),
            "line_breaking_completed": len(line_breaking),
            "line_breaking_per90": _per90(len(line_breaking), minutes["total"]),
            "under_pressure_attempted": len(under_pressure),
            "under_pressure_completed": sum(1 for ev in under_pressure if is_completed_pass(ev)),
            "key_passes": codes["passe_cle"],
        },
        "receptions": {
            "successful": len(receipts),
            "with_360": sum(1 for _, ev in receipts if ev["id"] in frames),
            "pressed": len(pressured),
            "pressed_kept": kept,
            "pressed_kept_pct": _pct(kept, len(pressured)),
        },
        "midfield_passing": midfield_passing(events, frames, player_id),
        "carries": {"total": len(carries), "progressive": len(progressive_carries)},
        "defending": {
            "pressures": len(pressures),
            "counterpressures": sum(1 for ev in pressures if ev.get("counterpress")),
            "recoveries": sum(1 for _, ev in actions if is_recovery(ev)),
        },
        "losses": {
            "miscontrols": sum(1 for ev in losses if ev["type"]["name"] == "Miscontrol"),
            "dispossessed": sum(1 for ev in losses if ev["type"]["name"] == "Dispossessed"),
            "failed_passes": len(failed),
        },
        "shots": sum(1 for _, ev in actions if ev["type"]["name"] == "Shot"),
        "codes": codes,
    }
