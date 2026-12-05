import { getEngine, model, points } from './engine.js';

let engine;
let active;
const rankCache = new Map();

self.onmessage = ({ data: job }) => {
  const { type, version, token } = job;
  const send = (kind, payload) => self.postMessage({ kind, version, token, ...payload });
  try {
    if (type === 'init') {
      engine = getEngine(job.words);
      return;
    }
    if (type === 'rank') {
      const { candidates, hard } = job;
      let rankings = job.cached || rankCache.get(job.key);
      if (!rankings) {
        rankings = engine.rank(candidates, hard ? candidates : engine.all, progress => send('progress', { progress }));
        if (rankCache.size >= 8) rankCache.delete(rankCache.keys().next().value);
        rankCache.set(job.key, rankings);
      }
      active = { version, candidates, rankings, hard };
      send('rank', { rankings });
      return;
    }
    if (version !== active?.version) return;
    const { candidates, rankings, hard } = active;
    const { utility, turn } = job;
    const evaluator = model(engine, candidates, rankings, { hard, utility });
    if (type === 'utility') {
      const rows = evaluator.rankUtility(turn, job.extra);
      const bits = evaluator.evaluate(rankings[0].id, turn, 'bits');
      send('utility', { rows, bits });
    }
    if (type === 'plans') {
      const plans = [];
      for (let length = 1; length <= job.length; length++) {
        const result = evaluator.findPlans(length, turn, job.policy);
        plans.push(result);
        send('planProgress', { completed: length, total: job.length });
      }
      send('plans', { plans });
    }
    if (type === 'prefix') {
      const bits = evaluator.runPrefix(job.prefix, turn, 'bits');
      const value = evaluator.runPrefix(job.prefix, turn, 'utility');
      send('prefix', { bits, value, score: points(value.distribution, utility) / candidates.length });
    }
  } catch (error) {
    send('error', { type, message: error.message });
  }
};
