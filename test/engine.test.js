import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decode, encode, feedback, getEngine, model, points, SOLVED} from '../engine.js';

const list = filename => readFileSync(new URL(`../data/${filename}`, import.meta.url), 'utf8').trim().split(/\s+/).sort();
const utility = [0, 100, 100, 50, 25, 10, 5];

function reference(probe, answer) {
  const spare = [];
  const result = [];
  for (let i = 0; i < 5; i++) {
    result[i] = Number(probe[i] === answer[i]) * 2;
    if (!result[i]) spare.push(answer[i]);
  }
  for (let i = 0; i < 5; i++) {
    const index = spare.indexOf(probe[i]);
    if (!result[i] && index !== -1) {
      result[i] = 1;
      spare.splice(index, 1);
    }
  }
  return result;
}

test('the current-size snapshot and historical answer set are valid', () => {
  const words = list('guesses.txt');
  const answers = list('answers.txt');
  assert.equal(new Set(words).size, 14855);
  assert.equal(new Set(answers).size, 2315);
  assert.ok(words.every(word => /^[a-z]{5}$/.test(word)));
  const all = new Set(words);
  assert.ok(answers.every(answer => all.has(answer)));
});

test('greens take precedence, then yellows consume copies left to right', () => {
  assert.deepEqual(decode(feedback('eerie', 'serve')), [0, 2, 2, 0, 2]);
  assert.deepEqual(decode(feedback('allay', 'banal')), [1, 1, 0, 2, 0]);
  assert.equal(feedback('abbey', 'abbey'), SOLVED);
  for (let code = 0; code <= SOLVED; code++) assert.equal(encode(decode(code)), code);
  const words = list('guesses.txt');
  (['eerie', 'allay', 'abbey', 'civic', 'mamma', 'array', 'tares']).forEach(probe => {
    words.forEach(answer => assert.deepEqual(decode(feedback(probe, answer)), reference(probe, answer)));
  });
});

test('information is the probability-weighted drop in uncertainty', () => {
  const words = ['bakes', 'cakes', 'lakes', 'makes', 'pizza'];
  const engine = getEngine(words);
  const split = engine.inspect(0, engine.all);
  const sizes = split.buckets.map(group => group.length).filter(Boolean).sort();
  assert.deepEqual(sizes, [1, 1, 3]);
  const expected = sizes.reduce((sum, size) => sum + size / 5 * Math.log2(5 / size), 0);
  assert.ok(Math.abs(split.bits - expected) < 1e-12);
  assert.equal(split.expected, 11 / 5);
  assert.equal(engine.inspect(0, [0]).bits, 0);
});

test('deadline utility is exact and counts all branches', () => {
  const words = ['bakes', 'cakes', 'lakes', 'makes', 'pizza'];
  const engine = getEngine(words);
  const candidates = [0, 1, 2, 3];
  const rankings = engine.rank(candidates, engine.all);
  const quick = [0, 100, 100, 0, 0, 0, 0];
  const modelQuick = model(engine, candidates, rankings, {hard: false, utility: quick});
  const outcomes = modelQuick.rankUtility(1);
  assert.equal(outcomes.length, 5);
  assert.equal(outcomes[0].value, 50);
  assert.equal(points(outcomes[0].distribution, quick) / candidates.length, outcomes[0].value);
  for (const turn of [5, 6]) {
    const options = model(engine, candidates, rankings, {hard: false, utility}).rankUtility(turn);
    for (const option of options) assert.equal(option.distribution.reduce((a,b) => a + b), candidates.length);
    assert.equal(options[0].distribution[turn], 1);
  }
});

test('fixed and adaptive opening plans keep every possible answer accounted for', () => {
  const words = ['bakes', 'cakes', 'lakes', 'makes', 'pizza', 'tares', 'trace'];
  const engine = getEngine(words);
  const candidates = [0, 1, 2, 3];
  for (const hard of [false, true]) {
    const rankings = engine.rank(candidates, hard ? candidates : engine.all);
    const planner = model(engine, candidates, rankings, {hard, utility});
    const prefix = planner.runPrefix([0, 4], 1, 'utility');
    assert.equal(prefix.fallback, hard ? 3 : 0);
    assert.equal(prefix.distribution.reduce((a,b) => a + b), candidates.length);
    assert.ok(prefix.timeline[1].bits >= prefix.timeline[0].bits);
    const plan = planner.findPlans(3, 1, 'bits');
    assert.equal(plan.timeline.length, 3);
    assert.equal(plan.distribution.reduce((a,b) => a + b), candidates.length);
    assert.ok(!hard || candidates.includes(plan.prefix[0]));
  }
});
