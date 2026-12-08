import path from "node:path";
import { promises as fs } from "node:fs";
import type { BrowserContext } from "playwright";
import { launchBrowser } from "./browser";
import { login } from "./login";
import { download26AS } from "./download26as";
import { AisNoDetailsError, downloadAisTis } from "./downloadAis";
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
    kind = "26as",
    unlockPdfs = true,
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
  const label = kind === "ais-tis" ? "AIS/TIS" : "26AS";
  log("info", `[${label}] Starting download: ${clients.length} client(s), AY ${assessmentYear}`);
  if (signal?.aborted) {
    clients.forEach((client) => onStatus(client.id, "stopped"));
    log("error", `[${label}] Automation stopped by user.`);
    return;
  }

  // Fake run so you can test the UI without touching the portal
  if (process.env.DRY_RUN === "1") {
    for (const c of clients) {
      if (signal?.aborted) {
        onStatus(c.id, "stopped");
        continue;
      }
      onStatus(c.id, "running");
      log("info", `[${label}] Preview mode — no portal data will be downloaded.`, c.id);
      await sleep(1200);
      if (signal?.aborted) {
        onStatus(c.id, "stopped");
        continue;
      }
      log("success", `[${label}] Preview complete for ${c.name.toLocaleUpperCase()}.`, c.id);
      onStatus(c.id, "done");
    }
    if (signal?.aborted) log("error", `[${label}] Automation stopped by user.`);
    else log("success", `[${label}] Completed processing all clients!`);
    return;
  }

  const browser = await launchBrowser(headless);
  const closeBrowser = () => browser.close().catch(() => {});
  if (signal?.aborted) void closeBrowser();
  else signal?.addEventListener("abort", closeBrowser, { once: true });
  let completed = 0;
  let failed = 0;
  let stopBatch = false;

  try {
    for (const client of clients) {
      if (stopBatch) {
        onStatus(client.id, "stopped");
        continue;
      }
      if (signal?.aborted) {
        onStatus(client.id, "stopped");
        continue;
      }
      onStatus(client.id, "running");
      let ctx: BrowserContext | undefined;
      try {
        ctx = await browser.newContext({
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
        await login(page, client, clientLog);
        if (kind === "ais-tis") {
          await downloadAisTis(ctx, page, client, assessmentYear, outputDir,
            (message) => log("info", `[AIS/TIS] ${client.name}: ${message}`, client.id),
            { unlock: unlockPdfs });
        } else {
          await download26AS(ctx, page, client, assessmentYear, outputDir, clientLog);
        }
        completed++;
        onStatus(client.id, "done");
      } catch (e) {
        if (signal?.aborted) {
          onStatus(client.id, "stopped");
        } else {
          failed++;
          const clientPrefix = clients.length > 1 ? `${client.name}: ` : "";
          if (e instanceof AisNoDetailsError) {
            stopBatch = true;
            log(
              "error",
              `[AIS/TIS] ${clientPrefix}The portal reports that there are no ${e.kind} details to download. Stopping this run; remaining clients will be skipped.`,
              client.id,
            );
          } else {
            const detail = e instanceof Error ? e.message : String(e);
            log("error", `[${label}] ${clientPrefix}${kind === "ais-tis" ? detail : userFacingError(e)}`, client.id);
          }
          const safeClientId = client.id.replace(/[<>:"/\\|?*]+/g, "_");
          for (const [i, p] of (ctx?.pages() ?? []).entries()) {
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
        await ctx?.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  if (signal?.aborted) {
    log("error", `[${label}] Automation stopped by user.`);
  } else if (stopBatch) {
    log("warn", `[AIS/TIS] Run stopped because the portal reported that there are no statement details to download.`);
  } else if (failed) {
    log("warn", `[${label}] Finished with ${completed} completed and ${failed} failed.`);
  } else {
    log("success", `[${label}] Completed processing all clients!`);
  }
}
