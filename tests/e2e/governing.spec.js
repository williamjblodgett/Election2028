const { test, expect } = require('@playwright/test');

test('a policy rollout can suspend, survive reload, and resume through the delivery panel', async ({page}) => {
    await page.setViewportSize({width:320,height:568});
    await page.goto('./');
    await page.evaluate(() => {
        GameEngine.initGame(CandidateData.democrats[0],CandidateData.republicans[0],'campaign','arcade',2032);
        const p = PresidencySystem.begin();
        // This fixture isolates the approving vote and delivery decisions.
        p.capital = 12;
        p.calendar.completed.push('1:1','1:2');
        GameEngine.setSeed(43);
        PresidencySystem.chooseSignature('balance');
        GameUI.openGoverning();
    });
    await page.getByRole('button',{name:/Push Legislation/}).click();
    const legislation = page.getByRole('dialog',{name:/Legislative Calendar/});
    const rebuild = legislation.locator('.bill-card').filter({hasText:'American Rebuild Act'});
    const plan = rebuild.getByRole('combobox',{name:/Rollout plan/});
    await plan.selectOption('partnership');
    await expect(rebuild).toContainText('0.65% GDP annual cost');
    await rebuild.getByRole('button',{name:/^PUSH IT/}).click();
    await expect(legislation).toBeHidden();
    const delivery = page.getByRole('region',{name:'Policy delivery',exact:true});
    await expect(delivery).toContainText('0.65% GDP annual cost');
    const review = delivery.getByRole('button',{name:'Review American Rebuild Act delivery'});
    await review.click();
    const oversight = page.getByRole('dialog',{name:/Delivery review/});
    const layout = await oversight.locator('.policy-review-options .btn').first().evaluate(button => {
        const [heading, description, forecast] = Array.from(button.children, child => child.getBoundingClientRect());
        return {
            stacked: heading.bottom < description.top && description.bottom < forecast.top,
            fits: button.scrollWidth <= button.clientWidth,
        };
    });
    expect(layout).toEqual({stacked:true, fits:true});
    await expect(oversight.getByRole('button',{name:/Suspend rollout/})).toBeDisabled();
    await oversight.getByRole('button',{name:'Close dialog',exact:true}).click();
    await page.getByRole('button',{name:'ADVANCE MONTH →',exact:true}).click();
    const narrative = page.getByRole('dialog',{name:/A law is not a delivered result/});
    await narrative.getByRole('button',{name:/Assign an accountable delivery team/}).click();

    const progress = await delivery.getByRole('progressbar').getAttribute('aria-valuenow');
    await review.click();
    await oversight.getByRole('button',{name:/Suspend rollout/}).click();
    await expect(delivery).toContainText('SUSPENDED');
    await expect(delivery).toContainText('No recurring budget impact');

    await page.reload();
    await page.locator('#continue-btn').click();
    await expect(delivery.getByRole('progressbar')).toHaveAttribute('aria-valuenow',progress);
    await expect(delivery).toContainText('SUSPENDED');
    await page.getByRole('button',{name:'ADVANCE MONTH →',exact:true}).click();
    await expect(page.locator('.pres-kicker')).toContainText('MONTH 3 OF 48');
    await expect(delivery.getByRole('progressbar')).toHaveAttribute('aria-valuenow',progress);
    await review.click();
    await oversight.getByRole('button',{name:/Resume rollout/}).click();
    await expect(delivery).toContainText('ROLLING OUT');
    await expect(delivery).toContainText('0.65% GDP annual cost');
});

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
