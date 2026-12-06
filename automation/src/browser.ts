import { chromium, type Browser } from 'playwright';

export async function launchBrowser(headless: boolean): Promise<Browser> {
  const opts = {
    headless,
    args: ['--disable-blink-features=AutomationControlled'],
    ignoreDefaultArgs: ['--enable-automation'],
  };
  try {
    return await chromium.launch({ channel: 'chrome', ...opts });
  } catch {
    return await chromium.launch(opts);
  }
}