import { decode, encode, feedback, getEngine, points, SOLVED } from './engine.js';
import { dotMap, drawHero } from './visuals.js';

const $ = id => document.getElementById(id);
const nf = new Intl.NumberFormat('en-US');
const fmt = n => nf.format(n);
const pct = (n, size) => `${(100 * n / size).toFixed(1)}%`;
const fixed = n => n.toFixed(2);
const marks = ['clear', 'yellow', 'green'];
const presets = { early: [100, 45, 12, 2, 1], safe: [100, 100, 100, 100, 100], two: [100, 0, 0, 0, 0], four: [100, 100, 100, 0, 0] };
let engine, map, rankWorker, strategyWorker, historical;
let candidates = [], history = [], partition = [], rankings = [], utilityRows = [];
let draft, past = null, selected = -1, version = 0, token = 0, nextPreview = false;
let goal = 'bits', hard = false, limit = 5, pointValues = presets.safe.slice();
let utilityWanted = false, utilityBusy = false;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function status(id, message = '', error = false) {
  $(id).textContent = message;
  $(id).classList.toggle('error', error);
}

function makeWorker(onMessage) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({data}) => onMessage(data);
  worker.onerror = event => {
    const text = event.message || 'The browser could not start the analysis worker.';
    status('rank-progress', text, true);
    status('plan-status', text, true);
  };
  worker.postMessage({ type: 'init', words: engine.words });
  return worker;
}

function rankMessage(data) {
  if (data.version !== version) return;
  if (data.kind === 'progress') {
    status('rank-progress', `Scoring legal guesses… ${Math.round(100 * data.progress)}%`);
  }
  if (data.kind === 'rank') {
    rankings = data.rankings;
    status('rank-progress');
    if (!history.length) renderOpeningFive();
    if (nextPreview && rankings.length && past === null) setDraft(rankings[0].id, true);
    nextPreview = false;
    renderRanks();
    if (utilityWanted) requestUtility();
  }
  if (data.kind === 'error') status('rank-progress', data.message, true);
}

function strategyMessage(data) {
  if (data.version !== version || data.token !== token) return;
  switch (data.kind) {
    case 'utility':
      utilityBusy = false;
      utilityRows = data.rows;
      status('utility-status', `${fmt(data.rows.length)} next guesses scored for points.`);
      if (goal === 'utility') status('rank-progress');
      renderRanks();
      renderComparison(data.bits, data.rows[0]);
      break;
    case 'plans':
      status('plan-status');
      renderPlans(data.plans);
      break;
    case 'prefix':
      status('plan-status');
      renderPrefix(data);
      break;
    case 'planProgress':
      status('plan-status', `Opening lengths checked: ${data.completed} of ${data.total}.`);
      break;
    case 'error':
      utilityBusy = false;
      status(data.type === 'utility' ? 'utility-status' : 'plan-status', data.message, true);
      if (data.type === 'utility') status('rank-progress', data.message, true);
      break;
  }
}

function turn() { return history.length + 1; }
function finished() { return turn() > 6 || history.at(-1)?.code === SOLVED; }
function utilities() { return [0, Math.max(...pointValues), ...pointValues]; }
function draftMarks() { return history[past]?.code === undefined ? draft.marks : decode(history[past].code); }
function previewId() { return history[past]?.id ?? draft.id; }
function previewCandidates() { return history[past]?.before ?? candidates; }

function clueBadge(code, word = '●●●●●', size = 'tiny') {
  const wrap = node('span', undefined, 'marks');
  const pattern = decode(code);
  wrap.setAttribute('aria-label', pattern.map(i => marks[i]).join(', '));
  [...word].forEach((letter, i) => {
    const mark = node('span', letter, `mark ${size}`);
    mark.dataset.mark = pattern[i];
    mark.setAttribute('aria-hidden', 'true');
    wrap.append(mark);
  });
  return wrap;
}

function setDraft(id, preserveStatus = false) {
  draft = { id, marks: [0, 0, 0, 0, 0] };
  past = null;
  $('guess').value = engine.words[id].toUpperCase();
  if (!preserveStatus) status('lab-status');
  renderField();
  renderRanks();
}

