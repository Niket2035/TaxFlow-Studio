import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { prisma } from "@suite/automation";

const scrypt = promisify(scryptCallback);
export const SESSION_COOKIE = "taxflow_session";
const SESSION_AGE_SECONDS = 60 * 60 * 24 * 30;

export type PublicUser = { id: string; name: string; email: string };

function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function passwordDigest(password: string) {
  const salt = randomBytes(16);
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

async function passwordMatches(password: string, stored: string) {
  const [saltHex, keyHex] = stored.split(":");
  if (!saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = (await scrypt(password, Buffer.from(saltHex, "hex"), expected.length)) as Buffer;
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function publicUser(user: PublicUser): PublicUser {
  return { id: user.id, name: user.name, email: user.email };
}

export async function registerUser(name: string, email: string, password: string) {
  const id = randomUUID();
  const passwordHash = await passwordDigest(password);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: { id, name, email, passwordHash } });
    if ((await tx.user.count()) === 1) {
      await tx.client.updateMany({ where: { ownerId: null }, data: { ownerId: id } });
    }
    return created;
  });
  return publicUser(user);
}

export async function authenticateUser(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await passwordMatches(password, user.passwordHash))) return null;
  return publicUser(user);
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await prisma.session.create({
    data: {
      id: randomUUID(),
      tokenHash: tokenDigest(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_AGE_SECONDS * 1000),
    },
  });
  return token;
}

export async function getSessionUser(request: Request): Promise<PublicUser | null> {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) return null;
  const token = decodeURIComponent(cookie.slice(SESSION_COOKIE.length + 1));
  const session = await prisma.session.findUnique({
    where: { tokenHash: tokenDigest(token) },
    include: { user: true },
  });
  if (!session || session.expiresAt <= new Date()) return null;
  return publicUser(session.user);
}

export async function deleteSession(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) return;
  const token = decodeURIComponent(cookie.slice(SESSION_COOKIE.length + 1));
  await prisma.session.deleteMany({ where: { tokenHash: tokenDigest(token) } });
}

export function sessionCookie(token: string) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_AGE_SECONDS}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export { prisma };
