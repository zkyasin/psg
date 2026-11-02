#!/usr/bin/env python3
"""Fabrique web/data/sample_scene.json (contrat scène v1) depuis StatsBomb Open Data 360.

Données de développement pour la maquette « Et si… ? » :
- trois réceptions réelles de Warren Zaïre-Emery (PSG 4-2 Nantes, 4 mars 2023) ;
- pour chacune, un jumeau provisoire (marqué "dev": true) : la réception d'un autre
  milieu du PSG dont la configuration de joueurs autour du receveur est la plus proche.

Rien n'est inventé : on garde les positions des joueurs visibles à l'instant de
l'événement (freeze-frame 360), sans aucune trajectoire interpolée.

Usage (bibliothèque standard uniquement) :
  /usr/bin/python3 -I web/tools/make_sample.py \
      --events DIR_EVENTS --threesixty DIR_360 \
      --matches FICHIER_MATCHES_7_235.json --lineups DIR_LINEUPS \
      [--out web/data/sample_scene.json] [--list]

Repère du contrat : mètres sur 105 x 68 ; x de 0 (but de l'équipe du receveur) à 105
(but adverse) ; y de 0 à 68 avec y = 0 sur la ligne de touche StatsBomb y = 0.
"""

import argparse
import itertools
import json
import math
import os
import sys

SX, SY = 105.0 / 120.0, 68.0 / 80.0
WZE_ID = 144059
NANTES_MATCH = 3837896

# Réceptions choisies à la main pour la démo (critères affichés par --list) :
#  10'41  21 joueurs visibles, adversaire à 3,5 m, puis passe vers l'avant ;
#  08'11  20 joueurs visibles, deux lignes vers l'avant déjà ouvertes ;
#  09'54  seule réception marquée « sous pression » par StatsBomb (adversaire à 1,9 m).
DEFAULT_EVENTS = [
    "17e57f63-2085-467b-826a-568cb14c5292",
    "ce64fa21-9a11-4f7d-abb9-4c79b46fc614",
    "01cc2dde-9d42-430f-8e57-a47f8656704a",
]

# Milieux défensifs et axiaux (identifiants de position StatsBomb).
MID_POSITIONS = {9, 10, 11, 13, 14, 15}
SHORT_TEAM = {"Paris Saint-Germain": "PSG"}

# Recherche du jumeau provisoire.
K_OPP, K_MATE, RADIUS = 5, 4, 25.0
MISS_COST = 8.0
W_LOC, W_MATE = 0.35, 0.5


def to_m(p):
    return (round(p[0] * SX, 2), round(p[1] * SY, 2))


def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def polygon(visible_area):
    pts = [to_m((visible_area[i], visible_area[i + 1])) for i in range(0, len(visible_area) - 1, 2)]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    return [list(p) for p in pts]


def next_pass(events, i, player_id):
    """Prochaine passe du receveur dans la même possession (après une éventuelle conduite)."""
    e = events[i]
    for e2 in events[i + 1:i + 12]:
        if e2.get("possession") != e["possession"]:
            return None
        pid = e2.get("player", {}).get("id")
        name = e2["type"]["name"]
        if pid == player_id and name == "Pass":
            return e2
        if pid == player_id and name in ("Dispossessed", "Miscontrol", "Shot", "Dribble"):
            return None
        if pid not in (player_id, None) and name not in ("Pressure", "Duel"):
            return None
    return None


def pass_origin(event, by_id):
    for rid in event.get("related_events", []):
        rel = by_id.get(rid)
        if rel and rel["type"]["name"] == "Pass":
            return to_m(rel["location"])
    return None


def ball_out_of(pass_event):
    if pass_event is None:
        return None
    outcome = pass_event["pass"].get("outcome", {}).get("name")
    return {
        "type": "Pass",
        "from": list(to_m(pass_event["location"])),
        "to": list(to_m(pass_event["pass"]["end_location"])),
        "outcome": "complete" if outcome is None else outcome.lower(),
    }


def rel_sets(loc, frame):
    """Positions relatives au receveur des adversaires et partenaires proches."""
    opp, mate = [], []
    for p in frame:
        if p["actor"]:
            continue
        x, y = to_m(p["location"])
        d = (x - loc[0], y - loc[1])
        if math.hypot(*d) > RADIUS:
            continue
        (mate if p["teammate"] else opp).append(d)
    opp.sort(key=lambda v: math.hypot(*v))
    mate.sort(key=lambda v: math.hypot(*v))
    return opp[:K_OPP], mate[:K_MATE]


def assign_cost(a, b):
    """Coût de l'appariement optimal joueur à joueur (exhaustif, ensembles de taille <= 5)."""
    if len(a) < len(b):
        a, b = b, a
    if not b:
        return MISS_COST * len(a)
    best = math.inf
    for perm in itertools.permutations(range(len(a)), len(b)):
        c = 0.0
        for j, i in enumerate(perm):
            c += math.hypot(a[i][0] - b[j][0], a[i][1] - b[j][1])
            if c >= best:
                break
        best = min(best, c)
    return best + MISS_COST * (len(a) - len(b))


