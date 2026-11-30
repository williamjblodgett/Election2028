const test = require('node:test');
const assert = require('node:assert/strict');
require('./load-game.cjs');

function campaign() {
  return GameEngine.initGame(CandidateData.democrats[0], CandidateData.republicans[0], 'campaign', 'arcade', 9027);
}

test('polling and presentation draws cannot advance the simulation stream', () => {
  campaign();
  const expected = Array.from({ length: 5 }, () => GameEngine.random());
  const state = campaign();
  const before = JSON.stringify(state);
  for (let frame = 0; frame < 33; frame++) GameEngine.random('presentation');
  assert.equal(JSON.stringify(state), before);
  for (let sample = 0; sample < 48; sample++) GameEngine.random('polling');
  assert.deepEqual(Array.from({ length: 5 }, () => GameEngine.random()), expected);
});

test('the polling stream resumes at the same point after a save round trip', () => {
  campaign();
  GameEngine.random('polling');
  const checkpoint = GameEngine.serialize();
  const next = [GameEngine.random('polling'), GameEngine.random()];
  GameEngine.deserialize(checkpoint);
  assert.deepEqual([GameEngine.random('polling'), GameEngine.random()], next);
});
