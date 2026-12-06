import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { OUTPUT_DIR } from "@suite/automation";


export async function POST() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const cmd =
    process.platform === "win32"
      ? "explorer.exe"
      : process.platform === "darwin"
        ? "open"
        : "xdg-open";
  spawn(cmd, [OUTPUT_DIR], { detached: true, stdio: "ignore" }).unref();
  return Response.json({ ok: true });
}
