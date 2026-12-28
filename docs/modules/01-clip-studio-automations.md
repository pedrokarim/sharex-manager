# Automatiser la production et la diffusion de vidéos

## Première version disponible

Dans Clip Studio, un administrateur ouvre « Automatisations » et choisit les jours du fil.
Par défaut, tous les jours retenus partagent les mêmes créneaux, jusqu’à six par jour.
Dans « Horaires à modifier », choisir un jour pour lui donner ses propres heures.
« Reprendre les horaires communs » retire cette exception. Les jours personnalisés
portent un point dans le calendrier de création. Le fuseau initial est celui du
navigateur. Le changer conserve les heures locales saisies.

« Simuler sur 30 jours » projette les créneaux à partir du début du fil ou, si le fil
a déjà commencé, du jour courant. Les coûts sont estimés avant application des plafonds.
Le calcul signale les départs proches entre fils actifs à horaire programmé, avant
filtrage des titres. Il ne lance aucune création. Lors d’une modification, les cinq
premiers créneaux proposés affichent les horaires précédents quand ils changent.

La liste et le planning se filtrent par état et par chaîne. La suspension d’un fil
depuis la liste conserve les filtres. « Tout mettre en pause » concerne aussi les
fils masqués. La flèche de retour ramène au fil depuis sa modification, puis à la
liste ou au planning qui a servi de point de départ. Le bouton précédent du
navigateur retrouve aussi ces vues.

### Configurer les étapes du fil

Dans « Créer un fil » ou « Modifier », passer de « Formulaire » à « Pipeline » conserve
les réglages. Sélectionner un bloc pour modifier ses paramètres. Glisser sa poignée
sur un autre bloc ou utiliser les boutons de déplacement au clavier. Le fil conserve
la disposition à l’enregistrement. Les liens suivent les étapes de production, même
après un déplacement. « Réorganiser par étape » rétablit la disposition initiale.

Dans « Montage et illustrations », régler la durée et le modèle de montage si le sujet
ne doit pas les déterminer. La voix peut reprendre celle de la marque. La bibliothèque
musicale propose un choix par ambiance. Les contrôles de droits restent actifs.
« Personnaliser les envois automatiques » permet de choisir la visibilité et d’ajouter
un texte à la description ou à la légende de chaque compte. Les publications manuelles
gardent les textes de l’export.

En mode « Trouver seulement », aucune image n’est générée. Avec la recherche web
activée, si le montage n’a trouvé aucune illustration ni aucun extrait, Clip Studio
cherche une fois un visuel officiel du sujet principal. En cas de doute, le passage
reste sans image. « Autoriser les passages sans illustration » lève le blocage lié
aux images absentes. Le contrôle des faits et celui des droits restent actifs.

« Chercher des extraits vidéo sur YouTube et Twitch » permet au script de demander
des extraits muets par séquence. Une vidéo inaccessible laisse la place à la
recherche d’images. La publication d’un extrait exige une vérification des droits.

Dans « Chaînes », choisir les comptes et, pour chacun, les expressions à rechercher
ou à exclure du titre du sujet. Une virgule sépare deux expressions. La recherche
ignore la casse et accepte les fragments de mots. Elle conserve les accents.
Le champ de test affiche les destinations retenues sans lancer de recherche.

Exemple pour deux chaînes : sélectionner « Le titre contient » et saisir « gacha, bannière »
sur la première. Sur la seconde, choisir « Le titre ne contient pas » avec les mêmes termes.
En diffusion automatique, ajouter « rumeur » à la liste des termes exigeant une relecture.
Le titre « Rumeur sur la prochaine bannière » retient la première chaîne et attend un accord.

La décision porte sur le titre trouvé avant le montage. Elle reste attachée au projet
si son titre change ensuite. Si aucune chaîne ne correspond, le fil automatique prépare
un MP4 à relire. Le mode projet conserve le montage sans lancer de rendu. Les conditions
limitent aussi la présélection des comptes dans Publier. Pour un envoi manuel, vous pouvez
choisir d’autres comptes.

### Reprogrammer une vidéo