function showLive() {
  past = null;
  status('lab-status');
  $('guess').value = engine.words[draft.id].toUpperCase();
  renderField();
}

function renderField() {
  const id = previewId();
  const set = previewCandidates();
  const split = engine.inspect(id, set);
  $('remaining').textContent = fmt(set.length);
  $('remaining-label').textContent = past === null ? 'Possible words' : 'Words before clue';
  $('bits').textContent = fixed(split.bits);
  $('group-count').textContent = fmt(split.groups);
  partition = split.buckets.map((members, code) => ({members, code})).filter(group => group.members.length)
    .sort((a, b) => b.members.length - a.members.length || a.code - b.code);
  selected = past === null ? -1 : history[past].code;
  map.set(partition);
  if (past !== null) map.highlight(selected);
  $('plot-summary').textContent = past === null ? `${split.groups} clue groups. The biggest holds ${fmt(split.max)} ${split.max === 1 ? 'word' : 'words'}. Hover or tap to name a dot.` : `Guess ${past + 1} left ${fmt(history[past].after.length)} ${history[past].after.length === 1 ? 'word' : 'words'}. Its group is highlighted.`;
  renderClue();
  renderHistory();
  if (!$('group-detail').hidden) renderGroups();
}

function renderClue() {
  const word = engine.words[previewId()].toUpperCase();
  const pattern = draftMarks();
  $('clue').replaceChildren(...[...word].map((letter, i) => {
    const button = node('button', letter, 'mark');
    button.type = 'button';
    button.dataset.mark = pattern[i];
    button.dataset.index = i;
    button.setAttribute('aria-label', `${letter}, position ${i + 1}: ${marks[pattern[i]]}. Activate to change.`);
    button.disabled = past !== null || finished();
    return button;
  }));
  const allowed = past === null && !finished() && (!hard || candidates.includes(draft.id));
  $('apply').disabled = !allowed;
  $('apply').title = !allowed && hard && !candidates.includes(draft.id) ? 'Hard mode requires a remaining answer.' : '';
}

function renderHistory() {
  const trail = $('trail');
  trail.replaceChildren();
  history.forEach((step, i) => {
    const button = node('button', `${i + 1} · ${engine.words[step.id].toUpperCase()}`, 'trail-node');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(past === i));
    button.append(clueBadge(step.code), node('span', fmt(step.after.length)));
    button.title = `${fixed(Math.log2(step.before.length / step.after.length))} bits from this clue`;
    button.onclick = () => {
      if (past === i) showLive();
      else {
        past = i;
        status('lab-status', `Reviewing guess ${i + 1}. Return to live to record another clue.`);
        $('guess').value = engine.words[step.id].toUpperCase();
        renderField();
      }
    };
    trail.append(button);
  });
  if (past !== null) {
    const live = node('button', 'Return to live', 'text-button');
    live.type = 'button';
    live.onclick = showLive;
    trail.append(live);
  }
  $('undo').disabled = history.length === 0;
}

function renderGroups(wordId) {
  const wordList = $('candidate-list');
  const groupList = $('group-list');
  const code = selected < 0 ? partition[0]?.code : selected;
  const group = partition.find(group => group.code === code);
  groupList.replaceChildren(...partition.map(group => {
    const button = node('button', undefined, 'group-btn');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(group.code === code));
    button.append(clueBadge(group.code), node('span', fmt(group.members.length)));
    button.title = `${decode(group.code).map(i => marks[i]).join(', ')} · ${fmt(group.members.length)} words`;
    button.onclick = () => selectGroup(group.code);
    return button;
  }));
  wordList.replaceChildren();
  if (group) {
    const words = document.createDocumentFragment();
    group.members.forEach(id => {
      const option = node('option', engine.words[id].toUpperCase());
      option.value = id;
      words.append(option);
    });
    wordList.append(words);
    if (wordId !== undefined) wordList.value = wordId;
  }
  $('use-group').disabled = !group || past !== null || finished();
}

