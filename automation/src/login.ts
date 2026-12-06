import { promises as fs } from "node:fs";
import path from "node:path";
import type { Locator, Page } from "playwright";
import { APP_DIR } from "./paths";
import { SEL } from "./selectors";
import type { Client } from "./types";

export class LoginError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const AUTH_ERR = /request is not authenticated/i;
const DUAL_LOGIN =
  /dual login detected|session is currently active in another/i;
const LOGOUT_PROMPT =
  /sure you want to logout|disabled back, forward and refresh/i;
const HARD_ERR =
  /invalid|incorrect|wrong|locked|deactivat|not registered|does not exist|expired/i;
const onLoginUrl = (page: Page) => /\/login(\/|$)/.test(page.url());

type Strategy = "fill-click" | "human-click" | "human-enter";
const ALL: Strategy[] = ["fill-click", "human-click", "human-enter"];
const STRATEGY_FILE = path.join(APP_DIR, "login-strategy.txt");

// Optional manual modes: ASSISTED_LOGIN="1" (you type the password and click Continue),
// ASSISTED_LOGIN="click" (we fill everything, you only click Continue).
const MODE = process.env.ASSISTED_LOGIN;

const bodyText = (page: Page) =>
  page
    .locator("body")
    .innerText({ timeout: 1500 })
    .catch(() => "");
const continueButton = (page: Page) =>
  page.getByRole("button", { name: /^\s*continue\b/i }).first();

async function orderedStrategies(): Promise<Strategy[]> {
  const forced = process.env.LOGIN_STRATEGY as Strategy | undefined;
  if (forced && ALL.includes(forced)) return [forced];
  const saved = (
    await fs.readFile(STRATEGY_FILE, "utf8").catch(() => "")
  ).trim() as Strategy;
  return ALL.includes(saved) ? [saved, ...ALL.filter((s) => s !== saved)] : ALL;
}

async function portalErrorText(page: Page): Promise<string> {
  const el = page.locator(SEL.loginError).first();
  if (!(await el.isVisible().catch(() => false))) return "";
  return ((await el.innerText().catch(() => "")) || "")
    .replace(/\s+/g, " ")
    .trim();
}

async function handleDualLogin(
  page: Page,
  log: (m: string) => void,
): Promise<boolean> {
  if (!DUAL_LOGIN.test(await bodyText(page))) return false;
  log("Dual login prompt detected, clicking Login Here");
  const btn = page.getByRole("button", { name: /^\s*login here\s*$/i }).first();
  await btn
    .click({ timeout: 10_000 })
    .catch(() => btn.click({ force: true, timeout: 10_000 }));
  await sleep(800);
  return true;
}

export async function dismissLogoutPrompt(
  page: Page,
  log: (m: string) => void,
): Promise<boolean> {
  if (!LOGOUT_PROMPT.test(await bodyText(page))) return false;
  const no = page.getByRole("button", { name: /^\s*no\s*$/i }).first();
  if (!(await no.isVisible().catch(() => false))) return false;
  log("Dismissing the logout confirmation (staying logged in)");
  await no
    .click({ timeout: 10_000 })
    .catch(() => no.click({ force: true, timeout: 10_000 }));
  await sleep(800);
  return true;
}

/** Real mouse movement and press with a short hold, at a slightly random point inside the element. */
async function humanClick(page: Page, loc: Locator) {
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const b = await loc.boundingBox();
  if (!b) {
    await loc.click();
    return;
  }
  const x = b.x + b.width * rand(0.35, 0.65);
  const y = b.y + b.height * rand(0.35, 0.65);
  await page.mouse.move(x - 60, y - 20, { steps: 8 });
  await sleep(rand(120, 240));
  await page.mouse.move(x, y, { steps: 6 });
  await sleep(100);
  await page.mouse.down();
  await sleep(rand(70, 130));
  await page.mouse.up();
}

