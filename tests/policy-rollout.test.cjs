const test = require('node:test');
const assert = require('node:assert/strict');
require('./load-game.cjs');

function presidency() {
    const gs = GameEngine.initGame(CandidateData.democrats[0],CandidateData.republicans[0],'campaign','arcade',2032);
    const p = PresidencySystem.begin();
    p.capital = 12;
    return {gs, p};
}

function enact(billId, rolloutId) {
    // Use a favorable abstract vote draw to isolate the delivery and fiscal rules.
    const random = GameEngine.random;
    try {
        GameEngine.random = ()=>.99;
        const result = PresidencySystem.act('bill', {billId, rolloutId});
        assert.equal(result.passed, true);
        return result.policy;
    } finally {
        GameEngine.random = random;
    }
}

test('rollout forecasts are read-only and show different cost, risk, reach, and timing', () => {
    const {gs,p} = presidency();
    const bill = PresidencySystem.BILLS.find(item=>item.id === 'rebuild');
    const before = JSON.stringify(gs);
    const standard = PresidencySystem.previewRollout(p,bill,'standard');
    const local = PresidencySystem.previewRollout(p,bill,'partnership');
    const fast = PresidencySystem.previewRollout(p,bill,'accelerated');
    assert.equal(PresidencySystem.act('bill',{billId:bill.id,rolloutId:'unknown'}),null);
    assert.equal(JSON.stringify(gs),before);
    assert.equal(standard.annualFunding,.80);
    assert.equal(local.annualFunding,.65);
    assert.equal(fast.annualFunding,1.10);
    assert.ok(local.etaMonths > standard.etaMonths && fast.etaMonths < standard.etaMonths);
    assert.ok(local.projectedCoverage > standard.projectedCoverage && fast.projectedCoverage < standard.projectedCoverage);
    assert.ok(local.risk < standard.risk && fast.risk > standard.risk);
    const enacted = enact('rebuild','partnership');
    assert.deepEqual(enacted,local);
    assert.equal(p.fiscal.policyAnnual,.65);
    assert.equal(gs.career.decisions.find(entry=>entry.type==='policy_enacted').annualFunding,.65);
});

test('suspension preserves completed work and resumes the exact recurring cost after a round trip', () => {
    const {gs,p} = presidency();
    enact('rebuild','partnership');
    const policy = p.policies[0];
    const debt = p.fiscal.debt;
    const optionsBefore = JSON.stringify(gs);
    assert.ok(PresidencySystem.policyOptions(p,policy).every(entry=>entry.disabled));
    assert.equal(PresidencySystem.act('policy',{policyId:policy.id,choiceId:'suspend'}),null);
    assert.equal(JSON.stringify(gs),optionsBefore);

    p.acted = false;
    const staffing = PresidencySystem.act('policy',{policyId:policy.id,choiceId:'staff'});
    assert.equal(staffing.record.fundingDelta,.20);
    assert.equal(p.fiscal.policyAnnual.toFixed(2),'0.85');
    p.acted = false;
    const pause = PresidencySystem.act('policy',{policyId:policy.id,choiceId:'suspend'});
    assert.equal(pause.policy.status,'SUSPENDED');
    assert.equal(p.fiscal.policyAnnual.toFixed(2),'0.00');
    assert.equal(p.fiscal.debt,debt);
    const progress = policy.implementation;
    PresidencySystem.advancePolicy(p,policy);
    assert.equal(policy.implementation,progress);
    assert.equal(policy.rollout.elapsedMonths,1);
    assert.equal(policy.rollout.activeMonths,0);
    const restored = SaveStore.migrate(JSON.parse(JSON.stringify(gs)));
    GameEngine.state = restored;
    const resumed = restored.presidency;
    resumed.acted = false;
    const choice = PresidencySystem.act('policy',{policyId:policy.id,choiceId:'resume'});
    assert.equal(choice.policy.status,'ROLLING OUT');
    assert.equal(choice.record.fundingDelta,.85);
    assert.equal(resumed.fiscal.policyAnnual.toFixed(2),'0.85');
    assert.equal(choice.policy.implementation,progress);
    assert.deepEqual(restored.career.fiscal.filter(entry=>entry.source.startsWith('Oversight:')).map(entry=>entry.fundingDelta),[.2,-.85,.85]);
    assert.equal(restored.career.decisions.filter(entry=>entry.type==='policy_oversight').length,3);
});

test('redesign trades progress for reach and policy-specific outcome is applied only once', () => {
    const {gs,p} = presidency();
    enact('care','accelerated');
    const policy = p.policies[0];
    policy.implementation = 50;
    p.acted = false;
    const previous = PresidencySystem.policySummary(p,policy);
    const redesign = PresidencySystem.act('policy',{policyId:policy.id,choiceId:'redesign'});
    assert.equal(redesign.policy.implementation,42);
    assert.equal(redesign.record.fundingDelta,0);
    assert.ok(redesign.policy.projectedCoverage > previous.projectedCoverage);
    assert.ok(redesign.policy.risk < previous.risk);
    p.acted = false;
    assert.ok(!PresidencySystem.policyOptions(p,policy).some(option=>option.id==='redesign'));
    const health = p.institutions.health;
    for (let index=0; index<20; index++) PresidencySystem.advancePolicy(p,policy);
    const delivered = PresidencySystem.policySummary(p,policy);
    assert.equal(delivered.status,'DELIVERED');
    assert.equal(delivered.coverage,policy.outcome.coverage);
    assert.equal(delivered.coverage,redesign.policy.projectedCoverage);
    assert.ok(p.institutions.health > health);
    assert.equal(gs.career.decisions.filter(entry=>entry.type==='policy_delivered').length,1);
    assert.equal(PresidencySystem.policyOptions(p,policy).length,0);
});

test('legacy rollout keeps its active monthly pace and leaves historical reach unknown', () => {
    const {p} = presidency();
    const legacy = {id:'rebuild', name:'American Rebuild Act', issue:'Infrastructure', term:1, implementation:15,
        target:100, status:'ROLLING OUT', effectsApplied:false, deliveryEffects:{infrastructure:5}};
    const standardSpeed = Math.round(4 + (p.institutions.infrastructure + p.institutions.trust) / 40);
    const before = PresidencySystem.policySummary(p,legacy);
    assert.equal(before.coverage,null);
    assert.equal(before.planLabel,'Legacy rollout');
    PresidencySystem.advancePolicy(p,legacy);
    assert.equal(legacy.implementation,15 + standardSpeed);
    assert.equal(legacy.rollout,undefined);
    legacy.implementation = 98;
    PresidencySystem.advancePolicy(p,legacy);
    assert.equal(legacy.effectsApplied,true);
    assert.equal(PresidencySystem.policySummary(p,legacy).coverage,null);
});