function selectGroup(code, id) {
  selected = code;
  map.highlight(code);
  $('group-detail').hidden = false;
  $('show-groups').setAttribute('aria-expanded', 'true');
  renderGroups(id);
}

function submitClue() {
  if (finished() || past !== null) return;
  const entered = engine.ids.get($('guess').value.trim().toLowerCase());
  if (entered !== draft.id) {
    status('lab-status', 'Preview the word you typed before applying its clue.', true);
    return;
  }
  if (hard && !candidates.includes(draft.id)) {
    status('lab-status', 'Choose a remaining answer to record a clue in Hard mode.', true);
    return;
  }
  const code = encode(draft.marks);
  const after = engine.partition(draft.id, candidates)[code];
  if (!after.length) {
    map.highlight(-1);
    status('lab-status', 'No words fit that clue. Check the marks and the starting pool.', true);
    return;
  }
  const before = candidates;
  history.push({ id: draft.id, code, before, after });
  candidates = after;
  nextPreview = !finished();
  renderField();
  const gained = fixed(Math.log2(before.length / after.length));
  status('lab-status', code === SOLVED ? `Solved on guess ${history.length}.` : `${fmt(after.length)} ${after.length === 1 ? 'word remains' : 'words remain'} · ${gained} bits from that clue${finished() ? ' · six guesses recorded' : ''}.`);
  rerank();
}

function changePool() {
  candidates = $('universe').value === 'classic' ? historical : engine.all;
  history = [];
  nextPreview = false;
  setDraft(engine.ids.get('slate'));
  rerank();
}

function rerank() {
  version++;
  rankings = [];
  utilityRows = [];
  utilityBusy = false;
  strategyWorker?.terminate();
  strategyWorker = null;
  invalidateStrategy();
  renderRanks();
  if (finished()) {
    status('rank-progress', 'This clue trail is complete. Undo a clue or reset to explore another path.');
    return;
  }
  status('rank-progress', 'Scoring legal guesses…');
  const key = [$('universe').value, hard, ...history.map(step => `${step.id}/${step.code}`)].join('|');
  rankWorker.postMessage({ type: 'rank', version, key, candidates, hard });
}

function renderRanks() {
  const utility = goal === 'utility';
  const rows = utility ? utilityRows : rankings;
  const search = $('search').value.trim().toLowerCase();
  const leader = rows[0];
  const list = $('ranks');
  list.replaceChildren();
  $('metric-label').textContent = utility ? 'POINTS' : 'BITS';
  $('rank-context').textContent = utility ? 'Expected points for the guesses tested.' : `Guess ${Math.min(6, turn())} · Average bits gained from the clue.`;
  const matching = [];
  let matches = 0;
  rows.forEach((entry, i) => {
    if (!search || engine.words[entry.id].includes(search)) {
      matches++;
      if (matching.length < limit) matching.push({entry, i});
    }
  });
  for (const { entry, i } of matching) {
    const value = utility ? entry.value : entry.bits;
    const top = utility ? leader.value : leader.bits;
    const button = node('button', undefined, 'rank-row');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(previewId() === entry.id));
    const word = engine.words[entry.id].toUpperCase();
    const bar = node('span', undefined, 'rank-bar');
    const fill = node('i');
    fill.style.width = `${top ? 100 * value / top : 0}%`;
    bar.append(fill);
    button.append(node('span', fmt(i + 1), 'rank-no'), node('span', word, 'rank-word'), bar, node('span', fixed(value), 'rank-value'));
    button.title = `${word} · ${fmt(entry.groups)} clue groups · ${fmt(entry.max)} words in the largest group`;
    button.onclick = () => setDraft(entry.id);
    const li = node('li');
    li.append(button);
    list.append(li);
  }
  if (rows.length && !matching.length) list.append(node('li', utility ? 'No scored word matches.' : 'No ranked word matches.', 'empty'));
  $('export').disabled = !rows.length;
  $('more').disabled = matches <= limit;
}

