import path from "node:path";
import { promises as fs } from "node:fs";
import type { BrowserContext, Locator, Page } from "playwright";
import { pdfPassword, unlockPdf } from "./pdf";
import type { Client } from "./types";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const safe = (s: string) => s.replace(/[<>:"/\\|?*]+/g, "_").trim();
const bare = (url: string) => url.replace(/\?[^#]*/, "");
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** Assessment year "2026-27" maps to portal financial year "2025-26". */
export function fyFromAy(ay: string): string {
  const year = Number.parseInt(ay.slice(0, 4), 10) - 1;
  return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
}

async function step<T>(
  name: string,
  log: (message: string) => void,
  fn: () => Promise<T>,
): Promise<T> {
  log(`Step: ${name}`);
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AisNoDetailsError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`[${name}] ${message.replace(/\s+/g, " ").slice(0, 700)}`);
  }
}

type Hit = { el: Locator; x: number; y: number; w: number; h: number };

export class AisNoDetailsError extends Error {
  readonly kind: string;

  constructor(kind: string) {
    super(
      `The AIS portal reports that there are no ${kind} details to download.`,
    );
    this.name = "AisNoDetailsError";
    this.kind = kind;
  }
}

async function visibleHits(locator: Locator): Promise<Hit[]> {
  const hits: Hit[] = [];
  for (const el of await locator.all()) {
    if (!(await el.isVisible().catch(() => false))) continue;
    const box = await el.boundingBox().catch(() => null);
    if (box && box.width > 0 && box.height > 0)
      hits.push({ el, x: box.x, y: box.y, w: box.width, h: box.height });
  }
  return hits;
}

async function waitForHits(
  locator: Locator,
  what: string,
  timeout = 20_000,
): Promise<Hit[]> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const hits = await visibleHits(locator);
    if (hits.length) return hits;
    await sleep(400);
  }
  throw new Error(`"${what}" not visible`);
}

async function clickAt(page: Page, x: number, y: number) {
  await page.mouse.move(x - 30, y - 10, { steps: 5 });
  await page.mouse.move(x, y, { steps: 5 });
  await sleep(120);
  await page.mouse.down();
  await sleep(90);
  await page.mouse.up();
}

async function openAisPortal(
  ctx: BrowserContext,
  page: Page,
  log: (message: string) => void,
): Promise<Page> {
  await page.bringToFront();
  const menu = page
    .locator("a#AIS")
    .or(page.getByRole("link", { name: /^\s*AIS\s*$/ }))
    .or(page.getByText(/^\s*AIS\s*$/));
  const hits = await waitForHits(menu, "AIS item in the top menu", 30_000);
  const top = [...hits].sort((a, b) => a.y - b.y)[0];
  const popup = ctx.waitForEvent("page", { timeout: 30_000 }).catch(() => null);
  log("Clicking AIS in the top menu");
  await clickAt(page, top.x + top.w / 2, top.y + top.h / 2);
  const yes = page.getByRole("button", { name: /^\s*yes\s*$/i }).first();
  if (
    await yes
      .waitFor({ state: "visible", timeout: 1500 })
      .then(() => true)
      .catch(() => false)
  ) {
    log("Confirming the redirect to the AIS portal");
    await yes.click().catch(() => {});
  }
  const sameTab = page
    .waitForURL(/ais\.insight\.gov\.in/i, { timeout: 30_000 })
    .then(() => page)
    .catch(() => null);
  const tab =
    (await Promise.race([popup, sameTab])) ??
    ctx.pages().find((p) => /ais\.insight\.gov\.in/i.test(p.url()));
  if (!tab) throw new Error("The AIS portal did not open");
  await tab.bringToFront();
  await tab.waitForURL(/ais\.insight\.gov\.in/i, { timeout: 60_000 });
  await tab.waitForLoadState("domcontentloaded");
  log(`AIS portal at ${bare(tab.url())}`);
  return tab;
}

const fySelect = (tab: Page) =>
  tab
    .locator("mat-select, .mat-mdc-select")
    .filter({ hasText: /F\.Y\./ })
    .or(tab.getByText(/^\s*F\.Y\.\s*\d{4}-\d{2}\s*$/))
    .first();

