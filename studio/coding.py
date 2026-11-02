"""Codage automatique des actions d'un joueur, rangées par objectif.

Chaque code a une règle explicite, lisible, appliquée aux événements
StatsBomb (et au freeze-frame 360 quand la règle en a besoin).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Dict, FrozenSet, List, Optional, Tuple

from .pitch import corridor, is_progressive, third, to_metres
from .situations import ADMIN_TYPES, pressed_on_the_ball, timestamp_seconds

SET_PIECES = frozenset({"Throw-in", "Corner", "Kick Off", "Goal Kick"})
FAILED_PASS = frozenset({"Incomplete", "Out", "Pass Offside"})
WON = frozenset({"Won", "Success", "Success In Play", "Success Out"})


@dataclass(frozen=True)
class Code:
    """Un code du dictionnaire : nom Sportscode (ASCII), libellé, objectif et règle."""

    key: str
    name: str
    label: str
    objective: str
    color: Tuple[int, int, int]
    rule: str


CODES: Tuple[Code, ...] = (
    Code("passe_progressive", "Passe progressive", "Passe vers l'avant", "Progresser", (0x2E, 0x86, 0xDE),
         "Passe réussie hors coup de pied arrêté, avec un gain d'au moins 10 m vers le but ou une entrée dans la surface."),
    Code("passe_elimine_2", "Passe qui elimine 2+", "Passe qui élimine au moins 2 adversaires", "Progresser",
         (0x1A, 0x52, 0x76),
         "Passe réussie hors coup de pied arrêté ; au moins 2 adversaires visibles sur la photo 360 (gardien exclu) "
         "se trouvent entre le point de départ et le point d'arrivée, dans la profondeur."),
    Code("conduite_progressive", "Conduite progressive", "Conduite vers l'avant", "Progresser", (0x17, 0xA5, 0x89),
         "Conduite de balle avec un gain d'au moins 10 m vers le but ou une entrée dans la surface."),
    Code("passe_cle", "Passe cle", "Passe décisive ou menant à un tir", "Progresser", (0xFF, 0xFF, 0xFF),
         "Passe suivie d'un tir d'un partenaire (shot_assist) ou d'un but (goal_assist)."),
    Code("reception_sous_pression", "Reception sous pression", "Réception sous pression", "Resister a la pression",
         (0xDA, 0x29, 0x1C),
         "Réception réussie, puis pression adverse avant qu'il lâche le ballon (indicateur « under_pressure » "
         "de StatsBomb sur la réception ou sur ses actions suivantes)."),
    Code("passe_sous_pression", "Passe sous pression", "Passe sous pression", "Resister a la pression",
         (0x8E, 0x44, 0xAD), "Passe (hors touche) jouée sous pression, réussie ou non."),
    Code("pression", "Pression", "Pression", "Presser et recuperer", (0xF1, 0xC4, 0x0F),
         "Événement Pressure, hors contre-pressing."),
    Code("contre_pressing", "Contre-pressing", "Contre-pressing", "Presser et recuperer", (0xF3, 0x9C, 0x12),
         "Événement Pressure dans les secondes qui suivent une perte de balle de l'équipe (counterpress)."),
    Code("recuperation", "Recuperation", "Récupération", "Presser et recuperer", (0x27, 0xAE, 0x60),
         "Ball Recovery réussie, interception gagnée ou tacle gagné."),
    Code("perte", "Perte de balle", "Perte de balle", "Securiser le ballon", (0x7F, 0x8C, 0x8D),
         "Contrôle manqué (Miscontrol) ou ballon perdu au duel (Dispossessed)."),
    Code("passe_non_aboutie", "Passe non aboutie", "Passe non aboutie", "Securiser le ballon", (0x34, 0x49, 0x5E),
         "Passe (hors touche) incomplète, sortie ou hors-jeu."),
)
CODES_BY_KEY: Dict[str, Code] = {c.key: c for c in CODES}


def _kind(ev: dict) -> str:
    return ev["type"]["name"]


def is_pass(ev: dict) -> bool:
    """Passe comptée dans le volume de jeu (les touches sont exclues)."""
    return _kind(ev) == "Pass" and ev["pass"].get("type", {}).get("name") != "Throw-in"


def is_completed_pass(ev: dict) -> bool:
    return is_pass(ev) and "outcome" not in ev["pass"]


def is_open_play_pass(ev: dict) -> bool:
    return is_pass(ev) and ev["pass"].get("type", {}).get("name") not in SET_PIECES


def is_progressive_pass(ev: dict) -> bool:
    return (is_completed_pass(ev) and is_open_play_pass(ev)
            and is_progressive(to_metres(ev["location"]), to_metres(ev["pass"]["end_location"])))


def bypassed_opponents(ev: dict, frame: Optional[dict]) -> Optional[int]:
    """Adversaires visibles (gardien exclu) dépassés par une passe, d'après la photo 360.

    Un adversaire est dépassé s'il se trouve, dans la profondeur, entre le
    point de départ et le point d'arrivée. None sans photo 360.
    """
    if frame is None or _kind(ev) != "Pass":
        return None
    start_x, end_x = ev["location"][0], ev["pass"]["end_location"][0]
    if end_x <= start_x:
        return 0
    return sum(1 for p in frame["freeze_frame"]
               if not p["teammate"] and not p["keeper"] and start_x < p["location"][0] < end_x)


def is_recovery(ev: dict) -> bool:
    kind = _kind(ev)
    if kind == "Ball Recovery":
        return not ev.get("ball_recovery", {}).get("recovery_failure")
    if kind == "Interception":
        return ev["interception"]["outcome"]["name"] in WON
    if kind == "Duel":
        duel = ev.get("duel", {})
        return duel.get("type", {}).get("name") == "Tackle" and duel.get("outcome", {}).get("name") in WON
    return False


@dataclass(frozen=True)
class MatchContext:
    """Ce qu'une règle ou un commentaire doit savoir au-delà de l'événement lui-même."""

    pressed_receipts: FrozenSet[str] = frozenset()
    passer_of: Dict[str, int] = field(default_factory=dict)  # réception -> joueur qui a passé


def match_context(events: List[dict], player_id: int) -> MatchContext:
    """Réceptions du joueur suivies d'une pression avant qu'il lâche le ballon, et leurs passeurs."""
    by_id = {ev["id"]: ev for ev in events}
    pressed, passer_of = set(), {}
    for i, ev in enumerate(events):
        if ev["type"]["name"] != "Ball Receipt*" or ev.get("player", {}).get("id") != player_id:
            continue
        if "ball_receipt" not in ev and pressed_on_the_ball(events, i):
            pressed.add(ev["id"])
        for rid in ev.get("related_events", []):
            rel = by_id.get(rid)
            if rel and rel["type"]["name"] == "Pass":
                passer_of[ev["id"]] = rel["player"]["id"]
    return MatchContext(frozenset(pressed), passer_of)


Rule = Callable[[dict, Optional[dict], MatchContext], bool]
RULES: Dict[str, Rule] = {
    "passe_progressive": lambda ev, fr, ctx: is_progressive_pass(ev),
    "passe_elimine_2": lambda ev, fr, ctx: (is_completed_pass(ev) and is_open_play_pass(ev)
                                            and (bypassed_opponents(ev, fr) or 0) >= 2),
    "conduite_progressive": lambda ev, fr, ctx: (_kind(ev) == "Carry" and is_progressive(
        to_metres(ev["location"]), to_metres(ev["carry"]["end_location"]))),
    "passe_cle": lambda ev, fr, ctx: is_pass(ev) and bool(ev["pass"].get("shot_assist")
                                                         or ev["pass"].get("goal_assist")),
    "reception_sous_pression": lambda ev, fr, ctx: ev["id"] in ctx.pressed_receipts,
    "passe_sous_pression": lambda ev, fr, ctx: is_pass(ev) and bool(ev.get("under_pressure")),
    "pression": lambda ev, fr, ctx: _kind(ev) == "Pressure" and not ev.get("counterpress"),
    "contre_pressing": lambda ev, fr, ctx: _kind(ev) == "Pressure" and bool(ev.get("counterpress")),
    "recuperation": lambda ev, fr, ctx: is_recovery(ev),
    "perte": lambda ev, fr, ctx: _kind(ev) in ("Miscontrol", "Dispossessed"),
    "passe_non_aboutie": lambda ev, fr, ctx: (is_pass(ev)
                                              and ev["pass"].get("outcome", {}).get("name") in FAILED_PASS),
}


@dataclass
class CodedAction:
    """Une action du joueur et les codes qu'elle reçoit."""

    event: dict
    codes: List[str]
    labels: List[Tuple[str, str]] = field(default_factory=list)
    free_text: str = ""

    @property
    def period(self) -> int:
        return self.event["period"]

    @property
    def timestamp(self) -> float:
        return timestamp_seconds(self.event["timestamp"])


