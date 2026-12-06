import path from "node:path";
import { promises as fs } from "node:fs";
import { launchBrowser } from "./browser";
import { login } from "./login";
import { download26AS } from "./download26as";
import type { LogLevel, RunOptions } from "./types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function elapsedTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const hours = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  return `[${hours}:${minutes}:${remainder}]`;
}

function userFacingError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/not authenticated/i.test(message)) {
    return "The portal could not verify the login session. Please try again.";
  }
  if (/AY .*not available/i.test(message)) {
    return message.replace(/^\[[^\]]+\]\s*/, "");
  }
  if (/login timed out|password screen|secure access checkbox|login failed/i.test(message)) {
    return "Login could not be completed. Check for a verification prompt and try again.";
  }
  return "The portal could not complete the Form 26AS download. Please try again.";
}

function clientLogMessage(message: string, clientName: string) {
  if (message === "Opening e-Filing portal") {
    return { level: "info" as const, text: "Authenticating with portal..." };
  }
  if (message.startsWith("Type the password in the browser window")) {
    return {
      level: "info" as const,
      text: "Complete sign-in in the browser window to continue.",
    };
  }
  if (message.startsWith("Existing session found")) {
    return {
      level: "info" as const,
      text: "Session already active. Reconnecting...",
    };
  }
  if (message === "Logged in") {
    return {
      level: "success" as const,
      text: `Login successful! Taxpayer: ${clientName.toLocaleUpperCase()}`,
    };
  }
  if (message.startsWith("TRACES at ")) {
    return {
      level: "info" as const,
      text: "Connected to TRACES. Accessing Form 26AS services...",
    };
  }
  if (message.startsWith("Selected Assessment Year ")) {
    return {
      level: "info" as const,
      text: `Fetching Form 26AS data for AY ${message.slice("Selected Assessment Year ".length)}...`,
    };
  }
  if (message === "Waiting for the report data to load") {
    return { level: "info" as const, text: "Generating Form 26AS PDF..." };
  }
  if (message.startsWith("Saved ")) {
    return {
      level: "success" as const,
      text: `PDF successfully saved: ${message.slice("Saved ".length)}`,
    };
  }
  return null;
}

export async function runDownloads(opts: RunOptions) {
  const {
    clients,
    assessmentYear,
    outputDir,
    headless,
    signal,
    onLog,
    onStatus,
  } = opts;
  const startedAt = Date.now();
  const log = (level: LogLevel, message: string, clientId?: string) =>
    onLog({
      time: elapsedTime(Date.now() - startedAt),
      level,
      message,
      clientId,
    });

  clients.forEach((c) => onStatus(c.id, "pending"));
  log("info", `[26AS] Starting download: ${clients.length} client(s), AY ${assessmentYear}`);

  // Fake run so you can test the UI without touching the portal
  if (process.env.DRY_RUN === "1") {
    for (const c of clients) {
      if (signal?.aborted) {
        onStatus(c.id, "stopped");
        continue;
      }
      onStatus(c.id, "running");
      log("info", `[26AS] Preview mode — no portal data will be downloaded.`, c.id);
      await sleep(1200);
      log("success", `[26AS] Preview complete for ${c.name.toLocaleUpperCase()}.`, c.id);
      onStatus(c.id, "done");
    }
    log("success", "[26AS] Completed processing all clients!");
    return;
  }

  const browser = await launchBrowser(headless);
  signal?.addEventListener("abort", () => browser.close().catch(() => {}));
  let completed = 0;
  let failed = 0;

  try {
    for (const client of clients) {
      if (signal?.aborted) {
        onStatus(client.id, "stopped");
        continue;
      }
      onStatus(client.id, "running");
      const ctx = await browser.newContext({
        acceptDownloads: true,
        viewport: { width: 1366, height: 850 },
      });
      const page = await ctx.newPage();
      const clientLog = (message: string) => {
        const entry = clientLogMessage(message, client.name);
        if (entry) {
          const clientPrefix = clients.length > 1 ? `${client.name}: ` : "";
          log(entry.level, `[26AS] ${clientPrefix}${entry.text}`, client.id);
        }
      };
      try {
        await login(page, client, clientLog);
        await download26AS(
          ctx,
          page,
          client,
          assessmentYear,
          outputDir,
          clientLog,
        );
        completed++;
        onStatus(client.id, "done");
      } catch (e) {
        if (signal?.aborted) {
          onStatus(client.id, "stopped");
        } else {
          failed++;
          const clientPrefix = clients.length > 1 ? `${client.name}: ` : "";
          log("error", `[26AS] ${clientPrefix}${userFacingError(e)}`, client.id);
          const safeClientId = client.id.replace(/[<>:"/\\|?*]+/g, "_");
          for (const [i, p] of ctx.pages().entries()) {
            const shot = path.join(
              outputDir,
              "_debug",
              `${safeClientId}-${Date.now()}-tab${i}.png`,
            );
            try {
              await fs.mkdir(path.dirname(shot), { recursive: true });
              await p.screenshot({ path: shot });
            } catch {
              // Keep failure diagnostics out of the user-facing log.
            }
          }
          onStatus(client.id, "failed");
        }
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  if (signal?.aborted) {
    log("warn", "[26AS] Automation stopped.");
  } else if (failed) {
    log("warn", `[26AS] Finished with ${completed} completed and ${failed} failed.`);
  } else {
    log("success", "[26AS] Completed processing all clients!");
  }
}
