import { randomUUID } from "node:crypto";
import { loadClients, saveClients } from "@suite/automation";
import { getSessionUser } from "../../lib/auth";

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return Response.json({ error: "Please sign in first to access clients." }, { status: 401 });
  const clients = await loadClients(user.id);
  return Response.json(
    clients.map(({ id, name, pan, dob, email, mobile }) => ({
      id,
      name,
      pan,
      dob: dob ?? "",
      email: email ?? "",
      mobile: mobile ?? "",
    })),
  );
}

export async function POST(req: Request) {
  const user = await getSessionUser(req);
  if (!user) return Response.json({ error: "Please sign in first to add clients." }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const PAN = typeof body.pan === "string" ? body.pan.toUpperCase().trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!name) return Response.json({ error: "Name is required" }, { status: 400 });
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(PAN))
    return Response.json({ error: "Invalid PAN format" }, { status: 400 });
  if (!password) return Response.json({ error: "Password is required" }, { status: 400 });

  const clients = await loadClients(user.id);
  if (clients.some((client) => client.pan === PAN))
    return Response.json({ error: "PAN already added" }, { status: 409 });
  clients.push({
    id: randomUUID(),
    name,
    pan: PAN,
    password,
    dob: typeof body.dob === "string" ? body.dob : "",
    email: typeof body.email === "string" ? body.email.trim() : "",
    mobile: typeof body.mobile === "string" ? body.mobile.trim() : "",
  });
  await saveClients(user.id, clients);
  return Response.json({ ok: true });
}
