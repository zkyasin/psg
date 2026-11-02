"""Thèmes proposés pour la séance du lendemain (le positif d'abord).

Le moteur propose ; le choix final des thèmes et des actions reste humain.
"""
from __future__ import annotations

from typing import Dict, List, Optional

from .coding import bypassed_opponents, is_completed_pass, is_open_play_pass
from .lanes import forward_lanes
from .pitch import third, to_metres
from .scenes import scene_id
from .situations import Situation

MAX_ACTIONS = 5
SIDEWAYS_MAX = 2.0     # m : passe « latérale ou en retrait » si elle gagne au plus 2 m
PRESS_TO_REGAIN = 5.0  # s : récupération de l'équipe dans les 5 s suivant la pression


def _clock(minute: int, second: int) -> str:
    return f"{minute:02d}:{second:02d}"


def _action_text(out: Optional[dict]) -> str:
    if out is None:
        return "suite inconnue"
    gain = out["to"][0] - out["from"][0]
    if out["type"] == "Pass":
        return f"passe {'réussie' if out['outcome'] == 'complete' else 'non aboutie'} ({gain:+.0f} m)"
    if out["type"] == "Carry":
        return f"conduite ({gain:+.0f} m)"
    if out["type"] == "Shot":
        return "tir"
    return "perte de balle"


def _proposal(s: Optional[Situation], action: dict, summary: str) -> dict:
    return {"scene_id": scene_id(s) if s else None, "receipt_event_id": s.event_id if s else None,
            "action_event_id": action["id"], "period": action["period"], "minute": action["minute"],
            "second": action["second"], "summary": summary}



