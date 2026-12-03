/**
 * Typographie française sur un texte renvoyé : espace insécable avant
 * « ; : ! ? % » et dans les guillemets, tiret demi-cadratin entouré
 * d'espaces à la place du cadratin. Rien n'est ajouté là où le texte n'avait
 * pas d'espace (une heure « 10:30 » reste telle quelle).
 */
export function frenchTypography(text: string): string {
  return text
    .replace(/[ \u00a0\u202f]*\u2014[ \u00a0\u202f]*/g, " – ")
    .replace(/[ \u00a0\u202f]+([;:!?%»])/g, "\u00a0$1")
    .replace(/«[ \u00a0\u202f]*/g, "«\u00a0")
    // Un nombre et son unité ne se séparent jamais en fin de ligne (« 16 h », « 72 km/h »).
    .replace(/(\d)[  ]+(h|min|s|ms|km\/h|km|m|cm|mm|kg|g|°C|°|€|ans?|mois|jours?|fps|Go|Mo|Ko|Hz)(?![\p{L}\d])/gu, "$1 $2")
    .trim();
}
