import { randomUUID } from 'node:crypto';
import { loadClients, saveClients } from '@suite/automation';



export async function GET() {
  const clients = await loadClients();
  return Response.json(clients.map(({ id, name, pan }) => ({ id, name, pan }))); // never send passwords to the browser
}

export async function POST(req: Request) {
  const { name, pan, password } = await req.json();
  const PAN = String(pan ?? '').toUpperCase().trim();
  if (!name?.trim()) return Response.json({ error: 'Name is required' }, { status: 400 });
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(PAN)) return Response.json({ error: 'Invalid PAN format' }, { status: 400 });
  if (!password) return Response.json({ error: 'Password is required' }, { status: 400 });

  const clients = await loadClients();
  if (clients.some((c) => c.pan === PAN)) return Response.json({ error: 'PAN already added' }, { status: 409 });
  clients.push({ id: randomUUID(), name: name.trim(), pan: PAN, password });
  await saveClients(clients);
  return Response.json({ ok: true });
}