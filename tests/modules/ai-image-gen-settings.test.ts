import { describe, expect, it, vi } from "vitest";

// Réglages enregistrés depuis la page Moteurs, tels que l'état de l'instance les garde.
vi.mock("@/lib/modules/module-state", () => ({
  savedModuleSettings: () => ({
    notes_preprompt: "House rules for every image.",
    default_negative_prompt: "glow, bloom",
  }),
}));

const { getSettings, setInjectedSettings } = await import("@/modules/ai-image-gen/lib/store");

describe("réglages du module", () => {
  it("fait passer les réglages enregistrés avant les valeurs vides de module.json", () => {
    const settings = getSettings();
    expect(settings.notes_preprompt).toBe("House rules for every image.");
    expect(settings.default_negative_prompt).toBe("glow, bloom");
  });

  it("garde les valeurs par défaut de module.json pour ce qui n'a pas été réglé", () => {
    expect(getSettings().default_model).toBe("codex/gpt-image-2");
  });

  it("préfère l'état enregistré à des réglages injectés au chargement, devenus anciens", () => {
    setInjectedSettings({ notes_preprompt: "" });
    expect(getSettings().notes_preprompt).toBe("House rules for every image.");
  });
});
