const { test, expect } = require('@playwright/test');

async function seedCheckpoint(page, change = {}) {
  await page.goto('/');
  await page.evaluate(change => {
    GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 2253);
    const save = GameEngine.state;
    save.week = change.week ?? 1;
    if (change.pendingSignature) PresidencySystem.begin();
    save.saveVersion = 5;
    save.flow = { screen: change.pendingSignature ? 'presidency' : 'game' };
    localStorage.setItem(SaveStore.key, JSON.stringify(save));
  }, change);
  await page.reload();
}

for (const damage of ['missing', 'invalid JSON', 'incomplete presidency']) {
  test(`the menu can recover a valid previous career with a ${damage} primary checkpoint`, async ({ page }) => {
    await seedCheckpoint(page, { week: 8 });
    await page.evaluate(damage => {
      const good = localStorage.getItem(SaveStore.key);
      localStorage.setItem(SaveStore.backup, good);
      if (damage === 'missing') localStorage.removeItem(SaveStore.key);
      else if (damage === 'invalid JSON') localStorage.setItem(SaveStore.key, '{');
      else localStorage.setItem(SaveStore.key, JSON.stringify({ ...JSON.parse(good), presidency: { month: 5, population: 335 } }));
    }, damage);
    await page.reload();
    await page.getByRole('button', { name: 'RECOVER BACKUP (Week 8)', exact: true }).click();
    await expect(page.locator('#screen-game')).toBeVisible();
    await expect(page.locator('#game-top-bar')).toContainText('Week 8');
  });
}

test('an older tab cannot overwrite the latest checkpoint or its backup', async ({ page, context }) => {
  await seedCheckpoint(page, { week: 3 });
  await page.getByRole('button', { name: /^CONTINUE/ }).click();
  const stale = await context.newPage();
  await stale.goto('/');
  await stale.getByRole('button', { name: /^CONTINUE/ }).click();

  // A fixture isolates storage behavior from several unrelated weeks of campaign choices.
  await page.evaluate(() => { GameEngine.state.week = 8; });
  await page.getByRole('button', { name: 'Save game', exact: true }).click();
  await expect(page.getByText('Game saved!', { exact: true })).toBeVisible();
  const bytes = () => page.evaluate(() => [localStorage.getItem(SaveStore.key), localStorage.getItem(SaveStore.backup)]);
  const current = await bytes();
  await stale.getByRole('button', { name: 'Save game', exact: true }).click();
  await expect(stale.getByText(/Another tab changed the saved career/)).toBeVisible();
  await stale.reload();
  await expect(stale.getByRole('button', { name: 'CONTINUE (Week 8)', exact: true })).toBeVisible();
  expect(await bytes()).toEqual(current);
});

test('a version-five career reopens its required initiative after Escape and reload', async ({ page }) => {
  await seedCheckpoint(page, { pendingSignature: true });
  await page.getByRole('button', { name: /^CONTINUE/ }).click();
  const choose = page.getByRole('button', { name: 'Choose Balance the Budget', exact: true });
  await expect(choose).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(choose).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^CONTINUE/ }).click();
  await expect(choose).toBeVisible();
  await choose.click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const version = await page.evaluate(() => JSON.parse(localStorage.getItem(SaveStore.key)).saveVersion);
  expect(version).toBe(6);
});

test('the game boots when browser storage is denied', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('denied', 'SecurityError'); }
  }));
  await page.goto('/');
  await expect(page.getByText('Browser storage is unavailable.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'NEW CAMPAIGN', exact: true }).click();
  await expect(page.locator('#screen-select')).toBeVisible();
});

test('the packaged site plays under the public repository subpath', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/Election2028/');
  await page.getByRole('button', { name: 'NEW CAMPAIGN', exact: true }).click();
  await expect(page.locator('#screen-select')).toBeVisible();
  const asset = await page.locator('script[src]').first().getAttribute('src');
  expect(asset).toMatch(/^js\/game\.[a-f0-9]+\.js$/);
  expect(errors).toEqual([]);
});
