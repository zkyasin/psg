"""Situations de réception : un Ball Receipt* réussi et sa photo 360.

Une situation, c'est l'instant où un milieu reçoit le ballon : la position
des joueurs visibles à cet instant (freeze-frame 360), la passe reçue et ce
que le receveur a fait ensuite. Rien n'est interpolé entre deux instants.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Collection, Dict, List, Optional

from .pitch import Point, distance, polygon_to_metres, to_metres

# Événements administratifs, exclus du décompte des actions.
ADMIN_TYPES = frozenset({"Starting XI", "Substitution", "Tactical Shift", "Player On", "Player Off",
                         "Half Start", "Half End"})
# Événements qui montrent que le ballon a quitté le receveur pour un partenaire.
TEAM_ON_BALL_TYPES = frozenset({"Ball Receipt*", "Pass", "Carry", "Shot", "Ball Recovery", "Dribble"})
LOSS_TYPES = frozenset({"Miscontrol", "Dispossessed"})


def is_midfield_role(position: str) -> bool:
    """Milieu défensif ou central (les rôles « Attacking Midfield » sont exclus)."""
    return "Midfield" in position and "Attacking" not in position


def timestamp_seconds(ts: str) -> float:
    """« 00:12:41.137 » en secondes depuis le début de la période."""
    h, m, s = ts.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


@dataclass
class Situation:
    """Une réception de ballon et son contexte, en mètres (repère de l'équipe du receveur)."""

    event_id: str
    match_id: int
    competition: str
    team: str
    player_id: int
    player: str
    position: str
    period: int
    minute: int
    second: int
    timestamp: float
    play_pattern: str
    under_pressure: bool             # pressé pendant qu'il a le ballon (réception comprise)
    under_pressure_at_receipt: bool  # indicateur posé sur la réception elle-même
    receiver: Point
    players: List[dict]          # {"x", "y", "teammate", "actor", "keeper"}
    visible_area: List[Point]
    ball_in: dict                # {"from", "to", "known", ...}
    ball_out: Optional[dict]     # {"type", "from", "to", "outcome", ...} ou None

    @property
    def nearest_opponent(self) -> float:
        """Distance (m) à l'adversaire visible le plus proche (inf si aucun)."""
        gaps = [distance(self.receiver, (p["x"], p["y"])) for p in self.players if not p["teammate"]]
        return min(gaps) if gaps else float("inf")


def _ball_in(receipt: dict, by_id: Dict[str, dict]) -> dict:
    """La passe reçue : du passeur (événement Pass lié) jusqu'au receveur."""
    to = to_metres(receipt["location"])
    for rid in receipt.get("related_events", []):
        ev = by_id.get(rid)
        if ev and ev["type"]["name"] == "Pass" and "location" in ev:
            return {"from": to_metres(ev["location"]), "to": to, "known": True,
                    "pass_event_id": ev["id"], "passer_id": ev["player"]["id"],
                    "pass_type": ev["pass"].get("type", {}).get("name", "Open Play")}
    return {"from": to, "to": to, "known": False}


def _pass_outcome(ev: dict) -> str:
    outcome = ev["pass"].get("outcome")
    return "complete" if outcome is None else outcome["name"].lower()


def touch_sequence(events: List[dict], index: int, horizon: int = 30) -> List[dict]:
    """Les événements du receveur de events[index], jusqu'à ce que le ballon le quitte.

    On reste dans la même possession et on s'arrête dès qu'un partenaire
    touche le ballon. Les événements adverses intercalés (pressing, duel) sont
    ignorés.
    """
    receipt = events[index]
    player_id = receipt["player"]["id"]
    team_id = receipt["team"]["id"]
    sequence = []
    for ev in events[index + 1:index + 1 + horizon]:
        if ev.get("possession") != receipt.get("possession"):
            break
        if ev.get("player", {}).get("id") != player_id:
            if ev.get("team", {}).get("id") == team_id and ev["type"]["name"] in TEAM_ON_BALL_TYPES:
                break  # le ballon est chez un partenaire
            continue
        sequence.append(ev)
        if ev["type"]["name"] in ("Pass", "Shot") or ev["type"]["name"] in LOSS_TYPES:
            break
    return sequence


def pressed_on_the_ball(events: List[dict], index: int) -> bool:
    """Le receveur a-t-il été pressé entre sa réception et le moment où il lâche le ballon ?

    Indicateur « under_pressure » de StatsBomb, lu sur la réception et sur
    chacune de ses actions suivantes (conduite, passe...).
    """
    return any(ev.get("under_pressure") for ev in [events[index]] + touch_sequence(events, index))


def next_action(events: List[dict], index: int) -> Optional[dict]:
    """Ce que le receveur de events[index] fait du ballon, dans la même possession.

    Retourne la première action « terminale » (passe, tir, perte) en gardant la
    conduite éventuelle qui la précède, ou la conduite seule si la possession
    continue autrement. None si rien n'est exploitable.
    """
    carry = None
    for ev in touch_sequence(events, index):
        kind = ev["type"]["name"]
        if kind == "Carry":
            start, end = to_metres(ev["location"]), to_metres(ev["carry"]["end_location"])
            carry = {"from": carry["from"] if carry else start, "to": end}
        elif kind == "Pass":
            return {"type": "Pass", "from": to_metres(ev["location"]), "to": to_metres(ev["pass"]["end_location"]),
                    "outcome": _pass_outcome(ev), "event_id": ev["id"], "carry": carry,
                    "under_pressure": bool(ev.get("under_pressure")),
                    "pass_type": ev["pass"].get("type", {}).get("name", "Open Play")}
        elif kind == "Shot":
            end = ev["shot"].get("end_location", ev["location"])
            return {"type": "Shot", "from": to_metres(ev["location"]), "to": to_metres(end[:2]),
                    "outcome": ev["shot"]["outcome"]["name"].lower(), "event_id": ev["id"], "carry": carry}
        elif kind in LOSS_TYPES:
            spot = to_metres(ev["location"])
            return {"type": kind, "from": spot, "to": spot, "outcome": "lost", "event_id": ev["id"], "carry": carry}
    if carry:
        return {"type": "Carry", "from": carry["from"], "to": carry["to"], "outcome": "kept",
                "event_id": None, "carry": None}
    return None


def extract_receptions(events: List[dict], frames: Dict[str, dict], *, match_id: int, competition: str,
                       team: str, names: Dict[int, str],
                       player_ids: Optional[Collection[int]] = None,
                       midfield_only: bool = True) -> List[Situation]:
    """Toutes les réceptions réussies, avec photo 360, des joueurs de `team`."""
    by_id = {ev["id"]: ev for ev in events}
    found = []
    for index, ev in enumerate(events):
        if ev["type"]["name"] != "Ball Receipt*" or ev.get("team", {}).get("name") != team:
            continue
        if "ball_receipt" in ev or "location" not in ev:  # réception ratée
            continue
        position = ev.get("position", {}).get("name", "")
        if midfield_only and not is_midfield_role(position):
            continue
        player_id = ev["player"]["id"]
        if player_ids is not None and player_id not in player_ids:
            continue
        frame = frames.get(ev["id"])
        if frame is None:
            continue
        players = []
        for p in frame["freeze_frame"]:
            x, y = to_metres(p["location"])
            players.append({"x": x, "y": y, "teammate": bool(p["teammate"]),
                            "actor": bool(p["actor"]), "keeper": bool(p["keeper"])})
        found.append(Situation(
            event_id=ev["id"], match_id=match_id, competition=competition, team=team,
            player_id=player_id, player=names.get(player_id, ev["player"]["name"]), position=position,
            period=ev["period"], minute=ev["minute"], second=ev["second"],
            timestamp=timestamp_seconds(ev["timestamp"]), play_pattern=ev.get("play_pattern", {}).get("name", ""),
            under_pressure=pressed_on_the_ball(events, index),
            under_pressure_at_receipt=bool(ev.get("under_pressure")), receiver=to_metres(ev["location"]),
            players=players, visible_area=polygon_to_metres(frame.get("visible_area", [])),
            ball_in=_ball_in(ev, by_id), ball_out=next_action(events, index)))
    return found
