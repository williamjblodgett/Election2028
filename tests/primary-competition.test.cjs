const test = require('node:test');
const assert = require('node:assert/strict');
const { debate } = require('./balance.cjs');

function launch(difficulty = 'chaos', seed = 2033) {
  const nominee = CandidateData.democrats.find(candidate => candidate.id === 'harris');
  const opponent = CandidateData.republicans.find(candidate => candidate.id === 'desantis');
  return GameEngine.initGame(nominee, opponent, 'campaign', difficulty, seed);
}

test('a published primary itinerary survives save/resume and consumes only its listed budget', () => {
  const gs = launch('realistic', 42);
  const before = JSON.stringify(gs);
  const forecast = GameEngine.primaryForecast();
  const itinerary = GameEngine.primaryRivalItinerary();
  assert.ok(itinerary.stops.length > 0);
  assert.equal(JSON.stringify(gs), before);
  assert.equal(forecast[0].entrants.reduce((sum, entrant) => sum + entrant.delegates, 0), forecast[0].delegates);

  GameEngine.deserialize(GameEngine.serialize());
  assert.deepEqual(GameEngine.primaryRivalItinerary(), itinerary);
  const balances = Object.fromEntries(gs.primary.rivals.map(rival => [rival.id, rival.fieldBudget]));
  const result = GameEngine.processWeek({ strategy: 'positive' });
  const completed = result.summary.primaryRivalStops;
  assert.deepEqual(completed.map(({ gain, cost, ...stop }) => stop), itinerary.stops);
  assert.ok(completed.every(stop => stop.cost === GameConstants.PRIMARY.RIVAL_STOP_COST && stop.gain > 0));
  for (const rival of GameEngine.state.primary.rivals) {
    const spent = completed.filter(stop => stop.rivalId === rival.id).reduce((sum, stop) => sum + stop.cost, 0);
    assert.equal(rival.fieldBudget, balances[rival.id] - spent);
    assert.ok(rival.fieldBudget >= 0);
  }
  assert.equal(GameEngine.primaryRivalItinerary().week, 2);
});

test('an endorsement can flip the convention runoff while conserving all 3,000 delegates', () => {
  const gs = launch();
  gs.primary.playerDelegates = 1495;
  const [leader, negotiator] = gs.primary.rivals;
  leader.delegates = 1497;
  negotiator.delegates = 8;
  negotiator.endorsed = 'player';
  leader.ideologicalElasticity = negotiator.ideologicalElasticity = gs.playerCandidate.ideologicalElasticity;
  GameEngine.resolvePrimaryConvention({ newsHeadlines: [] });
  assert.equal(gs.primary.nominee.id, 'harris');
  assert.equal(gs.primary.lostNomination, false);
  assert.equal(gs.primary.convention.finalists.reduce((sum, group) => sum + group.final, 0), 3000);
  assert.equal(gs.primary.convention.finalists.find(group => group.id === 'player').final, 1501);
});

function playPrimary(active) {
  const gs = launch();
  let result;
  while (!gs.primary.decided && gs.week <= gs.primaryWeeks) {
    if (active) {
      const contest = GameEngine.upcomingPrimaryContest();
      const stateId = contest.states[0];
      GameCommands.execute('visit', { stateId });
      GameCommands.execute('ad', { stateId, channel: 'tv', tone: 'positive', amount: 550000 });
      GameCommands.execute('activity', { activity: 'rally' });
      GameCommands.execute('activity', { activity: 'townhall' });
    }
    result = GameEngine.processWeek({ strategy: 'positive' });
    for (const event of result.events) GameEngine.applyEventChoice(event.id, 0, result.events);
    if (result.isDebateWeek && active) debate();
  }
  return { gs, result };
}

test('idle Chaos play can lose its nomination while an active campaign wins the same seed', () => {
  const idle = playPrimary(false);
  assert.equal(idle.result.gameOver, 'lostNomination');
  assert.equal(idle.gs.phase, 'primary');
  assert.ok(idle.gs.primary.nominee.id !== 'harris');
  assert.equal(idle.gs.electionResult, undefined);
  const active = playPrimary(true);
  assert.equal(active.gs.primary.nominee.id, 'harris');
  assert.equal(active.gs.primary.lostNomination, false);
  assert.ok(active.gs.primary.playerDelegates > idle.gs.primary.playerDelegates);
});