def situation_distance(q, c, mirrored):
    cy = -1.0 if mirrored else 1.0
    c_loc = (c["loc"][0], 68.0 - c["loc"][1]) if mirrored else c["loc"]
    d_loc = math.hypot(q["loc"][0] - c_loc[0], q["loc"][1] - c_loc[1])
    c_opp = [(x, cy * y) for x, y in c["opp"]]
    c_mate = [(x, cy * y) for x, y in c["mate"]]
    n_opp = max(1, len(q["opp"]), len(c_opp))
    n_mate = max(1, len(q["mate"]), len(c_mate))
    return W_LOC * d_loc + assign_cost(q["opp"], c_opp) / n_opp + W_MATE * assign_cost(q["mate"], c_mate) / n_mate


def align(points, src, dst, mirrored):
    """Translate (et miroir éventuel autour du receveur) pour poser src sur dst."""
    out = []
    for x, y in points:
        dx, dy = x - src[0], y - src[1]
        if mirrored:
            dy = -dy
        out.append([round(dst[0] + dx, 2), round(dst[1] + dy, 2)])
    return out


def match_label(meta):
    home = SHORT_TEAM.get(meta["home_team"]["home_team_name"], meta["home_team"]["home_team_name"])
    away = SHORT_TEAM.get(meta["away_team"]["away_team_name"], meta["away_team"]["away_team_name"])
    return f"{home} {meta['home_score']}-{meta['away_score']} {away}"


def nickname(lineups_dir, match_id, player_id, fallback):
    path = os.path.join(lineups_dir, f"{match_id}.json")
    if os.path.exists(path):
        for team in load_json(path):
            for p in team["lineup"]:
                if p["player_id"] == player_id:
                    return p.get("player_nickname") or p["player_name"]
    return fallback


def build_pool(args, metas):
    """Toutes les réceptions réussies de milieux du PSG (hors Warren) avec freeze-frame."""
    pool = []
    for fn in sorted(os.listdir(args.events)):
        if not fn.endswith(".json"):
            continue
        mid = int(fn[:-5])
        tpath = os.path.join(args.threesixty, fn)
        if not os.path.exists(tpath):
            continue
        events = load_json(os.path.join(args.events, fn))
        frames = {f["event_uuid"]: f for f in load_json(tpath)}
        by_id = {e["id"]: e for e in events}
        for i, e in enumerate(events):
            if e["type"]["name"] != "Ball Receipt*" or e["team"]["name"] != "Paris Saint-Germain":
                continue
            if e.get("player", {}).get("id") == WZE_ID or e.get("position", {}).get("id") not in MID_POSITIONS:
                continue
            if "outcome" in e.get("ball_receipt", {}) or e["id"] not in frames:
                continue
            nxt = next_pass(events, i, e["player"]["id"])
            origin = pass_origin(e, by_id)
            if nxt is None or origin is None:
                continue
            loc = to_m(e["location"])
            fr = frames[e["id"]]
            opp, mate = rel_sets(loc, fr["freeze_frame"])
            pool.append({
                "match_id": mid, "event": e, "frame": fr, "loc": loc, "opp": opp, "mate": mate,
                "origin": origin, "ball_out": ball_out_of(nxt),
            })
    return pool


def scene_from(event, frame, by_id, events, i, meta):
    loc = to_m(event["location"])
    nxt = next_pass(events, i, WZE_ID)
    return {
        "id": f"wze-{NANTES_MATCH}-{event['minute']:02d}{event['second']:02d}",
        "match": {"id": NANTES_MATCH, "label": match_label(meta), "date": meta["match_date"]},
        "event_id": event["id"],
        "period": event["period"],
        "minute": event["minute"],
        "second": event["second"],
        "receiver": {
            "name": "Warren Zaïre-Emery", "short": "Warren",
            "x": loc[0], "y": loc[1], "position": event.get("position", {}).get("name"),
        },
        "under_pressure": bool(event.get("under_pressure", False)),
        "players": [
            {"x": to_m(p["location"])[0], "y": to_m(p["location"])[1],
             "teammate": p["teammate"], "actor": p["actor"], "keeper": p["keeper"]}
            for p in frame["freeze_frame"]
        ],
        "visible_area": polygon(frame["visible_area"]),
        "ball_in": {"from": list(pass_origin(event, by_id)), "to": list(loc)},
        "ball_out": ball_out_of(nxt),
        "twins": [],
    }


