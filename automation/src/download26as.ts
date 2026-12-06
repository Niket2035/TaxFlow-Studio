import path from "node:path";
import { promises as fs } from "node:fs";
import type { BrowserContext, Frame, Locator, Page } from "playwright";
import { dismissLogoutPrompt } from "./login";
import type { Client } from "./types";

const safe = (s: string) => s.replace(/[<>:"/\\|?*]+/g, "_").trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bare = (u: string) => u.split(/[?#]/)[0];

type DomNode = {
  backendNodeId: number;
  nodeType: number;
  nodeName?: string;
  nodeValue?: string;
  attributes?: string[];
  children?: DomNode[];
  shadowRoots?: DomNode[];
  contentDocument?: DomNode;
};
type TextHit = { x: number; y: number; w: number; h: number; text: string };

async function step<T>(
  name: string,
  log: (m: string) => void,
  fn: () => Promise<T>,
): Promise<T> {
  log(`Step: ${name}`);
  try {
    return await fn();
  } catch (e) {
    const detail = (e as Error).message;
    throw new Error(`[${name}] ${detail.slice(0, 900)}`);
  }
}

async function waitForPage(
  ctx: BrowserContext,
  re: RegExp,
  timeout = 45_000,
): Promise<Page> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const p = ctx.pages().find((pg) => re.test(pg.url()));
    if (p) return p;
    await sleep(500);
  }
  const open = ctx
    .pages()
    .map((p) => bare(p.url()))
    .join(" | ");
  throw new Error(`No tab matching ${re}. Open tabs: ${open}`);
}

async function dismissPopups(page: Page, log: (m: string) => void) {
  const dialog = page.locator('mat-dialog-container, [role="dialog"]').first();
  if (!(await dialog.isVisible().catch(() => false))) return;
  const btn = dialog
    .getByRole("button", {
      name: /^(close|skip|remind me later|maybe later|got it|ok)$/i,
    })
    .first();
  if (await btn.isVisible().catch(() => false)) {
    log("Closing a pop-up");
    await btn.click().catch(() => {});
  }
}

async function findVisible(
  page: Page,
  re: RegExp,
  label: string,
  timeout = 8_000,
): Promise<Locator> {
  const matches = page.getByText(re);
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const count = await matches.count();
    for (let i = 0; i < count; i++) {
      const match = matches.nth(i);
      if (await match.isVisible().catch(() => false)) return match;
    }
    await sleep(200);
  }
  throw new Error(`${label} was not visible`);
}

async function clickVisibleText(page: Page, re: RegExp, label: string) {
  await (await findVisible(page, re, label)).click();
}

const optionTexts = async (select: Locator) =>
  (await select.locator("option").allTextContents())
    .map((text) => text.replace(/\s+/g, " ").trim())
    .filter(Boolean);

/** Lists each select and a few options for actionable dropdown errors. */
async function describeSelects(form: Page): Promise<string> {
  const out: string[] = [];
  for (const [i, select] of (await form.locator("select").all()).entries()) {
    const options = await optionTexts(select).catch(() => [] as string[]);
    out.push(
      `#${i}: ${options.slice(0, 5).join(" / ")}${options.length > 5 ? " ..." : ""} (${options.length} options)`,
    );
  }
  return out.join(" || ") || "no <select> elements";
}

/** Selects a matching option by its value when available, otherwise by label. */
async function chooseOption(select: Locator, text: RegExp) {
  const option = select.locator("option", { hasText: text }).first();
  const value = await option.getAttribute("value");
  if (value !== null && value !== "") await select.selectOption(value);
  else await select.selectOption({ label: (await option.innerText()).trim() });
}

