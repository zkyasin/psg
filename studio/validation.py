"""Planche de validation des jumeaux (HTML autonome) et calcul du score.

On montre 20 réceptions variées (zones, pression) avec leurs 3 jumeaux
superposés ; un humain coche ceux qui sont pertinents. Le score publié est
mesuré sur ces réponses, pas supposé.
"""
from __future__ import annotations

import html
import json
from collections import defaultdict
from typing import Dict, List, Sequence, Tuple

from .pitch import LENGTH, WIDTH, corridor, third
from .scenes import scene_id
from .situations import Situation
from .twins import Twin, aligner

VIEW_W, VIEW_H = 64.0, 42.0  # fenêtre affichée autour du receveur (m)

COLORS = {"grass": "#2f6b3f", "line": "#e8efe9", "mate": "#1d3a6e", "opp": "#f2c230", "ghost_mate": "#9cc2ff",
          "ghost_opp": "#ffb24d", "focus": "#ffffff"}


def pick_queries(receptions: Sequence[Situation], n: int = 20) -> List[Situation]:
    """n réceptions réparties sur les zones et la pression (déterministe)."""
    strata: Dict[Tuple[str, bool], List[Situation]] = defaultdict(list)
    for s in sorted(receptions, key=lambda r: (r.period, r.timestamp)):
        if s.ball_in.get("pass_type") == "Kick Off":  # coup d'envoi : situation figée, sans intérêt ici
            continue
        strata[(third(s.receiver[0]), s.under_pressure)].append(s)
    order = sorted(strata)
    picked: List[Situation] = []
    used = {key: 0 for key in order}
    available = sum(len(items) for items in strata.values())
    while len(picked) < min(n, available):
        progressed = False
        for key in order:
            items = strata[key]
            k = used[key]
            if k < len(items):
                # pas régulier dans la strate pour couvrir tout le match
                step = max(1, len(items) // max(1, (n // len(order)) + 1))
                index = (k * step) % len(items)
                while items[index] in picked:
                    index = (index + 1) % len(items)
                picked.append(items[index])
                used[key] += 1
                progressed = True
                if len(picked) == n:
                    break
        if not progressed:
            break
    return sorted(picked, key=lambda r: (r.period, r.timestamp))


def _pitch_lines() -> str:
    c = COLORS["line"]
    box_w, six_w = 40.32, 18.32
    parts = [f'<rect x="0" y="0" width="{LENGTH}" height="{WIDTH}" fill="none" stroke="{c}" stroke-width="0.3"/>',
             f'<line x1="{LENGTH / 2}" y1="0" x2="{LENGTH / 2}" y2="{WIDTH}" stroke="{c}" stroke-width="0.3"/>',
             f'<circle cx="{LENGTH / 2}" cy="{WIDTH / 2}" r="9.15" fill="none" stroke="{c}" stroke-width="0.3"/>']
    for x0, sign in ((0.0, 1), (LENGTH, -1)):
        for depth, width in ((16.5, box_w), (5.5, six_w)):
            x = x0 if sign == 1 else x0 - depth
            parts.append(f'<rect x="{x}" y="{(WIDTH - width) / 2}" width="{depth}" height="{width}" '
                         f'fill="none" stroke="{c}" stroke-width="0.3"/>')
    return "".join(parts)


def _poly(points, **attrs) -> str:
    if len(points) < 3:
        return ""
    pts = " ".join(f"{x:.2f},{y:.2f}" for x, y in points)
    extra = " ".join(f'{k.replace("_", "-")}="{v}"' for k, v in attrs.items())
    return f'<polygon points="{pts}" {extra}/>'


def _arrow(a, b, color, width, dash="", marker="") -> str:
    d = f' stroke-dasharray="{dash}"' if dash else ""
    m = f' marker-end="url(#{marker})"' if marker else ""
    return (f'<line x1="{a[0]:.2f}" y1="{a[1]:.2f}" x2="{b[0]:.2f}" y2="{b[1]:.2f}" stroke="{color}" '
            f'stroke-width="{width}"{d}{m} stroke-linecap="round"/>')


def _ball_out_marks(out, f, color, width, dash, marker) -> str:
    if not out:
        return ""
    marks = ""
    if out.get("carry"):
        marks += _arrow(f(out["carry"]["from"]), f(out["carry"]["to"]), color, width * 0.7, "0.4 0.6")
    if out["type"] in ("Pass", "Shot", "Carry"):
        marks += _arrow(f(out["from"]), f(out["to"]), color, width, dash, marker)
    else:
        x, y = f(out["from"])
        marks += (f'<path d="M{x - 1:.2f},{y - 1:.2f} L{x + 1:.2f},{y + 1:.2f} M{x - 1:.2f},{y + 1:.2f} '
                  f'L{x + 1:.2f},{y - 1:.2f}" stroke="{color}" stroke-width="{width}"/>')
    return marks


def panel_svg(query: Situation, twin: Twin, uid: str) -> str:
    """Réception (pleine) et jumeau recalé (fantôme) sur un même terrain."""
    rx, ry = query.receiver
    x0 = min(max(rx - VIEW_W / 2, -3.0), LENGTH + 3.0 - VIEW_W)
    y0 = min(max(ry - VIEW_H / 2, -3.0), WIDTH + 3.0 - VIEW_H)
    f = aligner(twin, query.receiver)
    ident = (lambda p: p)
    ghost = twin.situation
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.2f} {y0:.2f} {VIEW_W} {VIEW_H}" '
             f'role="img" aria-label="Situation et jumeau">',
             f'<defs><marker id="w{uid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" '
             f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{COLORS["focus"]}"/></marker>'
             f'<marker id="g{uid}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" '
             f'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{COLORS["ghost_mate"]}"/></marker></defs>',
             f'<rect x="-10" y="-10" width="{LENGTH + 20}" height="{WIDTH + 20}" fill="{COLORS["grass"]}"/>',
             _pitch_lines(),
             _poly(query.visible_area, fill="#ffffff", fill_opacity="0.10"),
             _poly([f(p) for p in ghost.visible_area], fill="none", stroke=COLORS["ghost_mate"],
                   stroke_width="0.3", stroke_dasharray="1 0.8", opacity="0.7")]
    # Fantôme du pro
    if ghost.ball_in.get("known"):
        parts.append(_arrow(f(ghost.ball_in["from"]), f(ghost.ball_in["to"]), COLORS["ghost_mate"], 0.2, "0.3 0.5"))
    parts.append(_ball_out_marks(ghost.ball_out, f, COLORS["ghost_mate"], 0.45, "1 0.6", f"g{uid}"))
    for p in ghost.players:
        if p["actor"]:
            continue
        x, y = f((p["x"], p["y"]))
        color = COLORS["ghost_mate"] if p["teammate"] else COLORS["ghost_opp"]
        parts.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="1.0" fill="none" stroke="{color}" '
                     f'stroke-width="0.35" stroke-dasharray="0.6 0.4"/>')
    # Réception réelle
    if query.ball_in.get("known"):
        parts.append(_arrow(query.ball_in["from"], query.ball_in["to"], COLORS["focus"], 0.22, "0.8 0.6"))
    parts.append(_ball_out_marks(query.ball_out, ident, COLORS["focus"], 0.5, "", f"w{uid}"))
    for p in query.players:
        if p["actor"]:
            continue
        color = COLORS["mate"] if p["teammate"] else COLORS["opp"]
        stroke = "#ffffff" if p["teammate"] else "#3a3a3a"
        if p["keeper"]:
            parts.append(f'<rect x="{p["x"] - 0.9:.2f}" y="{p["y"] - 0.9:.2f}" width="1.8" height="1.8" '
                         f'fill="{color}" stroke="{stroke}" stroke-width="0.2"/>')
        else:
            parts.append(f'<circle cx="{p["x"]:.2f}" cy="{p["y"]:.2f}" r="0.95" fill="{color}" '
                         f'stroke="{stroke}" stroke-width="0.2"/>')
    parts.append(f'<circle cx="{rx:.2f}" cy="{ry:.2f}" r="2.2" fill="none" stroke="{COLORS["ghost_mate"]}" '
                 f'stroke-width="0.35"/>')
    parts.append(f'<circle cx="{rx:.2f}" cy="{ry:.2f}" r="1.25" fill="{COLORS["focus"]}" '
                 f'stroke="{COLORS["mate"]}" stroke-width="0.45"/>')
    parts.append("</svg>")
    return "".join(parts)


