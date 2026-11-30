const test = require('node:test');
const assert = require('node:assert/strict');
require('./load-game.cjs');

function start() {
    GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 2032);
    const gs = GameEngine.state;
    const p = PresidencySystem.begin();
    return {gs, p};
}

test('the opening budget reconciles and successful funding ends a shutdown once', () => {
    const {gs, p} = start();
    assert.equal(p.fiscal.deficit, -p.fiscal.budget.balance);
    p.fiscal.shutdown = true;
    p.month = 16;
    p.pendingEvent = {kind:'budget'};
    const cursor = gs.rng.cursor;
    const state = JSON.stringify(p);
    const quote = PresidencySystem.previewBudget(p, 2);
    assert.equal(JSON.stringify(p), state);
    assert.equal(gs.rng.cursor, cursor);
    const before = p.fiscal.debt;
    assert.equal(PresidencySystem.resolveBudget(2).shutdown, false);
    assert.equal(p.fiscal.shutdown, false);
    assert.equal(p.fiscal.budget.emergency, 0);
    const budget = gs.career.fiscal.find(x=>x.choice === 'concede');
    assert.equal(budget.debtAfter, Math.round((before + 6) * 10) / 10);
    assert.equal(budget.budget.balance, quote.balance);
    assert.equal(PresidencySystem.resolveBudget(2), null);
    assert.equal(gs.career.fiscal.filter(x=>x.choice === 'concede').length, 1);
});

test('removal closes the record and cannot be re-entered as a reelected president', () => {
    const {gs, p} = start();
    gs.isIncumbentRun = true;
    gs.concurrentCampaign = true;
    gs.countryMonthDue = true;
    gs.electionResult = {winner:'player'};
    p.month = 48;
    p.pendingEvent = {kind:'impeachment'};
    p.congress.senateSeats = 40;
    p.scandals = [{id:'fixture', heat:100, coverup:true}];
    PresidencySystem.chooseSignature('balance');
    assert.equal(PresidencySystem.resolveImpeachment(false).removed, true);
    assert.equal(p.ending.reason, 'removed');
    assert.equal(p.pendingEvent, null);
    assert.equal(gs.concurrentCampaign, false);
    assert.equal(gs.countryMonthDue, false);
    assert.equal(gs.career.promises[0].status, 'UNFINISHED');
    assert.equal(gs.career.termSummaries[0].ending, 'removed');
    assert.equal(Simulation.canStartSecondTerm(gs), false);
    assert.equal(Simulation.finishTerm('completed').reason, 'removed');
    assert.equal(gs.career.termSummaries.length, 1);
});

test('a completed term opens succession and retains serving cabinet members only', () => {
    const {gs, p} = start();
    gs.isIncumbentRun = true;
    gs.electionResult = {winner:'player'};
    p.month = 49;
    p.administration.members = {
        state:{name:'Serving official',status:'ACTIVE'},
        defense:{name:'Departed official',status:'RESIGNED'},
        hhs:{name:'Acting official',status:'ACTIVE'},
    };
    gs.transition = {posts:{state:{name:'Serving official'}, defense:{name:'Departed official'},
        hhs:{name:'Acting official',acting:true}}};
    Simulation.finishTerm('completed');
    assert.equal(Simulation.canStartSecondTerm(gs), true);
    assert.deepEqual(Simulation.retainedCabinet(gs.career.countrySnapshot), {state:{name:'Serving official'}});
});

test('reelection carries the selected narrative branch and its next consequences', () => {
    const branch = choice => {
        const {gs, p} = start();
        p.month = 10;
        p.fiscal.deficit = 8;
        const opening = NarrativeDirector.next(gs, 'presidency');
        assert.equal(opening.arc, 'bond_market');
        assert.equal(NarrativeDirector.resolve(opening, choice).ok, true);
        const decision = gs.narrative.history[0];
        p.month = 41;
        const seed = {term:1,approval:p.approval,gdp:p.economy.gdp,inflation:p.economy.inflation,
            deficit:p.fiscal.deficit,debt:p.fiscal.debt,career:gs.career,countrySnapshot:CareerSystem.snapshotCountry(p)};
        GameEngine.startReelection(gs.playerCandidate, gs.opponentCandidate, gs.difficulty, seed);
        const continuation = GameEngine.state;
        const next = NarrativeDirector.next(continuation, 'presidency');
        assert.equal(next.stage, 1);
        assert.equal(continuation.narrative.history[0].choice, decision.choice);
        return NarrativeDirector.view(next, continuation);
    };
    const funded = branch(0);
    const borrowed = branch(1);
    assert.notEqual(funded.description, borrowed.description);
    assert.notDeepEqual(funded.choices, borrowed.choices);
});

test('security pacts require capital and summits can settle an open incident', () => {
    const {gs, p} = start();
    const relation = p.world.nations.brazil;
    relation.relation = 50;
    p.capital = 0;
    const snapshot = JSON.stringify(gs);
    assert.equal(WorldSystem.act('ally','brazil').ok, false);
    assert.equal(JSON.stringify(gs), snapshot);
    p.capital = 1;
    assert.equal(WorldSystem.act('ally','brazil').ok, true);
    assert.equal(p.capital, 0);
    p.acted = false;
    assert.match(WorldSystem.actionBlocker('ally','brazil'), /already/);
    const incident = {id:'test',title:'Test regional dispute',nations:['brazil'],tension:6,resolved:false};
    p.world.flashpoints.push(incident);
    relation.tension = 30;
    assert.equal(WorldSystem.act('summit','brazil').ok, true);
    assert.equal(incident.resolved, true);
    assert.equal(gs.career.decisions.at(-1).type, 'foreign_affairs');
});