/** Reads Chrome's DOM (including exposed shadow roots and frame documents) and returns on-screen text boxes. */
async function cdpTexts(page: Page, re: RegExp) {
  const cdp = await page.context().newCDPSession(page);
  const stats = { nodes: 0, shadow: 0, frames: 0, sample: [] as string[] };
  try {
    const { root } = (await cdp.send("DOM.getDocument", {
      depth: -1,
      pierce: true,
    })) as unknown as { root: DomNode };
    const ids: { id: number; text: string }[] = [];
    const walk = (n: DomNode, parent?: DomNode) => {
      stats.nodes++;
      if (n.nodeType === 3) {
        const t = (n.nodeValue ?? "").replace(/\s+/g, " ").trim();
        if (
          t &&
          parent &&
          !/^(SCRIPT|STYLE)$/i.test(parent.nodeName ?? "") &&
          stats.sample.length < 12
        ) {
          const sanitized = t
            .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, "<PAN>")
            .replace(/[\w.+-]+@[\w.-]+\.[A-Z]{2,}/gi, "<EMAIL>")
            .replace(/\b\d{10}\b/g, "<PHONE>");
          stats.sample.push(sanitized.slice(0, 40));
        }
        re.lastIndex = 0;
        if (t && parent && re.test(t)) {
          ids.push({ id: parent.backendNodeId, text: t });
        }
      }
      for (let i = 0; i < (n.attributes?.length ?? 0); i += 2) {
        const name = n.attributes?.[i];
        const value = n.attributes?.[i + 1]?.replace(/\s+/g, " ").trim();
        if (/^(aria-label|title|alt)$/i.test(name ?? "") && value) {
          re.lastIndex = 0;
          if (re.test(value)) ids.push({ id: n.backendNodeId, text: value });
        }
      }
      if (n.shadowRoots?.length) stats.shadow += n.shadowRoots.length;
      if (n.contentDocument) stats.frames++;
      for (const child of n.children ?? []) walk(child, n);
      for (const shadow of n.shadowRoots ?? []) walk(shadow, n);
      if (n.contentDocument) walk(n.contentDocument, n);
    };
    walk(root);

    const [vw, vh] = await page.evaluate(() => [innerWidth, innerHeight]);
    const hits: TextHit[] = [];
    for (const hit of ids) {
      try {
        const { model } = (await cdp.send("DOM.getBoxModel", {
          backendNodeId: hit.id,
        })) as unknown as {
          model: { content: number[]; width: number; height: number };
        };
        const quad = model.content;
        const x = (quad[0] + quad[4]) / 2;
        const y = (quad[1] + quad[5]) / 2;
        if (
          model.width > 0 &&
          model.height > 0 &&
          x >= 0 &&
          y >= 0 &&
          x <= vw &&
          y <= vh
        ) {
          hits.push({ x, y, w: model.width, h: model.height, text: hit.text });
        }
      } catch {
        // Hidden or detached node.
      }
    }
    return { hits, stats };
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/** Finds matching text through Chrome's DOM protocol, then clicks it with the mouse. */
async function clickTextCdp(
  ctx: BrowserContext,
  re: RegExp,
  what: string,
  opts: { timeout?: number; pick?: "top" | "first" } = {},
): Promise<Page> {
  const end = Date.now() + (opts.timeout ?? 30_000);
  let last = "no TRACES tab";
  while (Date.now() < end) {
    for (const page of [...ctx.pages()].reverse()) {
      if (!/tdscpc\.gov\.in/.test(page.url())) continue;
      const result = await cdpTexts(page, re).catch(() => null);
      if (!result) continue;
      last = `nodes=${result.stats.nodes} shadowRoots=${result.stats.shadow} iframes=${result.stats.frames} text: ${result.stats.sample.join(" / ")}`;
      if (result.hits.length) {
        const hit =
          opts.pick === "first"
            ? result.hits[0]
            : [...result.hits].sort((a, b) => a.y - b.y)[0];
        await page.bringToFront();
        await page.mouse.move(hit.x, hit.y, { steps: 6 });
        await page.mouse.click(hit.x, hit.y);
        return page;
      }
    }
    await sleep(700);
  }
  throw new Error(`"${what}" not found. ${last}`);
}

async function saveDebugScreenshot(
  ctx: BrowserContext,
  log: (m: string) => void,
  fileName: string,
) {
  const page = [...ctx.pages()]
    .reverse()
    .find((p) => /tdscpc\.gov\.in/.test(p.url()));
  if (!page) return;
  try {
    await page.screenshot({ path: fileName, fullPage: false });
    log(`Saved debug screenshot: ${fileName}`);
  } catch {
    // Ignore screenshot errors if the page/context is closing.
  }
}

// Reference layout measured from the automation's 1366x850 TRACES dashboard screenshot.
const REF = { w: 1366, h: 850, navX: 253, navY: 89 };

/** Makes the page lay out like the reference screenshot at the current device pixel ratio. */
async function pinLayout(page: Page): Promise<number> {
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  await page.setViewportSize({
    width: Math.round(REF.w / dpr),
    height: Math.round(REF.h / dpr),
  });
  await sleep(600);
  return dpr;
}

/** Mouse press with a short hold, which Flutter handles more reliably than an instant click. */
async function pressAt(page: Page, x: number, y: number) {
  await page.mouse.move(x - 25, y - 5, { steps: 4 });
  await page.mouse.move(x, y, { steps: 6 });
  await sleep(150);
  await page.mouse.down();
  await sleep(120);
  await page.mouse.up();
}

type Box = { x: number; y: number; w: number; h: number };

/** Scans a viewport screenshot for the navy navbar and, optionally, a dialog button. */
async function scanScreen(page: Page, wantButton = false) {
  const png = await page.screenshot({ scale: "css" });
  return page.evaluate(
    async ({ b64, wantButton }) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = document.createElement("canvas");
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      const g = canvas.getContext("2d")!;
      g.drawImage(bmp, 0, 0);
      const { data, width, height } = g.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      );

      let hit = 0;
      let total = 0;
      for (let y = 76; y < 100 && y < height; y += 2) {
        for (let x = 600; x < 1100 && x < width; x += 4) {
          const i = (y * width + x) * 4;
          total++;
          if (
            data[i] < 70 &&
            data[i + 1] < 80 &&
            data[i + 2] > 80 &&
            data[i + 2] < 150
          ) {
            hit++;
          }
        }
      }
      const nav = total ? hit / total : 0;
      if (!wantButton) return { nav, button: null as Box | null };

      const mask = new Uint8Array(width * height);
      for (let p = 0; p < mask.length; p++) {
        const red = data[p * 4];
        const green = data[p * 4 + 1];
        const blue = data[p * 4 + 2];
        mask[p] =
          red < 80 && green < 100 && blue > 110 && blue < 190 && blue - red > 60
            ? 1
            : 0;
      }
      const seen = new Uint8Array(mask.length);
      let best: Box | null = null;
      for (let start = 0; start < mask.length; start++) {
        if (!mask[start] || seen[start]) continue;
        let minX = 1e9;
        let minY = 1e9;
        let maxX = -1;
        let maxY = -1;
        let count = 0;
        const stack = [start];
        seen[start] = 1;
        while (stack.length) {
          const pixel = stack.pop()!;
          const x = pixel % width;
          const y = (pixel - x) / width;
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          const neighbors = [
            x > 0 ? pixel - 1 : -1,
            x < width - 1 ? pixel + 1 : -1,
            y > 0 ? pixel - width : -1,
            y < height - 1 ? pixel + width : -1,
          ];
          for (const neighbor of neighbors) {
            if (neighbor >= 0 && mask[neighbor] && !seen[neighbor]) {
              seen[neighbor] = 1;
              stack.push(neighbor);
            }
          }
        }
        const w = maxX - minX + 1;
        const h = maxY - minY + 1;
        if (
          w >= 60 &&
          w <= 260 &&
          h >= 28 &&
          h <= 90 &&
          count / (w * h) > 0.55 &&
          (!best || minY > best.y)
        ) {
          best = { x: minX, y: minY, w, h };
        }
      }
      return { nav, button: best };
    },
    { b64: png.toString("base64"), wantButton },
  );
}

