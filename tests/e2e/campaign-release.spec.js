const { test, expect } = require('@playwright/test');

test('final-week record decisions survive reload and block counting until answered', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const gs = GameEngine.initGame(CandidateData.democrats[7], CandidateData.republicans[1], 'campaign', 'arcade', 42);
    gs.week = gs.totalWeeks;
    gs.phase = 'general';
    gs.vpPicked = true;
    gs.conventionDone = true;
    gs.isIncumbentRun = true;
    gs.accountability.docket = {
      liabilities: [{
        id: 'record_budget_fixture', title: 'The independent budget review', question: 'What changed?',
        fact: 'Borrowing grew in the first term.', attack: 'Voters are asking about the budget.'
      }]
    };
    GameUI.showScreen('game');
    GameUI.renderGameScreen();
  });
  const advance = page.getByRole('button', { name: /^ADVANCE/ }).first();
  await advance.click();
  const required = page.locator('.event-card').filter({ hasText: 'Record review: The independent budget review' });
  await expect(required).toBeVisible();
  await expect(page.locator('#screen-election-night')).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: /^CONTINUE/ }).click();
  await advance.click();
  await expect(required).toBeVisible();
  await required.getByRole('button', { name: /Defend the decision/ }).click();
  const dismiss = page.getByRole('button', { name: /Dismiss.*optional/ });
  if (await dismiss.isVisible()) await dismiss.click();
  await advance.click();
  await expect(page.locator('#screen-election-night')).toBeVisible();
  await page.locator('#en-skip-btn').click();
  await expect(page.locator('#en-popvote')).toContainText('100% REPORTING');
});
