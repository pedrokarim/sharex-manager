// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { ImagePicker } from "../../modules/ai-image-gen/components/image-picker";
import {
  callModule,
  sameOriginImageToBase64,
  type LibraryReference,
} from "../../modules/ai-image-gen/lib/client";

// Radix fait défiler la liste jusqu'au rôle actif, opération absente de jsdom.
Element.prototype.scrollIntoView ??= vi.fn();

vi.mock("../../modules/ai-image-gen/lib/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../modules/ai-image-gen/lib/client")>(),
  callModule: vi.fn(),
  sameOriginImageToBase64: vi.fn(),
}));

const image = { b64: "YWJj", mimeType: "image/png", dataUrl: "data:image/png;base64,YWJj" };
const entry: LibraryReference = {
  id: "ref-1", file: "ref-1.png", name: "Portrait", role: "subject", createdAt: 1,
};

function openPicker(maxSelection = 4) {
  const onPick = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <ImagePicker open initialSource="references" maxSelection={maxSelection}
      onPick={onPick} onOpenChange={onOpenChange} />
  );
  return { onPick, onOpenChange };
}

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

beforeEach(() => {
  vi.mocked(sameOriginImageToBase64).mockResolvedValue(image);
});

test("enregistre une image locale puis attend Joindre avant de la transmettre au studio", async () => {
  vi.mocked(callModule).mockResolvedValueOnce([]).mockResolvedValueOnce(entry).mockResolvedValueOnce([entry]);
  const { onPick, onOpenChange } = openPicker();
  await screen.findByText(/Ajoutez une image/);
  click("Ajouter une référence");
  const file = new File(["abc"], "portrait.png", { type: "image/png" });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
  const input = await screen.findByLabelText("Nom");
  expect(input).toHaveValue("portrait");
  fireEvent.change(input, { target: { value: "  Portrait  " } });
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "Sujet" }));
  click("Enregistrer");
  expect(await screen.findByRole("button", { name: "Portrait" })).toHaveAttribute("aria-pressed", "true");
  expect(callModule).toHaveBeenCalledWith("saveReferenceToLibrary", {
    name: entry.name, role: entry.role, b64: image.b64,
  });
  expect(onPick).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
  click("Joindre");
  await waitFor(() => expect(onPick).toHaveBeenCalledWith([
    { ...image, name: entry.name, role: entry.role, saved: true },
  ]));
});

test("conserve la sélection initiale quand on renonce à ajouter une référence", async () => {
  vi.mocked(callModule).mockResolvedValue([entry]);
  openPicker(1);
  fireEvent.click(await screen.findByRole("button", { name: "Portrait" }));
  click("Ajouter une référence");
  click("Retour à mes références");
  expect(await screen.findByRole("button", { name: "Portrait" })).toHaveAttribute("aria-pressed", "true");
  expect(callModule).not.toHaveBeenCalledWith("saveReferenceToLibrary", expect.anything());
});

test("garde le formulaire ouvert après un refus et permet de réessayer depuis le Studio", async () => {
  const saved = { ...entry, name: "dessin", role: "auto" };
  vi.mocked(callModule)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ prompt: "Essai", imageFiles: ["dessin.png"], createdAt: 1 }])
    .mockRejectedValueOnce(new Error("Enregistrement refusé"))
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce([saved]);
  const { onPick } = openPicker();
  click(/^Studio/);
  fireEvent.click(await screen.findByRole("button", { name: "dessin.png" }));
  click("Enregistrer comme référence");
  await screen.findByLabelText("Nom");
  click("Enregistrer");
  await screen.findByText("Enregistrement refusé");
  expect(screen.getByLabelText("Nom")).toHaveValue("dessin");
  click("Enregistrer");
  expect(await screen.findByRole("button", { name: "dessin" })).toHaveAttribute("aria-pressed", "true");
  expect(onPick).not.toHaveBeenCalled();
});
