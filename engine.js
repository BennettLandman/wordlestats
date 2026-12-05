export const PATTERNS = 243;
export const SOLVED = 242;
export const POWERS = [1, 3, 9, 27, 81];
export const decode = code => POWERS.map(power => Math.floor(code / power) % 3);
export const encode = marks => marks.reduce((code, mark, i) => code + mark * POWERS[i], 0);

export function feedback(probe, answer) {
  let used = 0;
  let code = 0;
  for (let i = 0; i < 5; i++) {
    if (probe[i] === answer[i]) {
      used |= 1 << i;
      code += 2 * POWERS[i];
    }
  }
  if (used === 31) return SOLVED;
  for (let i = 0; i < 5; i++) {
    if (probe[i] === answer[i]) continue;
    for (let j = 0; j < 5; j++) {
      if (!(used & (1 << j)) && probe[i] === answer[j]) {
        used |= 1 << j;
        code += POWERS[i];
        break;
      }
    }
  }
  return code;
}

export function getEngine(words) {
  const ids = new Map(words.map((word, id) => [word, id]));
  const letters = words.map(word => Uint8Array.from(word, letter => letter.charCodeAt(0) - 97));
  const all = words.map((_, id) => id);
  const logs = Float64Array.from({ length: words.length + 1 }, (_, n) => n ? Math.log2(n) : 0);
  const tables = new Map();

  // A fixed-size cache keeps long sessions from building an N × N table.
  function row(id) {
    if (tables.has(id)) {
      const codes = tables.get(id);
      tables.delete(id);
      tables.set(id, codes);
      return codes;
    }
    const codes = Uint8Array.from(letters, answer => feedback(letters[id], answer));
    if (tables.size >= 960) tables.delete(tables.keys().next().value);
    tables.set(id, codes);
    return codes;
  }

  function partition(id, candidates) {
    const codes = candidates.length >= 100 ? row(id) : tables.get(id);
    const probe = letters[id];
    const buckets = Array.from({ length: PATTERNS }, () => []);
    for (const answer of candidates) {
      const code = codes ? codes[answer] : feedback(probe, letters[answer]);
      buckets[code].push(answer);
    }
    return buckets;
  }

  function summary(counts, n) {
    let weightedLog = 0;
    let squares = 0;
    let groups = 0;
    let max = 0;
    for (const count of counts) {
      if (!count) continue;
      groups++;
      weightedLog += count * logs[count];
      squares += count * count;
      max = Math.max(max, count);
    }
    return { bits: n ? logs[n] - weightedLog / n : 0, expected: n ? squares / n : 0,
      groups, max, hit: counts[SOLVED] };
  }

  function countsFor(id, candidates, counts, occupied) {
    counts.fill(0);
    const codes = tables.get(id);
    const probe = letters[id];
    if (!occupied) {
      if (codes) for (const answer of candidates) counts[codes[answer]]++;
      else for (const answer of candidates) counts[feedback(probe, letters[answer])]++;
      return 0;
    }
    let length = 0;
    for (const answer of candidates) {
      const code = codes ? codes[answer] : feedback(probe, letters[answer]);
      if (!counts[code]++) occupied[length++] = code;
    }
    return length;
  }

  function rank(candidates, pool, progress = () => {}) {
    const counts = new Uint16Array(PATTERNS);
    const results = pool.map((id, index) => {
      countsFor(id, candidates, counts);
      if (index % 1000 === 0) progress(index / pool.length);
      return { id, ...summary(counts, candidates.length) };
    });
    return results.sort(compareBits);
  }

  function compareBits(a, b) {
    const delta = b.bits - a.bits;
    return Math.abs(delta) > 1e-11 ? delta : b.hit - a.hit || a.id - b.id;
  }

  function inspect(id, candidates) {
    const buckets = partition(id, candidates);
    return { buckets, ...summary(buckets.map(group => group.length), candidates.length) };
  }

  function scout(leaves, skip, coverageGoal) {
    // Even sampling across the whole field gives large branches their fair share.
    const sampled = [];
    const total = leaves.reduce((size, leaf) => size + leaf.members.length, 0);
    const step = Math.max(1, total / (coverageGoal ? 800 : 640));
    let next = step / 2;
    let offset = 0;
    let group = 0;
    for (const leaf of leaves) {
      const end = offset + leaf.members.length;
      if (!leaf.solved && leaf.members.length > 1) {
        let used = false;
        while (next < end) {
          used = true;
          const id = leaf.members[Math.floor(next - offset)];
          sampled.push({ answer: letters[id], id, base: group * PATTERNS });
          next += step;
        }
        if (used) group++;
      }
      if (next < end) next += Math.ceil((end - next) / step) * step;
      offset = end;
    }
    if (!sampled.length) return [];
    const counts = new Uint16Array(group * PATTERNS);
    const seen = new Uint32Array(sampled.length);
    const ranked = [];
    for (const id of all) {
      if (skip.includes(id)) continue;
      let size = 0;
      const probe = letters[id];
      const cached = tables.get(id);
      for (const item of sampled) {
        const code = cached ? cached[item.id] : feedback(probe, item.answer);
        const bin = item.base + code;
        if (!counts[bin]++) seen[size++] = bin;
      }
      let residual = 0;
      for (let i = 0; i < size; i++) {
        const bin = seen[i];
        const count = counts[bin];
        residual += count * logs[count];
        counts[bin] = 0;
      }
      ranked.push({ id, index: (coverageGoal ? size * .65 : 0) - residual / (coverageGoal ? 4 : 1) });
    }
    ranked.sort((a, b) => b.index - a.index || a.id - b.id);
    return ranked.slice(0, 28).map(item => item.id);
  }

  return { words, ids, all, logs, rank, partition, inspect, compareBits, row, countsFor, summary, scout };
}

