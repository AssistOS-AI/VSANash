import { makeDeterministicRng, shuffleInPlace } from "../util/random.mjs";

function randInt(rng, n) {
  return Math.floor(rng() * n);
}

function pick(rng, array) {
  return array[randInt(rng, array.length)];
}

function factId(i) {
  return `f${String(i).padStart(7, "0")}`;
}

function buildQueriesFromFacts(facts) {
  const keyToAnswers = new Map();
  for (const f of facts) {
    const key = `${f.s}\0${f.r}`;
    let set = keyToAnswers.get(key);
    if (!set) {
      set = new Set();
      keyToAnswers.set(key, set);
    }
    set.add(f.o);
  }
  let q = 0;
  return [...keyToAnswers.entries()].map(([key, answersSet]) => {
    const [s, r] = key.split("\0");
    return { q_id: `q${String(q++).padStart(7, "0")}`, s, r, answers: [...answersSet] };
  });
}

function makeZipfSampler(n, s, rng) {
  const weights = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = 1 / ((i + 1) ** s);
    weights[i] = w;
    sum += w;
  }
  const cdf = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += weights[i] / sum;
    cdf[i] = acc;
  }
  return () => {
    const u = rng();
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (u <= cdf[mid]) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
}

export function generateScenarioDataset({ scenario, seed }) {
  const rng = makeDeterministicRng(seed, `dataset:${scenario.id}`);
  const { generator, eval: evalType, params } = scenario;

  if (generator === "topics") {
    const dataset = generateTopicsDataset(params, rng);
    return withDerivedQueries(dataset, evalType, rng);
  }

  if (generator === "skew") {
    const dataset = generateSkewDataset(params, rng);
    return withDerivedQueries(dataset, evalType, rng);
  }

  if (generator === "arity") {
    const dataset = generateArityDataset(params, rng);
    return withDerivedQueries(dataset, evalType, rng);
  }

  if (generator === "polysemy_alias") {
    const dataset = generatePolysemyAliasDataset(params, rng);
    return withDerivedQueries(dataset, evalType, rng);
  }

  if (generator === "streaming") {
    return generateStreamingDataset(params, rng);
  }

  throw new Error(`Unknown generator: ${generator}`);
}

function withDerivedQueries(dataset, evalType, rng) {
  if (evalType === "single_hop") {
    return { ...dataset, queries: buildQueriesFromFacts(dataset.facts) };
  }
  if (evalType === "two_hop") {
    return { ...dataset, queries: buildTwoHopQueries(dataset, rng) };
  }
  if (evalType === "intersection") {
    return { ...dataset, queries: buildIntersectionQueries(dataset, rng) };
  }
  throw new Error(`Unknown eval type: ${evalType}`);
}

function generateTopicsDataset(params, rng) {
  const topics = params.topics;
  const ept = params.entities_per_topic;
  const entityIds = [];
  for (let t = 0; t < topics; t++) {
    for (let i = 0; i < ept; i++) entityIds.push(`e:t${t}:e${i}`);
  }
  const relationIds = [];
  for (let i = 0; i < params.relations; i++) relationIds.push(`r:r${i}`);

  const entitiesByTopic = Array.from({ length: topics }, (_, t) =>
    entityIds.slice(t * ept, (t + 1) * ept)
  );

  const facts = [];
  for (let i = 0; i < params.facts; i++) {
    const t = randInt(rng, topics);
    const s = pick(rng, entitiesByTopic[t]);
    const r = pick(rng, relationIds);
    let ot = t;
    if (rng() < params.cross_topic_rate) {
      ot = randInt(rng, topics - 1);
      if (ot >= t) ot += 1;
    }
    const o = pick(rng, entitiesByTopic[ot]);
    facts.push({ fact_id: factId(i), s, r, o, weight: 1.0 });
  }

  return { entities: entityIds, relations: relationIds, facts };
}

function generateSkewDataset(params, rng) {
  const entityIds = [];
  for (let i = 0; i < params.entities; i++) entityIds.push(`e:e${i}`);
  const relationIds = [];
  for (let i = 0; i < params.relations; i++) relationIds.push(`r:r${i}`);

  const skewTarget = params.skew_target ?? "entity";
  const zipf = makeZipfSampler(skewTarget === "relation" ? relationIds.length : entityIds.length, params.zipf_s, rng);

  const facts = [];
  for (let i = 0; i < params.facts; i++) {
    const s = skewTarget === "entity" ? entityIds[zipf()] : pick(rng, entityIds);
    const o = skewTarget === "entity" ? entityIds[zipf()] : pick(rng, entityIds);
    const r = skewTarget === "relation" ? relationIds[zipf()] : pick(rng, relationIds);
    facts.push({ fact_id: factId(i), s, r, o, weight: 1.0 });
  }

  return { entities: entityIds, relations: relationIds, facts };
}