def _describe_query(s: Situation) -> str:
    out = s.ball_out
    if out is None:
        action = "suite inconnue"
    elif out["type"] == "Pass":
        action = f"passe {'réussie' if out['outcome'] == 'complete' else 'non aboutie'} ({out['to'][0] - out['from'][0]:+.0f} m)"
    elif out["type"] == "Carry":
        action = f"conduite ({out['to'][0] - out['from'][0]:+.0f} m)"
    elif out["type"] == "Shot":
        action = "tir"
    else:
        action = "perte de balle"
    pressed = "pressé" if s.under_pressure else "pas pressé"
    return (f"{s.minute:02d}:{s.second:02d} · {third(s.receiver[0])} · {corridor(s.receiver[1])} · {pressed} · "
            f"adversaire le plus proche à {s.nearest_opponent:.1f} m · suite : {action}")


def sheet_html(queries: Sequence[Situation], results: Dict[str, List[Twin]], match_label: str,
               match_labels: Dict[int, str], attribution: str) -> str:
    """Page HTML autonome : 20 requêtes x 3 jumeaux, cases à cocher et export JSON."""
    blocks = []
    for qn, q in enumerate(queries, 1):
        cells = []
        for rank, twin in enumerate(results[q.event_id], 1):
            t = twin.situation
            uid = f"{qn}_{rank}"
            cells.append(
                f'<figure>{panel_svg(q, twin, uid)}<figcaption><b>{html.escape(t.player)}</b> · '
                f'{html.escape(match_labels[t.match_id])} · {html.escape(t.competition)} · '
                f'{t.minute:02d}:{t.second:02d}<br><span class="muted">distance {twin.distance.total:.1f}'
                f'{" · vue en miroir" if twin.mirrored else ""} · {"pressé" if t.under_pressure else "pas pressé"}'
                f'</span><label><input type="checkbox" data-q="{q.event_id}" data-t="{t.event_id}"> pertinent'
                f'</label></figcaption></figure>')
        blocks.append(f'<section><h2>Requête {qn}/{len(queries)} <small>{html.escape(scene_id(q))}</small></h2>'
                      f'<p class="muted">{html.escape(_describe_query(q))}</p><div class="row">{"".join(cells)}</div>'
                      f'</section>')
    doc_id = json.dumps(match_label)
    return f"""<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Validation des jumeaux</title>
<style>
:root {{ color-scheme: light dark; --bg:#f6f5f2; --fg:#1b1b1b; --muted:#6b6b6b; --card:#ffffff; --line:#dddad3; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg:#141414; --fg:#ececec; --muted:#a0a0a0; --card:#1f1f1f; --line:#333; }} }}
body {{ margin:0; background:var(--bg); color:var(--fg); font:15px/1.45 -apple-system, "Segoe UI", Inter, sans-serif; }}
header, main {{ max-width:1180px; margin:0 auto; padding:16px; }}
h1 {{ font-size:22px; margin:8px 0; }} h2 {{ font-size:16px; margin:20px 0 4px; }} h2 small {{ color:var(--muted); font-weight:400; }}
.muted {{ color:var(--muted); font-size:13px; margin:2px 0 8px; }}
.row {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:12px; }}
figure {{ margin:0; background:var(--card); border:1px solid var(--line); border-radius:10px; overflow:hidden; }}
figure svg {{ display:block; width:100%; height:auto; }}
figcaption {{ padding:8px 10px 10px; font-size:13px; }}
label {{ display:block; margin-top:6px; font-weight:600; cursor:pointer; }}
.legend span {{ display:inline-block; margin-right:14px; }}
.bar {{ position:sticky; top:0; background:var(--bg); border-bottom:1px solid var(--line); padding:8px 0; z-index:2; }}
textarea {{ width:100%; height:120px; font:12px ui-monospace, Menlo, monospace; background:var(--card); color:var(--fg);
  border:1px solid var(--line); border-radius:8px; }}
button {{ font:inherit; padding:6px 12px; border-radius:8px; border:1px solid var(--line); background:var(--card); color:var(--fg); cursor:pointer; }}
</style></head><body>
<header>
<h1>Validation des jumeaux · {html.escape(match_label)}</h1>
<p class="muted">Pour chaque réception (points pleins, cercle blanc = le receveur), les 3 situations de pros les plus
proches selon le moteur, recalées sur le receveur (cercles en pointillés). Bleu = partenaires, jaune/orange =
adversaires, carré = gardien. Flèche blanche : son choix réel ; flèche bleue en pointillés : le choix du pro.
Zone claire : champ de la caméra 360 de la réception ; contour pointillé : celui du jumeau.
Cochez un jumeau s'il montre bien « la même situation ». {html.escape(attribution)}.</p>
<div class="bar"><button id="copy">Copier mes réponses</button> <span id="count" class="muted"></span></div>
</header>
<main>{"".join(blocks)}
<h2>Réponses (JSON)</h2>
<p class="muted">À enregistrer dans validation/answers.json puis : python3 -I scripts/score_validation.py</p>
<textarea id="json" readonly></textarea>
</main>
<script>
const KEY = "studio-j1-validation-" + {doc_id};
const boxes = Array.from(document.querySelectorAll("input[data-q]"));
const area = document.getElementById("json");
function collect() {{
  const answers = {{}};
  boxes.forEach(b => {{ (answers[b.dataset.q] = answers[b.dataset.q] || {{}})[b.dataset.t] = b.checked; }});
  return {{ version: 1, match: {doc_id}, answers }};
}}
function refresh() {{
  const doc = collect();
  area.value = JSON.stringify(doc, null, 1);
  const queries = Object.values(doc.answers);
  const hits = queries.filter(q => Object.values(q).some(Boolean)).length;
  const good = boxes.filter(b => b.checked).length;
  document.getElementById("count").textContent =
    good + " jumeaux pertinents sur " + boxes.length + " · " + hits + " requêtes sur " + queries.length + " avec au moins un bon jumeau";
  try {{ localStorage.setItem(KEY, JSON.stringify(doc.answers)); }} catch (e) {{}}
}}
try {{
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved) boxes.forEach(b => {{ b.checked = !!(saved[b.dataset.q] || {{}})[b.dataset.t]; }});
}} catch (e) {{}}
boxes.forEach(b => b.addEventListener("change", refresh));
document.getElementById("copy").addEventListener("click", () => {{
  const fallback = () => {{ area.select(); document.execCommand("copy"); }};
  if (navigator.clipboard) navigator.clipboard.writeText(area.value).catch(fallback); else fallback();
}});
refresh();
</script>
</body></html>
"""


def score(answers: Dict[str, Dict[str, bool]]) -> dict:
    """Taux de requêtes avec au moins un bon jumeau dans le top 3, et précision@3."""
    queries = [q for q in answers.values() if q]
    judged = sum(len(q) for q in queries)
    relevant = sum(sum(1 for v in q.values() if v) for q in queries)
    hits = sum(1 for q in queries if any(q.values()))
    return {
        "queries": len(queries),
        "twins_judged": judged,
        "twins_relevant": relevant,
        "hit_rate_at_3": round(hits / len(queries), 3) if queries else None,
        "precision_at_3": round(relevant / judged, 3) if judged else None,
    }


def load_answers(path) -> Dict[str, Dict[str, bool]]:
    with open(path, encoding="utf-8") as fh:
        doc = json.load(fh)
    return doc.get("answers", doc)
