"use client";

import { Fragment } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { readerShortcuts, type ReadingDirection } from "../../lib/reader";
import type { PageSummary } from "../../lib/types";

/** Toutes les pages du chapitre en vignettes : un clic y mène. */
export function ReaderPagesSheet({
  open,
  onOpenChange,
  pages,
  visible,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: PageSummary[];
  /** Index des pages à l'écran, mises en évidence. */
  visible: number[];
  onPick: (pageIndex: number) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="gap-0">
        <SheetHeader className="border-b">
          <SheetTitle>Pages du chapitre</SheetTitle>
          <SheetDescription>Vignettes de l’image d’origine. Un clic ouvre la page.</SheetDescription>
        </SheetHeader>
        <ol className="grid grid-cols-3 gap-3 p-4">
          {pages.map((page, index) => {
            const shown = visible.includes(index);
            return (
              <li key={page.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => onPick(index)}
                  aria-current={shown ? "page" : undefined}
                  className={cn(
                    "group grid w-full gap-1 rounded-md p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    shown ? "bg-primary/10 text-primary" : "hover:bg-muted"
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- vignettes servies par le module, avec la session */}
                  <img
                    src={page.thumbUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className={cn("aspect-[2/3] w-full rounded-sm bg-muted object-cover", shown && "ring-2 ring-primary")}
                  />
                  <span className="text-center text-xs tabular-nums">{index + 1}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </SheetContent>
    </Sheet>
  );
}

/** La liste des raccourcis clavier, dans le sens de lecture choisi. */
export function ReaderShortcutsDialog({ open, onOpenChange, direction }: { open: boolean; onOpenChange: (open: boolean) => void; direction: ReadingDirection }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Raccourcis clavier</DialogTitle>
          <DialogDescription>
            {direction === "rtl" ? "Lecture de droite à gauche : la flèche gauche avance." : "Lecture de gauche à droite : la flèche droite avance."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-5">
          {readerShortcuts(direction).map((group) => (
            <section key={group.title} className="grid gap-2">
              <h3 className="text-sm font-medium">{group.title}</h3>
              <dl className="grid gap-1.5">
                {group.items.map((item) => (
                  <div key={item.label} className="flex min-w-0 items-center justify-between gap-4 text-sm">
                    <dt className="min-w-0 text-muted-foreground">{item.label}</dt>
                    <dd className="flex shrink-0 items-center gap-1.5">
                      {item.keys.map((combo, at) => (
                        <Fragment key={combo.join("+")}>
                          {at > 0 && <span className="text-xs text-muted-foreground">ou</span>}
                          <KbdGroup>
                            {combo.map((key, index) => (
                              <Fragment key={key}>
                                {index > 0 && <span className="text-xs text-muted-foreground">+</span>}
                                <Kbd>{key}</Kbd>
                              </Fragment>
                            ))}
                          </KbdGroup>
                        </Fragment>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