/** Waits for dashboard readiness, clicks Compliance, and returns the Proceed button box. */
async function openComplianceDialog(
  page: Page,
  log: (m: string) => void,
): Promise<Box> {
  await page.bringToFront();
  const dpr = await pinLayout(page);
  log("Waiting for the TRACES dashboard to finish loading");
  const giveUp = Date.now() + 60_000;
  for (;;) {
    const result = await scanScreen(page).catch(() => null);
    if ((result?.nav ?? 0) > 0.85) break;
    if (Date.now() > giveUp)
      throw new Error("TRACES dashboard did not finish loading");
    await sleep(700);
  }
  await sleep(1500);

  for (let attempt = 1; attempt <= 3; attempt++) {
    const x = Math.round(REF.navX / dpr);
    const y = Math.round(REF.navY / dpr);
    log(`Clicking Compliance tab at (${x}, ${y}), attempt ${attempt}`);
    await pressAt(page, x, y);
    const until = Date.now() + 6_000;
    while (Date.now() < until) {
      const result = await scanScreen(page, true).catch(() => null);
      if (result?.button) {
        log("Confirmation dialog is open");
        return result.button;
      }
      await sleep(400);
    }
    log("Dialog did not appear, retrying");
  }
  throw new Error("Compliance confirmation dialog never appeared");
}

