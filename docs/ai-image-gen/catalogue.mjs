/**
 * Catalogue du module AI Image Gen : socle anti-slop, pipelines et séries modèles.
 *
 * Source de ce qui est enregistré sur sxm.ascencia.re (réglages, Pipelines, Séries). Les
 * données du module ne sont pas suivies par git : ce fichier en garde la version écrite.
 * Les consignes envoyées au modèle sont en anglais, parce que GPT Image 2 (et Codex, qui
 * rédige l'appel) les suit mieux ainsi ; les noms et descriptions, lus dans l'interface,
 * restent en français. Les règles sont expliquées dans les fiches voisines (README.md).
 *
 * Synchroniser : `node docs/ai-image-gen/catalogue.mjs <fichier.js>` écrit un script à
 * lancer dans la page du module (MCP brave, evaluate_script) ; il met à jour par nom.
 */

import fs from "node:fs";
import { fileURLToPath } from "node:url";

// ─── Socle anti-slop ─────────────────────────────────────────────
// Réglages globaux « Notes de style » et « Consignes négatives » : le studio les pré-remplit,
// chaque étape de pipeline les reçoit, et les autres modules qui appellent le studio aussi.
// Les étapes ci-dessous ne fixent donc jamais `negativePrompt` : elles hériteraient sinon
// d'une liste qui remplace celle du socle au lieu de s'y ajouter.

export const BASE_NOTES = `House rules for every image. Anything the request below states explicitly wins over them.
- The image must look made on purpose by a person using one real technique (a photographer, an illustrator, a printmaker, a designer). Pick that technique from the request and keep to it.
- Light: one motivated source per scene, shadows consistent with it. Neutral white balance: no yellow, sepia or teal-and-orange cast unless asked.
- Natural saturation and contrast. No glow, bloom, lens flare, light rays, floating particles, neon rim light, chrome or gold sheen unless the subject itself needs it.
- Keep real texture and small imperfections: wear, dust, uneven lines, paper or sensor grain. Nothing waxy, plastic or airbrushed. Normal sharpness, no HDR halos.
- Compose on purpose: off-centre and empty space are fine. No default perfect symmetry, no subject staring into the lens unless asked.
- Ordinary, specific details over spectacular generic ones. When the request leaves a detail open, choose the most plausible, everyday option.
- Text only when the request gives it, copied letter for letter, in its language. Never invent words, slogans, logos, brand names, signatures, QR codes or interface elements.
- Anatomy and objects must hold up: five fingers, each hand doing one clear thing, objects that do not merge, correct perspective.
- When an image is attached for editing, change only what the request asks; keep framing, identity and style.
- When you write the prompt for the image tool, describe the scene concretely; never pad it with words like epic, cinematic, masterpiece, 8K, ultra-detailed, stunning.`;

export const BASE_NEGATIVE =
  "glow, bloom, lens flare, god rays, floating particles, neon rim light, teal and orange grading, yellow or sepia cast, oversaturated colours, HDR halos, waxy or plastic skin, airbrushed surfaces, over-sharpened edges, glossy 3D render look when 3D was not asked, perfect symmetry by default, centred subject staring at the camera, gibberish or pseudo text, invented logos, watermark, signature, decorative frame or border, extra or fused fingers, objects melting into each other";

// ─── Pipelines ───────────────────────────────────────────────────

const step = (fields) => ({ id: "s1", kind: "generate", n: 1, quality: "high", keep: true, ...fields });