function renderOpeningFive() {
  const opening = $('opening-five');
  const pool = $('universe').value === 'full' ? 'accepted-guess pool' : 'historical answer pool';
  $('opening-context').textContent = `Ranked by average bits for the ${pool}, with every word equally likely. ${hard ? 'Hard mode.' : 'Regular mode.'}`;
  const best = rankings.slice(0, 5);
  const smallestMax = Math.min(...best.map(entry => entry.max));
  const mostGroups = Math.max(...best.map(entry => entry.groups));
  const leastExpected = Math.min(...best.map(entry => entry.expected));
  opening.replaceChildren(...best.map((entry, i) => {
    const word = engine.words[entry.id].toUpperCase();
    let reason = `${fmt(entry.groups)} groups. The clue leaves ${Math.round(entry.expected)} words on average.`;
    if (i === 0) reason = `The most bits overall, spread across ${fmt(entry.groups)} groups.`;
    else if (entry.max === smallestMax) reason = `Its biggest group holds ${fmt(entry.max)} words, the smallest worst case of these five.`;
    else if (entry.expected === leastExpected) reason = `It leaves ${Math.round(entry.expected)} words on average, the fewest of these five.`;
    else if (entry.groups === mostGroups) reason = `Its ${fmt(entry.groups)} clue groups are the most of these five.`;
    const item = node('li');
    item.append(node('strong', word), document.createTextNode(` · ${fixed(entry.bits)} bits. ${reason}`));
    return item;
  }));
}

function clearComparison() {
  $('comparison').replaceChildren(node('p', 'Compare strategies to see the share solved on each turn.', 'empty'));
}

function invalidateStrategy() {
  utilityRows = [];
  utilityBusy = false;
  clearComparison();
  $('plan-result').replaceChildren();
  status('plan-status');
  status('utility-status');
}

function sendStrategy(type, payload) {
  if (!rankings.length || finished()) {
    status(type === 'utility' ? 'utility-status' : 'plan-status', finished() ? 'Reset or undo a clue to compare strategies.' : 'The guess rankings are still loading.');
    return false;
  }
  if (strategyWorker) strategyWorker.terminate();
  if (utilityBusy && type !== 'utility') {
    utilityBusy = false;
    status('utility-status', 'Run the comparison to update the points.');
    if (goal === 'utility') status('rank-progress', 'Run Compare strategies to see the points rankings.');
  }
  if (type === 'utility' && $('plan-status').textContent) status('plan-status');
  strategyWorker = makeWorker(strategyMessage);
  strategyWorker.postMessage({ type: 'rank', version, candidates, hard, cached: rankings });
  strategyWorker.postMessage({ type, version, token: ++token, turn: turn(), utility: utilities(), ...payload });
  return true;
}

function requestUtility() {
  utilityWanted = true;
  if (sendStrategy('utility', { extra: [draft.id] })) {
    utilityBusy = true;
    status('utility-status', 'Counting solve turns for both strategies…');
    if (goal === 'utility') status('rank-progress', 'Scoring expected points…');
  }
}

function outcome(title, distribution, value) {
  const box = node('div', undefined, 'outcome');
  const heading = node('p', undefined, 'outcome-title');
  heading.append(node('strong', title), document.createTextNode(' · '), node('output', `${fixed(value)} expected points`));
  const bar = node('div', undefined, 'outcome-bar');
  bar.setAttribute('aria-hidden', 'true');
  const legend = node('div', undefined, 'outcome-text');
  for (let step = 1; step <= 7; step++) {
    if (step < turn()) continue;
    const count = distribution[step];
    const share = pct(count, candidates.length);
    const label = step === 7 ? 'Miss' : `Turn ${step}`;
    const color = step === 7 ? 'var(--miss-ink)' : `var(--dot-${(step - 1) % 8})`;
    if (count) {
      const part = node('span');
      part.style.width = `${100 * count / candidates.length}%`;
      part.style.background = color;
      part.title = `${label} · ${share}`;
      bar.append(part);
    }
    const key = node('span');
    const swatch = node('i');
    swatch.style.background = color;
    key.append(swatch, document.createTextNode(`${label} ${share}`));
    legend.append(key);
  }
  box.append(heading, bar, legend);
  return box;
}

