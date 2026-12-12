/**
 * Les sites dont le domaine n'est pas écrit dans le dépôt (qui est public) :
 * leur domaine vient d'une variable d'environnement. Ce fichier met au propre
 * ce qu'on y lit, pour tous ces adaptateurs (`scan-read.ts`,
 * `gallery-read.ts`).
 */

/** Un nom de domaine, au moins deux étiquettes, sans schéma, chemin ni port. */
const HOSTNAME = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** « https://www.Exemple.org/ » devient « exemple.org » ; ce qui n'est pas un domaine ne donne rien. */
export function hostOf(raw: string | undefined): string | undefined {
  const host = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
    .replace(/\.$/, "");
  return HOSTNAME.test(host) ? host.replace(/^www\./, "") : undefined;
}

/**
 * Un vrai lien de chapitre lu dans l'environnement, gardé seulement s'il est
 * sur le domaine du site et que l'adaptateur le reconnaît ; sinon il est
 * signalé dans le journal du serveur et ignoré.
 */
export function exampleLink(raw: string | undefined, host: string, isChapter: (url: URL) => boolean, variable: string, hostVariable: string): string | undefined {
  const text = raw?.trim();
  if (!text) return undefined;
  try {
    const url = new URL(text);
    if (hostOf(url.hostname) === host && isChapter(url)) return url.toString();
  } catch {
    // Lien illisible : signalé juste après.
  }
  console.warn(`[scan-studio] ${variable} n’est pas un lien de chapitre du site de ${hostVariable} : il est ignoré.`);
  return undefined;
}
