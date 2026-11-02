"""Chemins et constantes du projet."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data" / "statsbomb"
OUT_DIR = ROOT / "out"
WEB_DATA_DIR = ROOT / "web" / "data"
VALIDATION_ANSWERS = ROOT / "validation" / "answers.json"

STATSBOMB_RAW = "https://raw.githubusercontent.com/statsbomb/open-data/master/data"
ATTRIBUTION = "Données : StatsBomb Open Data (Hudl StatsBomb)"

PSG = "Paris Saint-Germain"
SPAIN = "Spain"

# Le joueur étudié.
FOCUS_PLAYER_ID = 144059
FOCUS_PLAYER_NAME = "Warren Zaïre-Emery"
FOCUS_PLAYER_SHORT = "Warren"
FOCUS_PLAYER_CODE = "WZE"              # préfixe des codes Sportscode
FOCUS_PLAYER_BIRTH_DATE = "2006-03-08"  # date de naissance publique, absente des données StatsBomb

MATCH_ID = 3837896       # PSG 4-2 Nantes, 4 mars 2023 : le match analysé
NEXT_MATCH_ID = 3837902  # Brest 1-2 PSG, 11 mars 2023 : le match de vérification


@dataclass(frozen=True)
class Competition:
    """Une saison StatsBomb et l'équipe dont on garde les matchs."""

    label: str
    competition_id: int
    season_id: int
    team: str


# Corpus de référence : les milieux de ces équipes forment la bibliothèque de « jumeaux ».
CORPUS = (
    Competition("Ligue 1 2022/23", 7, 235, PSG),
    Competition("Euro 2020", 55, 43, SPAIN),
    Competition("Coupe du monde 2022", 43, 106, SPAIN),
    Competition("Euro 2024", 55, 282, SPAIN),
)