function renderComparison(info, utility) {
  if (!utility) return;
  const title = row => engine.words[row.id].toUpperCase();
  $('comparison').replaceChildren(
    outcome(`Most bits first · ${title(info)}`, info.distribution, info.value),
    outcome(`Most points tested · ${title(utility)}`, utility.distribution, utility.value),
    node('p', `Solved by six: ${pct(candidates.length - info.distribution[7], candidates.length)} using bits and ${pct(candidates.length - utility.distribution[7], candidates.length)} using points.`, 'subtle')
  );
}

function planSpark(timeline) {
  const spark = node('span', undefined, 'spark');
  spark.setAttribute('aria-hidden', 'true');
  const max = Math.max(1, ...timeline.map(stage => stage.bits));
  timeline.forEach(stage => {
    const bit = node('i');
    bit.style.height = `${Math.max(2, 17 * stage.bits / max)}px`;
    spark.append(bit);
  });
  return spark;
}

function renderPlans(plans) {
  const table = node('table', undefined, 'plan-table');
  const header = table.createTHead().insertRow();
  ['Guesses', hard ? 'Start, then adapt' : 'Try in order', 'Total bits', 'Expected points', 'After one more', 'By six'].forEach(label => {
    const th = node('th', label);
    th.scope = 'col';
    header.append(th);
  });
  const body = table.createTBody();
  plans.forEach((plan, i) => {
    if (!plan) return;
    const row = body.insertRow();
    const name = plan.prefix.map(id => engine.words[id].toUpperCase()).join(' · ');
    row.insertCell().textContent = i + 1;
    row.insertCell().textContent = name;
    const bits = row.insertCell();
    bits.append(planSpark(plan.timeline), document.createTextNode(fixed(plan.timeline.at(-1).bits)));
    bits.title = plan.timeline.map((stage, j) => `After ${j + 1}: ${fixed(stage.bits)} bits`).join(' · ');
    row.insertCell().textContent = fixed(plan.value);
    const nextTurn = turn() + i + 1;
    row.insertCell().textContent = nextTurn <= 6 ? `${pct(plan.distribution.slice(0, nextTurn + 1).reduce((a, b) => a + b, 0), candidates.length)} by ${nextTurn}` : '—';
    row.insertCell().textContent = pct(candidates.length - plan.distribution[7], candidates.length);
  });
  const label = `${goal === 'utility' ? 'Highest points' : 'Most bits'} found · ${hard ? 'adaptive Hard' : 'fixed Regular'} plans`;
  $('plan-result').replaceChildren(node('p', label, 'subtle'), table);
}

function renderPrefix({ bits, value, score }) {
  const last = value.timeline.at(-1);
  const targetTurn = turn() + value.timeline.length;
  const byTarget = targetTurn <= 6 ? ` After one more guess (turn ${targetTurn}), ${pct(value.distribution.slice(0, targetTurn + 1).reduce((a, b) => a + b, 0), candidates.length)} are solved with points-guided follow-ups.` : '';
  const splits = node('p');
  splits.append(planSpark(value.timeline), document.createTextNode(`After each opening guess: ${value.timeline.map(stage => fixed(stage.bits)).join(' → ')} bits. The last step has ${fmt(last.groups)} groups, including solved words.${byTarget}`));
  $('plan-result').replaceChildren(splits,
    outcome('Your plan + bits-guided guesses', bits.distribution, points(bits.distribution, utilities()) / candidates.length),
    outcome('Your plan + points-guided guesses', value.distribution, score)
  );
  if (hard && value.fallback) $('plan-result').append(node('p', `For ${pct(value.fallback, candidates.length)} of the answers, a written guess stopped fitting the clues. Those runs switched to adaptive guesses.`, 'subtle'));
}