export function points(distribution, utility) {
  return distribution.reduce((total, count, turn) => total + count * (utility[turn] || 0), 0);
}

export function model(engine, candidates, rankings, { hard, utility }) {
  const priority = rankings.slice(0, 16).map(item => item.id);
  const memo = new Map();
  const leaders = new Map();
  const regularBeams = new Map();
  const counts = new Uint16Array(PATTERNS);
  const occupied = new Uint8Array(PATTERNS);
  const monotone = utility.slice(2).every((value, index) => value <= utility[index + 1]);
  const emptyDistribution = () => Array(8).fill(0); // 7 represents a miss by six.

  function poolFor(group) {
    if (group.length === 1) return group;
    const sample = group.length <= 32 ? group : Array.from({length: 32}, (_, i) => group[Math.floor(i * group.length / 32)]);
    return hard ? sample : [...new Set([...sample, ...priority])];
  }

  // Try each remaining answer in turn as a quick guide for choosing a continuation.
  const projected = Array.from({ length: 7 }, (_, turn) => Array.from({ length: 7 }, (_, size) => {
    let total = 0;
    for (let next = turn + 1; next <= 6 && next - turn <= size; next++) total += utility[next];
    return total;
  }));

  function choose(group, turn, policy) {
    // On the last turn, every possible answer gives a 1 / group size chance.
    if (group.length === 1 || turn === 6 || (group.length <= 2 && (policy === 'bits' || monotone))) return { id: group[0], buckets: engine.partition(group[0], group) };
    const key = `${policy}:${policy === 'utility' ? turn : ''}:${group.join(',')}`;
    let id = leaders.get(key);
    if (id !== undefined) return { id, buckets: engine.partition(id, group) };
    let best;
    let bestValue = -Infinity;
    for (const probe of poolFor(group)) {
      const length = engine.countsFor(probe, group, counts, occupied);
      let weightedLog = 0;
      let projectedPoints = counts[SOLVED] * utility[turn];
      for (let i = 0; i < length; i++) {
        const code = occupied[i];
        const size = counts[code];
        weightedLog += size * engine.logs[size];
        if (policy === 'utility' && code !== SOLVED) projectedPoints += projected[turn][Math.min(size, 6)];
      }
      const option = { id: probe, bits: engine.logs[group.length] - weightedLog / group.length, hit: counts[SOLVED] };
      const value = policy === 'utility' ? projectedPoints : option.bits;
      if (value > bestValue + 1e-11 || (Math.abs(value - bestValue) <= 1e-11 &&
          (!best || engine.compareBits(option, best) < 0))) {
        best = option;
        bestValue = value;
      }
    }
    id = best.id;
    if (leaders.size >= 32000) leaders.clear();
    leaders.set(key, id);
    return { id, buckets: engine.partition(id, group) };
  }

  function finish(group, turn, policy, prefix = [], forced) {
    const result = emptyDistribution();
    if (!group.length) return result;
    if (turn > 6) {
      result[7] = group.length;
      return result;
    }
    const key = prefix.length || forced !== undefined ? null : `${policy}:${turn}:${group.join(',')}`;
    if (key && memo.has(key)) return memo.get(key);
    const scheduled = forced ?? prefix[0];
    let item;
    if (scheduled !== undefined && (!hard || group.includes(scheduled))) {
      item = engine.inspect(scheduled, group);
    } else {
      prefix = [];
      item = choose(group, turn, policy);
    }
    result[turn] = item.buckets[SOLVED].length;
    if (turn === 6) result[7] = group.length - result[turn];
    else for (let code = 0; code < SOLVED; code++) {
      const bucket = item.buckets[code];
      if (!bucket.length) continue;
      const followUp = finish(bucket, turn + 1, policy, prefix.slice(1));
      followUp.forEach((count, step) => { result[step] += count; });
    }
    if (key) {
      if (memo.size >= 65000) memo.clear();
      memo.set(key, result);
    }
    return result;
  }

  const indexed = new Map(rankings.map(item => [item.id, item]));
  function evaluate(id, turn, policy) {
    const distribution = finish(candidates, turn, policy, [], id);
    return { ...(indexed.get(id) || engine.inspect(id, candidates)), id, distribution,
      value: points(distribution, utility) / candidates.length };
  }

  function rankUtility(turn, extra = []) {
    const n = candidates.length;
    if (turn >= 5) return rankings.map(item => {
      const distribution = emptyDistribution();
      distribution[turn] = item.hit;
      if (turn === 5) distribution[6] = item.groups - item.hit;
      distribution[7] = n - distribution[5] - distribution[6];
      return { ...item, distribution, value: points(distribution, utility) / n };
    }).sort(compareUtility);
    if (utility.slice(turn + 2).every(value => value === 0)) {
      const rows = rankings.map(item => ({ ...item,
        value: (item.hit * utility[turn] + (item.groups - item.hit) * utility[turn + 1]) / n })).sort(compareUtility);
      rows[0].distribution = evaluate(rows[0].id, turn, 'utility').distribution;
      return rows;
    }
    const coverage = rankings.slice().sort((a, b) => b.groups - a.groups || engine.compareBits(a, b));
    const possible = rankings.filter(item => item.hit);
    const pool = rankings.length <= 50 ? rankings.map(item => item.id) : [...new Set([
      ...rankings.slice(0, 18), ...coverage.slice(0, 14), ...possible.slice(0, 14),
      ...extra.map(id => indexed.get(id)).filter(Boolean)
    ].map(item => item.id))];
    return pool.map(id => evaluate(id, turn, 'utility')).sort(compareUtility);
  }

  function compareUtility(a, b) {
    return b.value - a.value || engine.compareBits(a, b);
  }

  function runPrefix(prefix, turn, policy) {
    return { distribution: finish(candidates, turn, policy, prefix), ...prefixSplit(prefix, false, turn, policy) };
  }

  // Track a solved word as its own leaf, even when the written plan has more guesses.
  function prefixSplit(prefix, adaptive = false, turn = 1, policy = 'bits') {
    let groups = [{ members: candidates, solved: false, fallback: false }];
    let fallback = 0;
    const timeline = [];
    for (let index = 0; index < prefix.length; index++) {
      const next = [];
      for (const state of groups) {
        if (state.solved) {
          next.push(state);
          continue;
        }
        const substitute = index > 0 && adaptive || state.fallback || hard && !state.members.includes(prefix[index]);
        if (substitute && !adaptive && !state.fallback) fallback += state.members.length;
        const id = substitute ? choose(state.members, turn + index, policy).id : prefix[index];
        const buckets = engine.partition(id, state.members);
        buckets.forEach((members, code) => {
          if (members.length) next.push({ members, solved: code === SOLVED, fallback: substitute });
        });
      }
      groups = next;
      const n = candidates.length;
      const sizes = groups.map(group => group.members.length);
      timeline.push({ bits: engine.logs[n] - sizes.reduce((sum, size) => sum + size * engine.logs[size], 0) / n,
        groups: sizes.length, largest: Math.max(...sizes), solved: groups.reduce((sum, group) => sum + (group.solved ? group.members.length : 0), 0) });
    }
    return { timeline, fallback };
  }

  function findPlans(length, turn, policy) {
    const rows = policy === 'utility' ? rankUtility(turn) : rankings;
    const first = [...new Set([...rows.slice(0, 20), ...rankings.slice(0, 20)].map(item => item.id))];
    if (length === 1) {
      const id = rows[0].id;
      const distribution = finish(candidates, turn, policy, [], id);
      return { prefix: [id], ...prefixSplit([id]), distribution, value: points(distribution, utility) / candidates.length };
    }
    if (hard) {
      return first.map(id => {
        const prefix = Array(length).fill(id);
        const split = prefixSplit(prefix, true, turn, policy);
        const distribution = finish(candidates, turn, policy, [], id);
        return { prefix: [id], ...split, distribution, value: points(distribution, utility) / candidates.length };
      }).sort((a, b) => score(b, policy) - score(a, policy))[0];
    }
    const key = `${policy}:${turn}`;
    const n = candidates.length;
    let levels = regularBeams.get(key);
    if (!levels) {
      const start = { prefix: [], timeline: [], leaves: [{ members: candidates, solved: false }] };
      levels = [[start]];
      regularBeams.set(key, levels);
    }
    const known = [...new Set([...first, ...rankings.slice(0, 24).map(item => item.id)])];
    for (let step = levels.length - 1; step < length; step++) {
      const next = [];
      for (const plan of levels[step]) {
        const probes = step ? [...new Set([...known, ...engine.scout(plan.leaves, plan.prefix, policy === 'utility')])] : first;
        for (const id of probes) {
          if (plan.prefix.includes(id)) continue;
          const prefix = [...plan.prefix, id];
          const codes = engine.row(id);
          const leaves = [];
          let residual = 0;
          let solved = 0;
          let largest = 0;
          for (const leaf of plan.leaves) {
            if (leaf.solved) {
              leaves.push(leaf);
              solved++;
              largest = Math.max(largest, 1);
              continue;
            }
            const split = new Map();
            for (const answer of leaf.members) {
              const code = codes[answer];
              const group = split.get(code);
              if (group) group.push(answer);
              else split.set(code, [answer]);
            }
            for (const [code, members] of split) {
              leaves.push({ members, solved: code === SOLVED });
              const size = members.length;
              residual += size * engine.logs[size];
              largest = Math.max(largest, size);
              if (code === SOLVED) solved++;
            }
          }
          const last = { bits: engine.logs[n] - residual / n, groups: leaves.length, largest, solved };
          const timeline = [...plan.timeline, last];
          const coverage = last.groups - last.solved;
          const early = timeline.reduce((sum, stage, index) => sum + (stage.solved - (timeline[index - 1]?.solved || 0)) * utility[turn + index], 0);
          const proxy = early + coverage * (utility[turn + step + 1] || 0);
          const searchScore = policy === 'utility' ? proxy : last.bits;
          const cutoff = next.at(-1)?.searchScore ?? -Infinity;
          if (next.length < 8 || searchScore > cutoff) {
            next.push({ prefix, timeline, leaves, searchScore });
            next.sort((a, b) => b.searchScore - a.searchScore || score(b, 'bits') - score(a, 'bits'));
            if (next.length > 8) next.pop();
          }
        }
      }
      levels.push(next);
    }
    return levels[length].map(plan => {
      const distribution = finish(candidates, turn, policy, plan.prefix);
      return { prefix: plan.prefix, timeline: plan.timeline, distribution, value: points(distribution, utility) / n };
    }).sort((a, b) => score(b, policy) - score(a, policy))[0];
  }

  function score(plan, policy) {
    return policy === 'utility' ? plan.value : plan.timeline.at(-1)?.bits || 0;
  }

  return { evaluate, rankUtility, runPrefix, findPlans };
}
