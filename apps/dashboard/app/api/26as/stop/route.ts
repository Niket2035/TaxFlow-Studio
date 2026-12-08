import { stopRun } from '../run-registry';

export async function POST(req: Request) {
  const { runId } = await req.json();
  if (typeof runId !== 'string')
    return Response.json({ error: 'Bad request' }, { status: 400 });
  if (!stopRun(runId))
    return Response.json({ error: 'This run is no longer active.' }, { status: 404 });
  return Response.json({ stopped: true });
}