async function tickCheckbox(page: Page, log: (m: string) => void) {
  const box = page.locator('input[type="checkbox"]').first();
  if (!(await box.isChecked().catch(() => false))) {
    log("Ticking the secure access checkbox");
    await box.check({ force: true }).catch(async () => {
      if (!(await box.isChecked().catch(() => false)))
        await page.locator("mat-checkbox").first().click();
    });
  }
  if (!(await box.isChecked().catch(() => false)))
    throw new LoginError("Could not tick the secure access checkbox");
}

async function tickCheckboxHuman(page: Page, log: (m: string) => void) {
  const input = page.locator('input[type="checkbox"]').first();
  if (!(await input.isChecked().catch(() => false))) {
    log("Ticking the secure access checkbox");
    await humanClick(page, page.locator("mat-checkbox").first()).catch(
      () => {},
    );
  }
  await tickCheckbox(page, log); // verifies, and forces it if the real click missed
}

async function waitForPasswordPage(
  page: Page,
  log: (m: string) => void,
): Promise<Locator> {
  const pwd = page.locator('input[type="password"]').first();
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (await pwd.isVisible().catch(() => false)) return pwd;
    await handleDualLogin(page, log);
    const err = await portalErrorText(page);
    if (err && HARD_ERR.test(err)) throw new LoginError(err);
    await sleep(250);
  }
  throw new LoginError("Password screen did not appear. Check the PAN.");
}

/** Safe diagnostics: never prints the password itself. */
async function logSubmitDiag(
  page: Page,
  pwd: Locator,
  client: Client,
  log: (m: string) => void,
) {
  const pw = client.password;
  const fieldLen = (await pwd.inputValue().catch(() => "")).length;
  const ev = await page
    .evaluate(() => (window as unknown as { __ev?: unknown }).__ev)
    .catch(() => null);
  log(
    `Diag: stored password length=${pw.length}, in field=${fieldLen}, space at ends=${pw !== pw.trim()}, ` +
      `non-ASCII=${/[^\x20-\x7e]/.test(pw)}, input events=${JSON.stringify(ev)}`,
  );
}

/** A clean start: blank page, optionally cleared cookies, PAN entered, password page open. */
async function startFresh(
  page: Page,
  client: Client,
  log: (m: string) => void,
  clearCookies: boolean,
): Promise<Locator> {
  await page.goto("about:blank").catch(() => {});
  if (clearCookies) await page.context().clearCookies();
  log("Opening e-Filing portal");
  await page.goto(SEL.loginUrl, { waitUntil: "domcontentloaded" });
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => {});
  await sleep(1500);

  const pan = page
    .locator(
      `${SEL.panInput}, input[placeholder*="user id" i], input[formcontrolname*="userid" i]`,
    )
    .first();
  try {
    await pan.waitFor({ state: "visible", timeout: 30_000 });
  } catch {
    throw new LoginError("PAN field not found on the login page");
  }
  await pan.click();
  await pan.fill(client.pan);
  await sleep(600);
  await continueButton(page).click();

  const pwd = await waitForPasswordPage(page, log);
  await sleep(800);
  return pwd;
}

async function submitWith(
  strategy: Strategy,
  page: Page,
  pwd: Locator,
  client: Client,
  log: (m: string) => void,
) {
  if (strategy === "fill-click") {
    // Password first, then the checkbox
    await pwd.click();
    await pwd.fill(client.password);
    await tickCheckbox(page, log);
  } else {
    // The order in your recording: checkbox first, then type the password like a person
    await tickCheckboxHuman(page, log);
    await sleep(rand(500, 1000));
    await humanClick(page, pwd);
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    for (const ch of client.password) {
      await page.keyboard.type(ch);
      await sleep(rand(70, 170));
    }
  }

  const btn = continueButton(page);
  for (let i = 0; i < 32 && !(await btn.isEnabled().catch(() => false)); i++)
    await sleep(250);
  await sleep(rand(1800, 3000)); // a pause, like a person checking what they typed
  await logSubmitDiag(page, pwd, client, log);
  log(`Submitting login (method: ${strategy})`);

  if (strategy === "human-enter") await page.keyboard.press("Enter");
  else if (strategy === "human-click") await humanClick(page, btn);
  else await btn.click({ timeout: 8_000 });
}

