import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { PrismaClient } from "../node_modules/.prisma/automation-client";
import { APP_DIR } from "./paths";
import type { Client } from "./types";

const KEY_FILE = path.join(APP_DIR, "vault.key");
const DATA_FILE = path.join(APP_DIR, "clients.enc");
export const prisma = new PrismaClient();
let initialization: Promise<void> | undefined;

async function getKey(): Promise<Buffer> {
  await fs.mkdir(APP_DIR, { recursive: true });
  try {
    const key = Buffer.from(await fs.readFile(KEY_FILE, "utf8"), "hex");
    if (key.length !== 32) throw new Error("Stored client vault key is invalid.");
    return key;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const key = randomBytes(32);
    await fs.writeFile(KEY_FILE, key.toString("hex"), { mode: 0o600 });
    return key;
  }
}

function encrypt(value: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

function decrypt(value: string, key: Buffer): string {
  const encrypted = Buffer.from(value, "base64");
  if (encrypted.length < 28) throw new Error("Stored client password is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", key, encrypted.subarray(0, 12));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  return Buffer.concat([
    decipher.update(encrypted.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}

async function readLegacyClients(key: Buffer): Promise<Client[]> {
  let encoded: string;
  try {
    encoded = await fs.readFile(DATA_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const raw = Buffer.from(encoded, "base64");
  if (raw.length < 28) throw new Error("Existing client vault is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
      "utf8",
    ),
  ) as Client[];
}

async function ensureInitialized(): Promise<void> {
  if (!initialization) {
    initialization = (async () => {
      await fs.mkdir(APP_DIR, { recursive: true });
      const count = await prisma.client.count();
      if (count > 0) return;

      let legacyKey: Buffer;
      try {
        legacyKey = Buffer.from(await fs.readFile(KEY_FILE, "utf8"), "hex");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          try {
            await fs.access(DATA_FILE);
          } catch (dataError) {
            if ((dataError as NodeJS.ErrnoException).code === "ENOENT") return;
            throw dataError;
          }
          throw new Error("Existing client vault key is missing; legacy credentials were not imported.");
        }
        throw error;
      }
      if (legacyKey.length !== 32) throw new Error("Stored client vault key is invalid.");

      const clients = await readLegacyClients(legacyKey);
      if (clients.length > 0) await saveClientsToDatabase(null, clients);
    })().catch((error) => {
      initialization = undefined;
      throw error;
    });
  }
  await initialization;
}

async function saveClientsToDatabase(ownerId: string | null, clients: Client[]): Promise<void> {
  const key = await getKey();
  await prisma.$transaction(async (tx) => {
    const ids = clients.map(({ id }) => id);
    await tx.client.deleteMany({ where: { ownerId, id: { notIn: ids } } });
    for (const [sortOrder, client] of clients.entries()) {
      await tx.client.upsert({
        where: { id: client.id },
        create: {
          id: client.id,
          ownerId,
          name: client.name,
          pan: client.pan,
          passwordEncrypted: encrypt(client.password, key),
          dob: client.dob ?? "",
          email: client.email ?? "",
          mobile: client.mobile ?? "",
          sortOrder,
        },
        update: {
          name: client.name,
          ownerId,
          pan: client.pan,
          passwordEncrypted: encrypt(client.password, key),
          dob: client.dob ?? "",
          email: client.email ?? "",
          mobile: client.mobile ?? "",
          sortOrder,
        },
      });
    }
  });
}

export async function loadClients(ownerId: string): Promise<Client[]> {
  await ensureInitialized();
  const key = await getKey();
  const clients = await prisma.client.findMany({ where: { ownerId }, orderBy: { sortOrder: "asc" } });
  return clients.map((client) => ({
    id: client.id,
    name: client.name,
    pan: client.pan,
    password: decrypt(client.passwordEncrypted, key),
    dob: client.dob,
    email: client.email,
    mobile: client.mobile,
  }));
}

export async function saveClients(ownerId: string, clients: Client[]): Promise<void> {
  await ensureInitialized();
  await saveClientsToDatabase(ownerId, clients);
}
