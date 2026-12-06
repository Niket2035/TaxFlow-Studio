import { loadClients, runDownloads, OUTPUT_DIR } from '@suite/automation';

export async function POST(req: Request) {
  const { clientIds, assessmentYear, headless } = await req.json();
  if (!Array.isArray(clientIds) || !assessmentYear)
    return Response.json({ error: 'Bad request' }, { status: 400 });

  const clients = (await loadClients()).filter((c) => clientIds.includes(c.id)).slice(0, 20);
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => {
        try { controller.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch {}
      };
      try {
        await runDownloads({
          clients, assessmentYear, outputDir: OUTPUT_DIR, headless: !!headless,
          signal: req.signal,
          onLog: (log) => send({ type: 'log', log }),
          onStatus: (id, status) => send({ type: 'status', id, status }),
        });
      } catch {
        send({
          type: 'log',
          log: {
            time: '[00:00:00]',
            level: 'error',
            message: '[26AS] Automation could not start. Please restart the dashboard and try again.',
          },
        });
      } finally {
        try { controller.close(); } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' },
  });
}
