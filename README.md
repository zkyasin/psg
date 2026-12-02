# Studio J+1

**Voir le projet en ligne : https://zkyasin.github.io/psg/**
([fiche J+1](https://zkyasin.github.io/psg/fiche.html) · [maquette 3D « Et si… ? »](https://zkyasin.github.io/psg/maquette.html))

Projet personnel d'analyse vidéo et data sur données ouvertes : individualiser le travail d'un jeune milieu à partir
d'un match. Le cas étudié est **PSG 4-2 Nantes (4 mars 2023)**, avec un suivi sur le match suivant (Brest 1-2 PSG,
11 mars 2023). Le joueur est Warren Zaïre-Emery, 16 ans à la date du match.

Le projet a deux parties :
- **le moteur** (`studio/`, Python standard), qui produit tout le kit en une commande ;
- **la page** (`web/`), qui le met en scène :
  - une séance J+1 pas à pas ;
  - une maquette 3D interactive, « Et si… ? » ;
  - une fiche J+1 imprimable ;
  - la partie technique.

## Ce que fait le moteur

Une seule commande produit, pour un joueur et un match :

1. **Le codage automatique** de ses actions par objectif : progresser, résister à la pression, presser et
   récupérer, sécuriser le ballon.
   - Chaque code a une règle explicite.
   - L'export est un **XML Sportscode** (codes, couleurs, labels, commentaires), dans `out/sportscode/`.
2. **La recherche de jumeaux** : pour chaque réception, les trois situations de milieux professionnels les plus
   proches.
   - La bibliothèque compte environ 8 500 réceptions : PSG 2022/23, et l'Espagne à l'Euro 2020, à la Coupe du
     monde 2022 et à l'Euro 2024.
3. **Le modèle de lignes de passe**, fondé sur le temps d'interception.
   - Il compte les lignes vers l'avant ouvertes à chaque réception, et mesure combien le joueur les utilise.
   - La maquette 3D utilise exactement le même calcul.
4. **Les chiffres**, dans une source unique, `out/numbers.json`, copiée dans `web/data/`. On y trouve :
   - les volumes de jeu ;
   - l'indicateur d'objectif, sur le match puis sur le suivant, et des repères pros calculés de la même façon ;
   - le dictionnaire de codes, la bibliothèque, les temps de calcul ;
   - les thèmes proposés pour la séance.
5. **Une planche de validation**, `out/validation/index.html`, pour juger à l'œil 20 recherches × 3 jumeaux.
   `scripts/score_validation.py` en tire le score publié.

## Lancer

```sh
/usr/bin/python3 -I scripts/download_data.py            # ~580 Mo sous data/ (non versionné)
/usr/bin/python3 -I scripts/build_all.py                # tout le kit, en une quinzaine de secondes
/usr/bin/python3 -I -m unittest discover -s tests -t .  # tests Python, dont la parité avec le JavaScript
node --test web/tests/                                  # tests du modèle côté page
cd web && python3 -m http.server 8000                   # puis http://localhost:8000
```

Il faut Python 3.9 ou plus récent, avec la bibliothèque standard uniquement. Node sert seulement aux tests.

## La recherche de jumeaux

- **L'empreinte d'une réception** est centrée sur le receveur. Elle retient :
  - les 6 adversaires et les 4 partenaires les plus proches dans un rayon de 25 m ;
  - la position sur le terrain ;
  - la direction de la passe reçue ;
  - la pression.
- **La distance** entre deux réceptions est une somme pondérée :
  - écart de position ;
  - coût d'appariement optimal des adversaires, puis des partenaires (algorithme hongrois, testé contre
    l'énumération exhaustive) ;
  - écart de direction ;
  - écart de pression.

  Un joueur sans équivalent coûte une pénalité. Elle est réduite quand son absence s'explique par le champ de la
  caméra.
- **La recherche.** Un préfiltre retient la même pression et des receveurs à moins de 15 m l'un de l'autre. La
  symétrie gauche-droite est permise, avec une pénalité. Les candidats sont évalués par borne inférieure
  croissante, ce qui donne exactement le résultat d'un calcul exhaustif (test à l'appui).
- **Le moteur propose, l'humain valide.** Les paires montrées sont vérifiées à l'œil, et le taux de réussite est
  mesuré sur la planche.

## Le modèle de lignes de passe

- **Physique simplifiée**, inspirée de Spearman et al. (2017), *Physics-Based Modeling of Pass Probabilities
  in Soccer* :
  - ballon à 15 m/s ;
  - joueurs à 6 m/s, après 0,25 s de réaction ;
  - rayon d'intervention de 1,2 m.
- **Règle de coupure.** On parcourt la trajectoire tous les 0,5 m. Un adversaire coupe la ligne en un point s'il
  y arrive au plus tard avec le ballon, et strictement avant le receveur, qui vient au-devant du ballon.
- **Deux implémentations, un seul modèle.** `studio/lanes.py` et `web/js/lanes.js` donnent le même résultat :
  `tests/test_lanes.py` le vérifie sur toutes les scènes publiées.

## Limites assumées

- **Instantanés.** Les positions viennent d'une photo 360 prise à l'instant de l'action. Aucune trajectoire
  n'est reconstruite, aucune vitesse n'est connue. Dans « Et si… ? », quand le joueur bouge, tout le reste est
  figé.
- **Champ de la caméra.** Seuls les joueurs filmés sont présents. Les partenaires sont anonymes, sauf celui qui
  agit. Quelques positions débordent légèrement des lignes, telles que fournies.
- **Règles simples.** Les règles de codage et le modèle de lignes sont volontairement simples. Ils aident à trier,
  ils ne remplacent pas le regard.
- **Références.** Les milieux pros forment un corpus ouvert, à adapter aux principes de jeu d'une équipe.
- **Temps vidéo.** Les temps du XML supposent une vidéo qui démarre au coup d'envoi. La seconde période commence
  après la durée réelle de la première, plus 15 min. Les options `--p1-offset` et `--p2-offset` de
  `build_all.py` recalent le tout sur une vraie vidéo.

## Arborescence

```
studio/        le moteur
  data.py         lecture des fichiers StatsBomb
  situations.py   réceptions : photo 360, passe reçue, action suivante
  twins.py        empreintes, distance, recherche
  assignment.py   algorithme hongrois
  lanes.py        modèle de lignes de passe (identique à web/js/lanes.js)
  coding.py       dictionnaire de codes et règles
  sportscode.py   export et contrôle du XML
  numbers.py      chiffres, indicateurs d'objectif, repères
  session.py      thèmes proposés pour la séance
  scenes.py       export des scènes (contrat v1)
  validation.py   planche de validation et score
scripts/       points d'entrée (téléchargement, construction, score)
tests/         tests unitaires et test de parité Python / JavaScript
out/           fichiers produits
web/           la page : accueil, séance, maquette 3D, fiche J+1 (voir web/README.md)
```

## Données et crédits

- **Données.** StatsBomb Open Data (Hudl StatsBomb), utilisées selon leur licence. Les pages les créditent avec
  le logo StatsBomb. Elles ne sont pas redistribuées ici : `scripts/download_data.py` les télécharge depuis le
  dépôt public.
- **Rendu 3D.** three.js (licence MIT). Le rendu « maquette » s'inspire du projet open source Factory de
  Konstantin Saifoulline (licence MIT), sans en reprendre le code.
- **Polices.** Barlow et Barlow Semi Condensed (Google Fonts).
