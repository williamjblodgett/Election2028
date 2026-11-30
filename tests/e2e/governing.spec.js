const { test, expect } = require('@playwright/test');

test('the governing brief forecasts the budget and posts an inline receipt', async ({page}) => {
    await page.goto('./');
    await page.evaluate(() => {
        GameEngine.initGame(CandidateData.democrats[0],CandidateData.republicans[0],'campaign','arcade',2032);
        const p = PresidencySystem.begin();
        p.month = 4;
        p.calendar.monthsElapsed = 3;
        p.fiscal.shutdown = true;
        PresidencySystem.chooseSignature('balance');
        GameUI.openGoverning();
    });
    const briefing = page.getByRole('region',{name:'Governing briefing'});
    await expect(briefing).toContainText('Budget deadline');
    await page.getByRole('button',{name:'MAINTAIN COURSE →'}).click();
    const budget = page.getByRole('dialog',{name:/THE BUDGET DEADLINE/});
    await expect(budget).toContainText('100% chance');
    await expect(budget).toContainText('balance if passed');
    await budget.getByRole('button',{name:/Negotiate a funded fiscal reform/}).click();
    await expect(budget).toBeHidden();
    const crisis = page.getByRole('dialog',{name:/Category 5 Landfall/});
    await expect(crisis).toBeVisible();
    await crisis.getByRole('button',{name:/Run it from the Situation Room/}).click();
    await expect(crisis).toBeHidden();
    await expect(briefing).toContainText('RECURRING REVENUE AND SPENDING REFORM');
    await expect(page.locator('.shutdown-banner')).toHaveCount(0);
});

test('a reelected president can review and restore a retained cabinet official', async ({page}) => {
    await page.goto('./');
    await page.evaluate(() => {
        GameEngine.initGame(CandidateData.democrats[0],CandidateData.republicans[0],'campaign','arcade',2032);
        const gs = GameEngine.state;
        gs.transition = {senateSeats:53, capital:8, posts:{}, failed:[], log:[], complete:true};
        for (const post of CabinetData.POSTS) {
            const option = GameEngine.getCabinetOptions(post.id).find(item=>!item.acting);
            gs.transition.posts[post.id] = {...option, votesFor:post.confirmable ? 54 : null, votesAgainst:46};
        }
        const p = PresidencySystem.begin();
        p.month = 49;
        gs.isIncumbentRun = true;
        gs.electionResult = {winner:'player',playerEV:290,nationalPopularVote:{player:51,opponent:47}};
        Simulation.finishTerm('completed');
        GameUI.openGoverning();
    });
    await page.getByRole('button',{name:'BEGIN SECOND-TERM TRANSITION'}).click();
    const replacements = page.getByRole('button',{name:'Consider replacement',exact:true});
    await expect(replacements).toHaveCount(12);
    await replacements.first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Keep the preceding official'}).click();
    await expect(dialog).toBeHidden();
    await expect(replacements).toHaveCount(12);
    await expect(page.getByRole('button',{name:/BEGIN YOUR PRESIDENCY/})).toBeEnabled();
});
