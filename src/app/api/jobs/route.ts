import { NextRequest, NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-guard";
import { apiModuleManager } from "@/lib/modules/module-manager.api";
import { listActivity } from "@/lib/jobs/server";

/**
 * Tâches longues de toute l'application, pour l'indicateur d'activité de
 * l'en-tête : celles du registre commun et celles que les modules exposent.
 * `?active=1` : seulement ce qui tourne.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAccess("user");
  if (!guard.ok) return guard.response;

  // Les modules déclarent leurs sources en se chargeant : sans cela, une
  // fenêtre ouverte juste après un redémarrage ne verrait rien.
  await apiModuleManager.ensureInitialized().catch(() => undefined);

  const params = request.nextUrl.searchParams;
  const jobs = await listActivity({
    active: params.get("active") === "1",
    ...(params.get("module") ? { module: params.get("module")! } : {}),
  });
  return NextResponse.json({ jobs }, { headers: { "Cache-Control": "no-store" } });
}
