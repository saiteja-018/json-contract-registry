import { chromium } from 'playwright';

const results = [];

function ok(name, pass, detail) {
  results.push({ name, pass, detail });
  if (!pass) {
    throw new Error(`${name} failed: ${detail}`);
  }
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

try {
  await page.goto('http://localhost:4173', { waitUntil: 'networkidle' });

  await page.waitForSelector('[data-testid="subject-list"]', { timeout: 15000 });
  const subjectText = await page.locator('[data-testid="subject-list"]').innerText();
  ok('subject-list visible', true, 'rendered');
  ok('contains user-profile', subjectText.includes('user-profile'), subjectText);
  ok('contains order-event', subjectText.includes('order-event'), subjectText);

  await page.getByRole('button', { name: /user-profile/i }).click();
  await page.waitForSelector('[data-testid="version-diff-view"]', { timeout: 10000 });
  ok('version-diff-view visible', await page.locator('[data-testid="version-diff-view"]').isVisible(), 'diff section present');

  await page.getByRole('button', { name: /Version 1/i }).first().click();
  await page.getByRole('button', { name: /Version 2/i }).first().click();
  const diffText = await page.locator('[data-testid="version-diff-view"]').innerText();
  ok('diff has content', diffText.length > 20, diffText.slice(0, 120));

  await page.waitForSelector('[data-testid="compatibility-matrix"]', { timeout: 15000 });
  ok('compatibility-matrix visible', await page.locator('[data-testid="compatibility-matrix"]').isVisible(), 'matrix present');

  await page.getByRole('button', { name: /order-event/i }).click();
  await page.waitForTimeout(400);

  const input = page.locator('[data-testid="payload-validator-input"]');
  const output = page.locator('[data-testid="payload-validator-output"]');
  ok('payload input visible', await input.isVisible(), 'input present');
  ok('payload output visible', await output.isVisible(), 'output present');

  await input.fill('{\n  "eventId": "evt-1",\n  "amount": 10,\n  "currency": "USD"\n}');
  await page.getByRole('button', { name: /^Validate$/i }).click();
  await page.waitForTimeout(700);
  const validOut = await output.innerText();
  ok('valid payload accepted', /Valid payload|"status"\s*:\s*"valid"/i.test(validOut), validOut);

  await input.fill('{\n  "eventId": "evt-1",\n  "amount": "bad"\n}');
  await page.getByRole('button', { name: /^Validate$/i }).click();
  await page.waitForTimeout(700);
  const invalidOut = await output.innerText();
  ok('invalid payload rejected', /invalid|must be number|errors/i.test(invalidOut), invalidOut);

  console.log(JSON.stringify({ summary: { total: results.length, passed: results.filter((r) => r.pass).length }, results }, null, 2));
} finally {
  await browser.close();
}