Dans « Planning », la vue « Semaine » regroupe les vidéos par jour dans le fuseau
de chaque fil. « Agenda » les classe par heure cible. Le planning montre les sept
prochains créneaux par fil, les déplacements enregistrés et les vidéos en cours.
« Envois proches » signale deux départs prévus sur une même chaîne dans un intervalle
plus court que l’écart demandé. Les règles sur le titre peuvent encore écarter une chaîne.

Glisser la vidéo sur un jour de la semaine ou sélectionner la carte pour saisir
la date et l’heure au clavier. Le changement prend effet après « Enregistrer ».
Un créneau déplacé devient un horaire fixe avec la tolérance du fil. La préparation
avance ou recule en conséquence. Si elle devait déjà commencer, le serveur la lance
au prochain passage disponible. Pour un fil qui publie dès la fin du rendu, la date
reste un objectif de création.

« Sauter ce créneau » retire une occurrence avant sa préparation. Modifier les jours,
les plages, la période ou la limite de projets du fil efface les exceptions à venir.
Une pause suivie d’une reprise conserve les exceptions encore valides.

Une fois le MP4 prêt, seul un départ automatique à heure prévue encore en attente
peut changer de date dans le planning. Ce déplacement conserve le fichier et les
autres créneaux. Le serveur refuse une date où l’actualité serait trop ancienne.
Les essais et les transferts engagés restent verrouillés. Pour un MP4 en relecture,
ouvrir le fil et choisir l’heure dans Publier.

### Suivre les créations

Le planning indique l’heure visée pour la vidéo et l’heure de début de la préparation.
L’assistant cherche un sujet sur le web et crée un projet modifiable. Il peut consommer
des crédits. Une pause laisse finir le montage en cours. Un arrêt demande son interruption.
L’historique garde les cinquante dernières tentatives et les vidéos plus anciennes qui
attendent encore leur rendu ou leur envoi. Ouvrir une vidéo et sélectionner une étape
pour voir son détail. Chaque chaîne a sa propre branche.

« Tester sans publier » avance la préparation du prochain créneau et produit un MP4.
Cet essai compte dans les limites du fil. Les créneaux suivants gardent leur mode de diffusion.
« Tout mettre en pause » suspend aussi les départs des fils dont le dernier projet est terminé.
Chaque fil reprend séparément.

Le mode par défaut s’arrête au projet modifiable. « Exporter et attendre mon accord »
produit le MP4 sur le serveur et ouvre la relecture depuis « Vérifier et publier ».
L’écran Publier reprend les chaînes du projet et propose l’heure prévue si elle est encore
disponible. Si cette heure est passée, choisir une nouvelle date ou « Maintenant ».

Avec « Publier automatiquement », le fil peut envoyer le MP4 sans nouvelle confirmation.
La visibilité privée est proposée par défaut. Un compte qui exige une validation sur son
service ou qui ne prend pas en charge la visibilité choisie demande une intervention.
« Dès que prête » autorise un départ avant l’heure visée. Pour un horaire fixe, la tolérance
initiale est de quinze minutes. Pour une plage, la dernière minute de la plage fait foi.
« Exiger mon accord » retient une vidéo avant son départ. Une modification du fil en pause
renvoie les vidéos préparées en attente de départ vers la relecture.

Le suivi distingue les résultats par compte. « À vérifier » regroupe les erreurs et les
vidéos à relire. Après un échec partiel, contrôler les destinations dans Publier. Les
transferts acceptés par les plateformes et les envois confirmés manuellement restent
indépendants de l’arrêt du fil.

Le plafond journalier compte les recherches engagées, y compris les tentatives infructueuses.
Par défaut, un fil peut en lancer six par jour. Un plafond facultatif s’applique au mois
civil dans le fuseau du fil. Les anciens fils reprennent les tentatives encore visibles
dans leur historique. Ces limites portent sur le nombre de recherches.

### Budget et alertes

Dans « Calendrier », saisir une estimation en euros par tentative. Un plafond mensuel
facultatif bloque la recherche si la prochaine réservation le dépasse. Le créneau est
alors sauté. Pour modifier ce plafond, suspendre le fil et ouvrir « Modifier ».
Le fil garde le montant réservé avant chaque recherche, même après un échec. Les essais
comptent aussi. Les recherches du mois qui précèdent la première estimation reprennent
le tarif saisi. Le détail du fil montre le cumul du mois civil dans son fuseau.

