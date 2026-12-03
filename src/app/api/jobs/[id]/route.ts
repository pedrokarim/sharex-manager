import { NextRequest, NextResponse } from "next/server";
import { requireAccess } from "@/lib/api-guard";
import { dismissJob, getJob, stopJob } from "@/lib/jobs/server";

const JOB_ID = /^job-[a-z0-9]{4,20}-[a-f0-9]{10}$/;

/** Une tâche du registre commun. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAccess("user");
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const job = JOB_ID.test(id) ? getJob(id) : null;
  if (!job) return NextResponse.json({ error: "Tâche introuvable" }, { status: 404 });
  return NextResponse.json({ job }, { headers: { "Cache-Control": "no-store" } });
}

/** Demande l'arrêt d'une tâche en cours. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAccess("user");
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const job = JOB_ID.test(id) ? stopJob(id) : null;
  if (!job) return NextResponse.json({ error: "Tâche introuvable" }, { status: 404 });
  return NextResponse.json({ job });
}

/** Retire une tâche finie de la liste. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAccess("user");
  if (!guard.ok) return guard.response;
  const { id } = await params;
  if (!JOB_ID.test(id) || !dismissJob(id)) return NextResponse.json({ error: "Tâche introuvable ou en cours" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