/** Clicks Proceed and waits for the Form 26AS magic-link tab. */
async function clickProceed(
  ctx: BrowserContext,
  page: Page,
  button: Box,
  log: (m: string) => void,
): Promise<Page> {
  const cx = Math.round(button.x + button.w / 2);
  const cy = Math.round(button.y + button.h / 2);
  for (let attempt = 1; attempt <= 2; attempt++) {
    log(`Clicking Proceed at (${cx}, ${cy}), attempt ${attempt}`);
    if (attempt === 1) {
      await pressAt(page, cx, cy);
    } else {
      const still = await scanScreen(page, true).catch(() => null);
      if (still?.button) await page.mouse.click(cx, cy);
    }
    try {
      const traces = await waitForPage(ctx, /welcome26AS|magic-link/i, 20_000);
      log("New TRACES tab opened");
      return traces;
    } catch {
      log("No new tab yet");
    }
  }
  throw new Error(`Proceed did not open the Form 26AS tab (clicked ${cx}, ${cy})`);
}

async function describeTracesTabs(ctx: BrowserContext): Promise<string> {
  const out: string[] = [];
  for (const p of ctx.pages()) {
    if (!/tdscpc\.gov\.in/.test(p.url())) continue;
    const result = await cdpTexts(p, /(?!)/).catch(() => null);
    out.push(
      `${bare(p.url())} => ${
        result
          ? `nodes=${result.stats.nodes} shadowRoots=${result.stats.shadow} iframes=${result.stats.frames} text: ${result.stats.sample.join(" / ")}`
          : "unreadable"
      }`,
    );
  }
  return out.join(" || ") || "no TRACES tab";
}

/** Finds a visible element on ANY TRACES tab (newest first) or iframe. topmost=true picks the highest on screen. */
async function findInAnyPage(
  ctx: BrowserContext,
  pick: (f: Frame) => Locator,
  what: string,
  timeout = 30_000,
  topmost = false,
): Promise<{ page: Page; el: Locator }> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    for (const p of [...ctx.pages()].reverse()) {
      if (!/tdscpc\.gov\.in/.test(p.url())) continue;
      const found: { el: Locator; y: number }[] = [];
      for (const fr of p.frames()) {
        const els = await pick(fr)
          .all()
          .catch(() => [] as Locator[]);
        for (const el of els) {
          if (!(await el.isVisible().catch(() => false))) continue;
          if (!topmost) return { page: p, el };
          const box = await el.boundingBox().catch(() => null);
          found.push({ el, y: box?.y ?? 1e9 });
        }
      }
      if (found.length) {
        found.sort((a, b) => a.y - b.y);
        return { page: p, el: found[0].el };
      }
    }
    await sleep(500);
  }
  throw new Error(
    `"${what}" not visible. Page says: ${await describeTracesTabs(ctx)}`,
  );
}

