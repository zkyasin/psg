"""Lecture des fichiers StatsBomb Open Data rangés sous data/statsbomb."""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List

from .config import CORPUS, DATA_DIR, FOCUS_PLAYER_ID, FOCUS_PLAYER_NAME, Competition

# Noms affichés (français, courts).
TEAM_NAMES = {
    "Paris Saint-Germain": "PSG", "Olympique de Marseille": "Marseille", "Stade Brestois": "Brest",
    "Stade de Reims": "Reims", "OGC Nice": "Nice", "AS Monaco": "Monaco", "AC Ajaccio": "Ajaccio",
    "Clermont Foot": "Clermont", "Spain": "Espagne", "Croatia": "Croatie", "Italy": "Italie",
    "Albania": "Albanie", "Georgia": "Géorgie", "Germany": "Allemagne", "England": "Angleterre",
    "Sweden": "Suède", "Poland": "Pologne", "Slovakia": "Slovaquie", "Switzerland": "Suisse",
    "Japan": "Japon", "Morocco": "Maroc",
}

# Graphies corrigées quand le surnom StatsBomb est approximatif.
PLAYER_NAMES = {FOCUS_PLAYER_ID: FOCUS_PLAYER_NAME}


def short_team(name: str) -> str:
    return TEAM_NAMES.get(name, name)


def _read(path: Path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def load_matches(comp: Competition, data_dir: Path = DATA_DIR) -> list:
    return _read(data_dir / "matches" / str(comp.competition_id) / f"{comp.season_id}.json")


def load_events(match_id: int, data_dir: Path = DATA_DIR) -> list:
    return _read(data_dir / "events" / f"{match_id}.json")


def load_frames(match_id: int, data_dir: Path = DATA_DIR) -> Dict[str, dict]:
    """Freeze-frames 360 du match, indexés par identifiant d'événement."""
    return {f["event_uuid"]: f for f in _read(data_dir / "three-sixty" / f"{match_id}.json")}


def load_lineups(match_id: int, data_dir: Path = DATA_DIR) -> list:
    return _read(data_dir / "lineups" / f"{match_id}.json")


@dataclass(frozen=True)
class MatchInfo:
    """Métadonnées d'un match du corpus."""

    match_id: int
    date: str
    home: str
    away: str
    home_score: int
    away_score: int
    competition: str
    focus_team: str

    @property
    def label(self) -> str:
        return f"{short_team(self.home)} {self.home_score}-{self.away_score} {short_team(self.away)}"

    def as_dict(self) -> dict:
        return {"id": self.match_id, "label": self.label, "date": self.date, "competition": self.competition}


def corpus_matches(data_dir: Path = DATA_DIR) -> List[MatchInfo]:
    """Tous les matchs de l'équipe suivie dans chaque compétition du corpus, par date."""
    found = []
    for comp in CORPUS:
        for m in load_matches(comp, data_dir):
            home, away = m["home_team"]["home_team_name"], m["away_team"]["away_team_name"]
            if comp.team in (home, away):
                found.append(MatchInfo(m["match_id"], m["match_date"], home, away,
                                       m["home_score"], m["away_score"], comp.label, comp.team))
    return sorted(found, key=lambda mi: (mi.date, mi.match_id))


def display_names(lineups: list) -> Dict[int, str]:
    """Nom d'usage de chaque joueur des deux équipes (surnom StatsBomb sinon nom complet)."""
    names = {p["player_id"]: (p.get("player_nickname") or p["player_name"])
             for team in lineups for p in team["lineup"]}
    names.update({pid: name for pid, name in PLAYER_NAMES.items() if pid in names})
    return names