function generateArityDataset(params, rng) {
  const entityIds = [];
  for (let i = 0; i < params.entities; i++) entityIds.push(`e:e${i}`);
  const relationIds = [];
  for (let i = 0; i < params.relations; i++) relationIds.push(`r:r${i}`);

  const facts = [];
  let i = 0;
  if (params.max_objects_per_sr) {
    while (facts.length < params.facts) {
      const s = pick(rng, entityIds);
      const r = pick(rng, relationIds);
      const arity = 1 + randInt(rng, params.max_objects_per_sr);
      const used = new Set();
      for (let j = 0; j < arity && facts.length < params.facts; j++) {
        let o = pick(rng, entityIds);
        while (used.has(o)) o = pick(rng, entityIds);
        used.add(o);
        facts.push({ fact_id: factId(i++), s, r, o, weight: 1.0 });
      }
    }
  } else if (params.max_subjects_per_ro) {
    while (facts.length < params.facts) {
      const o = pick(rng, entityIds);
      const r = pick(rng, relationIds);
      const arity = 1 + randInt(rng, params.max_subjects_per_ro);
      const used = new Set();
      for (let j = 0; j < arity && facts.length < params.facts; j++) {
        let s = pick(rng, entityIds);
        while (used.has(s)) s = pick(rng, entityIds);
        used.add(s);
        facts.push({ fact_id: factId(i++), s, r, o, weight: 1.0 });
      }
    }
  } else {
    throw new Error("Arity dataset requires max_objects_per_sr or max_subjects_per_ro");
  }

  return { entities: entityIds, relations: relationIds, facts };
}

function generatePolysemyAliasDataset(params, rng) {
  const base = generateTopicsDataset(params, rng);
  const topics = params.topics;
  const ept = params.entities_per_topic;
  const entitiesByTopic = Array.from({ length: topics }, (_, t) =>
    base.entities.slice(t * ept, (t + 1) * ept)
  );

  const aliasCount = Math.floor(base.entities.length * params.alias_rate);
  const aliasMap = new Map();

  for (let i = 0; i < aliasCount; i++) {
    const t1 = randInt(rng, topics);
    let t2 = randInt(rng, topics - 1);
    if (t2 >= t1) t2 += 1;
    const a = pick(rng, entitiesByTopic[t1]);
    const b = pick(rng, entitiesByTopic[t2]);
    if (a !== b) aliasMap.set(b, a);
  }

  const applyAlias = (id) => aliasMap.get(id) ?? id;

  const facts = base.facts.map((f, idx) => ({
    fact_id: factId(idx),
    s: applyAlias(f.s),
    r: f.r,
    o: applyAlias(f.o),
    weight: 1.0
  }));

  const entitySet = new Set();
  for (const id of base.entities) entitySet.add(applyAlias(id));
  return { entities: [...entitySet], relations: base.relations, facts };
}

function generateStreamingDataset(params, rng) {
  const dataset = generateTopicsDataset(params, rng);
  const batches = [];
  const facts = dataset.facts.slice();
  shuffleInPlace(facts, rng);

  const batchCount = params.batches;
  const batchSize = Math.ceil(facts.length / batchCount);
  for (let i = 0; i < batchCount; i++) batches.push(facts.slice(i * batchSize, (i + 1) * batchSize));

  return { entities: dataset.entities, relations: dataset.relations, batches };
}

function buildTwoHopQueries(dataset, rng) {
  const edgeBySR = new Map();
  for (const f of dataset.facts) {
    const key = `${f.s}\0${f.r}`;
    let set = edgeBySR.get(key);
    if (!set) {
      set = new Set();
      edgeBySR.set(key, set);
    }
    set.add(f.o);
  }

  const facts = dataset.facts;
  const queries = [];
  const maxQ = Math.min(2000, facts.length);
  for (let i = 0; i < maxQ; i++) {
    const f1 = facts[randInt(rng, facts.length)];
    const key2 = `${f1.o}\0${pick(rng, dataset.relations)}`;
    const mid = f1.o;
    const r2 = key2.split("\0")[1];
    const answers = edgeBySR.get(key2);
    if (!answers || answers.size === 0) continue;
    queries.push({
      q_id: `q2h${String(queries.length).padStart(7, "0")}`,
      s: f1.s,
      r1: f1.r,
      r2,
      mid,
      answers: [...answers]
    });
  }
  return queries;
}

function buildIntersectionQueries(dataset, rng) {
  const answersBySR = new Map();
  for (const f of dataset.facts) {
    const key = `${f.s}\0${f.r}`;
    let set = answersBySR.get(key);
    if (!set) {
      set = new Set();
      answersBySR.set(key, set);
    }
    set.add(f.o);
  }

  const queries = [];
  const subjects = new Set(dataset.facts.map((f) => f.s));
  const subjectList = [...subjects];
  const maxQ = Math.min(2000, subjectList.length * 2);
  for (let i = 0; i < maxQ; i++) {
    const s = pick(rng, subjectList);
    const r1 = pick(rng, dataset.relations);
    let r2 = pick(rng, dataset.relations);
    if (r2 === r1) r2 = pick(rng, dataset.relations);
    const a1 = answersBySR.get(`${s}\0${r1}`);
    const a2 = answersBySR.get(`${s}\0${r2}`);
    if (!a1 || !a2) continue;
    const intersection = [];
    for (const o of a1) if (a2.has(o)) intersection.push(o);
    if (intersection.length === 0) continue;
    queries.push({ q_id: `qI${String(queries.length).padStart(7, "0")}`, s, r1, r2, answers: intersection });
  }
  return queries;
}