type Outcome =
  | { kind: "dashboard" }
  | { kind: "auth-error" }
  | { kind: "error"; text: string }
  | { kind: "pending" };

async function waitForSubmitResult(
  page: Page,
  log: (m: string) => void,
): Promise<Outcome> {
  await sleep(1500);
  let end = Date.now() + 12_000;
  while (Date.now() < end) {
    if (await handleDualLogin(page, log)) {
      end = Date.now() + 30_000; // after "Login Here" the dashboard can take a while
      continue;
    }
    if (!onLoginUrl(page)) return { kind: "dashboard" };
    if (AUTH_ERR.test(await bodyText(page))) return { kind: "auth-error" };
    const err = await portalErrorText(page);
    if (err && HARD_ERR.test(err)) return { kind: "error", text: err };
    await sleep(300);
  }
  return { kind: "pending" };
}

async function waitForHuman(page: Page, log: (m: string) => void) {
  const end = Date.now() + 180_000;
  while (Date.now() < end && onLoginUrl(page)) {
    await handleDualLogin(page, log);
    await sleep(400);
  }
  if (onLoginUrl(page))
    throw new LoginError("Timed out waiting for the login to finish");
}

/** Continues as soon as the top navigation shows "e-File" (no fixed waits). */
async function finishLogin(page: Page, log: (m: string) => void) {
  const end = Date.now() + 10_000;
  let ready = false;
  while (!ready && Date.now() < end) {
    for (const el of await page.getByText(/^\s*e-file\b/i).all()) {
      if (await el.isVisible().catch(() => false)) {
        ready = true;
        break;
      }
    }
    if (!ready) await sleep(250);
  }
  await dismissLogoutPrompt(page, log);
  log("Logged in");
}

export async function login(
  page: Page,
  client: Client,
  log: (m: string) => void,
) {
  // Counts the input events the page sees (shown in the Diag line)
  await page.addInitScript(() => {
    const w = window as unknown as { __ev: Record<string, number> };
    w.__ev = { mousemove: 0, mousedown: 0, keydown: 0, untrusted: 0 };
    for (const t of ["mousemove", "mousedown", "keydown"]) {
      addEventListener(
        t,
        (e) => {
          w.__ev[t]++;
          if (!e.isTrusted) w.__ev.untrusted++;
        },
        true,
      );
    }
  });

  if (MODE === "1" || MODE === "click") {
    const pwd = await startFresh(page, client, log, false);
    await tickCheckbox(page, log);
    if (MODE === "click") {
      await pwd.fill(client.password);
      log(
        "Password and checkbox are filled in. Click Continue yourself (waiting up to 3 minutes)",
      );
    } else {
      log(
        "Type the password in the browser window and press Continue (waiting up to 3 minutes)",
      );
    }
    await waitForHuman(page, log);
    await finishLogin(page, log);
    return;
  }

  const strategies = await orderedStrategies();
  for (const [i, strategy] of strategies.entries()) {
    log(`Login attempt ${i + 1} of ${strategies.length} (method: ${strategy})`);
    const pwd = await startFresh(page, client, log, i > 0);
    await submitWith(strategy, page, pwd, client, log);

    const result = await waitForSubmitResult(page, log);
    if (result.kind === "dashboard") {
      await fs.mkdir(APP_DIR, { recursive: true });
      await fs.writeFile(STRATEGY_FILE, strategy).catch(() => {});
      log(`Login worked with method: ${strategy}`);
      await finishLogin(page, log);
      return;
    }
    if (result.kind === "error") throw new LoginError(result.text);
    log(
      result.kind === "auth-error"
        ? `Method ${strategy}: portal said "Request is not authenticated"`
        : `Method ${strategy}: still on the password page`,
    );
  }
  throw new LoginError(
    `All ${strategies.length} login methods were rejected (Request is not authenticated). ` +
      "Check the Diag lines in the log, then see the next step.",
  );
}