async function goToAisTab(tab: Page, log: (message: string) => void) {
  await waitForHits(
    tab.getByText(/AIS Instructions|Download AIS\/TIS/i).or(fySelect(tab)),
    "AIS portal content",
    60_000,
  );
  if ((await visibleHits(fySelect(tab))).length) return;
  log("Opening the AIS tab");
  let target = (
    await visibleHits(tab.getByRole("tab", { name: /^\s*AIS\s*$/ }))
  )[0];
  if (!target)
    target = (await visibleHits(tab.getByText(/^\s*AIS\s*$/)))
      .filter((hit) => hit.y < 600)
      .sort((a, b) => b.y - a.y)[0];
  if (!target)
    throw new Error('The "AIS" tab was not found on the AIS portal page');
  await clickAt(tab, target.x + target.w / 2, target.y + target.h / 2);
  await waitForHits(fySelect(tab), "F.Y. dropdown on the AIS tab", 30_000);
}

async function selectFinancialYear(
  tab: Page,
  fy: string,
  log: (message: string) => void,
) {
  const wanted = `F.Y. ${fy}`;
  const box = (await waitForHits(fySelect(tab), "F.Y. dropdown"))[0];
  if (norm(await box.el.innerText().catch(() => "")).includes(wanted)) {
    log(`${wanted} is already selected`);
    return;
  }
  await clickAt(tab, box.x + box.w / 2, box.y + box.h / 2);
  const yearText = /^\s*F\.Y\.\s*\d{4}-\d{2}\s*$/;
  const optionHits = await waitForHits(
    tab.getByText(yearText),
    "F.Y. options below the dropdown",
    10_000,
  );
  const labelled = await Promise.all(
    optionHits.map(async (option) => ({
      option,
      text: norm(await option.el.innerText().catch(() => "")),
    })),
  );
  // The selected year is also shown in the dropdown button. Restrict candidates
  // to year labels below that button, where the opened menu is rendered.
  const menuOptions = labelled.filter(
    ({ option, text }) => text === wanted && option.y >= box.y + box.h,
  );
  const match = menuOptions.sort((a, b) => a.option.y - b.option.y)[0];
  if (!match) {
    await tab.keyboard.press("Escape").catch(() => {});
    const available = labelled
      .filter(({ option }) => option.y >= box.y + box.h)
      .map(({ text }) => text);
    throw new Error(
      `${wanted} is not available on the AIS portal. Available: ${available.join(", ") || "none visible below the dropdown"}`,
    );
  }
  await clickAt(
    tab,
    match.option.x + match.option.w / 2,
    match.option.y + match.option.h / 2,
  );
  for (let i = 0; i < 20; i++) {
    if (norm(await box.el.innerText().catch(() => "")).includes(wanted)) break;
    await sleep(250);
  }
  await sleep(1200);
  log(`Selected ${wanted}`);
}

async function clickTileDownload(
  tab: Page,
  titleRe: RegExp,
  kind: string,
  log: (message: string) => void,
) {
  const titles = (
    await waitForHits(tab.getByText(titleRe), `${kind} tile`, 20_000)
  ).sort((a, b) => b.y - a.y);
  const icons = await visibleHits(
    tab.locator('button, [role="button"], a, mat-icon, img, svg, i'),
  );
  for (const title of titles) {
    const cx = title.x + title.w / 2;
    const near = icons.filter(
      (icon) =>
        icon.w <= 80 &&
        icon.h <= 80 &&
        icon.y > title.y + title.h &&
        icon.y < title.y + 280 &&
        Math.abs(icon.x + icon.w / 2 - cx) < 330,
    );
    if (!near.length) continue;
    const target = near.sort((a, b) => b.x + b.w - (a.x + a.w))[0];
    log(`Clicking the ${kind} download icon`);
    await clickAt(tab, target.x + target.w / 2, target.y + target.h / 2);
    return;
  }
  throw new Error(
    `No download icon found under the ${kind} tile (${titles.length} title match(es), ${icons.length} icon-sized elements)`,
  );
}