export const PIPELINES = [
  {
    name: "Miniature YouTube",
    description:
      "Deux propositions de miniature en 16:9, pensées pour être lues à 160 px de large. Écrire dans le studio le sujet de la vidéo, ce qu'on doit en retenir et, entre guillemets, les quatre mots au plus à afficher. Joindre le visage, la capture ou le produit à garder.",
    steps: [
      step({
        label: "Miniatures",
        n: 2,
        size: "2048x1152",
        prompt: `YouTube thumbnail, 16:9, for this video:
{prompt}

From the request, take: the video's subject, the one thing a viewer should feel or want to find out, the exact words to show (if any), and the role of each attached image. Attached people, characters, games and products keep their exact identity: never redraw them as someone else.

It must read at 160 x 90 px, among ten other thumbnails:
- One subject, large, filling 40 to 60 % of the frame. At most one secondary element (the object, the result, the place).
- Strong value contrast between subject and background: light subject on a dark, simple background, or the reverse. Background simplified or softly out of focus, never a busy scene.
- Text: only the words given in the request, four at most, in a heavy plain sans serif, very large, one or two lines, readable without an outline. No words given means no text.
- Keep the bottom-right corner empty: the duration badge covers it.
- Facial expression: the one that matches the video's real tone, not the default open-mouthed shock face.
- Colours taken from the subject itself (the game, the product, the place): two main colours and one accent.
Avoid: red arrows and circles, emoji, fire and explosion effects, glowing outline around a person, collage of unrelated elements, invented numbers, prices or badges, stock-photo grins.`,
      }),
    ],
  },
  {
    name: "Affiche en deux passes",
    description:
      "Le visuel d'abord, sans aucun texte et avec la place réservée ; puis la typographie posée sur ce visuel. Écrire dans le studio le sujet, puis une ligne « Textes : » avec le titre, la date, le lieu et les mentions exactes. Rien n'est inventé.",
    steps: [
      step({
        label: "Visuel",
        size: "1024x1536",
        prompt: `Poster artwork, portrait format, for:
{prompt}

This pass makes the artwork only, with NO text at all. A second pass will set the type.
- Choose one graphic language that fits the subject and its audience, for example: two- or three-colour screen print, Swiss grid with a documentary photograph, linocut, risograph with visible misregistration, gouache illustration, collage of real paper. Commit to it; never blend several.
- One visual idea that says what the subject is: a single strong image, not a collage of everything mentioned.
- Leave room for type: the top third (or the area the request names) stays calm, with an even tone where large letters can sit; a band along the bottom stays calm for practical details.
- Three to five colours chosen from the subject (brand colours when given).
- Keep essential elements 5 % away from the edges.
No letters, numbers, logos, pseudo text or signature anywhere in the image.`,
      }),
      {
        id: "s2",
        kind: "edit",
        label: "Typographie",
        n: 1,
        quality: "high",
        keep: true,
        prompt: `Add the typography to the attached poster. Keep the artwork exactly as it is: same composition, colours, textures and details.

Set only the texts listed in this request, letter for letter, accents included, in their language:
{prompt}

- Title in the calm reserved area, the largest element after the image.
- Typeface chosen to match the artwork's technique (condensed grotesque for a Swiss poster, wood type for a print, a book serif for a cultural event...). Two typefaces at most.
- Three levels of hierarchy: title; date and place; other details. Set apart by size and weight, aligned on one clear axis.
- Practical information at the bottom, small but readable at poster size.
- Flat letters in one of the poster's colours: no 3D, no glow, no gradient, no outline unless the style calls for it.
- Information missing from the request stays missing: never invent dates, prices, addresses, partners, URLs, QR codes or slogans.`,
      },
    ],
  },
  {
    name: "Photo naturelle",
    description:
      "Une photo qui a l'air prise, pas fabriquée : scène, rue, intérieur, objet dans son usage. Décrire dans le studio ce qu'on voit, où et à quel moment de la journée.",
    steps: [
      step({
        label: "Photo",
        prompt: `A real photograph, taken on the spot, of:
{prompt}

- Camera: full-frame camera, 35 mm or 50 mm lens, f/4 to f/8 so the surroundings stay legible. Eye-level, slightly off-centre framing, like a picture someone took rather than staged.
- Light: one real source you could name (a window, low sun, overcast sky, the room's lamp). Shadows agree with it everywhere. Neutral white balance.
- Texture as it is: dust, wear, creases, fingerprints, traces of use. Camera sharpness without added sharpening; light sensor grain as at ISO 400.
- Colour: natural saturation, blacks not crushed, whites not blown, no film grading.
- Scene: ordinary, dated objects rather than new ones; a real, slightly untidy background; secondary people, if any, busy with their own thing and not looking at the camera.
- Anything the request leaves open: the most banal, plausible option.`,
      }),
    ],
  },
  {
    name: "Portrait photo",
    description:
      "Portrait d'une personne réelle ou plausible, peau et expression sans retouche. Décrire la personne, ce qu'elle fait et le lieu ; joindre une photo pour garder un visage.",
    steps: [
      step({
        label: "Portrait",
        size: "1024x1536",
        prompt: `Photographic portrait of:
{prompt}

- 85 mm lens at f/2.8, chest-up or waist-up, the person a little off-centre. The background is a real place (the person's workplace, home, street), softly out of focus but recognisable.
- Light: side light from one window or open shade; a visible shadow side on the face.
- Skin as it is: pores, fine lines, small marks, uneven tone, stray hairs, no smoothing, no make-up beyond what the request says. Face slightly asymmetric like any real face.
- Expression caught between two moments (about to speak, listening, half a smile), not a posed grin. Gaze off-camera unless the request asks for eye contact.
- Hands: either out of frame or doing one precise thing (holding a cup, resting on a table, adjusting glasses).
- Clothes with real folds, wear and fabric texture.
- An attached photo of the person sets their identity: keep their features, age and build exactly.`,
      }),
    ],
  },
  {
    name: "Photo produit",
    description:
      "Packshot ou photo de produit en situation, propre sans être artificielle. Joindre le produit réel : forme, couleurs et texte de l'étiquette sont recopiés, jamais réinventés.",
    steps: [
      step({
        label: "Produit",
        prompt: `Product photograph of:
{prompt}

- The attached product (if any) is the reference: same shape, proportions, colours, materials and label text, copied exactly. Do not redesign or "improve" it.
- Set-up: on seamless paper or a real surface (wood, stone, linen) named or chosen to suit the product; one key light from 45 degrees with a soft box, one bounce card; a real contact shadow under the product.
- Reflections consistent with that light only. No floating product, no podium, no splash, no levitating ingredients unless asked.
- Material truth: moulding seams, paper grain, brushed metal lines, a little real dust. Clean, not sterile.
- Camera: 100 mm macro or 70 mm, f/8 to f/11, the whole product sharp.
- Colours exact; neutral white balance; background tone chosen to set off the product, not a default gradient.`,
      }),
    ],
  },
  {
    name: "Photo culinaire",
    description:
      "Un plat qui a l'air cuisiné et sur le point d'être mangé. Décrire le plat, la vaisselle et le cadre (bistrot, cuisine familiale, pique-nique).",
    steps: [
      step({
        label: "Plat",
        prompt: `Food photograph of:
{prompt}

- Natural side light from one window, soft shadows falling to one side.
- The food looks cooked by a person: uneven browning, a drip of sauce on the rim, crumbs, a portion already served. No perfect symmetric plating unless it is a fine-dining dish.
- Ordinary tableware with some wear; a napkin with real creases; one or two props that belong to the meal, nothing decorative for its own sake.
- Angle: 45 degrees for plates and bowls, straight overhead for flat spreads.
- Steam only if the dish is really hot and the background is dark enough to show it.
- No extra garnish, no herb sprinkled on everything, no glossy fake sheen.`,
      }),
    ],
  },
  {
    name: "Paysage et architecture",
    description:
      "Lieu, bâtiment, rue, nature. Donner l'endroit (ou le type de lieu), la saison, l'heure et la météo : c'est ce qui évite le coucher de soleil orange par défaut.",
    steps: [
      step({
        label: "Lieu",
        size: "1536x1024",
        prompt: `Photograph of a place:
{prompt}

- Time and weather exactly as the request says; if it says nothing, an ordinary daytime light (overcast or mid-morning sun), not golden hour, not a sunset.
- 24 to 35 mm lens, verticals kept straight for buildings, horizon level.
- Real-world clutter that belongs there: power lines, road signs, drainpipes, parked cars, footpaths, fences, litter bins, patches of repair.
- Vegetation of the right species for the region and season, with dead leaves and uneven growth.
- Sky with real cloud structure, no dramatic light rays, no fog unless asked.
- Plausible scale: doors, windows and people at their real size.`,
      }),
    ],
  },
  {
    name: "Illustration à l'encre",
    description:
      "Dessin à la plume, encre de Chine et lavis, comme dans un carnet ou un livre illustré. Décrire la scène ; ajouter une couleur d'accent si on en veut une.",
    steps: [
      step({
        label: "Encre",
        prompt: `Pen and ink drawing with grey wash, on off-white drawing paper, of:
{prompt}

- Dip pen and india ink: line weight that swells and thins, hatching and cross-hatching for shadow, a few loose construction pencil lines left visible.
- Wash in two or three grey values, with wet edges and small blooms where water pooled; areas of bare paper kept as highlights.
- No colour unless the request names one accent colour, then used on one or two areas only.
- Paper texture visible, edges of the drawing loose, not filling the whole sheet.
- Drawing from observation: proportions slightly imperfect, lines that do not close perfectly. No digital gradient, no smooth vector line, no airbrush.`,
      }),
    ],
  },
  {
    name: "Aquarelle et gouache",
    description:
      "Peinture sur papier, technique visible. Préciser aquarelle ou gouache dans la demande ; sinon l'aquarelle est choisie.",
    steps: [
      step({
        label: "Peinture",
        prompt: `Traditional painting on paper (watercolour unless the request says gouache) of:
{prompt}

- Limited palette of four to six named pigments, for example ultramarine, burnt sienna, yellow ochre, alizarin, sap green; colours mixed on the paper, not a digital colour wheel.
- Watercolour: transparent layers, hard wet edges, granulation, a few cauliflower blooms, white paper left as the lightest light, cold-press paper grain.
- Gouache: matte flat passages, visible brush marks, slightly chalky lights, small gaps where the paper shows.
- The painter's hand shows: some areas finished, others only suggested; edges lost and found.
- No digital glow, no smooth gradients, no photorealistic detail.`,
      }),
    ],
  },
  {
    name: "Illustration vectorielle à aplats",
    description:
      "Illustration éditoriale à aplats (article, page web, présentation), autour d'une seule idée. Décrire l'idée à faire passer plutôt que la liste des objets.",
    steps: [
      step({
        label: "Aplats",
        size: "1536x1024",
        prompt: `Flat editorial illustration for:
{prompt}

- One visual idea that makes the point at a glance (a metaphor or a concrete scene), not a collection of icons.
- Four or five flat colours chosen for this subject, written as hex values in your prompt, plus black or a very dark tone for details. No gradients, no soft drop shadows, no glossy highlights.
- Shapes simple but specific: real objects with their characteristic details; people with real proportions, faces with features, varied body types.
- Avoid the generic tech style: no purple and blue palette by default, no long-limbed faceless characters, no floating blobs and plants filling the gaps, no isometric devices with glowing screens.
- A slight print texture (grain or offset misregistration) is welcome.
- No text unless the request gives it.`,
      }),
    ],
  },
  {
    name: "Case de BD ou de manga",
    description:
      "Une case de bande dessinée. Préciser le style (ligne claire, franco-belge, manga, comics) et le cadrage ; joindre la fiche du personnage pour le garder d'une case à l'autre.",
    steps: [
      step({
        label: "Case",
        prompt: `A single comic panel:
{prompt}

- Style as the request says (ligne claire, Franco-Belgian, manga with screentone, American comics); if unspecified, ligne claire with flat colours.
- Framing chosen for the story beat: wide shot to set a place, medium shot for dialogue, close-up for an emotion. Camera height stated in your prompt.
- Characters attached as references keep their exact design: face, hair, costume, colours, proportions.
- Inked line of the chosen style; consistent light direction; backgrounds drawn with the same care as the characters, not blurred.
- Speech balloons only if the request gives the exact words; otherwise draw no balloons and no lettering.
- No sound effects, captions or signature unless asked.`,
      }),
    ],
  },
  {
    name: "Fiche personnage",
    description:
      "Planche de référence d'un personnage (face, trois-quarts, profil, dos et trois expressions), à poser ensuite en repère dans une série. Décrire le personnage en traits fixes : âge, silhouette, visage, coiffure, tenue, couleurs.",
    steps: [
      step({
        label: "Fiche",
        size: "1536x1024",
        prompt: `Character reference sheet for:
{prompt}

- Top row: the same character full-body in four views, front, three-quarter, side, back, all at exactly the same scale, standing in a neutral pose with arms slightly away from the body, feet on one common baseline.
- Bottom row: three head close-ups with different expressions (neutral, the character's typical emotion, one strong emotion) and one detail (hands, an accessory or a costume element).
- Plain flat mid-grey background (#808080), no floor, no scenery, no cast shadow beyond a small contact shadow.
- Identical design in every view: same colours, same costume details, same proportions, same hairstyle.
- Even, neutral studio light so colours read true.
- Style as the request says; otherwise clean illustration with flat colours and one level of shading.
- No labels, names, arrows, colour swatches or text.`,
      }),
    ],
  },
  {
    name: "Décor de jeu",
    description:
      "Décor ou concept d'environnement pour un jeu : on doit voir où l'on marche et à quelle échelle. Préciser la vue (côté, dessus, troisième personne) et ce que le joueur fait dans ce lieu.",
    steps: [
      step({
        label: "Décor",
        size: "2048x1152",
        prompt: `Game environment art:
{prompt}

- Camera as the request says (side view, top-down, three-quarter, third-person); if unspecified, third-person eye level.
- Gameplay is readable: walkable surfaces clear, obstacles and paths distinct, the main point of interest obvious.
- Scale anchors: a door, a stair or a crate at real size.
- Three value groups: dark foreground, mid-tone playable area, lighter background. Atmosphere separates them, without fog walls.
- One light source that motivates the colours; materials believable (stone joints, worn wood, rust where water runs).
- Lived-in detail: repairs, wear, objects left by someone. No floating crystals, magic particles or glowing runes unless the world has them.
- No characters, interface or text unless asked.`,
      }),
    ],
  },
  {
    name: "Planche d'icônes 3×3",
    description:
      "Neuf icônes de la même famille sur une planche, à découper ensuite. Lister les neuf objets dans l'ordre de lecture et donner le style (trait, aplats, pixel art avec la taille des blocs).",
    steps: [
      step({
        label: "Planche",
        size: "2048x2048",
        prompt: `Icon sheet: exactly a 3 x 3 grid of nine equal cells, one icon per cell, for:
{prompt}

- Icons listed in the request go in reading order (row 1 left to right, then row 2, then row 3).
- Same family for all nine: same viewing angle, same line weight, same corner radius, same palette of at most six colours, light from the top left.
- Each icon centred in its cell with a generous margin, sitting on the same baseline, readable at 32 px.
- Plain flat white background, no grid lines, no cell borders, no shadows on the background.
- No text, numbers, letters or labels.`,
      }),
    ],
  },
  {
    name: "Sticker à détourer",
    description:
      "Un sujet seul sur fond vert plat #00FF00, prêt à détourer (sticker, mascotte, objet à poser sur une composition). Si le sujet contient du vert, le fond passe en magenta.",
    steps: [
      step({
        label: "Chroma",
        size: "1024x1024",
        prompt: `A single isolated subject for cut-out:
{prompt}

- Background: one perfectly flat pure green #00FF00, no gradient, no floor, no shadow, no texture. If the subject contains green, use flat magenta #FF00FF instead.
- The subject is whole, centred, with at least 8 % margin on every side; nothing touches the edges.
- Clean silhouette with a crisp edge; no glow, smoke or particles leaking onto the background.
- If the request says sticker: a thick even white die-cut border around the subject.
- An attached character or logo is copied exactly, not redesigned.
- No text unless the request gives it.`,
      }),
    ],
  },
  {
    name: "Désartificialiser une image",
    description:
      "Reprend une image jointe (rôle « Retouche ») qui fait trop IA et lui retire les tics : lueurs, peau cirée, saturation, dominante jaune, symétrie. Composition et sujet restent les mêmes. Ajouter dans la demande ce qui gêne en particulier.",
    steps: [
      step({
        label: "Retouche",
        prompt: `Edit the attached image. Keep its composition, subject, identity, pose and framing exactly. Only remove what makes it look machine-made:
- remove glow, bloom, rim light, light rays, floating particles and lens flares;
- bring saturation and contrast back to natural levels; neutral white balance, no yellow, sepia or teal-and-orange cast;
- restore real texture: skin pores and small marks, fabric weave, wood grain, paper grain; remove the waxy, airbrushed finish;
- soften over-sharpened edges and HDR halos; add the fine grain a real camera or real paper would have;
- fix anatomy and object errors (fingers, merged objects, impossible perspective) without changing anything else;
- replace any pseudo text, fake logo or watermark with the plain surface behind it.
Specific points from the user:
{prompt}`,
      }),
    ],
  },
];

