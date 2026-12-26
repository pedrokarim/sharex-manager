"use client";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AccountAvatar, AccountStatus, ServiceLogo } from "@/components/connections/shared";
import type { AccountSummary, ConnectorInfo } from "@/lib/connections/types";
import { cn } from "@/lib/utils";
import type { PublishTargets } from "./publish-shared";

export type QuotaInfo = { label: string; used: number; limit: number } | null;

export function AccountsColumn({
  targets,
  checked,
  onToggle,
  quotas = {},
  onConnect,
}: {
  targets: PublishTargets;
  checked: Set<string>;
  onToggle: (account: AccountSummary, on: boolean) => void;
  quotas?: Record<string, QuotaInfo>;
  onConnect?: () => void;
}) {
  const { accounts, connectors } = targets;
  const usableCount = accounts.filter((a) => a.status === "connected").length;
  const map = new Map<string, { connector: ConnectorInfo | null; label: string; logo: string; accounts: AccountSummary[] }>();
  for (const account of accounts) {
    const connector = connectors.find((item) => item.id === account.connector) ?? null;
    const group = map.get(account.connector) ?? {
      connector,
      label: connector?.label ?? account.connectorLabel,
      logo: connector?.logo ?? account.logo,
      accounts: [],
    };
    group.accounts.push(account);
    map.set(account.connector, group);
  }

  const groups = [...map.values()];
  return (
    <section className="grid min-w-0 gap-4" aria-labelledby="publish-accounts">
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <h2 id="publish-accounts" className="text-sm font-semibold">
          Comptes
        </h2>
        <span className="text-xs text-muted-foreground tabular-nums">
          {checked.size}/{usableCount}
        </span>
      </div>
      {groups.map((group) => (
        <div key={group.accounts[0].connector} className="grid min-w-0 gap-1.5">
          <p className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ServiceLogo logo={group.logo} className="size-3.5" />
            <span className="min-w-0 truncate" title={group.label}>
              {group.label}
            </span>
          </p>
          <ul className="grid min-w-0 gap-1">
            {group.accounts.map((account) => {
              const disabled = account.status !== "connected";
              const isChecked = checked.has(account.id);
              const quota = quotas[account.id];
              return (
                <li key={account.id} className="min-w-0">
                  <label
                    className={cn(
                      "flex min-w-0 cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50",
                      disabled && "cursor-not-allowed hover:bg-transparent",
                      isChecked && "bg-muted/60",
                    )}
                  >
                    <Checkbox checked={isChecked} disabled={disabled} onCheckedChange={(value) => onToggle(account, value === true)} />
                    <AccountAvatar account={account} className={cn("size-8", disabled && "opacity-60")} />
                    <span className="grid min-w-0 flex-1">
                      <span className={cn("truncate text-sm font-medium", disabled && "text-muted-foreground")} title={account.displayName}>
                        {account.displayName}
                      </span>
                      <span className="flex min-w-0 items-center gap-2">
                        <AccountStatus account={account} className="min-w-0 text-muted-foreground" />
                        {quota ? (
                          <span
                            className="min-w-0 truncate text-xs text-muted-foreground tabular-nums"
                            title={`${quota.label} : ${quota.used.toLocaleString("fr-FR")} sur ${quota.limit.toLocaleString("fr-FR")}`}
                          >
                            · {Math.max(0, quota.limit - quota.used).toLocaleString("fr-FR")} restants
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {onConnect && (
        <Button variant="ghost" size="sm" className="justify-start gap-2 text-muted-foreground" onClick={onConnect}>
          <Plus className="size-4" />
          Connecter un autre compte
        </Button>
      )}
    </section>
  );
}
