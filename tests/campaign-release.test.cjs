const test = require('node:test');
const assert = require('node:assert/strict');
require('./load-game.cjs');

function start(seed = 42) {
  return GameEngine.initGame(CandidateData.democrats[7], CandidateData.republicans[1], 'campaign', 'realistic', seed);
}

test('local visits and ads affect the next primary contest and all delegates are allocated once', () => {
  const contest = GameConstants.PRIMARY_CALENDAR[0];
  const state = start();
  state.week = contest.week;
  const opening = JSON.stringify(state);
  const baseline = GameEngine.runPrimaryContest(contest, { newsHeadlines: [] });
  GameEngine.state = JSON.parse(opening);
  assert.equal(GameCommands.execute('visit', { stateId: 'IA' }).ok, true);
  assert.equal(GameCommands.execute('ad', { stateId: 'IA', channel: 'tv', tone: 'positive', amount: 3000000 }).ok, true);
  const invested = GameEngine.runPrimaryContest(contest, { newsHeadlines: [] });
  assert.ok(invested.results.find(result => result.isPlayer).pct > baseline.results.find(result => result.isPlayer).pct);
  for (let seed = 1; seed <= 20; seed++) {
    start(seed);
    for (const contest of GameConstants.PRIMARY_CALENDAR) {
      const contestResult = GameEngine.runPrimaryContest(contest, { newsHeadlines: [] });
      const sum = contestResult.results.reduce((count, candidate) => count + candidate.delegates, 0);
      assert.equal(sum, contest.delegates);
      for (const stateResult of contestResult.stateResults) {
        assert.equal(stateResult.results.reduce((count, candidate) => count + candidate.delegates, 0), stateResult.delegates);
      }
    }
  }
});

test('recordable ballot counts reconcile to the national result without modifying underlying polls', () => {
  const state = start();
  const before = JSON.stringify(state.statePolling);
  const results = ElectionSystem.finalize();
  const states = Object.keys(results.stateResults);
  assert.equal(results.playerEV + results.opponentEV, 538);
  assert.equal(JSON.stringify(state.statePolling), before);
  for (const id of states) {
    const race = results.stateResults[id];
    assert.equal(race.playerVotes + race.opponentVotes, race.totalVotes);
    assert.ok([race.playerVotes, race.opponentVotes, race.abstained].every(Number.isInteger));
  }
  const tally = ElectionSystem.reportedVotes(results, [...states, states[0]]);
  assert.deepEqual(tally, { player: results.voteTotals.player, opponent: results.voteTotals.opponent, total: results.voteTotals.total });
  assert.equal(ElectionSystem.finalize(), results);
});

test('turnout gain is a fraction of a full polling point, capped, and spendable once per week', () => {
  const state = start();
  state.week = GameConstants.EARLY_VOTE.START_WEEK;
  state.phase = 'general';
  state.campaign.groundGame = 100;
  assert.equal(GameCommands.execute('activity', { activity: 'gotv' }).ok, true);
  assert.equal(GameCommands.execute('activity', { activity: 'gotv' }).ok, false);
  const banks = Object.values(state.earlyVote);
  assert.equal(banks.length, GameConstants.EARLY_VOTE.GOTV_TARGET_STATES);
  assert.ok(banks.every(bank => bank.pctBanked === .75 && bank.playerBanked === .75));
  GameEngine.processEarlyVoting();
  assert.ok(banks.every(bank => bank.pctBanked === .75 + GameConstants.EARLY_VOTE.WEEKLY_BANK_PCT));
});

test('debate preparation affects a scored answer and conservative responses can avoid an authored follow-up', () => {
  const state = start();
  const question = EventSystem.DebateSystem.questions.find(entry => entry.id === 'general_2_plan');
  const scores = () => ({ viral: 0, donors: 0, press: 0, authenticity: 0, policy: 0, base: 0, suburban: 0 });
  const newContext = () => ({
    questions: [question], idx: 0, answered: false, playerScores: scores(), opponentScores: scores(),
    questionWins: { player: 0, opponent: 0, tie: 0 }, opponentStrategy: 'republican_moderate'
  });
  const baseline = DebateRound.answer(newContext(), 0);
  GameCommands.execute('activity', { activity: 'debatePrep' });
  const revised = DebateRound.answer(newContext(), 0);
  assert.equal(revised.playerScore, baseline.playerScore + 3);
  assert.equal(state.debatePreparation, 0);
  assert.equal(DebateRound.followUp(question, question.responses[0], {}), null);
  assert.ok(DebateRound.followUp(question, question.responses[1], {}));
});