async function downloadFromDialog(
  tab: Page,
  kind: string,
  rowRe: RegExp,
  dest: string,
  log: (message: string) => void,
) {
  const row = (
    await waitForHits(
      tab.getByText(rowRe),
      "PDF row in the Download dialog",
      20_000,
    )
  )[0];
  await sleep(500);
  const dialog = tab
    .locator('mat-dialog-container, .mat-mdc-dialog-container, [role="dialog"]')
    .filter({ hasText: rowRe });
  const scope = (await dialog.count()) ? dialog.last() : tab.locator("body");
  const dialogText = await scope.innerText();
  if (/You don't have any (?:TIS|AIS) details to download\.?/i.test(dialogText))
    throw new AisNoDetailsError(kind);
  const buttons = await visibleHits(
    scope.getByRole("button", { name: /download/i }),
  );
  const rowY = row.y + row.h / 2;
  const pick = buttons
    .map((button) => ({ button, d: Math.abs(button.y + button.h / 2 - rowY) }))
    .filter((item) => item.d < 45)
    .sort((a, b) => a.d - b.d)[0]?.button;
  if (!pick)
    throw new Error(
      `Download button on the PDF row not found (${buttons.length} Download button(s) visible)`,
    );
  log("Clicking Download in the dialog");
  const started = tab.waitForEvent("download", { timeout: 90_000 });
  started.catch(() => {});
  await clickAt(tab, pick.x + pick.w / 2, pick.y + pick.h / 2);
  const ok = tab.getByRole("button", { name: /^\s*ok\s*$/i }).first();
  if (
    await ok
      .waitFor({ state: "visible", timeout: 1500 })
      .then(() => true)
      .catch(() => false)
  )
    await ok.click().catch(() => {});
  await (await started).saveAs(dest);
  log(`Saved ${path.basename(dest)}`);
}

async function closeDialog(tab: Page, rowRe: RegExp) {
  for (let i = 0; i < 2; i++) {
    await tab.keyboard.press("Escape").catch(() => {});
    await sleep(700);
    if (!(await visibleHits(tab.getByText(rowRe))).length) return;
    const box = await tab
      .locator(
        'mat-dialog-container, .mat-mdc-dialog-container, [role="dialog"]',
      )
      .first()
      .boundingBox()
      .catch(() => null);
    if (box) await clickAt(tab, box.x + box.width - 28, box.y + 30);
  }
}

async function finalizePdf(
  file: string,
  client: Client,
  unlock: boolean,
  log: (message: string) => void,
) {
  if (!unlock) {
    log(
      "PDF left password-protected (setting). Password: lower-case PAN + date of birth as ddmmyyyy",
    );
    return;
  }
  if (!client.dob) {
    log(
      "No date of birth stored for this client, so the PDF is still password-protected (password: lower-case PAN + ddmmyyyy)",
    );
    return;
  }
  const result = await unlockPdf(file, pdfPassword(client.pan, client.dob));
  log(
    result.ok
      ? "Removed the PDF password"
      : `Could not remove the PDF password (${result.reason}); the file is still protected`,
  );
}

export async function downloadAisTis(
  ctx: BrowserContext,
  page: Page,
  client: Client,
  ay: string,
  outputDir: string,
  log: (message: string) => void,
  opts: { unlock?: boolean } = {},
): Promise<string[]> {
  const unlock = opts.unlock ?? true;
  const fy = fyFromAy(ay);
  const dir = path.join(outputDir, "AIS_TIS", safe(client.name), `FY ${fy}`);
  await fs.mkdir(dir, { recursive: true });
  log(`AIS/TIS for financial year ${fy} (assessment year ${ay})`);
  const tab = await step("Open AIS portal", log, () =>
    openAisPortal(ctx, page, log),
  );
  await step("AIS tab", log, () => goToAisTab(tab, log));
  await step(`Select F.Y. ${fy}`, log, () => selectFinancialYear(tab, fy, log));
  const items = [
    {
      kind: "TIS",
      title: /Taxpayer Information Summary/i,
      row: /Taxpayer Information Summary \(TIS\)\s*-\s*PDF/i,
    },
    {
      kind: "AIS",
      title: /Annual Information Statement/i,
      row: /Annual Information Statement \(AIS\)\s*-\s*PDF/i,
    },
  ];
  const saved: string[] = [];
  const failed: string[] = [];
  for (const item of items) {
    const dest = path.join(
      dir,
      `${safe(client.name)}_${client.pan}_${item.kind}_${fy}.pdf`,
    );
    try {
      await step(`${item.kind} download`, log, async () => {
        await clickTileDownload(tab, item.title, item.kind, log);
        await downloadFromDialog(tab, item.kind, item.row, dest, log);
        await closeDialog(tab, item.row);
      });
      await finalizePdf(dest, client, unlock, log);
      saved.push(dest);
    } catch (error) {
      failed.push(item.kind);
      log(
        `${item.kind} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      await closeDialog(tab, item.row).catch(() => {});
      if (error instanceof AisNoDetailsError) throw error;
    }
  }
  if (failed.length)
    throw new Error(
      saved.length
        ? `${failed.join(" and ")} failed; ${saved.map((file) => path.basename(file)).join(", ")} was saved`
        : `${failed.join(" and ")} failed`,
    );
  return saved;
}
