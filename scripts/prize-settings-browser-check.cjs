// Local vertical-flow smoke test. See docs/verification/prize-settings-vertical-49.md.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

assert.equal(process.env.PRIZE_PILOT_ISOLATED, '1', 'Run only against a freshly seeded, dedicated demo emulator');
const { email, password } = JSON.parse(fs.readFileSync(process.env.PRIZE_PILOT_FIXTURE_FILE, 'utf8'));
assert.match(email, /@example\.invalid$/, 'Only a synthetic fixture identity is allowed');
const base = 'http://127.0.0.1:15173';
const field = page => page.getByRole('textbox', { name: '景品1の必要ポイント', exact: true });
const save = page => page.getByRole('button', { name: '設定を保存', exact: true });
const dismiss = page => page.getByRole('button', { name: 'OK', exact: true }).click();
const saved = page => page.getByText('保存済み', { exact: true }).waitFor({ timeout: 15_000 });
const conflict = page => page.getByText(/別端末で設定が更新されました。未保存の入力/).waitFor({ timeout: 45_000 });
const resetToLatest = page => page.getByRole('button', { name: '最新の設定に戻す', exact: true }).click();

async function prizeTab(page) {
  await page.goto(`${base}/admin/system`);
  await page.getByRole('button', { name: '景品', exact: true }).click();
  await field(page).waitFor({ timeout: 20_000 });
  await saved(page);
}

async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' || url.protocol === 'data:' ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  await page.goto(`${base}/admin/login`);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button', { name: 'システムにログイン' }).click();
  await page.waitForURL(url => !url.pathname.includes('/login'), { timeout: 20_000 });
  await prizeTab(page);
  return { page, context };
}

async function saveValue(page, value) {
  await field(page).fill(value);
  await save(page).click();
  await page.getByText('保存完了', { exact: true }).waitFor({ timeout: 20_000 });
  await dismiss(page);
  await saved(page);
  assert.equal(await field(page).inputValue(), value);
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
  try {
    const { page: a, context: ca } = await open(browser);
    const { page: b, context: cb } = await open(browser);
    if (await field(a).inputValue() !== '500') await saveValue(a, '500');
    await prizeTab(b);
    assert.equal(await field(b).inputValue(), '500');

    for (const raw of ['', ' ', '0.5', '-1', 'abc']) {
      await field(a).fill(raw);
      assert.equal(await field(a).inputValue(), raw);
      await save(a).click();
      await a.getByText('保存できません', { exact: true }).waitFor();
      await dismiss(a);
      assert.equal(await field(a).inputValue(), raw);
      assert.equal(await field(b).inputValue(), '500');
    }
    console.log('5 invalid raw inputs: rejected; second browser still 500 PASS');

    // Simulate unavailability only on the dedicated emulator's normal write endpoint.
    await field(a).fill('1000');
    let failures = 0;
    const commit = /127\.0\.0\.1:18080\/.*documents:commit(?:\?|$)/;
    const intercept = async route => {
      failures++;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 503, message: 'Synthetic storage unavailable', status: 'UNAVAILABLE' } }),
      });
    };
    await a.route(commit, intercept);
    await save(a).click();
    await a.getByText('保存失敗', { exact: true }).waitFor({ timeout: 45_000 });
    await dismiss(a);
    assert.ok(failures > 0);
    assert.equal(await field(a).inputValue(), '1000');
    await prizeTab(b);
    assert.equal(await field(b).inputValue(), '500');
    await a.getByText(/保存失敗：未保存の入力/).waitFor();
    console.log('Write failure: draft 1000, server 500, unsaved state PASS');

    await a.unroute(commit, intercept);
    await save(a).click();
    await a.getByText('保存完了', { exact: true }).waitFor({ timeout: 20_000 });
    await dismiss(a);
    await saved(a);
    await prizeTab(b);
    assert.equal(await field(b).inputValue(), '1000');
    console.log('Retry + fresh page reload = 1000 PASS');

    await field(a).fill('2000');
    await saveValue(b, '1500');
    await conflict(a);
    assert.equal(await field(a).inputValue(), '2000');
    assert.equal(await save(a).isDisabled(), true);
    await a.getByText(/保存済み：A 1500pt/).waitFor();
    await resetToLatest(a);
    assert.equal(await field(a).inputValue(), '1500');
    console.log('Two contexts: draft retained, stale save prevented, reset explicit PASS');

    await field(a).fill('2500');
    await ca.setOffline(true);
    await saveValue(b, '1600');
    await ca.setOffline(false);
    await conflict(a);
    assert.equal(await field(a).inputValue(), '2500');
    assert.equal(await save(a).isDisabled(), true);
    await resetToLatest(a);
    assert.equal(await field(a).inputValue(), '1600');
    console.log('Disconnect/reconnect: draft retained and latest saved value reconciled PASS');

    await saveValue(a, '9007199254740993');
    await prizeTab(b);
    assert.equal(await field(b).inputValue(), '9007199254740993');
    console.log('Large integer exact after independent reload PASS');
    await saveValue(a, '500');
    await prizeTab(b);
    assert.equal(await field(b).inputValue(), '500');
    console.log('Synthetic fixture restored through normal UI PASS');
    await ca.close();
    await cb.close();
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error.message); process.exit(1); });
