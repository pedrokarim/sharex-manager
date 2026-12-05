# 04 – Pipelines

Un pipeline enchaîne des étapes sur la demande saisie dans le studio : générer, décliner en
variantes, retoucher, agrandir, envoyer à la galerie. Ceux du catalogue servent surtout à
porter, pour chaque type d'image, une consigne qu'on n'a plus à réécrire : on saisit le sujet,
on choisit le pipeline, la consigne du type l'entoure.

## Le catalogue

Le texte exact de chaque étape est dans [`catalogue.mjs`](catalogue.mjs), `PIPELINES`. Toutes
les étapes génèrent en qualité haute.

| Pipeline | Étapes | Format |
|---|---|---|
| Miniature YouTube | 2 miniatures | 2048 × 1152 |
| Affiche en deux passes | visuel sans texte, puis typographie | 1024 × 1536 |
| Photo naturelle | 1 photo | celui du studio |
| Portrait photo | 1 portrait | 1024 × 1536 |
| Photo produit | 1 photo | celui du studio |
| Photo culinaire | 1 photo | celui du studio |
| Paysage et architecture | 1 photo | 1536 × 1024 |
| Illustration à l'encre | 1 dessin | celui du studio |
| Aquarelle et gouache | 1 peinture | celui du studio |
| Illustration vectorielle à aplats | 1 illustration | 1536 × 1024 |
| Case de BD ou de manga | 1 case | celui du studio |
| Fiche personnage | 1 planche de référence | 1536 × 1024 |
| Décor de jeu | 1 décor | 2048 × 1152 |
| Planche d'icônes 3×3 | 1 planche de neuf icônes | 2048 × 2048 |
| Sticker à détourer | 1 sujet sur fond chroma | 1024 × 1024 |
| Désartificialiser une image | 1 retouche de l'image jointe | celui du studio |

Les deux pipelines qui existaient déjà restent en place. « Affiche sans AI Slop » a reçu
`{prompt}` à la fin de son texte : son dernier titre annonçait le sujet, mais sans ce repère
le module ne l'envoyait pas, et le moteur recevait une consigne d'affiche sans sujet.
« Processus de Clean » n'a pas changé : il travaille sur l'image jointe, sans texte à reprendre.

## Écrire un pipeline

1. `{prompt}` dans chaque étape qui a besoin du sujet. Une étape dont le prompt ne le contient
   pas remplace entièrement la demande du studio. C'est voulu pour une étape fixe (retirer
   l'interface d'une capture), c'est une erreur partout ailleurs.
2. Le prompt de l'étape décrit l'image : technique, lumière, cadrage, matière, ce qui est
   interdit pour ce type. Pas de rôle (« tu es un directeur artistique »), pas de méthode
   (« analyse », « vérifie ») : le moteur ne relit pas son image.
3. Pas de prompt négatif dans les étapes. Il remplacerait celui du socle, qui ne
   s'appliquerait plus à cette étape. Les interdits propres au type vont dans le prompt de l'étape, sur une ligne
   « Avoid: … ».
4. Une étape « Retouche » ou « Variantes » répète ce qui ne doit pas bouger (composition,
   couleurs, identité) avant de dire ce qui change, et ne reçoit que la première image de
   l'étape précédente.
5. Fixer le format quand le type l'impose (miniature, affiche, planche) ; le laisser au
   studio sinon.
6. Une génération par étape sauf quand comparer sert vraiment (deux miniatures). Le pipeline
   ne sait pas choisir la meilleure image.
7. Court : deux ou trois étapes. Chaque étape repasse par le moteur et coûte une génération ;
   l'agrandissement final n'ajoute aucun détail, une taille native vaut mieux.

## Modèle d'étape

À recopier dans l'éditeur de pipeline pour un nouveau type d'image :

```text
[Type d'image, une ligne] of:
{prompt}

- Technique: [outil, support, ou appareil et objectif].
- Light: [une source précise, ou celle de la demande].
- Composition: [cadrage, place du sujet, espace laissé libre].
- Material: [textures et défauts qui font vrai pour ce type].
- Colour: [palette fermée, ou « from the subject »].
Avoid: [les tics propres à ce type que le socle ne couvre pas].
```
