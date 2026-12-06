import { launchBrowser } from './browser';

(async () => {
  const browser = await launchBrowser(false);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => undefined }));
  const page = await ctx.newPage();
  await page.goto('https://eportal.incometax.gov.in/iec/foservices/#/login');
  await page.pause(); // log in by hand in this window, then close the Inspector
})();