def session_themes(receptions: List[Situation], events: List[dict], frames: Dict[str, dict],
                     player_id: int) -> List[dict]:
    """Trois thèmes (deux positifs, un axe de progrès) et une alternative, avec leurs actions proposées."""
    by_action = {s.ball_out["event_id"]: s for s in receptions if s.ball_out and s.ball_out.get("event_id")}
    mine = [ev for ev in events if ev.get("player", {}).get("id") == player_id]

    # 1. Casser une ligne : passes réussies qui dépassent au moins 2 adversaires visibles.
    breaking = []
    for ev in mine:
        if is_completed_pass(ev) and is_open_play_pass(ev):
            n = bypassed_opponents(ev, frames.get(ev["id"])) or 0
            if n >= 2:
                gain = (ev["pass"]["end_location"][0] - ev["location"][0]) * 105 / 120
                breaking.append((by_action.get(ev["id"]) is None, -n, -gain, ev, n, gain))
    breaking.sort(key=lambda r: r[:3])
    theme_break = [_proposal(by_action.get(ev["id"]), ev,
                              f"{_clock(ev['minute'], ev['second'])} · passe réussie ({gain:+.0f} m) · "
                              f"{n} adversaires dépassés (photo 360)"
                              + (" · sous pression" if ev.get("under_pressure") else ""))
                   for *_, ev, n, gain in breaking[:MAX_ACTIONS]]

    # 2. Recevoir sous pression et garder le ballon.
    kept = [s for s in receptions if s.under_pressure and s.ball_out
            and s.ball_out["type"] in ("Pass", "Carry") and s.ball_out["outcome"] in ("complete", "kept")]
    kept.sort(key=lambda s: s.nearest_opponent)
    events_by_id = {ev["id"]: ev for ev in events}
    theme_press = [_proposal(s, events_by_id[s.event_id],
                              f"{_clock(s.minute, s.second)} · reçu avec un adversaire à "
                              f"{s.nearest_opponent:.1f} m · {_action_text(s.ball_out)}")
                   for s in kept[:MAX_ACTIONS]]

    # 3. Oser vers l'avant : jeu latéral ou en retrait alors qu'une ligne vers l'avant était ouverte
    #    (modèle de temps d'interception, le même que la maquette 3D).
    timid = []
    for s in receptions:
        out = s.ball_out
        if not out or out["type"] != "Pass" or out["to"][0] - out["from"][0] > SIDEWAYS_MAX:
            continue
        open_lanes = [lane for lane in forward_lanes(s.players, s.receiver) if lane["open"]]
        if open_lanes:
            best = max(open_lanes, key=lambda lane: (lane["bypassed"], lane["progress"]))
            timid.append((-len(open_lanes), -best["bypassed"], -best["progress"], s, len(open_lanes), best))
    timid.sort(key=lambda r: r[:3])

    def lanes_text(n: int) -> str:
        return f"{n} ligne{'s' if n > 1 else ''} vers l'avant {'étaient ouvertes' if n > 1 else 'était ouverte'}"

    theme_forward = [_proposal(s, events_by_id[s.event_id],
                                f"{_clock(s.minute, s.second)} · {_action_text(s.ball_out)} alors que "
                                f"{lanes_text(n)} (jusqu'à +{best['progress']:.0f} m, "
                                f"{best['bypassed']} adversaire{'s' if best['bypassed'] > 1 else ''} éliminé"
                                f"{'s' if best['bypassed'] > 1 else ''})")
                     for *_, s, n, best in timid[:MAX_ACTIONS]]

    # Alternative : presser juste (pression suivie d'une récupération de l'équipe en moins de 5 s).
    team_id = next((ev["team"]["id"] for ev in mine if "team" in ev), None)
    regains = []
    for i, ev in enumerate(events):
        if ev.get("player", {}).get("id") != player_id or ev["type"]["name"] != "Pressure":
            continue
        start = ev["minute"] * 60 + ev["second"]
        for later in events[i + 1:i + 40]:
            if later["minute"] * 60 + later["second"] - start > PRESS_TO_REGAIN:
                break
            if later.get("possession_team", {}).get("id") == team_id:
                x, _ = to_metres(ev["location"])
                regains.append((ev, later["minute"] * 60 + later["second"] - start, third(x)))
                break
    regains.sort(key=lambda r: (r[1], -r[0]["location"][0]))  # les plus rapides, puis les plus hautes

    def regain_text(dt: int) -> str:
        return "dans la même seconde" if dt == 0 else f"{dt} s plus tard"

    theme_pressing = [_proposal(None, ev, f"{_clock(ev['minute'], ev['second'])} · pression "
                                           f"({zone.lower()}), ballon récupéré par l'équipe {regain_text(dt)}")
                      for ev, dt, zone in regains[:MAX_ACTIONS]]

    return [
        {"key": "casser_une_ligne", "tone": "positif", "title": "Casser une ligne",
         "rule": "Passes réussies hors coups de pied arrêtés qui dépassent au moins 2 adversaires visibles "
                 "(photo 360), triées par nombre d'adversaires dépassés.",
         "actions": theme_break},
        {"key": "garder_sous_pression", "tone": "positif", "title": "Recevoir sous pression, garder le ballon",
         "rule": "Réceptions suivies d'une pression adverse, où le ballon est conservé (passe réussie ou "
                 "conduite), triées par distance au plus proche adversaire.",
         "actions": theme_press},
        {"key": "oser_vers_l_avant", "tone": "axe de progrès", "title": "Oser vers l'avant",
         "rule": f"Réceptions suivies d'une passe latérale ou en retrait (gain d'au plus {SIDEWAYS_MAX:.0f} m) "
                 "alors qu'au moins une ligne de passe vers l'avant était ouverte selon le modèle de temps "
                 "d'interception (le même que la maquette 3D). Positions figées sur une photo : à valider à l'œil.",
         "actions": theme_forward},
        {"key": "presser_juste", "tone": "alternative", "title": "Presser juste",
         "rule": f"Pressions suivies d'une récupération de l'équipe en moins de {PRESS_TO_REGAIN:.0f} s.",
         "actions": theme_pressing},
    ]
