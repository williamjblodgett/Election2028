const { test, expect } = require('@playwright/test');

async function seedRecord(page) {
    await page.goto('/');
    await page.evaluate(() => {
        const gs = GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 2028);
        SaveStore.beginCareer(gs);
        gs.transition = { senateSeats:55, capital:8, posts:{}, complete:true };
        CareerSystem.makePledge(gs, {
            id:'budget-test', name:'Protect the balanced budget deadline', target:12,
            metric:'balance', dueMonth:30,
        }, { id:'test-debate' });
        const p = PresidencySystem.begin();
        Simulation.ensure(p);
        PresidencySystem.chooseSignature('frontier');
        p.month = 4;
        CareerSystem.fiscalEntry('Budget: Funded reform', 0, 'Raise revenue and protect the funded programs.');
        CareerSystem.record('policy_enacted', {
            policyId:'housing-test', title:'Homes Delivery Act', planLabel:'State partnerships', annualFunding:.20,
        });
        p.month = 25;
        p.fiscal.balancedMonths = 4;
        CareerSystem.record('policy_oversight', {
            policyId:'housing-test', title:'Homes Delivery Act', choice:'Publish an independent review.',
        });
        CareerSystem.record('policy_enacted', { policyId:'roads-test', title:'Road Repairs Act' });
        GameUI.openGoverning();
        window.beforeCareerBrowse = JSON.stringify(gs);
    });
}

test('the Oval Office tracks measurable pledges and filters the career timeline read-only on a small phone', async ({ page }) => {
    await page.setViewportSize({ width:320,height:568 });
    await seedRecord(page);
    const track = page.getByRole('button',{ name:'Track promises', exact:true });
    await track.focus();
    await track.press('Enter');
    const dialog = page.getByRole('dialog',{ name:'Career record' });
    const promise = dialog.getByRole('article').filter({ hasText:'Protect the balanced budget deadline' });
    await expect(promise).toContainText('Due June 2031');
    await expect(promise.getByRole('progressbar',{ name:'consecutive balanced months' })).toHaveJSProperty('value',4);
    await expect(promise).toContainText('4 / 12');
    await promise.getByRole('button',{ name:'View pledge history' }).click();
    await expect(dialog.getByRole('button',{ name:'Timeline',exact:true })).toBeFocused();
    await expect(dialog.getByText('Linked pledge records')).toBeVisible();
    await expect(dialog.getByText('Protect the balanced budget deadline')).toBeVisible();
    await dialog.getByRole('button',{ name:'Clear linked record filter' }).click();
    const category = dialog.getByLabel('Category',{ exact:true });
    const year = dialog.getByLabel('Year',{ exact:true });
    await category.selectOption('policy');
    await year.selectOption('2029');
    await expect(dialog.getByText('Policy Enacted · Homes Delivery Act')).toBeVisible();
    await expect(dialog.getByText('Policy Enacted · Road Repairs Act')).toHaveCount(0);
    await category.selectOption('fiscal');
    await expect(dialog.getByText('Budget: Funded reform')).toBeVisible();
    expect(await dialog.evaluate(node => node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(track).toBeFocused();
    expect(await page.evaluate(() => JSON.stringify(GameEngine.state) === window.beforeCareerBrowse)).toBe(true);
});

test('campaign issues link to the matching policy records and the legacy record keeps verified annual outcomes', async ({ page }) => {
    await page.setViewportSize({ width:1200,height:760 });
    await seedRecord(page);
    await page.evaluate(() => {
        const gs = GameEngine.state;
        gs.isIncumbentRun = true;
        gs.accountability.docket = {
            liabilities:[{
                id:'record_homes', title:'Homes Delivery Act', fact:'Rollout is still in progress.',
                evidence:{ category:'policy', term:1, month:25, policyId:'housing-test',
                    rows:[{ key:'coverage', label:'Recorded coverage', value:'31%' }] },
            }],
            achievements:[], referendum:'The housing rollout',
        };
        GameUI.showScreen('game');
        GameUI.activeTab = 'stats';
        GameUI.renderGameScreen();
    });
    await page.getByRole('button',{ name:'View evidence for Homes Delivery Act' }).click();
    const dialog = page.getByRole('dialog',{ name:'Career record' });
    await expect(dialog.getByText('Recorded coverage')).toBeVisible();
    await expect(dialog.getByText('31%',{ exact:true })).toBeVisible();
    await dialog.getByRole('button',{ name:'View related timeline' }).click();
    await expect(dialog.getByText('Linked policy records')).toBeVisible();
    await expect(dialog.getByText('Policy Oversight · Homes Delivery Act')).toBeVisible();
    await expect(dialog.getByText('Publish an independent review.')).toBeVisible();
    await expect(dialog.getByText('Policy Enacted · Road Repairs Act')).toHaveCount(0);
    await dialog.getByRole('button',{ name:'Close dialog' }).click();
    await page.evaluate(() => {
        const gs = GameEngine.state;
        gs.presidency.term = 2;
        gs.presidency.month = 49;
        gs.presidency.over = true;
        gs.career.annualSnapshots.push({
            year:2036, term:2, approval:52, debt:111, economy:{gdp:2.3}, population:337, stability:'STABLE',
        });
        GameUI.openGoverning();
    });
    await expect(page.locator('.career-archive')).toContainText('2036');
    await page.getByRole('button',{ name:'Open career record',exact:true }).click();
    await expect(dialog.getByRole('heading',{ name:'2036',exact:true })).toBeVisible();
    await expect(dialog.getByText('111.0%',{ exact:true })).toBeVisible();
    await expect(dialog.getByRole('heading',{ name:'2035',exact:true })).toHaveCount(0);
});

test('legacy chronology preserves dates at their recorded precision and does not duplicate war records', async ({ page }) => {
    await page.goto('/');
    const rows = await page.evaluate(() => CareerRecordView.chronology({
        decisions:[
            { type:'war_outcome', term:1, ended:10, id:'war_known', adversary:'Recorded country', outcome:'Ceasefire', quarter:4 },
            { type:'campaign_action', command:'visit', stateId:'NV', week:22, term:1, month:42, cost:80000 },
            { type:'pledge_made', phase:'presidency', term:1, month:1, week:1, title:'Signature initiative' },
        ],
        wars:[
            { id:'war_known', adversary:'Recorded country', outcome:'Ceasefire', ended:10 },
            { id:'war_older', adversary:'Earlier record', outcome:'Withdrawn' },
        ],
    }));
    expect(rows).toHaveLength(4);
    expect(rows[0].label).toContain('2032 campaign · Week 22');
    expect(rows[1].label).toBe('Term 1 · Quarter 4');
    expect(rows[2].label).toBe('Term 1 · January 2029');
    expect(rows[3].label).toBe('Date unavailable');
});
