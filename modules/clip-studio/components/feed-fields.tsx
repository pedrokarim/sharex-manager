"use client";

import { useId, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { fr } from "react-day-picker/locale";
import { ChevronRight, CalendarDays, Clock3, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { clockTime, minutes } from "../lib/feed-plan";

export function FeedSummary({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <summary
      className={
        "flex min-w-0 cursor-pointer list-none items-center gap-2 rounded-md font-medium focus-visible:outline-ring [&::-webkit-details-marker]:hidden [[open]>&>svg]:rotate-90 " +
        className
      }
    >
      <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform" />
      <span className="min-w-0">{children}</span>
    </summary>
  );
}
const panel = "max-h-[min(26rem,var(--radix-popover-content-available-height))] overflow-y-auto rounded-xl";
const pad = (n: number) => String(n).padStart(2, "0");

// Une date civile ne doit pas changer de jour selon le fuseau du navigateur.
export function FeedDate({
  label,
  value,
  min,
  max,
  clearable,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  clearable?: boolean;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const date = (day: string) => new Date(day + "T12:00:00");
  const selected = value ? date(value) : undefined;
  const text = selected ? format(selected, "d MMM yyyy", { locale: fr }) : "Sans date de fin";
  return (
    <div className="grid min-w-0 content-start gap-1">
      <span>{label}</span>
      <div className="flex min-w-0 items-center gap-1">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button type="button" className="min-w-0 flex-1 shrink justify-start" variant="outline" aria-label={label + " · " + text}>
              <CalendarDays className="text-muted-foreground" />
              <span className="min-w-0 truncate" title={text}>
                {text}
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" collisionPadding={16} aria-label={label} className={panel + " w-auto p-0"}>
            <Calendar
              mode="single"
              required
              autoFocus
              locale={fr}
              selected={selected}
              defaultMonth={selected ?? (min ? date(min) : undefined)}
              disabled={(day) => {
                const key = format(day, "yyyy-MM-dd");
                return !!((min && key < min) || (max && key > max));
              }}
              onSelect={(day) => {
                onChange(format(day, "yyyy-MM-dd"));
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
        {clearable && value && (
          <Button type="button" size="icon" variant="ghost" aria-label="Retirer la date de fin" onClick={() => onChange("")}>
            <X />
          </Button>
        )}
      </div>
    </div>
  );
}

export function FeedTime({
  label,
  value,
  onChange,
  min = 0,
  max = 1439,
}: {
  label: string;
  value: string;
  onChange: (time: string) => void;
  min?: number;
  max?: number;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => minutes(value));
  const hour = Math.floor(draft / 60);
  const minute = draft % 60;
  function step(next: number) {
    setDraft(Math.max(min, Math.min(max, next)));
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(minutes(value));
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          type="button"
          className="min-w-0 flex-1 shrink basis-24 bg-background tabular-nums"
          aria-label={label + " · " + value}
        >
          <Clock3 className="text-muted-foreground" />
          {value}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={label} collisionPadding={16} className={panel + " grid w-80 gap-3 p-3"}>
        <div className="flex items-center justify-between gap-2">
          <strong className="min-w-0 text-sm">{label}</strong>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="icon-sm" variant="ghost" disabled={draft <= min} aria-label="Retirer une minute" onClick={() => step(draft - 1)}>
              <Minus />
            </Button>
            <output className="text-lg font-semibold tabular-nums">{clockTime(draft)}</output>
            <Button size="icon-sm" variant="ghost" aria-label="Ajouter une minute" disabled={draft >= max} onClick={() => step(draft + 1)}>
              <Plus />
            </Button>
          </div>
        </div>
        {(["Heures", "Minutes"] as const).map((part, i) => (
          <div key={part} className="grid gap-1.5" role="group" aria-label={part}>
            <span className="text-xs font-medium text-muted-foreground">{part}</span>
            <div className="grid grid-cols-6 gap-1">
              {Array.from({ length: i ? 12 : 24 }, (_, n) => {
                const amount = i ? n * 5 : n;
                const next = i ? hour * 60 + amount : amount * 60 + minute;
                const selected = amount === (i ? minute : hour);
                return (
                  <Button
                    key={n}
                    type="button"
                    size="sm"
                    className="min-w-0 px-0 tabular-nums"
                    aria-pressed={selected}
                    aria-label={pad(amount) + (i ? " minutes" : " heures")}
                    disabled={i ? next < min || next > max : amount * 60 + 59 < min || amount * 60 > max}
                    variant={selected ? "default" : "ghost"}
                    onClick={() => step(next)}
                  >
                    {pad(amount)}
                  </Button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Annuler
          </Button>
          <Button
            size="sm"
            onClick={() => {
              onChange(clockTime(draft));
              setOpen(false);
            }}
          >
            Choisir {clockTime(draft)}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type AmountProps = { placeholder?: string; label: string; min: number; max: number; value?: number; money?: boolean; unit?: string } & (
  { optional: true; onChange: (value: number | undefined) => void } | { optional?: false; onChange: (value: number) => void }
);
export function FeedAmount(props: AmountProps) {
  const { label, value, min, max, money, optional, unit } = props;
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const show = (n?: number) => (n === undefined ? "" : money ? (n / 100).toFixed(2).replace(".", ",") : String(n));
  const invalid = value !== undefined && (value < min || value > max || !Number.isInteger(value));
  function apply(raw: string) {
    setDraft(raw);
    if (!raw && props.optional) {
      props.onChange(undefined);
      return;
    }
    const valid = (money ? /^\d+(?:[.,]\d{0,2})?$/ : /^\d+$/).test(raw);
    const parsed = valid ? Number(raw.replace(",", ".")) * (money ? 100 : 1) : -1;
    props.onChange(Math.round(parsed));
  }
  function adjust(direction: number) {
    setDraft(undefined);
    const next = value === undefined || invalid ? min : value + direction * (money ? 100 : 1);
    props.onChange(Math.max(min, Math.min(max, next)));
  }
  return (
    <div className="grid min-w-0 content-start gap-1">
      <label htmlFor={id}>{label}</label>
      <div className="flex min-w-0 items-center gap-1 rounded-lg border border-input bg-background px-1 focus-within:ring-2 focus-within:ring-ring/50">
        <Button
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={value === undefined || value <= min}
          aria-label={"Diminuer · " + label}
          onClick={() => adjust(-1)}
        >
          <Minus />
        </Button>
        <Input
          id={id}
          className="min-w-0 flex-1 border-0 bg-transparent px-1 text-center tabular-nums shadow-none focus-visible:ring-0 dark:bg-transparent"
          placeholder={props.placeholder ?? (optional ? (money ? "Facultatif" : "Sans limite") : undefined)}
          inputMode={money ? "decimal" : "numeric"}
          aria-invalid={invalid}
          value={draft ?? (value === -1 ? "" : show(value))}
          onChange={(e) => apply(e.target.value.trim())}
          onBlur={() => {
            if (!invalid) setDraft(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              adjust(e.key === "ArrowUp" ? 1 : -1);
            }
          }}
        />
        {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
        <Button
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={value !== undefined && value >= max}
          aria-label={"Augmenter · " + label}
          onClick={() => adjust(1)}
        >
          <Plus />
        </Button>
      </div>
      {invalid && (
        <p role="alert" className="text-xs text-destructive">
          Saisissez {money ? "un montant" : "un entier"} de {show(min)} à {show(max)}
          {money ? " € avec deux décimales au maximum" : ""}.
        </p>
      )}
    </div>
  );
}