def _opponents_within(frame: Optional[dict], ev: dict, radius_m: float) -> Optional[int]:
    if frame is None or "location" not in ev:
        return None
    actor = next((p["location"] for p in frame["freeze_frame"] if p["actor"]), ev["location"])
    ax, ay = to_metres(actor)
    count = 0
    for p in frame["freeze_frame"]:
        if p["teammate"]:
            continue
        x, y = to_metres(p["location"])
        if ((x - ax) ** 2 + (y - ay) ** 2) ** 0.5 < radius_m:
            count += 1
    return count


FRENCH_TYPES = {"Ball Receipt*": "Reception", "Pass": "Passe", "Carry": "Conduite", "Pressure": "Pression",
                "Ball Recovery": "Recuperation", "Interception": "Interception", "Duel": "Duel",
                "Miscontrol": "Controle manque", "Dispossessed": "Ballon perdu", "Shot": "Tir", "Dribble": "Dribble"}


def describe(ev: dict, frame: Optional[dict], names: Dict[int, str],
             ctx: MatchContext) -> Tuple[List[Tuple[str, str]], str]:
    """Labels (groupe, texte) et commentaire factuel d'une action."""
    kind = _kind(ev)
    pressed = ev["id"] in ctx.pressed_receipts if kind == "Ball Receipt*" else bool(ev.get("under_pressure"))
    labels = [("Periode", f"{ev['period']}MT"), ("Role", ev.get("position", {}).get("name", "?")),
              ("Sous pression", "Oui" if pressed else "Non")]
    if "location" in ev:
        x, y = to_metres(ev["location"])
        labels += [("Zone", third(x)), ("Couloir", corridor(y))]
    near = _opponents_within(frame, ev, 5.0)
    labels.append(("Adversaires a moins de 5 m", "pas de 360" if near is None else str(near)))
    text = f"{ev['minute']:02d}:{ev['second']:02d} {FRENCH_TYPES.get(kind, kind.replace('*', ''))}"
    if kind == "Ball Receipt*" and ev["id"] in ctx.passer_of:
        text += f" (passe de {names.get(ctx.passer_of[ev['id']], '?')})"
    elif kind == "Pass":
        pa = ev["pass"]
        labels.append(("Resultat", "Reussie" if "outcome" not in pa else "Ratee"))
        bypassed = bypassed_opponents(ev, frame)
        labels.append(("Adversaires elimines (360)", "pas de 360" if bypassed is None else str(bypassed)))
        recipient = pa.get("recipient")
        if recipient:
            text += f" vers {names.get(recipient['id'], recipient['name'])}"
        gain = (pa["end_location"][0] - ev["location"][0]) * 105 / 120
        text += f" ({gain:+.0f} m)"
    elif kind == "Carry":
        gain = (ev["carry"]["end_location"][0] - ev["location"][0]) * 105 / 120
        text += f" ({gain:+.0f} m)"
    return labels, text


def code_actions(events: List[dict], frames: Dict[str, dict], player_id: int,
                 names: Dict[int, str]) -> List[CodedAction]:
    """Toutes les actions codées du joueur, dans l'ordre du match."""
    ctx = match_context(events, player_id)
    coded = []
    for ev in events:
        if ev.get("player", {}).get("id") != player_id or _kind(ev) in ADMIN_TYPES:
            continue
        frame = frames.get(ev["id"])
        keys = [code.key for code in CODES if RULES[code.key](ev, frame, ctx)]
        if keys:
            labels, text = describe(ev, frame, names, ctx)
            coded.append(CodedAction(ev, keys, labels, text))
    return coded
