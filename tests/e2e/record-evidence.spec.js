const { test, expect } = require('@playwright/test');

test('an incumbent debate lets you inspect the law and record a verifiable pledge', async ({ page }) => {
    await page.setViewportSize({ width:390, height:844 });
    await page.emulateMedia({ reducedMotion:'reduce' });
    await page.goto('/');
    await page.evaluate(() => {
        const gs = GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 2328);
        SaveStore.beginCareer(gs);
        const country = PresidencySystem.begin();
        country.month = 41;
        country.policies.push({id:'rebuild',name:'American Rebuild Act',issue:'Infrastructure',term:1,target:100,implementation:60,effectsApplied:false});
        gs.isIncumbentRun = true;
        gs.concurrentCampaign = true;
        gs.phase = 'general';
        gs.week = 23;
        gs.incumbentSeed = {};
        GameUI.startDebate();
    });
    await page.getByRole('button', { name:/skip intro/i }).click();
    const prompt = page.locator('#debate-question-prompt');
    await expect(prompt).toBeVisible();
    if (!(await prompt.textContent()).includes('American Rebuild Act')) {
        await page.locator('.debate-response-card').first().click();
        await page.locator('#debate-continue-btn').click();
    }
    await expect(prompt).toContainText('American Rebuild Act');
    await page.getByText('Evidence for this question · Term 1, month 41', { exact:true }).click();
    await expect(page.getByText('60/100', { exact:true })).toBeVisible();
    await expect(page.getByText('0.80% of GDP per year', { exact:true })).toBeVisible();
    await page.getByRole('button', { name:/complete delivery of American Rebuild Act by month 18/i }).click();
    await expect(page.locator('#debate-transcript')).toContainText('Pledge recorded. Deadline: term 2, month 18.');
    await page.reload();
    await page.getByRole('button', { name:/^CONTINUE/ }).click();
    await expect(page.locator('#debate-transcript')).toContainText('Pledge recorded. Deadline: term 2, month 18.');
    expect(await page.evaluate(() => GameEngine.state.career.promises.filter(item => item.policyId === 'rebuild').length)).toBe(1);
});
