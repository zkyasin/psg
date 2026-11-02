# Maquette « Et si… ? »

Une maquette 3D miniature, en tilt-shift, d'une réception de Warren Zaïre-Emery. On fait glisser Warren de quelques mètres et les lignes de passe vers l'avant se recalculent en direct. Une « zone idéale » montre où il aurait eu le plus d'options.

- Positions réelles StatsBomb Open Data 360, à l'instant de la réception. Seuls les joueurs visibles à l'image sont connus.
- Quand Warren bouge, tout le reste est figé. Aucune trajectoire n'est inventée.

## Lancer

```sh
cd web && python3 -m http.server 8000
# puis http://localhost:8000/maquette.html
```

Tous les chemins sont relatifs : la page fonctionne aussi servie sous un sous-chemin.

### Paramètres d'URL

| Paramètre | Effet |
|---|---|
| `event=<préfixe d'id>` ou `scene=<index>` | choisit la réception à afficher |
| `ghost=1` | affiche le fantôme du pro |
| `zone=1` | affiche la zone idéale |
| `top=1` | passe en vue tactique |
| `move=dx,dy` | déplace Warren de dx, dy mètres (utile pour les captures) |
| `data=sample` | force l'échantillon |
| `instant` | saute l'animation d'entrée |
| `nodrift` | fige la caméra |
| `poster` | scène seule, plein cadre |

## Données (contrat scène v1)

La page charge `data/candidates.json`, produit par le moteur, ou à défaut `data/sample_scene.json`.

Coordonnées :
- mètres sur un terrain de 105 × 68 ;
- x va de 0 (but de l'équipe du receveur) à 105 (but adverse) ;
- y va de 0 à 68, avec y = 0 sur la ligne de touche StatsBomb y = 0.

Champs d'une scène : `receiver`, `players[]` (avec `teammate`, `actor`, `keeper`), `visible_area`, `ball_in`, `ball_out` et `twins[]`. Les jumeaux sont déjà recalés sur le receveur (`*_aligned`).

Pour régénérer l'échantillon, avec la bibliothèque standard uniquement :

```sh
/usr/bin/python3 -I web/tools/make_sample.py --events DIR --threesixty DIR \
  --matches matches/7/235.json --lineups DIR
```

## Modèle (`js/lanes.js`)

Le modèle repose sur le temps d'interception, une physique simplifiée inspirée de Spearman et al. (2017). Les paramètres sont réunis dans `PARAMS` :

| Paramètre | Valeur |
|---|---|
| vitesse du ballon | 15 m/s |
| vitesse d'un adversaire | 6 m/s |
| temps de réaction | 0,25 s |
| rayon d'intervention | 1,2 m |
| gain minimal pour une ligne « vers l'avant » | 3 m |
| pas d'échantillonnage le long de la passe | 0,5 m |
| longueur maximale d'une passe au sol | 40 m |

Règles du calcul :
- **Ligne coupée.** On parcourt la trajectoire tous les 0,5 m. Un adversaire coupe la ligne en un point s'il y arrive au plus tard avec le ballon et strictement avant le receveur, qui vient au-devant du ballon. Le même calcul tourne dans le moteur Python (`studio/lanes.py`), et un test vérifie la parité des deux sur chaque scène.
- **« Entre les lignes ».** La passe élimine au moins 2 adversaires, à la façon du Packing : un adversaire est éliminé s'il était entre le ballon et son but avant la passe, et ne l'est plus après.
- **Passe reçue.** Elle est jugée à l'arrivée du ballon : elle est coupée si un adversaire est déjà à moins de 1,2 m de sa trajectoire. À la position réelle, la réception est un fait.
- **Zone idéale.** On utilise une grille de 1 m dans un rayon de 10 m. Chaque case vaut le nombre de lignes vers l'avant ouvertes depuis cette case, à condition que la passe reçue y arrive ; sinon elle vaut 0.

Tests :

```sh
node --test web/tests/
```

## Fichiers

| Fichier | Rôle |
|---|---|
| `maquette.html`, `css/maquette.css` | page et mise en page (desktop et mobile) |
| `js/maquette.js` | rendu (three.js 0.169, flou tilt-shift), interaction, panneau, légendes |
| `js/world.js` | socle du terrain, figurines, arcs, rubans, zone idéale |
| `js/lanes.js` | modèle, sans accès au DOM |
| `img/poster.png` | image de secours sans WebGL, produite avec `maquette.html?poster&zone=1` |

## Crédits

- Données : StatsBomb Open Data (Hudl StatsBomb), avec leur logo comme demandé par leur licence.
- Inspiration du rendu « maquette » : le projet open source Factory (Konstantin Saifoulline, licence MIT). Aucun code n'en est repris.
- Rendu : three.js (licence MIT), chargé depuis jsDelivr.
- Polices : Barlow et Barlow Semi Condensed (Google Fonts).