async function openAtsFromMenu(page: Page) {
  // 1. Open the e-File dropdown (click again if the first click toggled it shut)
  await clickVisibleText(page, /^\s*e-file\b/i, "e-File");
  const itrRe = /^\s*income tax returns\s*$/i;
  const itr = await findVisible(page, itrRe, "Income Tax Returns", 5_000).catch(
    async () => {
      await clickVisibleText(page, /^\s*e-file\b/i, "e-File");
      return findVisible(page, itrRe, "Income Tax Returns", 8_000);
    },
  );

  // 2. Hover the row so the submenu opens.
  await itr.hover();
  const ats = await findVisible(
    page,
    /view ats \(tds\/tcs\) up to/i,
    "View ATS (Up To AY)",
    8_000,
  );

  // 3. Move across the row and into the submenu before clicking the item.
  const ib = await itr.boundingBox();
  const ab = await ats.boundingBox();
  if (!ib || !ab) {
    await ats.click();
    return;
  }
  const rowY = ib.y + ib.height / 2;
  await page.mouse.move(ib.x + ib.width - 15, rowY, { steps: 6 });
  await page.mouse.move(ab.x + 20, rowY, { steps: 10 });
  const tx = ab.x + ab.width / 2;
  const ty = ab.y + ab.height / 2;
  await page.mouse.move(tx, ty, { steps: 10 });
  await page.mouse.click(tx, ty);
}

async function saveFromClick(
  ctx: BrowserContext,
  page: Page,
  click: () => Promise<void>,
  dest: string,
) {
  const dl = page
    .waitForEvent("download", { timeout: 60_000 })
    .then((d) => ({ kind: "dl" as const, d }));
  const pop = ctx
    .waitForEvent("page", { timeout: 60_000 })
    .then((p) => ({ kind: "pop" as const, p }));
  await click();
  const r = await Promise.race([dl, pop]);
  if (r.kind === "dl") {
    await r.d.saveAs(dest);
    return;
  }
  await r.p.waitForURL((u) => u.href !== "about:blank", { timeout: 30_000 });
  const res = await ctx.request.get(r.p.url());
  if (!res.ok()) throw new Error(`PDF fetch failed (${res.status()})`);
  await fs.writeFile(dest, await res.body());
  await r.p.close().catch(() => {});
}

