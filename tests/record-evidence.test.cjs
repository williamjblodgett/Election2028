const test = require('node:test');
const assert = require('node:assert/strict');
require('./load-game.cjs');

function careerWithPolicy() {
    const gs = GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 2328);
    const country = PresidencySystem.begin();
    country.month = 41;
    const law = { id:'rebuild', name:'American Rebuild Act', issue:'Infrastructure', term:1, target:100, implementation:60, effectsApplied:false };
    country.policies.push(law);
    gs.isIncumbentRun = true;
    gs.concurrentCampaign = true;
    gs.phase = 'general';
    gs.week = 23;
    gs.incumbentSeed = { debt:108, deficit:5, gdp:2, approval:51, inflation:3 };
    return { gs, country, law };
}

test('policy and budget questions carry frozen evidence and check the actual assertion', () => {
    const { gs, country, law } = careerWithPolicy();
    CareerSystem.fiscalEntry('Budget review', 0, 'Congress adopted funding after a continuing resolution.',
        { choice:'clean', budget:country.fiscal.budget });
    const docket = CareerSystem.buildDocket(gs.incumbentSeed, gs.career);
    const questions = CareerSystem.recordQuestions(docket);
    const policy = questions.find(question => question.family === 'record_policy_rebuild');
    assert.match(policy.question, /American Rebuild Act/);
    assert.equal(policy.evidence.month, 41);
    assert.equal(policy.evidence.rows.find(row => row.key === 'implementation').value, '60/100');
    assert.equal(CareerSystem.factCheck(policy, policy.responses[0]), 'SUPPORTED');
    assert.equal(CareerSystem.factCheck(policy, { claim:{kind:'record',values:{implementation:'100/100'}} }), 'CONTRADICTED');
    assert.equal(CareerSystem.factCheck(policy, { claim:{kind:'record',values:{implementation:'60/100'}} }), 'MISLEADING');
    const archived = JSON.parse(JSON.stringify(policy));
    law.implementation = 90;
    assert.deepEqual(policy, archived);
    assert.match(questions.find(question => question.family === 'record_deficit').responses[0].text, /continuing resolution/);
    const policyQuestions = questions.filter(question => question.family === policy.family);
    assert.equal(new Set(policyQuestions.flatMap(q => q.responses.map(answer => answer.text))).size, 12);
});

test('incumbent selection reserves room for a named law among competing liabilities', () => {
    const { gs } = careerWithPolicy();
    const questions = EventSystem.DebateSystem.generateDebateQuestions(5);
    assert.equal(questions.filter(question => question.isRecordQuestion).length, 2);
    assert.ok(questions.some(question => question.evidence?.policyId === 'rebuild'));
    assert.equal(gs.career.decisions.some(entry => entry.type === 'pledge_made'), false);
});

test('a policy pledge survives transition and can be fulfilled only by the named project', () => {
    const { gs, country, law } = careerWithPolicy();
    const question = CareerSystem.recordQuestions(CareerSystem.buildDocket(gs.incumbentSeed, gs.career))
        .find(item => item.evidence?.policyId === 'rebuild');
    const scores = () => ({viral:0,donors:0,press:0,authenticity:0,policy:0,base:0,suburban:0});
    const context = { questions:[question], idx:0, answered:false, playerScores:scores(), opponentScores:scores(),
        questionWins:{player:0,opponent:0,tie:0}, debateOpponent:gs.opponentCandidate, opponentStrategy:'republican_moderate' };
    const answer = DebateRound.answer(context, 1);
    assert.equal(answer.pledge.dueMonth, 18);
    assert.equal(DebateRound.answer(context, 1), null);
    assert.equal(CareerSystem.makePledge(gs, question.responses[1].pledge, question), null);
    assert.equal(gs.career.decisions.filter(entry => entry.type === 'pledge_made').length, 1);
    assert.equal(context.questions[1].evidence.policyId, 'rebuild');
    CareerSystem.snapshotCountry(country);
    GameEngine.deserialize(GameEngine.serialize());
    const restored = GameEngine.state;
    const secondTerm = restored.presidency;
    secondTerm.term = 2;
    secondTerm.month = 8;
    const pledge = restored.career.promises.find(item => item.policyId === law.id);
    secondTerm.policies.push({ id:'care', name:'Affordable Care Expansion', term:2, implementation:100, target:100, effectsApplied:true });
    CareerSystem.updatePromises(secondTerm);
    assert.equal(pledge.status, 'ACTIVE');
    const inherited = secondTerm.policies.find(policy => policy.id === law.id);
    inherited.implementation = 100;
    inherited.effectsApplied = true;
    CareerSystem.updatePromises(secondTerm);
    CareerSystem.updatePromises(secondTerm);
    assert.equal(pledge.status, 'DELIVERED');
    assert.equal(pledge.result, law.name);
    assert.equal(pledge.progressAtResolution.current, 100);
    assert.equal(restored.career.decisions.filter(entry => entry.type === 'pledge_outcome').length, 1);
});

test('losing reelection closes a second-term pledge as no term served', () => {
    const { gs, country } = careerWithPolicy();
    const q = CareerSystem.recordQuestions(CareerSystem.buildDocket(gs.incumbentSeed, gs.career))
        .find(item => item.evidence?.policyId === 'rebuild');
    const pledge = CareerSystem.makePledge(gs, q.responses[1].pledge, q);
    gs.electionResult = { winner:'opponent' };
    country.month = 49;
    Simulation.finishTerm('completed');
    assert.equal(pledge.status, 'NOT_APPLICABLE');
    assert.equal(gs.career.decisions.find(entry => entry.type === 'pledge_outcome').promisedTerm, 2);
});
