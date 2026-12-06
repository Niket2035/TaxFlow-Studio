import { loadClients, saveClients } from "@suite/automation";


export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await saveClients((await loadClients()).filter((c) => c.id !== id));
  return Response.json({ ok: true });
}
