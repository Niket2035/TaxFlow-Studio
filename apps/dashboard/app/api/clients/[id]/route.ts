import { loadClients, saveClients } from "@suite/automation";


export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  await saveClients((await loadClients()).filter((c) => c.id !== id));
  return Response.json({ ok: true });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const clients = await loadClients();
  const client = clients.find((item) => item.id === id);
  if (!client) return Response.json({ error: "Client not found." }, { status: 404 });

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const pan = typeof body.pan === "string" ? body.pan.toUpperCase().trim() : "";
  if (!name) return Response.json({ error: "Name is required" }, { status: 400 });
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan))
    return Response.json({ error: "Invalid PAN format" }, { status: 400 });
  if (clients.some((item) => item.id !== id && item.pan === pan))
    return Response.json({ error: "PAN already added" }, { status: 409 });

  client.name = name;
  client.pan = pan;
  if (typeof body.password === "string" && body.password) client.password = body.password;
  if (typeof body.dob === "string") client.dob = body.dob;
  if (typeof body.email === "string") client.email = body.email.trim();
  if (typeof body.mobile === "string") client.mobile = body.mobile.trim();
  await saveClients(clients);
  return Response.json({ ok: true });
}
