const { test, expect } = require('@playwright/test');

async function openCampaign(page) {
    await page.goto('/');
    await page.evaluate(() => {
        const game = GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 2028);
        SaveStore.beginCareer(game);
        GameUI.showScreen('game');
        GameUI.renderGameScreen();
    });
}

test('setup starts with party and keeps search and keyboard focus on selection', async ({ page }) => {
    await page.setViewportSize({ width:360, height:640 });
    await page.goto('/');
    await page.getByRole('button',{ name:'NEW CAMPAIGN', exact:true }).click();
    await expect(page.getByRole('heading',{ name:'Choose Your Party' })).toBeVisible();
    await expect(page.getByText('Step 1 of 7',{ exact:true })).toBeVisible();
    const party = page.getByRole('button',{ name:/🔵 Democrat/ });
    await party.focus();
    await party.press('Enter');
    await expect(party).toBeFocused();
    await expect(party).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{ name:'NEXT', exact:true }).click();
    await expect(page.getByRole('heading',{ name:'Choose Your Democratic Candidate' })).toBeFocused();
    const search = page.getByRole('searchbox',{ name:'Find a politician' });
    await search.fill('Whitmer');
    const nominee = page.getByRole('button',{ name:'Select Gretchen Whitmer' });
    await nominee.press('Enter');
    await expect(search).toHaveValue('Whitmer');
    await expect(nominee).toBeFocused();
    await page.getByRole('button',{ name:'NEXT', exact:true }).click();
    await page.getByRole('button',{ name:'Recommend opponent' }).click();
    await page.getByRole('button',{ name:'NEXT', exact:true }).click();
    await expect(page.getByRole('heading',{ name:'Build Your Ticket' })).toBeVisible();
    await page.getByRole('button',{ name:'Recommend running mate' }).click();
    await page.getByRole('button',{ name:'NEXT', exact:true }).click();
    await expect(page.getByRole('heading',{ name:'Choose Difficulty' })).toBeVisible();
});

for (const viewport of [{ width:320,height:568 }, { width:390,height:844 }, { width:844,height:390 }]) {
    test.describe(`touch campaign ${viewport.width}×${viewport.height}`, () => {
        test.use({ viewport, hasTouch:true });
        test('ads, cash, and advance stay visible and the exact price matches the charge', async ({ page }) => {
            await openCampaign(page);
            const ads = page.getByRole('button',{ name:'Plan ads',exact:true });
            await expect(ads).toBeInViewport({ ratio:1 });
            await expect(page.locator('.cash-display')).toBeInViewport({ ratio:1 });
            await expect(page.getByRole('button',{ name:'ADVANCE →',exact:true })).toBeInViewport({ ratio:1 });
            await page.evaluate(() => window.scrollTo({ top:240, behavior:'instant' }));
            await expect(ads).toBeInViewport({ ratio:1 });
            await ads.click();
            const dialog = page.getByRole('dialog');
            const buy = dialog.getByRole('button',{ name:'LAUNCH AD CAMPAIGN' });
            await expect(buy).toBeInViewport({ ratio:1 });
            const balance = await page.evaluate(() => GameEngine.state.finances.cashOnHand);
            const budget = dialog.getByRole('spinbutton',{ name:'Exact ad budget in dollars' });
            await budget.fill('240000');
            await expect(buy).toBeDisabled();
            await budget.fill('350000');
            await expect(dialog.getByRole('slider',{ name:'Ad budget',exact:true })).toHaveValue('350000');
            await expect(dialog.locator('#ad-impact-preview')).toContainText('$350K');
            await expect(buy).toBeInViewport({ ratio:1 });
            await buy.click();
            expect(await page.evaluate(() => GameEngine.state.finances.cashOnHand)).toBe(balance-350000);
            expect(await page.evaluate(() => document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
            await page.getByRole('button',{ name:'Campaign intelligence' }).click();
            await page.getByRole('button',{ name:/^Open .+ dossier$/ }).first().press('Enter');
            await expect(page.getByRole('region',{ name:'State dossier' })).toBeFocused();
            await expect(page.getByRole('button',{ name:'Campaign map',exact:true })).toHaveAttribute('aria-pressed','true');
        });

        test('the 2D intro can be skipped immediately and the first reply fits on screen', async ({ page }) => {
            await openCampaign(page);
            await page.evaluate(() => GameUI.startDebate());
            const skip = page.getByRole('button',{ name:/Skip intro/i });
            await expect(skip).toBeInViewport({ ratio:1 });
            await skip.click({ timeout:3000 });
            const question = page.locator('#debate-question-prompt');
            await expect(question).toBeInViewport();
            const response = page.locator('.debate-response-card').first();
            await expect(response).toBeInViewport();
            await response.click();
            await expect(page.locator('#debate-continue-btn')).toBeFocused();
            await expect(page.locator('#debate-transcript-panel')).toHaveJSProperty('open',true);
        });
    });
}

test('desktop map and list share a selected dossier and a single polling snapshot', async ({ page }) => {
    await page.setViewportSize({ width:1380, height:840 });
    await openCampaign(page);
    const polls = await page.evaluate(() => {
        const original = GameEngine.getObservedPolling;
        let count = 0;
        try {
            GameEngine.getObservedPolling = function () { count++; return original.call(this); };
            GameUI.renderMap(document.getElementById('center-tab-content'));
        } finally {
            GameEngine.getObservedPolling = original;
        }
        return count;
    });
    expect(polls).toBe(1);
    const state = page.getByRole('button',{ name:/^Pennsylvania:/ }).first();
    await state.press('Enter');
    await expect(page.getByRole('region',{ name:'State dossier' })).toBeFocused();
    await expect(page.getByRole('heading',{ name:/Pennsylvania/ })).toBeVisible();
    await page.getByRole('button',{ name:'List view',exact:true }).click();
    await expect(page.getByRole('button',{ name:'Map view',exact:true })).toBeFocused();
    await expect(page.getByRole('heading',{ name:/Pennsylvania/ })).toBeVisible();
    await page.getByRole('combobox',{ name:'State dossier',exact:true }).selectOption('DC');
    await expect(page.locator('.state-detail-header h3')).toHaveText(/District of Columbia|Washington/);
});
