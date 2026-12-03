"use client";

import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  BookOpen,
  Contrast,
  GalleryVertical,
  Languages,
  Moon,
  MoveHorizontal,
  MoveVertical,
  RectangleVertical,
  Rows2,
  Rows3,
  Rows4,
  Scan,
  Shrink,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MAX_ZOOM, MIN_ZOOM, type ReaderSettings } from "../../lib/reader";
import type { ReadingFormat } from "../../lib/types";

interface Option<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
}

const LAYOUT_OPTIONS: Option<ReaderSettings["layout"]>[] = [
  { value: "single", label: "Page simple", icon: RectangleVertical },
  { value: "double", label: "Double page", icon: BookOpen },
  { value: "scroll", label: "Défilement", icon: GalleryVertical },
];
const DIRECTION_OPTIONS: Option<ReaderSettings["direction"]>[] = [
  { value: "ltr", label: "Gauche à droite", icon: ArrowRightToLine },
  { value: "rtl", label: "Droite à gauche", icon: ArrowLeftToLine },
];
const FIT_OPTIONS: Option<ReaderSettings["fit"]>[] = [
  { value: "screen", label: "Écran", icon: Shrink },
  { value: "width", label: "Largeur", icon: MoveHorizontal },
  { value: "height", label: "Hauteur", icon: MoveVertical },
  { value: "original", label: "Origine", icon: Scan },
];
const GAP_OPTIONS: Option<ReaderSettings["gap"]>[] = [
  { value: "none", label: "Collées", icon: Rows2 },
  { value: "small", label: "Petit", icon: Rows3 },
  { value: "large", label: "Grand", icon: Rows4 },
];
const BACKGROUND_OPTIONS: Option<ReaderSettings["background"]>[] = [
  { value: "dark", label: "Sombre", icon: Moon },
  { value: "black", label: "Noir", icon: Contrast },
  { value: "light", label: "Clair", icon: Sun },
];
const VERSION_OPTIONS: Option<ReaderSettings["version"]>[] = [
  { value: "translated", label: "Traduite", icon: Languages },
  { value: "original", label: "Originale", icon: Scan },
];

const FORMAT_NAMES: Record<ReadingFormat, string> = { manga: "manga", manhua: "manhua", webtoon: "webtoon" };

/** Une rangée de choix en cartes : icône au-dessus, nom dessous, le choix actif en couleur. */
function OptionCards<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Option<T>[]; onChange: (value: T) => void }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium">{label}</h3>
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={2}
        value={value}
        onValueChange={(next) => next && onChange(next as T)}
        aria-label={label}
        className="grid w-full"
        style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            className="h-auto min-w-0 flex-col gap-1.5 px-1 py-2.5 text-xs whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
          >
            <option.icon className="size-5" />
            <span className="text-center leading-tight">{option.label}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </section>
  );
}

interface ReaderSettingsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ReaderSettings;
  format: ReadingFormat;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onReset: () => void;
}

/**
 * Réglages de lecture, appliqués à mesure : la page change derrière le
 * panneau pendant qu'on choisit. Ils valent pour tous les chapitres du même
 * format.
 */
export function ReaderSettingsSheet({ open, onOpenChange, settings, format, onChange, onReset }: ReaderSettingsSheetProps) {
  const zoomPercent = Math.round(settings.zoom * 100);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-0">
        <SheetHeader className="border-b">
          <SheetTitle>Réglages de lecture</SheetTitle>
          <SheetDescription>Gardés pour tous les chapitres au format {FORMAT_NAMES[format]}.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-5 p-4">
          <OptionCards label="Mode de lecture" value={settings.layout} options={LAYOUT_OPTIONS} onChange={(layout) => onChange({ layout })} />
          {settings.layout === "double" && (
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="reader-cover-alone" className="font-normal">
                Première page seule, comme une couverture
              </Label>
              <Switch id="reader-cover-alone" checked={settings.coverAlone} onCheckedChange={(coverAlone) => onChange({ coverAlone })} />
            </div>
          )}
          <OptionCards label="Sens de lecture" value={settings.direction} options={DIRECTION_OPTIONS} onChange={(direction) => onChange({ direction })} />
          <OptionCards label="Ajustement de la page" value={settings.fit} options={FIT_OPTIONS} onChange={(fit) => onChange({ fit })} />
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium">Zoom</h3>
              <Button variant="ghost" size="sm" className="h-7 tabular-nums" onClick={() => onChange({ zoom: 1 })} disabled={zoomPercent === 100} title="Revenir à 100 %">
                {zoomPercent} %
              </Button>
            </div>
            <Slider
              min={MIN_ZOOM * 100}
              max={MAX_ZOOM * 100}
              step={5}
              value={[zoomPercent]}
              onValueChange={([value]) => onChange({ zoom: value / 100 })}
              aria-label="Zoom"
            />
          </section>
          {settings.layout === "scroll" && <OptionCards label="Espace entre les pages" value={settings.gap} options={GAP_OPTIONS} onChange={(gap) => onChange({ gap })} />}
          <OptionCards label="Fond" value={settings.background} options={BACKGROUND_OPTIONS} onChange={(background) => onChange({ background })} />
          <OptionCards label="Version affichée" value={settings.version} options={VERSION_OPTIONS} onChange={(version) => onChange({ version })} />
        </div>
        <SheetFooter className="border-t">
          <Button variant="outline" onClick={onReset}>
            Revenir aux réglages du format
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
