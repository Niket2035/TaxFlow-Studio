import { authenticateUser, createSession, sessionCookie } from "../../../lib/auth";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const user = await authenticateUser(email, password);
  if (!user) return Response.json({ error: "Email or password is incorrect." }, { status: 401 });
  const token = await createSession(user.id);
  return Response.json({ user }, { headers: { "Set-Cookie": sessionCookie(token) } });
}
