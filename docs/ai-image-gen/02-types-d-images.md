# 02 – Types d'images

Chaque famille a ses propres façons de trahir le modèle. Pour chacune : les règles qui
comptent, le pipeline qui les applique, et une demande type à écrire dans le studio. Les
règles du [socle](01-socle-anti-slop.md) valent partout et ne sont pas répétées.

## Photographie

Une photo crédible est une photo qu'on aurait pu prendre. Elle a un appareil, un objectif,
une heure et un photographe placé quelque part.

- Nommer l'objectif et l'ouverture : 35 mm pour une scène, 85 mm pour un portrait, 100 mm
  macro pour un produit. f/4 à f/8 garde le décor lisible ; le flou d'arrière-plan à f/1.4
  partout est un signe d'image générée.
- Une source de lumière réelle. Sans précision, une lumière ordinaire de journée : l'heure
  dorée et le coucher de soleil sont les choix par défaut du modèle.
- Des objets qui ont servi : usure, traces, désordre plausible. Les gens du fond font autre
  chose et ne regardent pas l'objectif.
- La peau garde ses pores et ses marques ; le visage est un peu asymétrique.
- Un produit ou une personne joints en image sont recopiés, jamais « améliorés ».

| Pipeline | Pour |
|---|---|
| Photo naturelle | scène, rue, intérieur, objet dans son usage |
| Portrait photo | une personne, cadrée à mi-corps |
| Photo produit | packshot ou produit en situation, à partir du produit réel joint |
| Photo culinaire | un plat, une table |
| Paysage et architecture | un lieu, un bâtiment, une rue, la nature |

Demande type, pipeline « Portrait photo » :

> Une boulangère d'une cinquantaine d'années, cheveux gris attachés, tablier fariné, dans
> l'arrière-boutique à 5 h du matin. Elle écoute quelqu'un hors champ, les mains posées sur
> le pétrin. Lumière de la seule ampoule au-dessus du plan de travail.

## Illustration et peinture

Le modèle mélange volontiers peinture, 3D et photo. Une illustration tient quand on peut dire
avec quel outil et sur quel support elle a été faite.

- Nommer l'outil et le support : plume et encre de Chine sur papier à dessin, aquarelle sur
  papier grain torchon, gouache sur kraft, linogravure deux couleurs.
- Une palette fermée : des pigments nommés pour la peinture, quatre ou cinq couleurs en
  hexadécimal pour les aplats.
- La trace de la main : trait d'épaisseur variable, traits de construction, bords mouillés,
  zones laissées en réserve, détail inégal.
- En vectoriel, éviter le style « startup » : palette violet et bleu, personnages sans visage
  aux bras trop longs, plantes et taches qui remplissent les vides.
- Une illustration éditoriale porte une seule idée. Demander l'idée (« le temps perdu en
  réunion ») ; le modèle choisit mieux les objets qu'une liste ne les impose.

| Pipeline | Pour |
|---|---|
| Illustration à l'encre | dessin au trait et lavis gris, une couleur d'accent au plus |
| Aquarelle et gouache | peinture sur papier, aquarelle par défaut |
| Illustration vectorielle à aplats | article, page web, présentation |
| Case de BD ou de manga | une case, style au choix, personnages tenus par leur fiche |

Demande type, pipeline « Illustration vectorielle à aplats » :

> Idée : une équipe passe plus de temps à remplir des tableaux qu'à travailler. Une femme
> enfouie jusqu'à la taille sous des feuilles de calcul, qui tient encore son outil (une clé à
> molette) au-dessus. Palette : bleu de Prusse, ocre, crème, rouge brique.

## Graphisme et texte

Le modèle se trahit ici le plus vite : faux texte, slogans inventés, effets 3D sur les
lettres, collage de tout ce qui a été cité.

- Le texte se donne mot pour mot, entre guillemets, et se limite au nécessaire. Ce qui
  manque reste absent : jamais de date, de prix, d'adresse ou de partenaire inventés.
- Pour une affiche, deux passes donnent un meilleur résultat : le visuel d'abord, avec la
  place du texte réservée, puis la typographie posée dessus. Le modèle soigne mieux chaque
  partie quand il n'a pas à gérer les deux à la fois.
