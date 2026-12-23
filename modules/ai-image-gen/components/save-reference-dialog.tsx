"use client";

import { useId, useState } from "react";
import { Bookmark } from "lucide-react";
import { FormStatus, errorMessage, useFeedback } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { callModule, type LibraryReference } from "../lib/client";
import { REFERENCE_ROLES, REFERENCE_ROLE_INFO, type ReferenceRole } from "../lib/reference-roles";
import type { PickedImage } from "./image-picker";

/** Nom du fichier sans extension ni préfixe technique. */
function suggestedName(name: string) {
  return name.replace(/\.[a-z0-9]+$/i, "").replace(/^(ref|gen)-\d+-/, "").slice(0, 80) || "Référence";
}

export function SaveReferenceDialog({
  reference,
  onClose,
  onSaved,
}: {
  reference: PickedImage;
  onClose: () => void;
  onSaved: (entry: LibraryReference) => void;
}) {
  const id = useId();
  const [name, setName] = useState(() => suggestedName(reference.name));
  const [role, setRole] = useState<ReferenceRole>(reference.role ?? "auto");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback();

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    feedback.clear();
    try {
      const entry = await callModule<LibraryReference>("saveReferenceToLibrary", {
        b64: reference.b64,
        name: name.trim(),
        role,
      });
      onSaved(entry);
      onClose();
    } catch (error) {
      feedback.error(errorMessage(error, "La référence n’a pas pu être enregistrée. Réessayez."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <form onSubmit={save} onChange={feedback.clear} className="flex min-w-0 flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Enregistrer dans mes références</DialogTitle>
            <DialogDescription>
              Vous pourrez réutiliser cette image avec le rôle choisi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={reference.dataUrl} alt="" className="size-16 shrink-0 rounded-lg border object-cover" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <label htmlFor={id} className="text-sm font-medium">Nom</label>
              <Input
                id={id}
                value={name}
                maxLength={80}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`${id}-role`} className="text-sm font-medium">Rôle</label>
            <Select value={role} onValueChange={(value) => setRole(value as ReferenceRole)} disabled={busy}>
              <SelectTrigger id={`${id}-role`} aria-describedby={`${id}-hint`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REFERENCE_ROLES.map((value) => (
                  <SelectItem key={value} value={value}>{REFERENCE_ROLE_INFO[value].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">{REFERENCE_ROLE_INFO[role].hint}</p>
          </div>
          <div>
            <FormStatus state={feedback.state} className="pb-3" />
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Annuler</Button>
              <Button type="submit" loading={busy} disabled={!name.trim()}>
                <Bookmark /> Enregistrer
              </Button>
            </DialogFooter>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
