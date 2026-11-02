"""Export des scènes au contrat v1 (web/data/candidates.json), lu par la maquette 3D.

Coordonnées en mètres sur 105 x 68, x vers le but adverse de l'équipe du
receveur, y = 0 sur la touche StatsBomb y = 0. Les jumeaux sont recalés
(miroir éventuel puis translation) pour que leur receveur tombe sur celui
de la scène.
"""
from __future__ import annotations

from typing import Callable, Collection, Dict, List, Optional, Sequence

from .config import ATTRIBUTION, FOCUS_PLAYER_SHORT
from .data import MatchInfo, short_team
from .pitch import LENGTH, WIDTH, Point
from .situations import Situation
from .twins import Twin, aligner

Transform = Callable[[Point], Point]


def _identity(p: Point) -> Point:
    return p


def _pt(p: Point) -> List[float]:
    return [round(p[0], 2), round(p[1], 2)]


def players(s: Situation, f: Transform = _identity) -> List[dict]:
    out = []
    for p in s.players:
        x, y = f((p["x"], p["y"]))
        out.append({"x": round(x, 2), "y": round(y, 2), "teammate": p["teammate"],
                    "actor": p["actor"], "keeper": p["keeper"]})
    return out


def ball_in(s: Situation, f: Transform = _identity) -> dict:
    return {"from": _pt(f(s.ball_in["from"])), "to": _pt(f(s.ball_in["to"])), "known": s.ball_in["known"]}


def ball_out(s: Situation, f: Transform = _identity) -> Optional[dict]:
    if s.ball_out is None:
        return None
    out = {"type": s.ball_out["type"], "from": _pt(f(s.ball_out["from"])), "to": _pt(f(s.ball_out["to"])),
           "outcome": s.ball_out["outcome"]}
    carry = s.ball_out.get("carry")
    if carry:
        out["carry"] = {"from": _pt(f(carry["from"])), "to": _pt(f(carry["to"]))}
    return out


def scene_id(s: Situation) -> str:
    return f"wze-{s.period}-{s.minute:02d}{s.second:02d}-{s.event_id[:4]}"


def twin_record(twin: Twin, rank: int, target: Point, matches: Dict[int, MatchInfo], validated: bool) -> dict:
    s = twin.situation
    f = aligner(twin, target)
    return {
        "player": s.player,
        "team": short_team(s.team),
        "match": matches[s.match_id].as_dict(),
        "event_id": s.event_id,
        "minute": s.minute,
        "second": s.second,
        "distance": round(twin.distance.total, 2),
        "mirrored": twin.mirrored,
        "players_aligned": players(s, f),
        "visible_area_aligned": [_pt(f(p)) for p in s.visible_area],
        "ball_in_aligned": ball_in(s, f),
        "ball_out_aligned": ball_out(s, f),
        "validated": validated,
        "rank": rank,
        "position": s.position,
        "under_pressure": s.under_pressure,
        "distance_detail": twin.distance.as_dict(),
    }


def scene_record(s: Situation, match: MatchInfo, found: Sequence[Twin], matches: Dict[int, MatchInfo],
                 validated: Collection[str] = ()) -> dict:
    return {
        "id": scene_id(s),
        "match": {"id": match.match_id, "label": match.label, "date": match.date},
        "event_id": s.event_id,
        "period": s.period,
        "minute": s.minute,
        "second": s.second,
        "receiver": {"name": s.player, "short": FOCUS_PLAYER_SHORT, "x": round(s.receiver[0], 2),
                     "y": round(s.receiver[1], 2), "position": s.position},
        "under_pressure": s.under_pressure,
        "players": players(s),
        "visible_area": [_pt(p) for p in s.visible_area],
        "ball_in": ball_in(s),
        "ball_out": ball_out(s),
        "twins": [twin_record(t, rank, s.receiver, matches, t.situation.event_id in validated)
                  for rank, t in enumerate(found, 1)],
    }


def candidates_document(scenes: List[dict]) -> dict:
    return {
        "version": 1,
        "source": "StatsBomb Open Data 360",
        "attribution": ATTRIBUTION,
        "pitch": {"length": LENGTH, "width": WIDTH, "units": "m"},
        "notes": ("Positions : photo 360 à l'instant de la réception (joueurs visibles uniquement, "
                  "partenaires anonymes sauf le receveur). under_pressure : pression adverse entre la "
                  "réception et le moment où il lâche le ballon. Les jumeaux sont recalés sur le receveur."),
        "scenes": scenes,
    }
