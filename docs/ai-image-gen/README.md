# AI Image Gen : règles pour des images qui ne font pas IA

Ces fiches disent comment obtenir du module AI Image Gen des images qui ont l'air faites par
quelqu'un : une photo prise, un dessin tracé, une affiche composée. Elles accompagnent ce qui
est enregistré dans le module sur sxm.ascencia.re : un socle de règles commun, seize pipelines
par type d'image et quatre séries modèles.

| Fiche | Contenu |
|---|---|
| [01 – Socle anti-slop](01-socle-anti-slop.md) | Les signes qui trahissent une image générée, ce qu'on demande à la place, et le socle appliqué à toutes les générations |
| [02 – Types d'images](02-types-d-images.md) | Règles par famille : photo, illustration, graphisme et texte, jeu, retouche ; comment rédiger la demande |
| [03 – Séries](03-series.md) | Garder un personnage, un style et une lumière d'une image à l'autre |
| [04 – Pipelines](04-pipelines.md) | Le catalogue des pipelines, étape par étape, et les règles pour en écrire un |
| [`catalogue.mjs`](catalogue.mjs) | Le texte exact du socle, des pipelines et des séries, et le script qui les enregistre dans le module |

## Assemblage du texte envoyé au moteur

Le module assemble le texte envoyé au moteur dans cet ordre (`composePrompt`, dans
`modules/ai-image-gen/lib/generate.ts`) :

1. les notes de style du studio, pré-remplies avec les « Notes de style » des réglages ;
2. les notes de style de la série choisie ;
3. le synopsis de la série ;
4. la demande, ou le prompt de l'étape de pipeline, où `{prompt}` est remplacé par la demande.

Le prompt négatif est celui du studio, pré-rempli avec les « Consignes négatives » des
réglages. Une étape de pipeline qui fixe son propre prompt négatif le remplace, et le
socle ne s'applique plus à cette étape : c'est pourquoi aucun pipeline du catalogue n'en fixe, et que leurs interdits
propres sont écrits dans le prompt de l'étape.

Le socle est donc rangé dans les réglages (page Moteurs, bloc des préférences). Il s'applique
au studio, à chaque étape de chaque pipeline, et aussi aux images que les modules Image de
marque et Clip Studio demandent au studio, puisqu'ils n'envoient pas de notes à eux.

Avec GPT Image 2 (Codex), le seul moteur branché aujourd'hui, ce texte passe d'abord par
Codex, qui rédige lui-même l'appel à son outil `image_gen`. Une consigne concrète
(« balance des blancs neutre », « fond vert #00FF00 ») a toutes les chances d'être recopiée ;
une consigne de méthode (« analyse le public visé », « vérifie ton travail avant de rendre »)
se perd souvent en route. Les prompts du catalogue décrivent donc l'image, pas la façon de
réfléchir.

## Langue des consignes

Les prompts du catalogue sont en anglais : les skills `flat-pixel-art-scenes` et
`pixel-art-assets` l'ont constaté sur ce même moteur, les consignes anglaises sont mieux
suivies. La demande saisie dans le studio peut rester en français. Les textes à afficher dans
l'image sont recopiés dans la langue où ils sont écrits.

## Limites du module à connaître

- Une étape « Variantes » ou « Retouche » repart de la première image de l'étape précédente
  seulement. Pour choisir entre plusieurs brouillons, lancer d'abord une génération simple,
  puis la retoucher depuis la bibliothèque.
- L’étape « Agrandissement » est un redimensionnement Lanczos : elle n'ajoute aucun détail. Pour un
  grand format, demander directement une taille native du moteur (2048 × 2048, 3840 × 2160).
- Les préréglages du studio (« Cyberpunk » : *neon lights, cinematic* ; « 3D » : *octane* ;
  « Fantasy » : *ethereal, dramatic lighting*), les renforts de l'assistant d'écriture
  (Spectaculaire, Éblouissant, Cinématique, Ultra-détaillé, Épique) et l'exemple affiché sous
  « Notes de style » (*masterpiece, best quality, highly detailed*) poussent vers ce que le
  socle interdit. Ils n'ont pas été modifiés ; un renfort choisi l'emporte sur le socle, puisque
  la demande passe avant les règles générales.

## Mettre le module à jour après une modification

Modifier `catalogue.mjs`, puis :

```sh
node docs/ai-image-gen/catalogue.mjs <scratchpad>/sync.js
```

Lancer le script écrit dans la page `https://sxm.ascencia.re/m/ai-image-gen`, connecté (MCP
`brave`, `evaluate_script` avec `sourcePath`). Il met à jour les réglages, les pipelines et les
séries d'après leur nom, sans toucher aux repères déjà posés ni aux autres pipelines.
