import { loadClients, runDownloads, OUTPUT_DIR } from "@suite/automation";
import { registerRun, unregisterRun } from "../run-registry";
import { getSessionUser } from "../../../lib/auth";

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return Response.json({ error: "Please sign in before running automation." }, { status: 401 });
  const { clientIds, assessmentYear, headless, kind, unlockPdfs, runId } =
    await req.json();
  if (!Array.isArray(clientIds) || !assessmentYear || typeof runId !== "string")
    return Response.json({ error: "Bad request" }, { status: 400 });

  const clients = (await loadClients(user.id))
    .filter((c) => clientIds.includes(c.id))
    .slice(0, 20);
  const label = kind === "ais-tis" ? "AIS/TIS" : "26AS";
  const enc = new TextEncoder();
  const abortController = new AbortController();
  if (!registerRun(runId, abortController))
    return Response.json(
      { error: "A run with this ID is already active." },
      { status: 409 },
    );

  const stream = new ReadableStream({
    async start(streamController) {
      const send = (o: unknown) => {
        try {
          streamController.enqueue(
            enc.encode(`data: ${JSON.stringify(o)}\n\n`),
          );
        } catch {}
      };
      try {
        await runDownloads({
          clients,
          assessmentYear,
          outputDir: OUTPUT_DIR,
          headless: !!headless,
          kind: kind === "ais-tis" ? "ais-tis" : "26as",
          unlockPdfs: unlockPdfs !== false,
          signal: abortController.signal,
          onLog: (log) => send({ type: "log", log }),
          onStatus: (id, status) => send({ type: "status", id, status }),
        });
      } catch {
        if (abortController.signal.aborted) {
          send({
            type: "log",
            log: {
              time: "[00:00:00]",
              level: "error",
              message: `[${label}] Automation stopped by user.`,
            },
          });
        } else {
          send({
            type: "log",
            log: {
              time: "[00:00:00]",
              level: "error",
              message: `[${label}] Automation could not start. Please restart the dashboard and try again.`,
            },
          });
        }
      } finally {
        unregisterRun(runId, abortController);
        try {
          streamController.close();
        } catch {}
      }
    },
    cancel() {
      abortController.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
