import assert from 'node:assert/strict';
import test from 'node:test';

// tests/preview-crew-fishing.mjs serves all crew games with a disposable crew member.
const {chromium, webkit, devices} = await import(process.env.RACING_PLAYWRIGHT || 'playwright');
const base = process.env.RACING_TEST_URL || 'http://127.0.0.1:4396';
assert.equal(new URL(base).hostname, '127.0.0.1');

test('PC reads controls before committing an official attempt or retrying practice', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width: 1440, height: 900}});
  await page.context().addCookies([{name: 'aifect_session', value: 'owner', url: base}]);
  const remaining = async () => (await (await page.request.get(base + '/api/crew-racing/lobby')).json()).remaining;
  const before = await remaining();
  let starts = 0;
  page.on('request', req => { if (req.url() === base + '/api/crew-racing/start') starts++; });
  await page.goto(base + '/crew-racing/');
  const official = page.getByRole('button', {name: /이번 주 레이싱 도전/});
  const guide = page.getByRole('dialog', {name: '레이싱 조작키'});
  const countdown = page.locator('#readyOv');

  await official.focus();
  await page.keyboard.down('Enter');
  await guide.waitFor();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await page.waitForTimeout(3500);
  assert.equal(await guide.isVisible(), true);
  assert.equal(await countdown.isVisible(), false);
  await page.keyboard.press('Escape');
  await guide.waitFor({state: 'hidden'});
  assert.equal(await official.evaluate(button => button === document.activeElement), true);
  assert.equal(await remaining(), before);
  assert.equal(starts, 0);

  await official.click();
  await guide.getByRole('button', {name: /레이스 시작/}).click();
  await countdown.waitFor();
  assert.equal(await remaining(), before - 1);
  assert.equal(starts, 1);
  await page.keyboard.press('p');
  await page.locator('#quitBtn').click();
  await page.locator('#practiceAgainBtn').click();
  await guide.waitFor();
  await page.keyboard.press('Enter');
  await countdown.waitFor();
  assert.equal(starts, 1);
});

test('touch players enter the existing countdown on Android and iPhone', async () => {
  for (const [engine, device] of [[chromium, 'Pixel 7'], [webkit, 'iPhone 13']]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage(devices[device]);
      await page.goto(base + '/crew-racing/');
      await page.getByRole('button', {name: /연습 주행 시작/, exact: false}).first().tap();
      await page.locator('#readyOv').waitFor();
      assert.equal(await page.locator('#raceGuide').isVisible(), false);
      assert.equal(await page.locator('#mLeft').isVisible(), true);
    } finally { await browser.close(); }
  }
});