// ─── Séries modèles ──────────────────────────────────────────────
// Les notes d'une série passent après le socle, avant la demande : elles fixent ce qui ne
// varie pas d'une scène à l'autre. Les repères (fiche personnage, première image réussie)
// s'ajoutent dans l'interface.

export const COLLECTIONS = [
  {
    name: "Modèle – Reportage photo",
    description:
      "Série de photos qui semblent venir de la même prise de vue. Renommer pour le projet, écrire le synopsis (lieu, personnes, période), puis poser en repère la première photo réussie.",
    styleNotes: `Every image of this series comes from the same photo story, shot by the same person on the same days.
- Same camera and lens for all: 35 mm on full frame, f/5.6, eye level. Same colour rendering: neutral, slightly muted, fine grain.
- Same light conditions as described in the synopsis (season, weather, time of day); shadows and sky consistent from one image to the next.
- People who appear in the anchors keep their face, age, build, hair and clothes from one image to the next.
- Framing varies with the story: wide establishing shot, medium shots of action, close details of hands and objects. Never the same framing twice in a row.
- No staged look: people busy, not posing, rarely looking at the camera.`,
  },
  {
    name: "Modèle – Livre illustré à l'encre",
    description:
      "Série d'illustrations au trait et au lavis pour un même récit. Renommer, écrire le synopsis, poser la fiche des personnages en repère.",
    styleNotes: `Every image of this series is a page of the same illustrated book, drawn by the same hand.
- Technique fixed: dip pen and india ink, two grey wash values, off-white paper, one accent colour only (deep red, #8E2C25) on at most two areas per image.
- Line: varying weight, hatching for shadow, loose edges; same density of detail in every image.
- Characters copied from the anchors: same face, hair, clothes and proportions in every scene.
- Composition leaves a calm area for the book's text on one side.
- No other colour, no digital gradient, no lettering.`,
  },
  {
    name: "Modèle – BD ligne claire",
    description:
      "Série de cases d'une même bande dessinée. Renommer, écrire le synopsis, poser la fiche de chaque personnage en repère (pipeline « Fiche personnage »).",
    styleNotes: `Every image of this series is a panel of the same comic.
- Ligne claire: uniform black outline, flat colours, no gradient, cast shadows rare and flat. Backgrounds as precise as the characters.
- Palette fixed for the whole comic: muted primaries and earth tones, skies in pale flat blue.
- Characters copied from their reference sheets: same face, hair, costume and colours in every panel, same height relative to each other.
- Light direction consistent within a scene; time of day follows the synopsis.
- No speech balloons, captions or sound effects unless the request gives the exact words.`,
  },
  {
    name: "Modèle – Jeu d'icônes",
    description:
      "Icônes d'une même interface ou d'un même jeu, générées planche par planche (pipeline « Planche d'icônes 3×3 »). Poser la première planche réussie en repère : elle fixe le trait et la palette des suivantes.",
    styleNotes: `Every sheet of this series belongs to one icon set.
- Copy the style of the anchor sheet exactly: line weight, corner radius, viewing angle, palette, level of detail.
- At most six colours, the same ones on every sheet; light from the top left.
- Each icon readable at 32 px: one object, a clear silhouette, no tiny details.
- Plain flat white background, no text or labels.`,
  },
];