Les fournisseurs de génération ne communiquent pas tous leur tarif. La somme réservée
ne correspond donc pas nécessairement à la facture. Les frais de publication connus
apparaissent par compte dans le suivi. Les connecteurs appliquent leurs propres limites.

La boîte « À vérifier » regroupe les incidents identiques par fil. Une alerte ouvre la
vidéo concernée. Les lectures restent dans ce navigateur pour le compte connecté.
« Activer les notifications » demande une autorisation au navigateur. Garder la page
Automatisations ouverte pour recevoir les nouvelles alertes.

Pour les alertes par courriel, renseigner `CLIP_ALERT_EMAIL` sur le serveur et vérifier
la configuration SMTP et `AUTH_URL`. Une fois le serveur redémarré, activer les alertes
dans le calendrier du fil. Les nouveaux incidents et les demandes de relecture donnent
lieu à un courriel avec un lien vers la vidéo, même si le navigateur est fermé.
Un échec de messagerie ne bloque pas la production. L’incident reste dans « À vérifier ».

Le planificateur se réveille toutes les quinze secondes sur le serveur et traite une
production automatique à la fois. Les données résident dans `modules/clip-studio/data/feeds`.
Cette version suppose une seule instance du serveur. Après une interruption, consulter le
suivi avant de relancer une création payante. Un rendu interrompu reprend en relecture.
Si le serveur retrouve le MP4 enregistré, il évite un second encodage. En cas de doute
sur un envoi interrompu, il consulte la file et laisse la décision à l’administrateur.

### Installer et tester le rendu autonome

Les scripts de développement et de compilation construisent le moteur dans `.clip-renderer`.
Après un changement du moteur, relancer `bun run build:renderer`. Le serveur utilise un profil
temporaire dans Brave ou Chromium sans interface. La variable serveur `CLIP_BROWSER_PATH`
peut désigner le chemin absolu de l’exécutable. L’image Docker installe Chromium. Le processus
doit pouvoir démarrer avec son bac à sable actif. Si H.264 ou AAC manque, Chromium
produit un fichier WebM temporaire que FFmpeg convertit en MP4.

