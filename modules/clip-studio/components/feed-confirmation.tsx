"use client";

import type { ReactElement } from "react";
import { CalendarDays, Film, Pause, SkipForward, Square, Wallet } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { euros, pendingOutput, type Feed } from "../lib/feed-plan";
import { feedTime } from "./feed-form";

const actions = {
  trial: {
    title: "Lancer un essai sans publier ?",
    label: "Lancer l’essai",
    icon: Film,
    description: "Clip Studio va préparer le MP4 maintenant. Aucune chaîne ne recevra la vidéo automatiquement.",
  },
  skip: {
    title: "Sauter ce créneau ?",
    label: "Sauter ce créneau",
    icon: SkipForward,
    description: "Clip Studio ne préparera aucune vidéo pour ce créneau. Les suivants gardent leur horaire.",
  },
  stop: {
    title: "Arrêter définitivement ce fil ?",
    label: "Arrêter le fil",
    icon: Square,
    description:
      "La création en cours sera interrompue. Les projets terminés resteront disponibles. Vous ne pourrez plus reprendre ce fil.",
  },
  finish: {
    title: "Annuler les envois restants ?",
    label: "Arrêter les envois",
    icon: Square,
    description: "Les vidéos déjà créées restent disponibles. Un transfert déjà commencé peut se terminer.",
  },
  pause: {
    title: "Suspendre tous les fils ?",
    label: "Tout mettre en pause",
    icon: Pause,
    description:
      "Les prochaines préparations et diffusions seront suspendues. Les transferts en cours peuvent se terminer. Vous pourrez reprendre chaque fil séparément.",
  },
};
type Props = { children: ReactElement; confirm: () => void } & (
  { action: "pause"; count: number } | { action: "trial" | "skip"; feed: Feed; at: number } | { action: "stop" | "finish"; feed: Feed }
);
export function FeedConfirmation(props: Props) {
  const { action, confirm, children } = props;
  const { title, label, icon: Icon, description } = actions[action];
  const stop = action === "stop" || action === "finish";
  const feed = action === "pause" ? null : props.feed;
  const pending = feed?.runs.filter(pendingOutput).length ?? 0;
  return (
    <AlertDialog key={"at" in props ? props.at : action}>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent className="gap-5 rounded-2xl p-5 sm:p-6">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={
              "grid size-10 shrink-0 place-items-center rounded-xl " +
              (stop ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")
            }
          >
            <Icon className="size-5" />
          </span>
          <AlertDialogTitle className="min-w-0 leading-snug">{title}</AlertDialogTitle>
        </div>
        <AlertDialogDescription asChild>
          <div className="grid min-w-0 gap-4">
            <p className="text-foreground">{description}</p>
            <div className="grid min-w-0 gap-2 rounded-xl bg-muted/60 p-4">
              <strong className="min-w-0 text-foreground">
                {action === "pause" ? props.count + (props.count === 1 ? " fil concerné" : " fils concernés") : props.feed.settings.name}
              </strong>
              {"at" in props && (
                <p className="flex min-w-0 items-start gap-2">
                  <CalendarDays className="mt-0.5 size-4 shrink-0" />
                  Créneau du {feedTime(props.at, props.feed.settings.zone)} · {props.feed.settings.zone}
                </p>
              )}
              {action === "trial" && (
                <p className="flex min-w-0 items-start gap-2">
                  <Wallet className="mt-0.5 size-4 shrink-0" />
                  {props.feed.settings.estimateCents
                    ? "Estimation : " + euros(props.feed.settings.estimateCents)
                    : "Coût inconnu · Des crédits peuvent être utilisés"}
                </p>
              )}
              {stop && pending > 0 && (
                <p>
                  {pending} {pending === 1 ? "vidéo encore en attente ou en cours" : "vidéos encore en attente ou en cours"}
                </p>
              )}
            </div>
            {action === "trial" && (
              <p>Cet essai utilise le prochain créneau et compte dans le quota du fil. Les créneaux suivants restent inchangés.</p>
            )}
          </div>
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction variant={stop ? "destructive" : "default"} onClick={confirm}>
            {label}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