function selectGoal(next) {
  goal = next;
  limit = 5;
  document.querySelectorAll('[data-goal]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.goal === goal)));
  renderRanks();
  if (goal === 'utility' && !utilityRows.length && !utilityBusy) requestUtility();
  if (goal === 'bits' && rankings.length) status('rank-progress');
  $('plan-result').replaceChildren();
}

function updatePoints() {
  if (strategyWorker) {
    strategyWorker.terminate();
    strategyWorker = null;
    token++;
  }
  invalidateStrategy();
  renderRanks();
  if (goal === 'utility') status('rank-progress', 'Run Compare strategies to update the scores.');
}

function bind() {
  $('universe').onchange = changePool;
  $('draft-form').onsubmit = event => {
    event.preventDefault();
    const id = engine.ids.get($('guess').value.trim().toLowerCase());
    if (id === undefined) {
      status('lab-status', 'That five-letter word is outside the accepted-guess list.', true);
      return;
    }
    nextPreview = false;
    setDraft(id);
    if (hard && !candidates.includes(id)) status('lab-status', 'This preview is outside the remaining answers. Hard mode requires a remaining answer.');
  };
  $('guess').oninput = () => { nextPreview = false; };
  $('clue').onclick = event => {
    const button = event.target.closest('[data-index]');
    if (!button || past !== null) return;
    const i = Number(button.dataset.index);
    draft.marks[i] = (draft.marks[i] + 1) % 3;
    button.dataset.mark = draft.marks[i];
    button.setAttribute('aria-label', `${button.textContent}, position ${i + 1}: ${marks[draft.marks[i]]}. Activate to change.`);
    const code = encode(draft.marks);
    const group = partition.find(group => group.code === code);
    selected = group ? code : -1;
    map.highlight(selected);
    status('lab-status', group ? `${fmt(group.members.length)} ${group.members.length === 1 ? 'word would match' : 'words would match'} this clue.` : 'No words match this clue.');
    if (!$('group-detail').hidden) renderGroups();
  };
  $('apply').onclick = submitClue;
  $('show-groups').onclick = () => {
    const open = $('group-detail').hidden;
    $('group-detail').hidden = !open;
    $('show-groups').setAttribute('aria-expanded', String(open));
    if (open) renderGroups();
  };
  $('use-group').onclick = () => {
    const group = selected < 0 ? partition[0] : partition.find(group => group.code === selected);
    if (group && past === null) {
      draft.marks = decode(group.code);
      renderClue();
      status('lab-status', `Copied a clue matching ${fmt(group.members.length)} ${group.members.length === 1 ? 'word' : 'words'}.`);
    }
  };
  $('undo').onclick = () => {
    const step = history.pop();
    if (!step) return;
    candidates = step.before;
    setDraft(step.id);
    draft.marks = decode(step.code);
    renderClue();
    status('lab-status', 'Last clue undone.');
    rerank();
  };
  $('reset').onclick = changePool;
  $('example').onclick = () => {
    changePool();
    draft.marks = decode(feedback('slate', 'grace'));
    submitClue();
  };
  $('search').oninput = () => { limit = 5; renderRanks(); };
  $('more').onclick = () => { limit += 20; renderRanks(); };
  $('export').onclick = () => {
    const rows = goal === 'utility' ? utilityRows : rankings;
    const csv = ['rank,word,bits,clue_groups,largest_group,expected_words,possible_answer,expected_points', ...rows.map((row, i) =>
      `${i + 1},${engine.words[row.id]},${row.bits},${row.groups},${row.max},${row.expected},${Boolean(row.hit)},${row.value ?? ''}`)].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = node('a');
    link.href = url;
    link.download = `split-theory-${goal}-guess-${turn()}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  document.querySelectorAll('[data-goal]').forEach(button => button.onclick = () => selectGoal(button.dataset.goal));
  document.querySelectorAll('[data-rule]').forEach(button => button.onclick = () => {
    const next = button.dataset.rule === 'hard';
    if (next === hard) return;
    hard = next;
    document.querySelectorAll('[data-rule]').forEach(rule => rule.setAttribute('aria-pressed', String((rule.dataset.rule === 'hard') === hard)));
    $('plan-rules').textContent = hard ? 'Hard mode checks each written word against the clues. If it no longer fits, the rest of that run adapts.' : 'Regular mode tries the written words in order until solved.';
    if (hard && !candidates.includes(draft.id)) nextPreview = true;
    renderClue();
    rerank();
  });
  const fields = [];
  for (let i = 2; i <= 6; i++) {
    const label = node('label', `Guess ${i}`, 'control-label');
    const input = node('input');
    input.type = 'number';
    input.min = 0;
    input.max = 1000000;
    input.step = 'any';
    input.value = pointValues[i - 2];
    input.oninput = () => {
      pointValues = fields.map(field => Math.min(1000000, Math.max(0, Number(field.value) || 0)));
      document.querySelectorAll('[data-preset]').forEach(preset => preset.setAttribute('aria-pressed', 'false'));
      updatePoints();
    };
    input.onblur = () => { input.value = pointValues[i - 2]; };
    label.append(input);
    fields.push(input);
    $('utilities').append(label);
  }
  document.querySelectorAll('[data-preset]').forEach(button => button.onclick = () => {
    pointValues = presets[button.dataset.preset].slice();
    fields.forEach((input, i) => { input.value = pointValues[i]; });
    document.querySelectorAll('[data-preset]').forEach(preset => preset.setAttribute('aria-pressed', String(preset === button)));
    updatePoints();
  });
  $('compare').onclick = requestUtility;
  $('find-plans').onclick = () => {
    const length = Math.min(7 - turn(), Number($('plan-turns').value));
    $('plan-result').replaceChildren();
    if (sendStrategy('plans', { length, policy: goal })) status('plan-status', 'Searching opening plans…');
  };
  $('prefix-form').onsubmit = event => {
    event.preventDefault();
    const sequence = $('prefix').value.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
    const max = Math.max(0, Math.min(4, 7 - turn()));
    if (!sequence.length || sequence.length > max) {
      status('plan-status', max ? `Enter one to ${max} opening words.` : 'Reset or undo a clue to test an opening.', true);
      return;
    }
    const prefix = sequence.map(word => engine.ids.get(word));
    if (prefix.includes(undefined)) {
      status('plan-status', `${sequence[prefix.indexOf(undefined)].toUpperCase()} is outside the accepted-guess list.`, true);
      return;
    }
    $('plan-result').replaceChildren();
    if (sendStrategy('prefix', { prefix })) status('plan-status', 'Testing your words against every possible answer…');
  };
}

function configureTheme() {
  const preference = matchMedia('(prefers-color-scheme: dark)');
  let setting;
  try { setting = localStorage.getItem('split-theory.theme'); } catch { /* Storage is optional. */ }
  function update() {
    const theme = setting || (preference.matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    $('theme').setAttribute('aria-label', `Use ${theme === 'dark' ? 'light' : 'dark'} theme`);
    map?.recolor();
  }
  preference.addEventListener('change', update);
  $('theme').onclick = () => {
    setting = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('split-theory.theme', setting); } catch { /* Storage is optional. */ }
    update();
  };
  update();
}

async function dictionary(filename) {
  const response = await fetch(new URL(`./data/${filename}`, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${filename}.`);
  return (await response.text()).trim().split(/\s+/);
}

async function start() {
  drawHero();
  configureTheme();
  $('repeat-demo').append(clueBadge(feedback('eerie', 'serve'), 'EERIE', 'small'));
  const [words, classic] = await Promise.all([dictionary('guesses.txt'), dictionary('answers.txt')]);
  engine = getEngine(words.sort());
  historical = classic.map(word => engine.ids.get(word)).sort((a, b) => a - b);
  if (historical.includes(undefined)) throw new Error('The answer list and guess list do not agree.');
  rankWorker = makeWorker(rankMessage);
  map = dotMap(engine.words, selectGroup);
  bind();
  changePool();
}

start().catch(error => {
  status('lab-status', `${error.message} Open the site through a local server or GitHub Pages.`, true);
  status('rank-progress', 'The word data could not be opened.', true);
});