export async function download26AS(
  ctx: BrowserContext,
  page: Page,
  client: Client,
  ay: string,
  outputDir: string,
  log: (m: string) => void,
): Promise<string[]> {
  const dir = path.join(outputDir, "26AS", safe(client.name), ay);
  await fs.mkdir(dir, { recursive: true });

  // 1. e-Filing menu
  await step("e-File menu", log, async () => {
    await page.waitForLoadState("domcontentloaded");
    await sleep(2500); // let the dashboard finish rendering
    await dismissPopups(page, log);
    await dismissLogoutPrompt(page, log);
    log(`On ${bare(page.url())}`);
    await openAtsFromMenu(page);
  });

  // 2. TRACES dashboard opens in a new tab.
  await step("Open TRACES", log, async () => {
    const t = await waitForPage(ctx, /tdscpc\.gov\.in/);
    await t.bringToFront();
    await t.waitForLoadState("domcontentloaded");
    log(`TRACES at ${bare(t.url())}`);
  });

  // 3. Compliance under Income-tax Act, 1961 -> confirmation dialog.
  const dash = [...ctx.pages()]
    .reverse()
    .find((p) => /authBridge\/dashboard/i.test(p.url()));
  const proceedBtn = await step("Compliance menu", log, async () => {
    if (!dash) throw new Error("TRACES dashboard tab not found");
    try {
      return await openComplianceDialog(dash, log);
    } catch (e) {
      await saveDebugScreenshot(ctx, log, "debug-compliance-failed.png");
      throw e;
    }
  });

  // 4. Proceed -> third tab (magic-link redirect -> welcome26AS.xhtml).
  await step("Confirm dialog Proceed", log, async () => {
    if (!dash) throw new Error("TRACES dashboard tab not found");
    try {
      const traces = await clickProceed(ctx, dash, proceedBtn, log);
      await traces.bringToFront();
      await traces.waitForLoadState("domcontentloaded");
    } catch (e) {
      await saveDebugScreenshot(ctx, log, "debug-proceed-failed.png");
      throw e;
    }
  });

  // 5. "ATTENTION TAX PAYERS": tick the box, then Proceed.
  await step("Agree checkbox and Proceed", log, async () => {
    const { page: p, el } = await findInAnyPage(
      ctx,
      (f) => f.locator("input#Details"),
      "agree checkbox",
      60_000,
    );
    log(`Agree box on ${bare(p.url())}`);
    await el.click();
    const { el: proceed } = await findInAnyPage(
      ctx,
      (f) => f.locator("input#btn"),
      "Proceed (after ticking)",
      10_000,
    );
    for (
      let i = 0;
      i < 20 && !(await proceed.isEnabled().catch(() => false));
      i++
    ) {
      await sleep(250);
    }
    await proceed.click();
  });

  // 6. Open the legacy View Tax Credit form, not the current-year ATS page.
  const form = await step("View Tax Credit link", log, async () => {
    const { el } = await findInAnyPage(
      ctx,
      (f) => f.getByText(/view tax credit/i),
      "View Tax Credit link",
      30_000,
    );
    await el.click();
    const f = await waitForPage(ctx, /view26AS/i);
    await f.waitForLoadState("domcontentloaded");
    log(`Form at ${bare(f.url())}`);
    return f;
  });

  await step(`Select AY ${ay} and HTML`, log, async () => {
    // Identify dropdowns by their options; the first select may be the language box.
    const ayLoc = form
      .locator("select")
      .filter({
        has: form.locator("option", {
          hasText: /^\s*\d{4}-\d{2}\s*$/,
        }),
      })
      .first();
    try {
      await ayLoc.waitFor({ state: "visible", timeout: 20_000 });
    } catch {
      throw new Error(
        `Assessment Year dropdown not found. Dropdowns on page: ${await describeSelects(form)}`,
      );
    }

    const years = await optionTexts(ayLoc);
    if (!years.includes(ay)) {
      throw new Error(
        `AY ${ay} is not available in TRACES. Available: ${years.join(", ")}`,
      );
    }
    await chooseOption(ayLoc, new RegExp(`^\\s*${ay}\\s*$`));
    log(`Selected Assessment Year ${ay}`);
    await sleep(1000);

    const viewAs = form
      .locator("select")
      .filter({
        has: form.locator("option", { hasText: /^\s*HTML\s*$/i }),
      })
      .first();
    try {
      await viewAs.waitFor({ state: "visible", timeout: 15_000 });
    } catch {
      throw new Error(
        `View As dropdown with an HTML option not found. Dropdowns on page: ${await describeSelects(form)}`,
      );
    }
    await chooseOption(viewAs, /^\s*HTML\s*$/i);
    log("Selected View As: HTML");
    await sleep(500);
  });

  await step("View / Download (HTML)", log, async () => {
    const viewBtn = form
      .getByRole("button", { name: /view\s*\/\s*download/i })
      .or(form.locator('input[value*="View" i]'))
      .first();
    await viewBtn.waitFor({ state: "visible", timeout: 15_000 });
    for (
      let i = 0;
      i < 20 && !(await viewBtn.isEnabled().catch(() => false));
      i++
    ) {
      await sleep(250);
    }
    await viewBtn.click();
    log("Waiting for the report data to load");
    await form
      .waitForFunction(
        () => /Financial\s*Year\s*\d{4}-\d{2}/i.test(document.body.innerText),
        undefined,
        { timeout: 40_000 },
      )
      .catch(() => log("Report data not detected after 40 s, trying Export anyway"));
    await sleep(1000);
  });

  const file = path.join(dir, `${safe(client.name)}_${client.pan}_26AS_${ay}.pdf`);
  await step("Export as PDF", log, async () => {
    // Match the button itself, not the info line that also says "Export as PDF".
    const exportBtn = form
      .getByRole("button", { name: /export as pdf/i })
      .or(form.locator('input[value*="Export" i], a:has-text("Export as PDF")'))
      .first();
    await exportBtn.waitFor({ state: "visible", timeout: 15_000 });
    for (
      let i = 0;
      i < 20 && !(await exportBtn.isEnabled().catch(() => false));
      i++
    ) {
      await sleep(250);
    }
    await saveFromClick(ctx, form, () => exportBtn.click(), file);
  });

  log(`Saved ${path.basename(file)}`);
  return [file];
}
