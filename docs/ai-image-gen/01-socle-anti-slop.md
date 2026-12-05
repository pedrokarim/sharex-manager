# 01 – Socle anti-slop

Une image « fait IA » quand elle porte les choix par défaut du modèle : ceux qu'il prend quand
personne n'a décidé à sa place. Chacun de ces défauts est un raccourci vers l'effet, et le
regard les reconnaît avant même de savoir les nommer. Le socle les écarte en décidant pour le
modèle, par des consignes visuelles concrètes.

## Les signes, et ce qu'on demande à la place

| Signe | Pourquoi il trahit | À demander à la place |
|---|---|---|
| Lueurs, halos, rayons de lumière, particules qui flottent | effet ajouté pour impressionner, sans source dans la scène | une seule source de lumière nommée (fenêtre, soleil bas, lampe), des ombres qui lui obéissent |
| Dominante jaune ou sépia, étalonnage orange et bleu canard | réglage par défaut de plusieurs modèles, reconnaissable d'une image à l'autre | balance des blancs neutre ; la couleur vient du lieu et de l'heure |
| Saturation poussée, contraste HDR, contours trop nets | image « améliorée » de partout à la fois | saturation et contraste naturels, netteté d'appareil photo, grain léger |
| Peau cirée, surfaces lisses comme du plastique | le modèle gomme les accidents de la matière | pores, marques, usure, poussière, plis, grain du papier |
| Sujet centré qui fixe l'objectif, symétrie parfaite | composition par défaut, la même pour tous les sujets | cadrage choisi pour l'histoire : décentré, de côté, en action |
| Scène spectaculaire, échelle épique, tout est beau | le modèle remplit les vides avec du grandiose | le détail le plus ordinaire et le plus plausible quand la demande ne dit rien |
| Pseudo-texte, faux logos, signatures, QR codes | lettres imitées sans sens | aucun texte sauf celui donné, recopié lettre pour lettre |
| Doigts en trop, objets qui fusionnent, perspective impossible | le modèle assemble des morceaux sans les vérifier | des mains qui font une seule chose précise ; moins d'objets, mieux posés |
| Style mélangé (photo + peinture + 3D) | aucun choix de technique | une technique réelle, nommée, tenue jusqu'au bout |
| Rendu 3D brillant sur une demande qui n'en voulait pas | habitude du modèle pour « faire pro » | la technique demandée, avec ses défauts propres |
| Mots creux dans le prompt (*epic, cinematic, masterpiece, 8K, stunning*) | ils ne décrivent rien et tirent vers la même image lisse | ce qu'on voit : lieu, heure, matière, objectif, geste |

## Le socle en place

Le texte exact est dans [`catalogue.mjs`](catalogue.mjs) (`BASE_NOTES` et `BASE_NEGATIVE`). Il
est enregistré dans les réglages du module :

- « Notes de style » : dix règles, valables pour tout type d'image, photo comme dessin ou
  retouche. La première dit que la demande l'emporte : un néon demandé reste un néon.
- « Consignes négatives » : la liste des effets à ne pas produire, que le moteur reçoit dans
  un bloc à part.

Le studio pré-remplit ces deux champs à chaque génération ; on peut les vider ou les ajuster
pour une image donnée sans toucher aux réglages.

## Écrire une demande qui ne fait pas IA

Le socle écarte les défauts ; la demande, elle, doit apporter les décisions. Ce qui suffit à
la plupart des images :

1. La technique : « photo prise au téléphone », « gravure sur linoléum deux couleurs »,
   « gouache sur papier kraft ».
2. Le moment et la lumière : « fin d'après-midi de novembre, ciel couvert », « néon de la
   cuisine, la nuit ».
3. Le cadrage : « vu de derrière l'épaule », « plan large, le personnage petit à gauche ».
4. Un ou deux détails vrais et banals, ceux qu'un modèle n'invente pas : « un post-it décollé
   sur l'écran », « la peinture du volet écaillée en bas ».
5. Ce qui doit être lisible, mot pour mot, s'il y a du texte.

Exemple. « Un café cosy et chaleureux, ambiance cinématique » laisse tout au modèle. Cette demande décide :

> Photo prise depuis le comptoir d'un petit café de quartier, un mardi vers 15 h, pluie
> dehors. Deux clients seulement, l'un lit un journal plié en quatre. Tasses dépareillées,
> ardoise des prix effacée à moitié, buée en bas de la vitrine.

## Relire une image générée

Avant de garder une image, la regarder à sa taille d'usage et chercher :

- d'où vient la lumière, et si toutes les ombres sont d'accord ;
- les mains, les doigts, les objets tenus ;
- le texte, lettre par lettre ;
- les zones trop lisses (peau, ciel, murs) et les contours trop nets ;
- une couleur qui baigne toute l'image (jaune, orange et bleu) ;
- ce qui a été ajouté sans être demandé : particules, reflets, symboles, décor de remplissage.

Une image qui accumule ces défauts passe par le pipeline « Désartificialiser une image »,
avec dans la demande ce qui gêne en particulier.
