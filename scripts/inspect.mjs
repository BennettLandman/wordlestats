import {readFileSync} from 'node:fs';
import {getEngine, model} from '../engine.js';
const words = readFileSync(new URL('../data/guesses.txt', import.meta.url), 'utf8').trim().split(/\s+/).sort();
const answers = readFileSync(new URL('../data/answers.txt', import.meta.url), 'utf8').trim().split(/\s+/);
const engine = getEngine(words);
const candidates = process.argv.includes("--full") ? engine.all : answers.map(word => engine.ids.get(word)).sort((a, b) => a - b);
console.time('rank');
const rows = engine.rank(candidates, engine.all);
console.timeEnd('rank');
console.table(rows.slice(0, 5).map(row => ({word: words[row.id], ...row})));
console.time('utility');
const strategy = model(engine, candidates, rows, {hard: false, utility: [0, 100, 100, 45, 12, 2, 1]});
console.table(strategy.rankUtility(1).slice(0, 4).map(row => ({word: words[row.id], ...row, distribution: row.distribution.join('/')})));
console.timeEnd('utility');
if (process.argv.includes('--plans')) {
  for (let k = 1; k <= 4; k++) {
    console.time(`plan${k}`);
    const result = strategy.findPlans(k, 1, 'utility');
    console.log(result.prefix.map(id => words[id]), result.value);
    console.timeEnd(`plan${k}`);
  }
}