- Une idée graphique forte par affiche, une technique, trois à cinq couleurs tirées du sujet.
- Une miniature se juge à 160 px de large au milieu des autres : un sujet énorme, un fond
  simple, quatre mots au plus, pas de flèche rouge ni de visage choqué par défaut, le coin
  en bas à droite libre pour la durée.
- Logos : ne pas en faire générer. Un logo se dessine en vectoriel ; une image générée ne
  sert au mieux que de piste.

| Pipeline | Pour |
|---|---|
| Miniature YouTube | deux propositions en 16:9 |
| Affiche en deux passes | visuel sans texte, puis typographie |
| Affiche sans AI Slop | ton pipeline d'origine, en une passe (corrigé : il reçoit désormais le sujet) |
| Planche d'icônes 3×3 | neuf icônes d'une même famille, à découper |
| Sticker à détourer | un sujet seul sur fond chroma, avec ou sans bord blanc découpé |

Demande type, pipeline « Miniature YouTube » (avec la capture du jeu et la photo de la
personne jointes) :

> Vidéo : je finis le donjon le plus dur du jeu avec un personnage de niveau 1. Ce qu'on doit
> retenir : le contraste entre le boss immense et mon personnage minuscule. Texte : « NIVEAU 1 ».

Demande type, pipeline « Affiche en deux passes » :

> Fête de quartier de la rue des Tanneurs, ambiance guinguette, public familial. Gravure
> sur linoléum, deux encres : vert bouteille et rouge.
> Textes : « Fête des Tanneurs » ; « Samedi 13 juin 2027, dès 16 h » ; « Rue des Tanneurs,
> Saint-Denis » ; « Entrée libre ».

## Jeu vidéo

- Un décor se lit avant d'être beau : où l'on marche, ce qui bloque, où aller. Le dire dans
  la demande (vue de côté, de dessus, troisième personne ; ce que fait le joueur ici).
- Une échelle connue dans chaque décor : une porte, un escalier, une caisse.
- Trois plans de valeurs (premier plan sombre, zone jouable moyenne, fond clair) plutôt qu'un
  brouillard qui noie tout.
- Pas de cristaux lumineux, de runes ni de particules magiques si le monde n'en a pas.
- Un personnage récurrent commence par sa fiche (pipeline « Fiche personnage »), posée ensuite
  en repère dans la série du jeu.
- Pixel art : passer par les skills `pixel-art-assets` (planches, tilesets, textures, décors
  détaillés) et `flat-pixel-art-scenes` (scènes à aplats). Ils imposent la taille des blocs et
  ramènent l'image au pixel près par script, ce que le studio ne fait pas.

| Pipeline | Pour |
|---|---|
| Décor de jeu | environnement ou concept de niveau, sans personnage |
| Fiche personnage | planche de référence : quatre vues et trois expressions |
| Planche d'icônes 3×3 | icônes d'inventaire ou d'interface |
| Sticker à détourer | objet, mascotte ou personnage à poser sur une composition |

## Retouche

Une retouche réussie ne se voit pas : la consigne dit ce qui change, et répète que tout le
reste ne bouge pas (cadrage, identité, lumière, style).

- Joindre l'image avec le rôle « Retouche » (action « Retoucher dans le studio » depuis
  la galerie). Avec le rôle « Inspiration » ou « Style », le moteur crée une image nouvelle.
- Une modification par passe. Plusieurs changements à la fois font dériver le reste.
- Une zone vidée (interface retirée, bande noire comblée) se reconstruit avec la texture et la
  perspective voisines, sans dupliquer un morceau de l'image.

| Pipeline | Pour |
|---|---|
| Processus de Clean | ton pipeline : retirer l'interface d'une capture de jeu |
| Désartificialiser une image | retirer d'une image générée lueurs, peau cirée, dominante, faux texte |

## Composer à partir de l'officiel

Pour une page ou une vidéo qui a déjà ses visuels officiels (mascotte, logo,
captures), la règle du skill `no-ai-slop` s'applique : on compose à partir de l'officiel et on
ne fait générer que les pièces qui manquent, une par image (un décor sans personnage, un objet
sur fond chroma), jamais la scène finie avec le personnage redessiné.
