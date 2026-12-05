# 03 – Séries

Une série est un ensemble d'images qui doivent sembler venir du même livre, du même reportage
ou du même jeu. Le modèle ne se souvient de rien d'une image à l'autre : tout ce qui doit
rester identique doit lui être redonné à chaque génération. C'est le rôle des trois champs
d'une série, que le module ajoute à chaque image qu'on y range :

- les notes de style, placées juste après le socle : la technique, la palette, la lumière et
  le cadrage communs ;
- le synopsis, envoyé sous la forme « Contexte de la série … » : le lieu, l'époque, les
  personnages et ce qui leur arrive ;
- les repères : des images jointes à chaque génération avec le rôle « Sujet », pour qu'un
  personnage ou un objet garde son apparence.

## Les règles

1. Séparer ce qui ne bouge pas de ce qui change. Les notes de style ne contiennent que les
   invariants (technique, palette, objectif, heure, traits des personnages). La demande de
   chaque image ne contient que ce qui change (le moment, l'action, le cadrage).
2. Des invariants mesurables. « Palette chaude » laisse le modèle dériver ; « encre noire,
   lavis gris, une seule couleur d'accent #8E2C25 » ne le laisse pas. Même chose pour
   l'objectif (« 35 mm, f/5.6, hauteur des yeux ») et la lumière.
3. Le personnage commence par sa fiche. Générer d'abord une planche de référence (pipeline
   « Fiche personnage »), la garder seulement si les quatre vues concordent, puis la poser en
   repère. La décrire aussi dans la note du repère, en cinq traits fixes au plus : âge,
   silhouette, visage, coiffure, tenue et ses couleurs.
4. La première image réussie devient un repère. Elle fixe la densité de détail, le trait et la
   palette mieux qu'aucune phrase. Les skills de pixel art le font pour chaque nouvelle
   planche.
5. Peu de repères. Chaque repère est joint à chaque image : trois ou quatre au plus, sinon le
   modèle mélange les identités ou recopie la composition d'un repère.
6. Même format pour toute la série. Changer de taille ou de proportions change aussi la mise
   en page et la densité de détail.
7. Mêmes mots pour les mêmes choses. Si le personnage porte « un caban bleu marine » dans la
   première demande, il le porte avec ces mots-là dans toutes les suivantes, jamais « une veste
   sombre ».
8. Varier le cadrage d'une image à l'autre (plan large, plan moyen, détail). Une série dont
   toutes les images ont le même cadrage centré se repère tout de suite.
9. Relire la série côte à côte, pas image par image : une dérive de couleur ou de visage ne se
   voit qu'en comparant.

## Les séries modèles en place

Quatre séries modèles sont enregistrées dans le module, avec leurs notes de style (texte exact
dans [`catalogue.mjs`](catalogue.mjs), `COLLECTIONS`) :

| Série | Pour | Pipeline associé |
|---|---|---|
| Modèle – Reportage photo | photos d'un même reportage, même boîtier, même lumière | Photo naturelle, Portrait photo |
| Modèle – Livre illustré à l'encre | pages d'un livre au trait et au lavis, un accent rouge | Illustration à l'encre |
| Modèle – BD ligne claire | cases d'une même bande dessinée | Fiche personnage, Case de BD ou de manga |
| Modèle – Jeu d'icônes | planches d'icônes d'une même interface ou d'un même jeu | Planche d'icônes 3×3 |

Pour un projet : renommer la série modèle, écrire le synopsis, poser les repères. Pour un
second projet du même genre, créer une nouvelle série et y recopier les notes de style depuis
`catalogue.mjs`.

## Série et pipeline ensemble

Un pipeline lancé avec une série choisie dans le studio reçoit à chaque étape les notes, le
synopsis et les repères de la série. Exemple pour une bande dessinée :

1. « Fiche personnage » pour chaque personnage, hors série ; garder les bonnes planches.
2. Renommer « Modèle – BD ligne claire », écrire le synopsis, poser les fiches en repères.
3. Choisir la série dans le studio, puis lancer « Case de BD ou de manga » case par case, la
   demande ne décrivant que la case : lieu, moment, action, cadrage.