def twin_entry(cand, scene_loc, mirrored, dist, metas, lineups_dir):
    e, fr = cand["event"], cand["frame"]
    src = cand["loc"]
    pts = [to_m(p["location"]) for p in fr["freeze_frame"]]
    aligned = align(pts, src, scene_loc, mirrored)
    players = [
        {"x": a[0], "y": a[1], "teammate": p["teammate"], "actor": p["actor"], "keeper": p["keeper"]}
        for a, p in zip(aligned, fr["freeze_frame"])
    ]
    bo = cand["ball_out"]
    meta = metas[cand["match_id"]]
    return {
        "player": nickname(lineups_dir, cand["match_id"], e["player"]["id"], e["player"]["name"]),
        "team": e["team"]["name"],
        "match": {"id": cand["match_id"], "label": match_label(meta), "date": meta["match_date"]},
        "event_id": e["id"],
        "minute": e["minute"],
        "second": e["second"],
        "distance": round(dist, 2),
        "mirrored": mirrored,
        "players_aligned": players,
        "visible_area_aligned": align(polygon(fr["visible_area"]), src, scene_loc, mirrored),
        "ball_in_aligned": {"from": align([cand["origin"]], src, scene_loc, mirrored)[0], "to": list(scene_loc)},
        "ball_out_aligned": None if bo is None else {
            "type": bo["type"],
            "from": align([bo["from"]], src, scene_loc, mirrored)[0],
            "to": align([bo["to"]], src, scene_loc, mirrored)[0],
            "outcome": bo["outcome"],
        },
        "validated": False,
        "dev": True,
    }


def list_candidates(events, frames):
    print("minute  id        visibles  adv.proche  sous_pression  passe_suivante(dx m)")
    for i, e in enumerate(events):
        if e["type"]["name"] != "Ball Receipt*" or e.get("player", {}).get("id") != WZE_ID:
            continue
        if e["id"] not in frames or "outcome" in e.get("ball_receipt", {}):
            continue
        loc = to_m(e["location"])
        ff = frames[e["id"]]["freeze_frame"]
        near = min((math.dist(loc, to_m(p["location"])) for p in ff if not p["teammate"]), default=float("nan"))
        nxt = next_pass(events, i, WZE_ID)
        dx = None if nxt is None else round((nxt["pass"]["end_location"][0] - nxt["location"][0]) * SX, 1)
        print(f"{e['minute']:02d}'{e['second']:02d}  {e['id'][:8]}  {len(ff):>8}  {near:>10.1f}  "
              f"{str(bool(e.get('under_pressure'))):>13}  {dx}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--events", required=True, help="dossier des événements StatsBomb (<match_id>.json)")
    ap.add_argument("--threesixty", required=True, help="dossier des freeze-frames 360 (<match_id>.json)")
    ap.add_argument("--matches", required=True, help="fichier matches/7/235.json (Ligue 1 2022/23)")
    ap.add_argument("--lineups", required=True, help="dossier lineups/<match_id>.json")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "sample_scene.json"))
    ap.add_argument("--event", action="append", help="identifiant d'événement (répétable)")
    ap.add_argument("--list", action="store_true", help="liste les réceptions de Warren et sort")
    args = ap.parse_args()

    metas = {m["match_id"]: m for m in load_json(args.matches)}
    events = load_json(os.path.join(args.events, f"{NANTES_MATCH}.json"))
    frames = {f["event_uuid"]: f for f in load_json(os.path.join(args.threesixty, f"{NANTES_MATCH}.json"))}
    if args.list:
        list_candidates(events, frames)
        return
    by_id = {e["id"]: e for e in events}
    index = {e["id"]: i for i, e in enumerate(events)}

    pool = build_pool(args, metas)
    print(f"{len(pool)} réceptions de milieux du PSG indexées pour les jumeaux provisoires", file=sys.stderr)

    scenes, used_players = [], set()
    for eid in (args.event or DEFAULT_EVENTS):
        e = by_id[eid]
        scene = scene_from(e, frames[eid], by_id, events, index[eid], metas[NANTES_MATCH])
        loc = (scene["receiver"]["x"], scene["receiver"]["y"])
        opp, mate = rel_sets(loc, frames[eid]["freeze_frame"])
        q = {"loc": loc, "opp": opp, "mate": mate}
        ranked = []
        for c in pool:
            for mirrored in (False, True):
                c_loc = (c["loc"][0], 68.0 - c["loc"][1]) if mirrored else c["loc"]
                if math.hypot(loc[0] - c_loc[0], loc[1] - c_loc[1]) > 15.0:
                    continue
                ranked.append((situation_distance(q, c, mirrored), mirrored, c))
        ranked.sort(key=lambda r: r[0])
        best = next((r for r in ranked if r[2]["event"]["player"]["id"] not in used_players), ranked[0])
        used_players.add(best[2]["event"]["player"]["id"])
        scene["twins"].append(twin_entry(best[2], loc, best[1], best[0], metas, args.lineups))
        t = scene["twins"][0]
        print(f"{scene['id']}: jumeau {t['player']} ({t['match']['label']}, {t['minute']}') "
              f"distance {t['distance']} miroir={t['mirrored']}", file=sys.stderr)
        scenes.append(scene)

    doc = {
        "version": 1,
        "source": "StatsBomb Open Data 360",
        "note": "Données de développement : jumeaux provisoires (dev), à remplacer par les jumeaux validés.",
        "scenes": scenes,
    }
    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"écrit {out} ({len(scenes)} scènes)", file=sys.stderr)


if __name__ == "__main__":
    main()
