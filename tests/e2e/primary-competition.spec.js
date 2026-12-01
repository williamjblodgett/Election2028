const {test, expect} = require('@playwright/test');

test('the primary forecast shows rival stops and reflects a state visit after reloading', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    GameEngine.initGame(CandidateData.democrats[7], CandidateData.republicans[0], 'campaign', 'realistic', 42);
    GameUI.showScreen('game');
    GameUI.renderGameScreen();
  });
  const scoreboard = page.locator('#game-center .primary-scoreboard');
  const iowa = scoreboard.locator('.primary-forecast li').filter({hasText: 'Iowa'});
  const projection = iowa.getByText(/You \d+\.\d%/);
  await expect(iowa).toContainText('rival');
  await scoreboard.getByText('Rival itineraries', {exact:true}).click();
  await expect(scoreboard.getByText(/· Iowa/).first()).toBeVisible();
  const previousProjection = await projection.textContent();

  await page.getByRole('button', {name: /Visit State/}).click();
  await page.getByRole('dialog').getByRole('button', {name: /Iowa/}).click();
  await expect(projection).not.toHaveText(previousProjection);
  const updatedProjection = await projection.textContent();

  await page.reload();
  await page.getByRole('button', {name: /^CONTINUE/}).click();
  await expect(projection).toHaveText(updatedProjection);
});

test('a recorded nomination loss reloads into its runoff receipt', async ({page}) => {
  await page.goto('/');
  await page.evaluate(() => {
    const candidate = CandidateData.democrats.find(entry => entry.id === 'harris');
    const opponent = CandidateData.republicans.find(entry => entry.id === 'desantis');
    const gs = GameEngine.initGame(candidate, opponent, 'campaign', 'chaos', 2033);
    while (gs.week < gs.primaryWeeks && !gs.primary.decided) {
      const result = GameEngine.processWeek({ strategy: 'positive' });
      for (const event of result.events) GameEngine.applyEventChoice(event.id, 0, result.events);
    }
    GameUI.showScreen('game');
    GameUI.renderGameScreen();
  });
  const advance = page.getByRole('button', {name: 'ADVANCE →', exact: true});
  await advance.click();
  await page.getByRole('button', {name: /Accept volunteers without promising/}).click();
  await advance.click();
  const ending = page.getByRole('heading', {name: 'The Nomination Slips Away'});
  await expect(ending).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Convention runoff'})).toBeVisible();
  await page.reload();
  await page.getByRole('button', {name: /^CONTINUE/}).click();
  await expect(ending).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Convention runoff'})).toBeVisible();
});
