import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { APP_DIR } from "./paths";
import type { Client } from "./types";

const KEY_FILE = path.join(APP_DIR, "vault.key");
const DATA_FILE = path.join(APP_DIR, "clients.enc");

async function getKey(): Promise<Buffer> {
  await fs.mkdir(APP_DIR, { recursive: true });
  try {
    return Buffer.from(await fs.readFile(KEY_FILE, "utf8"), "hex");
  } catch {
    const key = randomBytes(32);
    await fs.writeFile(KEY_FILE, key.toString("hex"), { mode: 0o600 });
    return key;
  }
}

export async function loadClients(): Promise<Client[]> {
  try {
    const raw = Buffer.from(await fs.readFile(DATA_FILE, "utf8"), "base64");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      await getKey(),
      raw.subarray(0, 12),
    );
    decipher.setAuthTag(raw.subarray(12, 28));
    const plain = Buffer.concat([
      decipher.update(raw.subarray(28)),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString("utf8"));
  } catch {
    return [];
  }
}

export async function saveClients(clients: Client[]): Promise<void> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await getKey(), iv);
  const enc = Buffer.concat([
    cipher.update(JSON.stringify(clients), "utf8"),
    cipher.final(),
  ]);
  const out = Buffer.concat([iv, cipher.getAuthTag(), enc]);
  await fs.mkdir(APP_DIR, { recursive: true });
  await fs.writeFile(DATA_FILE, out.toString("base64"));
}