Dans Docker, le service `clip-renderer` fonctionne sans réseau externe. Il n’a accès
ni aux volumes applicatifs ni aux secrets du service web. Un relais local passe par
une socket Unix propre à chaque rendu. Le profil de `deploy/clip-renderer/seccomp.json`
reprend le [profil Moby seccomp v0.2.3](https://github.com/moby/profiles/tree/seccomp/v0.2.3/seccomp),
sous licence Apache 2.0. Ce conteneur autorise `clone`, `unshare` et `setns`
pour les espaces de noms du navigateur, ainsi que `chroot` dans son bac à sable.
Docker retire toutes les capacités du conteneur. Le service web garde le profil Docker
par défaut. Docker limite le navigateur à 768 Mio de mémoire et à 1,5 cœur.

Lancer `bun scripts/check-clip-renderer.ts` avec FFmpeg et ffprobe disponibles. L’essai utilise
un dossier temporaire, le logo local et du silence. Il simule la recherche et la création du
projet, rend un MP4 vertical de trois secondes avec piste AAC et simule un seul envoi,
sans compte connecté ni dépense de génération. Le serveur limite un rendu à vingt minutes
et le transfert à 500 Mo. Un échec laisse le projet accessible dans l’éditeur.

Pour vérifier une image Docker sous Linux, compiler le test et placer les fichiers
dans un répertoire temporaire accessible au compte qui lance Docker. Depuis la racine
du dépôt, avec `IMAGE` réglé sur l’image de la même révision :

```sh
probe=$(mktemp -d)
bun build scripts/check-clip-renderer.ts --target=bun --outfile="$probe/check.js"
cp deploy/clip-renderer/{check.sh,seccomp.json} modules/clip-studio/branding/logo-96.png "$probe/"
bash "$probe/check.sh" "$IMAGE"
```

Le test attend un seul envoi simulé et 90 images H.264. La mémoire affichée correspond
au processus Bun. Elle exclut Chromium. En cas d’échec au démarrage de Chromium, vérifier
les permissions du bac à sable avant toute activation.

Les sections suivantes conservent le cadrage initial. Restent notamment à étudier les
tarifs réels des fournisseurs et la répartition sur plusieurs serveurs.

## Un fil par rendez-vous éditorial

Dans Clip Studio, ouvrir « Automatisations », puis « Créer un fil ». Un fil produit des vidéos
sur un thème, à son propre rythme. On peut suspendre « Actus anime » pendant une semaine et
laisser « Actus gacha » tourner sur les mêmes comptes.

Je garderais « campagne » pour une opération ponctuelle, par exemple la sortie d’un jeu.
« Série » évoque des épisodes qui se suivent. « Fil » convient aussi à des nouvelles
indépendantes. Sous le bouton de création, on peut lire
« Choisissez un thème et un rythme. Clip Studio préparera chaque vidéo à l’avance. »

Une occurrence du fil apparaît sous le nom de « vidéo » dans le planning, même avant le choix
du sujet. Chaque compte reçoit sa propre publication. Deux vidéos par jour sur deux comptes
donnent deux montages et quatre envois. L’écran affiche les deux chiffres avant le démarrage.

## Première création

Le premier écran propose « Actus anime », « Actus gacha » et un thème libre. Les exemples
préremplissent un formulaire modifiable. On peut aussi partir d’Idées avec le thème et la marque
déjà choisis, ou reprendre les réglages d’un projet sans recopier son sujet.

| Champ visible | Exemple et comportement proposé |
| --- | --- |
| Sujet | « Annonces officielles de nouvelles saisons d’anime en France. Exclure les rumeurs et les spoilers. » Le nom du fil reste modifiable. |
| Chaînes | Proposer les comptes vidéo de la marque. Montrer le service et le nom exact de chaque compte. Confirmer la sélection avant tout envoi. Autoriser un fil sans compte pour la production seule. |
| Rythme | Une vidéo par jour ou un nombre par semaine. Proposer les jours et répartir les créneaux. L’utilisateur peut les déplacer. |
| Sortie | Heure fixe ou plage variable, avec fuseau visible. Autre choix possible, publier dès que la vidéo est prête. |
| Période | Début aujourd’hui ou plus tard. Fin à une date incluse, après un nombre de vidéos ou à l’arrêt manuel. |
| Validation | Par défaut, demander mon accord avant diffusion. Autres choix, préparer les projets seuls ou publier automatiquement quand les contrôles le permettent. |

Le récapitulatif se met à jour sans lancer de recherche payante. Il montre les prochaines
préparations et les heures de sortie, les comptes concernés et toute dépendance manquante.
Exemple pour la semaine du 4 au 10 janvier 2027, heure de Paris :

| Fil | Préparation | Début d’envoi prévu | Destination |
| --- | --- | --- | --- |
| Actus anime | Lun. 4 à 12 h 42 | Lun. 4 à 14 h 42, plage 14 h à 16 h | Anime FR sur deux services |
| Actus gacha | Lun. 4 à 16 h | Lun. 4 à 18 h | Gacha FR |
| Actus anime | Mar. 5 à 13 h 17 | Mar. 5 à 15 h 17, même plage | Anime FR sur deux services |
| Actus gacha | Mer. 6 à 16 h | Mer. 6 à 18 h | Gacha FR |

Ici, Anime passe tous les jours et Gacha le lundi, le mercredi et le vendredi. Sur la semaine
complète, cela donne dix vidéos et dix-sept envois. Les deux heures d’avance sont un exemple.
Le service distant peut encore traiter la vidéo après l’envoi.

« Enregistrer en brouillon » ne programme rien. « Essayer une vidéo » montre le coût connu
avant de produire un vrai projet hors quota éditorial, sans publication. « Démarrer » conserve
les heures affichées. Si le premier créneau est trop proche, proposer le suivant ou une
préparation immédiate avec avertissement sur le délai.

### Réglages avancés

- Choisir une marque, puis afficher les valeurs héritées. Autoriser les exceptions pour le
  format, la durée, la voix et le style de montage. Prévisualiser le rendu sur un exemple.
- Distinguer les sources du sujet des sources visuelles. Un fil peut lire des communiqués sur
  le web et illustrer chaque scène avec des images générées. Proposer domaines admis ou exclus,
  langue, ancienneté maximale et sujets interdits.
- Reprendre les choix « Créer seulement », « Trouver seulement », « Trouver, sinon créer »
  et « Aucune ». En mode images seules, désactiver les vidéos de stock et les extraits web,
  puis contrôler les médias du montage final. Le logo de marque reste un habillage distinct.
  En mode recherche stricte, une image manquante déclenche par défaut une demande de remplacement.
  L’utilisateur peut autoriser un aplat. Seul le mode mixte autorise le passage à la génération.
- Régler la musique et les crédits. Conserver la provenance de chaque média et les preuves
  disponibles. Une autorisation manquante suspend la diffusion. Ne jamais cocher automatiquement
  une confirmation de droits.
- Définir les textes par service et les options du compte, dont la visibilité. Montrer les
  écarts de compatibilité avant le démarrage. Pour le premier périmètre, un MP4 commun doit
  convenir à chaque cible. Un format différent demande un autre fil.
- Fixer l’avance de préparation, le délai de relecture et une limite de dépenses. Distinguer
  les coûts connus des opérations sans tarif disponible. Si le coût risque de dépasser le
  plafond, demander un accord avant l’opération concernée.

## Écrans et actions

| Vue proposée | Contenu et gestes |
| --- | --- |
| Automatisations (`automations`) | Depuis l’accueil de Clip Studio, afficher les fils actifs, leur prochaine action et les blocages. Filtres par état et compte. Au premier accès, montrer les exemples de création. Depuis chaque ligne, ouvrir le fil ou le mettre en pause. |
| Création et modification (`automation`) | Même formulaire pour un brouillon et un fil existant. Avant sauvegarde, montrer les dates qui changent et les vidéos déjà engagées. Dupliquer en brouillon sans reprendre les envois. |
| Planning (onglet commun) | Semaine ou agenda, toutes chaînes confondues. Distinguer préparation et diffusion. Repérer deux envois trop proches sur un même compte. Déplacer ou sauter une vidéo sans modifier la règle. |
| Détail du fil (`feed`) | Prochaine vidéo, historique et réglages. Boutons pour préparer la prochaine maintenant, suspendre, reprendre ou arrêter. Afficher les dépenses et les créneaux restants si la fin est définie. |
| Suivi d’une vidéo (`run`) | Vue des étapes, heure prévue et heure réelle, motif d’attente, liens vers les éléments créés. Ouvrir directement cette vue depuis une alerte, le planning ou un projet. |

Dans Projets et Exports, ajouter le nom du fil et un lien de retour au suivi. Dans Publier,
signaler les envois déjà prévus pour cet export avant de permettre un autre envoi manuel.

### Exemple de suivi à 14 h 50

```mermaid
flowchart TD
  A["Sujet retenu à 12 h 46"] --> B["Script vérifié à 12 h 53"]
  B --> C["Voix prête"]
  B --> D["6 illustrations sur 6"]
  C --> E["Projet monté"]
  D --> E
  E --> F["MP4 prêt à 13 h 21"]
  F --> G["Validé à 14 h 10"]
  G --> H["Compte A · publié à 14 h 45"]
  G --> I["Compte B · quota atteint"]
```

Le graphe montre les dépendances. Les étapes internes de l’assistant suivent son ordre
d’exécution réel. Chaque bloc ouvre ses détails, par exemple la source datée du sujet ou
la scène privée d’image. Sur le compte B, afficher l’heure de reprise connue et la fin de
la plage autorisée. Une relance de B laisse A intact.

Au premier lancement, proposer ce parcours prédéfini. Les réglages activent ou retirent des
étapes. Un éditeur libre à la manière de n8n demanderait en plus des règles de branchement et
une validation des connexions. Attendre des cas concrets que le formulaire ne couvre pas.

Sur mobile, remplacer le graphe par une chronologie verticale et la semaine par une liste
par jour. Garder les actions accessibles au clavier, les états lisibles sans couleur et les
noms longs consultables. Réserver les panneaux étroits aux détails d’une étape.

## Règles de fonctionnement proposées

### Calendrier et limites

Calculer les créneaux dans le fuseau du fil, puis enregistrer les instants en UTC. Une semaine
commence le lundi. Pour deux vidéos par jour, proposer deux plages distinctes. Pour trois par
semaine, proposer des jours espacés. Montrer les dates réelles des semaines partielles et
éviter tout rattrapage automatique. Refuser une cadence impossible avec les jours retenus.

Tirer une seule heure par occurrence dans sa plage, puis la conserver après actualisation ou
redémarrage. Respecter un intervalle minimal par compte, y compris face aux autres fils et aux
publications manuelles déjà en file. Si aucune heure ne convient, signaler le conflit. Au passage
à l’heure d’été, décaler une heure inexistante au premier instant valide dans la plage. En
automne, ne produire qu’une fois au premier passage. Rattacher une plage qui traverse minuit
au jour où elle commence et la couper à la date de fin.

L’heure de préparation se calcule en retirant l’avance à l’heure retenue. Elle peut tomber la
veille. À terme, proposer une avance calculée sur les durées observées, avec une marge de
relecture. Pour « Dès que prête », la cadence fixe le début de préparation et l’envoi suit
le dernier contrôle. « Préparer maintenant » conserve l’heure de diffusion. « Publier maintenant »
demande confirmation des comptes, remplace les envois prévus et respecte les validations.

Une fin après dix vidéos compte dix projets terminés distincts. Réserver une place pendant
chaque production. Un échec avant création libère sa place, une relance du même projet ne
consomme rien de plus. Finir les diffusions prévues pour ces projets dans leurs délais.
Une date de fin interdit tout nouvel envoi après la fin du dernier jour local.

### Interventions et retards

| Événement | Effet attendu |
| --- | --- |
| Pause | Bloquer les prochains départs, y compris les tentatives en attente dans la file. Conserver les résultats du travail déjà lancé et suspendre avant l’étape suivante. Signaler les transferts déjà partis. |
| Reprise | Montrer les créneaux manqués et reprendre au prochain créneau valide. Proposer de reprogrammer un projet prêt après contrôle de sa fraîcheur. |
| Arrêt définitif | Afficher le nombre de travaux touchés. Annuler les départs encore révocables et demander l’interruption des tâches actives. Conserver les projets et l’historique. Une publication déjà acceptée par la plateforme reste en ligne. |
| Modification du fil | Recalculer les occurrences futures sans travail commencé. Garder la version des paramètres des vidéos engagées. En cas de retrait d’un compte, proposer explicitement l’annulation de ses envois en attente. |
| Correction manuelle | Suspendre la vidéo pendant la retouche. Après changement du montage, refaire le rendu et redemander l’accord. Un texte modifié ne demande qu’une nouvelle validation des cibles touchées. |
| Sujet absent ou déjà traité | Réessayer dans le temps disponible, puis sauter le créneau avec un motif. Permettre d’imposer une idée ou d’en exclure une. |
| Validation tardive ou quota dépassé | À la fin de la plage, bloquer tout départ restant. Pour une heure fixe, afficher une tolérance configurable. Proposer une nouvelle date ou l’abandon. |
| Échec partiel | Suivre chaque compte séparément. Si le résultat distant est incertain, vérifier la publication avant de relancer. Demander une vérification humaine si le service ne permet pas de trancher. |

Une alerte doit ouvrir l’étape qui demande une décision. Regrouper les alertes identiques
pour un compte déconnecté. Afficher aussi les retards sans intervention requise dans le planning.

## Points d’intégration

Les chemins relatifs à Clip Studio partent de [modules/clip-studio](../../modules/clip-studio/).

| Existant constaté | Adaptation proposée |
| --- | --- |
| [Manifeste](../../modules/clip-studio/module.json), `pages/hub.tsx` et `ScreenHeader` | Déclarer une entrée visible et les pages de détail hors menu. Enregistrer les fonctions serveur autorisées et leurs appels dans `lib/client.ts`. |
| [Idées](../../modules/clip-studio/lib/idea-service.ts), `lib/ideas.ts` et `lib/idea-prefill.ts` | Réutiliser la recherche par thème et marque, l’historique et la préparation de la demande. La proportion d’actualités est une cible du mélange. Pour un fil d’actualité strict, filtrer les résultats sur `news` avec source datée et contrôler à nouveau la limite de 72 h à la sortie. |
| [Options de création](../../modules/clip-studio/components/create-options.tsx) | Reprendre `BrandPicker`, `TemplatePicker`, `AspectPicker` et les libellés des sources. Extraire les champs communs du formulaire de création. Enregistrer les préférences du fil côté serveur indépendamment du navigateur. |
| [Assistant](../../modules/clip-studio/lib/assistant.ts) et [entrée serveur](../../modules/clip-studio/index.process.ts) | Utiliser `startAssistant` avec `ideaId` et récupérer `projectId`. Afficher `AssistantProgress`. Conserver le rapport de vérification et les compteurs d’images manquantes pour décider si le projet peut sortir. |
| [Stockage](../../modules/clip-studio/lib/store.ts) et éditeur | Garder les projets modifiables dans la bibliothèque actuelle. Associer à chaque rendu une révision précise du projet et protéger ses médias tant qu’un envoi en dépend. |
| [Écran d’export](../../modules/clip-studio/pages/export.tsx), [moteur](../../modules/clip-studio/engine/export.ts) et `saveExport` | Isoler la préparation de l’export et l’enregistrement du MP4 pour les partager entre l’écran et un processus de rendu autonome. Conserver les sous-titres et la couverture. |
| `pages/publish.tsx`, `PostTextsEditor`, `PostPreview` et `components/publish-shared.tsx` | Partager la sélection des comptes et leurs champs avec Publier. Afficher `JobTimeline` par cible, avec les incidents et les corrections existantes. |
| `publishExport` et [file commune](../../src/lib/connections/publish-queue.ts) | Réutiliser les comptes `publish.video`, les règles des connecteurs et le contrôle musical. Enregistrer les travaux acceptés et les refus par compte. Garder le suivi des opérations annexes, dont la couverture et le premier commentaire. |

### Rendu sans onglet ouvert

Aujourd’hui, `exportProject` dessine et encode dans le navigateur. Le serveur reçoit le fichier
final. Un minuteur serveur peut déclencher l’assistant, mais la production s’arrête au projet
tant qu’aucun navigateur ne fabrique le MP4.

Tester en premier un processus séparé qui pilote un navigateur sans interface sur une machine
disponible aux heures prévues. Réutiliser le moteur actuel pour préserver les animations et
le mixage. Fournir un accès temporaire au seul projet concerné et à ses médias. Limiter le
temps et la mémoire par rendu. Nettoyer les fichiers temporaires après interruption.

Avant de retenir cette solution, tester le décodage vidéo et l’encodage H.264 sur la machine
cible avec `canExportInBrowser`, puis produire un vrai fichier. Comparer au rendu manuel les
images de référence, les polices et la synchronisation audio. Mesurer la durée et la mémoire sur
plusieurs clips. Vérifier la limite d’envoi de 500 Mo du module. En cas d’échec, afficher
« Export manuel requis » et proposer de rattacher le fichier depuis Exports. Un moteur serveur
distinct demanderait de reproduire les effets de l’éditeur et de vérifier leur fidélité.

### Exécution et reprise

Le stockage actuel de l’assistant conserve les vingt derniers travaux. Il limite les productions
simultanées à deux et marque un travail interrompu au redémarrage comme une erreur. La file
de publication persiste séparément et n’envoie qu’un fichier à la fois. Le planning doit donc
réserver de la capacité pour la création manuelle et tenir compte du temps de transfert cumulé.

Proposition de données durables, indépendantes de la durée de conservation des travaux récents :

| Objet | Données à conserver |
| --- | --- |
| `Feed` et `FeedRevision` | Propriétaire, état, règles datées, fuseau, marque et identifiants de comptes. Aucun secret de connexion. |
| `FeedRun` | Identifiant stable du créneau, version appliquée, heures calculées, échéance, sujet réservé, références vers l’idée et les travaux, projet et export. |
| `RunStep` | Étape, tentative, état, début et fin, coût, erreur et résultat réutilisable. |
| `RunTarget` | Une ligne par vidéo et compte, options validées, heure, identifiant de file, résultat distant et lien public si disponible. |

Créer un planificateur côté serveur au démarrage, sur le modèle de [la file de publication](../../src/instrumentation.ts).
Calculer un horizon glissant de sept jours et le compléter périodiquement. Reprendre les
travaux dus au redémarrage même si personne n’ouvre Clip Studio. Respecter la désactivation
du module. Prévoir un signal de vie visible pour le planificateur et le processus de rendu.

Réserver chaque créneau par écriture atomique avec une clé unique et un verrou à durée limitée.
Le renommage d’un fichier JSON protège une écriture isolée, sans arbitrer deux producteurs.
Prévoir un stockage transactionnel pour ces réservations si plusieurs processus interviennent.
Réserver aussi le sujet par compte, avec URL normalisée et empreinte de l’événement, pour
éviter que deux fils couvrent la même annonce. Permettre un suivi explicite si une information
nouvelle justifie un second clip.

Avant de relancer une étape, rechercher son résultat par identifiant stable. Une coupure après
création du projet ou insertion dans la file peut précéder l’enregistrement du résultat dans
le fil. Ajouter une clé de dédoublonnage aux deux opérations. Pour la publication, la clé porte
sur la vidéo et le compte. La déduplication locale de `publishExport` couvre un seul appel.
Une reprise après erreur de l’assistant peut nécessiter de recommencer la production entière.
Afficher le coût avant une nouvelle tentative payante si le résultat précédent reste inconnu.

La file accepte `publishAt` jusqu’à 366 jours et traite comme immédiate une date à moins
d’une minute. Pour éviter un départ anticipé, garder les envois proches dans le planificateur
jusqu’à l’heure voulue. Ajouter un contrôle dans la file avant chaque départ et chaque reprise
après quota ou reconnexion. Vérifier l’état du fil, l’échéance et l’autorisation du compte.
Si la vérification échoue, suspendre l’envoi du fil. Les publications manuelles restent
indépendantes. Distinguer une tentative de nouvel envoi du suivi d’un transfert déjà accepté.

L’accord de diffusion porte sur une révision du MP4 avec ses textes et ses destinataires.
Vérifier côté serveur les droits de l’utilisateur à chaque action, y compris à la reprise.
Journaliser les décisions et les changements de règles sans recopier de jetons. Prévoir
une durée de conservation des journaux et rendre visibles les fichiers encore utilisés.

## Ordre de réalisation et critères de recette

1. Tester le rendu autonome sur la machine cible avant de proposer une date de livraison pour
   la publication automatique. En parallèle, valider le calendrier avec une horloge simulée.
2. Livrer les fils en mode préparation seule. Deux fils actifs créent leurs projets sans
   onglet ouvert. Une pause survit au redémarrage. Le suivi ouvre le bon projet dans l’éditeur.
3. Relier le rendu et la validation à la file existante. Simuler une coupure après mise en file
   et un refus sur le second compte. Le premier ne reçoit qu’une publication. Une pause pendant
   l’attente de quota empêche la reprise de l’envoi.
4. Activer la diffusion sans relecture par choix explicite du fil, une fois les contrôles
   opérationnels. Tester une source périmée, une image absente, des droits incertains et un
   budget épuisé. Aucun de ces essais ne doit produire d’envoi non autorisé.

Pour le calendrier, couvrir les deux changements d’heure, la fin de mois, la dernière journée
incluse et une préparation la veille. Vérifier qu’un déplacement conserve les autres horaires
tirés au sort. Pour les écrans, mesurer les débordements à 390, 1 024 et 1 440 px dans les
deux thèmes avec un planning vide puis chargé et des noms de comptes longs. Utiliser des
connecteurs simulés pour les essais de diffusion.

## Décisions à prendre avant développement

- Le premier usage visé accepte-t-il de valider chaque vidéo ? Je propose de commencer avec
  cette validation et de laisser chaque fil choisir ensuite sa propre règle.
- Choisir une machine disponible aux heures de rendu. L’essai sur cette
  machine détermine si la production peut aller seule jusqu’au MP4.
- En l’absence d’actualité fiable, faut-il puiser dans une réserve de sujets intemporels ?
  Je propose de sauter le créneau, sauf si le fil autorise explicitement cette réserve.
- Fixer le retard acceptable pour une heure fixe. Pour une plage variable, je propose de fermer
  les départs à la fin de la plage, même si un compte retrouve son quota plus tard.