// ─── Correction d'un pipeline existant ───────────────────────────
// « Affiche sans AI Slop » annonce que le sujet vient après le texte, mais son prompt ne
// contenait pas `{prompt}` : le sujet saisi dans le studio n'était jamais envoyé.
export const FIXES = [
  {
    name: "Affiche sans AI Slop",
    appendIfMissing: "\n\n{prompt}\n",
  },
];

// ─── Script de synchronisation ───────────────────────────────────

function browserScript() {
  const data = JSON.stringify({ BASE_NOTES, BASE_NEGATIVE, PIPELINES, COLLECTIONS, FIXES });
  return `async () => {
  const data = ${data};
  const call = async (functionName, ...args) => {
    const response = await fetch('/api/modules/call-function', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ moduleName: 'ai-image-gen', functionName, args }) });
    const payload = await response.json();
    if (!response.ok || payload.success === false) throw new Error(functionName + ': ' + (payload.error || response.status));
    return payload.data;
  };
  const report = [];
  const settingsResponse = await fetch('/api/modules/ai-image-gen/settings');
  const { settings } = await settingsResponse.json();
  const put = await fetch('/api/modules/ai-image-gen/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settings: { ...settings, notes_preprompt: data.BASE_NOTES, default_negative_prompt: data.BASE_NEGATIVE } }) });
  report.push('réglages ' + put.status);
  const pipelines = await call('listPipelines');
  for (const pipeline of data.PIPELINES) {
    const existing = pipelines.find((entry) => entry.name === pipeline.name);
    await call('savePipeline', existing ? { ...pipeline, id: existing.id } : pipeline);
    report.push((existing ? 'mis à jour ' : 'créé ') + pipeline.name);
  }
  for (const fix of data.FIXES) {
    const existing = pipelines.find((entry) => entry.name === fix.name);
    if (!existing) continue;
    const first = existing.steps[0];
    if (first && first.prompt && !first.prompt.includes('{prompt}')) {
      const steps = existing.steps.map((entry, index) => index === 0 ? { ...entry, prompt: entry.prompt.trimEnd() + fix.appendIfMissing } : entry);
      await call('savePipeline', { ...existing, steps });
      report.push('corrigé ' + fix.name);
    }
  }
  const collections = await call('listCollections');
  for (const collection of data.COLLECTIONS) {
    const existing = collections.find((entry) => entry.name === collection.name);
    await call('saveCollection', existing ? { ...collection, id: existing.id } : collection);
    report.push((existing ? 'mise à jour ' : 'créée ') + collection.name);
  }
  return report;
}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage : node docs/ai-image-gen/catalogue.mjs <fichier.js>");
    process.exit(1);
  }
  fs.writeFileSync(target, browserScript());
  console.log(`Script écrit : ${target}`);
}
