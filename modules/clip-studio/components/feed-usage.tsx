"use client";

import { FeedAmount } from "./feed-fields";
import { Progress } from "@/components/ui/progress";
import { formatCost } from "@/lib/connections/limits";
import { budgetStatus, euros, type Feed, type FeedRun, type FeedSettings } from "../lib/feed-plan";

export function BudgetFields({ settings, patch }: { settings: FeedSettings; patch: (changes: Partial<FeedSettings>) => void }) {
  return (
    <>
      {(["estimateCents", "ceilingCents"] as const).map((key) => (
        <FeedAmount
          key={key}
          label={key === "estimateCents" ? "Estimation par tentative" : "Plafond mensuel estimé"}
          min={1}
          max={100000000}
          money
          unit="€"
          optional
          value={settings[key]}
          onChange={(amount) => patch({ [key]: amount })}
        />
      ))}
      <p className="text-muted-foreground sm:col-span-2">
        Indiquez le coût estimé de la recherche et de la production. Le fil réserve ce montant avant chaque tentative, même en cas d’échec.
        La facture réelle peut varier. Les frais de publication suivent les budgets des services.
      </p>
    </>
  );
}

export function UsageSummary({ feed }: { feed: Feed }) {
  const { usage, reserved, unknown, blocked } = budgetStatus(feed, Date.now());
  const { monthlyBudget, estimateCents, ceilingCents } = feed.settings;
  return (
    <div className="grid min-w-0 gap-2 text-sm">
      <strong>Consommation du mois</strong>
      <p>
        Tentatives : {usage}
        {monthlyBudget ? " / " + monthlyBudget : ""}
      </p>
      {estimateCents || reserved > 0 ? (
        <>
          <p>
            Montant réservé : {euros(reserved)}
            {ceilingCents ? " / " + euros(ceilingCents) : ""}
          </p>
          {ceilingCents && <Progress aria-label="Budget mensuel estimé" value={Math.min(100, (reserved / ceilingCents) * 100)} />}
          {estimateCents && <p>Prochaine tentative : {euros(estimateCents)}</p>}
          {unknown > 0 && (
            <p className="text-muted-foreground">
              {estimateCents
                ? "Les tentatives sans tarif reprennent l’estimation actuelle."
                : "Des tentatives sans tarif restent hors du montant réservé."}
            </p>
          )}
          {blocked && (
            <p role="status">Le budget restant ne couvre pas la prochaine tentative. Modifiez le plafond pour poursuivre ce mois-ci.</p>
          )}
        </>
      ) : (
        <p className="text-muted-foreground">Coût de création inconnu.</p>
      )}
    </div>
  );
}

export function RunUsage({ run }: { run: FeedRun }) {
  const charged = run.output?.accounts?.filter((a) => a.cost && a.state === "done") ?? [];
  if (!run.startedAt && !charged.length) return null;
  return (
    <div className="grid min-w-0 gap-1 text-xs text-muted-foreground">
      {run.startedAt && <span>{run.estimateCents ? "Création estimée à " + euros(run.estimateCents) : "Coût de création inconnu"}</span>}
      {charged.map((a) => (
        <span key={a.id}>
          {a.name} · Publication estimée à {formatCost(a.cost!.amount, a.cost!.currency)}
        </span>
      ))}
    </div>
  );
}
