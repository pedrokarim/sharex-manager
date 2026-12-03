/**
 * Tâches longues de l'application, telles que le navigateur les voit : une
 * analyse de chapitre, une traduction, une création… Elles tournent sur le
 * serveur, survivent au rechargement de la page et se suivent depuis
 * n'importe quelle fenêtre (indicateur d'activité de l'en-tête).
 *
 * Ce fichier ne contient que des types : il se charge des deux côtés.
 */

export type JobState = "running" | "done" | "failed" | "cancelled" | "interrupted";

export interface JobProgress {
  /** Étapes réglées (pages traitées, lots rendus…). */
  done: number;
  total: number;
  /** Ce qui se passe en ce moment, en quelques mots : « Lot 2 sur 4 ». */
  label?: string;
}

export interface JobRecord<Data = unknown> {
  id: string;
  /** Module qui a lancé la tâche (`scan-studio`), ou `core`. */
  module: string;
  /** Sorte de tâche dans le module (`chapter-translation`). */
  kind: string;
  /** Nom affiché : « Traduction · Chapitre 1 ». */
  title: string;
  /** Page où la tâche se suit en détail. */
  href?: string;
  /** Objet travaillé (identifiant de chapitre…) : une seule tâche active par cible et par sorte. */
  target?: string;
  state: JobState;
  /** L'arrêt est demandé : l'étape en cours finit, les suivantes ne partent pas. */
  stopping?: boolean;
  progress?: JobProgress;
  /** Une phrase qui dit ce qui a été fait, une fois la tâche finie. */
  summary?: string;
  error?: string;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  /** État propre au module, lu par sa page (avancement page par page…). */
  data?: Data;
}

export const isActiveJob = (job: Pick<JobRecord, "state">) => job.state === "running";
