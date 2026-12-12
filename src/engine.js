// src/engine.js — 口述史校录台核心领域逻辑（浏览器与 Node 同构，无 DOM 依赖）
//
// 约定：
//  - 校本 0..127，每 32 本一个方言（d = floor(id/32)），共四种地方话。
//  - 每本单独持有 parent（上级校次号）；null 表示链顶。
//  - 回溯规则：从当前本沿 parent 找第一条“有记载”的句子；
//      * 条目为静默标记 -> 停在该本，status=silence，source=该本号；
//      * 条目为正文     -> status=text，source=该本号；
//      * 走到已访问节点（绕回原链）或链顶仍无记载 -> status=missing（缺译）。
//  - 两种实现共用同一语义：lazy=保留各本来稿、点句时追链；
//    compiled=整理整套对照本，查表一次定位，改稿后只重整受影响方言。

export const DIALECT_COUNT = 4;
export const BOOKS_PER_DIALECT = 32;
export const BOOK_COUNT = DIALECT_COUNT * BOOKS_PER_DIALECT; // 128
export const SENTENCE_COUNT = 300;
export const FIRST_SENTENCES = 32;   // 按从 0 起的句号校前 32 句
export const WORK_WRAP = 14;          // 办稿校次到 13 后回到 0

export const STATUS = Object.freeze({ TEXT: 'text', SILENCE: 'silence', MISSING: 'missing' });
export const STATUS_CODE = Object.freeze({ text: 0, silence: 1, missing: 2 });
export const STATUS_LABEL = Object.freeze({ text: '有译文', silence: '静默', missing: '缺译' });
export const DIALECT_NAMES = ['第一方言', '第二方言', '第三方言', '第四方言'];
export const dialectOf = (bookId) => Math.floor(bookId / BOOKS_PER_DIALECT);
export const dialectCode = (d) => 'D' + d;

const SEED_PHRASES = [
  '那年码头的号子，到现在还像在耳朵边上。',
  '阿婆说，这句话要留一口气，不能赶。',
  '戏台拆了以后，唱腔只在梦里头完整。',
  '赶集的路上，大人讲的古我只记得一半。',
  '井水凉，洗衣棒槌的声音能传过两条巷。',
  '老人刻意停了很久，说那一段不讲也罢。',
  '渡口的风把话吹散，我只好再问一遍。',
  '婚俗里的那句吉言，读音和字面对不上。',
  '祠堂的匾额底下，孩子们排成一排听故事。',
  '采茶调没有词，哼到高处就只剩气声。',
  '拍片子那天，他望着江面半天没开口。',
  '旧磁带转不动了，可那个停顿还在。',
];

export function localDay(d = new Date()) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// 三百句初稿的确定性文本（题目未给具体文辞，用可复现的口述史语料生成）。
export function sentenceText(sentence) {
  const s = Number(sentence);
  return `第${String(s).padStart(3, '0')}句·${SEED_PHRASES[s % SEED_PHRASES.length]}（口述段${Math.floor(s / SEED_PHRASES.length) + 1}）`;
}

export function nowMs() {
  return (globalThis.performance && typeof globalThis.performance.now === 'function')
    ? globalThis.performance.now() : Date.now();
}

// ---------------------------------------------------------------- 初始状态

export function createState({ day = localDay() } = {}) {
  const books = Array.from({ length: BOOK_COUNT }, (_, id) => ({
    id,
    dialect: dialectOf(id),
    // 演练借译关系：0 本借 1 本；其余各本借紧前一本（1 借 0，故 0↔1 成环）。
    parent: id === 0 ? 1 : id - 1,
    entries: new Map(), // sentence -> { kind:'text'|'silence', text?, note?, seq }
  }));

  // 三百句初稿全部收在 0 本。
  for (let s = 0; s < SENTENCE_COUNT; s++) {
    books[0].entries.set(s, { kind: 'text', text: sentenceText(s), seq: 0 });
  }
  // 29 本把奇数号句子标了静默（1,3,...,299）。
  for (let s = 1; s < SENTENCE_COUNT; s += 2) {
    books[29].entries.set(s, { kind: 'silence', note: '讲述人刻意留下的静默', seq: 0 });
  }

  // 四个展厅对应四种地方话（语种）。旗标由展厅自己维护“当日可换带 / 临休”。
  // 默认矩阵覆盖题目要求的两类展厅：可换带且开馆、可换带但临休、未开放且临休、未开放。
  const halls = DIALECT_NAMES.map((name, d) => ({
    id: 'H' + d,
    code: dialectCode(d),
    dialect: d,
    name: name + '展厅',
    day,
    swappable: d === 0 || d === 1, // 当日可换带的语种
    resting: d === 1 || d === 2,    // 临休（暂停现场交件）
  }));

  const state = {
    day,
    books,
    halls,
    reviews: new Map(), // 送审号 -> 不可变快照记录
    reviewSeq: 0,
    revisions: [],
    seq: 0,
    strategy: 'lazy',
    compiled: null,
    drill: null,
    seedIds: [],
    createdAt: Date.now(),
  };

  // 预热的旧送审号：演练开始前就在册，用于验证“旧送审号照旧可读”与跨语种读回。
  const old1 = submitReview(state, { sentence: 0, book: 0, lang: 'D0' });
  const old2 = submitReview(state, { sentence: 1, book: 29, lang: 'D1' });
  state.seedIds = [old1.review.id, old2.review.id];
  return state;
}

// ---------------------------------------------------------------- 借链回溯（方案乙）

export function resolveChain(state, startBook, sentence) {
  const path = [];
  const seen = new Set();
  let cur = startBook;
  while (Number.isInteger(cur) && cur >= 0 && cur < BOOK_COUNT) {
    if (seen.has(cur)) {
      return { status: STATUS.MISSING, source: null, path: path.concat(cur), cycle: true, sentence };
    }
    seen.add(cur);
    path.push(cur);
    const entry = state.books[cur].entries.get(sentence);
    if (entry) {
      if (entry.kind === 'silence') {
        return {
          status: STATUS.SILENCE, source: cur, path, cycle: false, sentence,
          note: entry.note || '讲述人刻意留下的静默',
        };
      }
      return { status: STATUS.TEXT, source: cur, path, cycle: false, sentence, text: entry.text };
    }
    cur = state.books[cur].parent;
  }
  return { status: STATUS.MISSING, source: null, path, cycle: false, sentence };
}

// ---------------------------------------------------------------- 整理对照本（方案甲）

function reverseGraph(state) {
  const rev = Array.from({ length: BOOK_COUNT }, () => []);
  for (const b of state.books) {
    if (b.parent != null) rev[b.parent].push(b.id);
  }
  return rev;
}

// 一份改稿可能影响所有“沿借链能到达该本”的起点所属方言（默认全局紧前链会跨方言边界）。
export function affectedDialects(state, bookId) {
  const rev = reverseGraph(state);
  const reach = new Set([bookId]);
  const stack = [bookId];
  while (stack.length) {
    const x = stack.pop();
    for (const p of rev[x]) {
      if (!reach.has(p)) { reach.add(p); stack.push(p); }
    }
  }
  return [...new Set([...reach].map(dialectOf))].sort((a, b) => a - b);
}

// 对固定一句，在线性时间内求出全部 128 个视点的回溯结果，
// 语义与 resolveChain 逐格一致：遇条目即定（静默/正文+来源）；
// 走到已定节点则继承其结果；走到当前路径上的节点（成环）或链顶则缺译。
function buildSentenceOutcomes(state, sentence) {
  const N = BOOK_COUNT;
  const code = new Uint8Array(N);
  const src = new Int16Array(N);
  src.fill(-1);
  const mark = new Uint8Array(N); // 0 未访问 / 1 在当前路径 / 2 已定
  for (let start = 0; start < N; start++) {
    if (mark[start] === 2) continue;
    const path = [];
    let cur = start;
    for (;;) {
      if (cur == null) {
        for (const n of path) { mark[n] = 2; code[n] = STATUS_CODE.missing; }
        break;
      }
      if (mark[cur] === 2) {
        const c = code[cur];
        const s = src[cur];
        for (const n of path) { mark[n] = 2; code[n] = c; src[n] = s; }
        break;
      }
      if (mark[cur] === 1) { // 绕回当前路径（借链成环），环上无任何条目
        for (const n of path) { mark[n] = 2; code[n] = STATUS_CODE.missing; }
        break;
      }
      mark[cur] = 1;
      path.push(cur);
      const entry = state.books[cur].entries.get(sentence);
      if (entry) {
        const c = entry.kind === 'silence' ? STATUS_CODE.silence : STATUS_CODE.text;
        for (const n of path) { mark[n] = 2; code[n] = c; src[n] = cur; }
        break;
      }
      cur = state.books[cur].parent;
    }
  }
  return { code, src };
}

// 一次性算出 300 句的全局结果，再按受影响方言切出 32×300 紧凑表。
function rebuildDirtyDialects(state, dirty) {
  const allCode = new Uint8Array(BOOK_COUNT * SENTENCE_COUNT);
  const allSrc = new Int16Array(BOOK_COUNT * SENTENCE_COUNT);
  allSrc.fill(-1);
  for (let s = 0; s < SENTENCE_COUNT; s++) {
    const o = buildSentenceOutcomes(state, s);
    allCode.set(o.code, s * BOOK_COUNT);
    allSrc.set(o.src, s * BOOK_COUNT);
  }
  for (const d of dirty) {
    const code = new Uint8Array(BOOKS_PER_DIALECT * SENTENCE_COUNT);
    const src = new Int16Array(BOOKS_PER_DIALECT * SENTENCE_COUNT);
    src.fill(-1);
    for (let k = 0; k < BOOKS_PER_DIALECT; k++) {
      const bookId = d * BOOKS_PER_DIALECT + k;
      for (let s = 0; s < SENTENCE_COUNT; s++) {
        const i = k * SENTENCE_COUNT + s;
        code[i] = allCode[s * BOOK_COUNT + bookId];
        src[i] = allSrc[s * BOOK_COUNT + bookId];
      }
    }
    state.compiled.tables.set(d, { code, src });
  }
}

function ensureCompiled(state) {
  if (!state.compiled) state.compiled = { tables: new Map(), dirty: new Set([0, 1, 2, 3]) };
  const C = state.compiled;
  if (C.dirty.size) {
    rebuildDirtyDialects(state, [...C.dirty].sort((a, b) => a - b));
    C.dirty.clear();
  }
  return C;
}

export function compiledResolve(state, startBook, sentence) {
  const C = ensureCompiled(state);
  const d = dialectOf(startBook);
  let table = C.tables.get(d);
  if (!table) { rebuildDirtyDialects(state, [d]); table = C.tables.get(d); }
  const k = startBook - d * BOOKS_PER_DIALECT;
  const i = k * SENTENCE_COUNT + sentence;
  const c = table.code[i];
  const srcId = table.src[i];
  if (c === STATUS_CODE.text) {
    const entry = state.books[srcId].entries.get(sentence);
    return {
      status: STATUS.TEXT, source: srcId, path: [], cycle: false, sentence,
      text: entry ? entry.text : null, compiled: true,
    };
  }
  if (c === STATUS_CODE.silence) {
    const entry = state.books[srcId].entries.get(sentence);
    return {
      status: STATUS.SILENCE, source: srcId, path: [], cycle: false, sentence,
      note: entry && entry.note ? entry.note : '讲述人刻意留下的静默', compiled: true,
    };
  }
  return { status: STATUS.MISSING, source: null, path: [], cycle: false, sentence, compiled: true };
}

// 统一入口：mode = 'lazy'（乙）或 'compiled'（甲）。
export function resolve(state, bookId, sentence, mode = state.strategy || 'lazy') {
  return mode === 'compiled' ? compiledResolve(state, bookId, sentence)
    : resolveChain(state, bookId, sentence);
}

// 核全 128 本的同一句；返回明细行 + 紧凑编码数组（供演练日志与 UI）。
export function verifyAll(state, sentence, mode = state.strategy || 'lazy') {
  const rows = new Array(BOOK_COUNT);
  const vc = new Uint8Array(BOOK_COUNT);
  const vs = new Int16Array(BOOK_COUNT);
  vs.fill(-1);
  const counts = { text: 0, silence: 0, missing: 0 };
  for (let b = 0; b < BOOK_COUNT; b++) {
    const r = resolve(state, b, sentence, mode);
    rows[b] = { book: b, dialect: dialectOf(b), status: r.status, source: r.source };
    vc[b] = STATUS_CODE[r.status];
    if (r.source != null) vs[b] = r.source;
    counts[r.status]++;
  }
  return { sentence, rows, vc, vs, counts };
}

// ---------------------------------------------------------------- 改稿 / 校次关系

// kind: 'text'（写入正文）| 'silence'（换成静默）| 'delete'（删除该条目）
export function applyRevision(state, { book, sentence, kind, text, note } = {}) {
  const b = state.books[book];
  if (!b) throw new Error('未知校次号: ' + book);
  const before = b.entries.get(sentence) || null;
  state.seq += 1;
  let after = null;
  if (kind === 'delete') {
    b.entries.delete(sentence);
  } else if (kind === 'silence') {
    after = { kind: 'silence', note: note || '讲述人刻意留下的静默', seq: state.seq };
    b.entries.set(sentence, after);
  } else {
    after = { kind: 'text', text: text != null ? String(text) : sentenceText(sentence), seq: state.seq };
    b.entries.set(sentence, after);
  }
  const affected = affectedDialects(state, book);
  if (state.compiled) for (const d of affected) state.compiled.dirty.add(d);
  const rev = {
    id: state.seq, book, sentence, kind,
    beforeKind: before ? before.kind : null, afterKind: after ? after.kind : null,
    affected, at: Date.now(),
  };
  state.revisions.push(rev);
  return rev;
}

// 每个校次单独指定上级；改动借链后，对照本的全部方言表都可能受影响，整体置脏。
export function setParent(state, bookId, parent) {
  const b = state.books[bookId];
  if (!b) throw new Error('未知校次号: ' + bookId);
  if (parent === '' || parent === null || parent === undefined) {
    b.parent = null;
  } else {
    const p = Number(parent);
    if (!Number.isInteger(p) || p < 0 || p >= BOOK_COUNT) throw new Error('上级校次号越界');
    b.parent = p;
  }
  if (state.compiled) for (let d = 0; d < DIALECT_COUNT; d++) state.compiled.dirty.add(d);
  return b.parent;
}

// ---------------------------------------------------------------- 展厅 / 送审

export function hallForLang(state, langCode) {
  return state.halls.find((h) => h.code === langCode) || null;
}

// 展厅自己维护“当日可换带的语种”：只有 swappable 才允许新增送审条目。
export function langOpenToday(state, langCode) {
  const h = hallForLang(state, langCode);
  return !!h && h.day === state.day && h.swappable === true;
}

export function setHallFlag(state, langCode, flag, value) {
  const h = hallForLang(state, langCode);
  if (!h) throw new Error('未知语种: ' + langCode);
  h[flag] = !!value;
  h.day = state.day;
  return h;
}

// 送审闸门：有来源（正文或带源静默）才可送；缺译无来源一律拒绝。
// 注意：展厅临休只暂停“字幕带交件”，不阻止先进入送审登记。
export function evaluateSubmission(state, { sentence, book, lang, mode } = {}) {
  const r = resolve(state, book, sentence, mode || state.strategy || 'lazy');
  if (r.status === STATUS.MISSING) {
    return { ok: false, code: 'NO_SOURCE', message: '该句沿借链绕回仍无记载（缺译），没有可送审的来源。' };
  }
  const h = hallForLang(state, lang);
  if (!h) return { ok: false, code: 'NO_HALL', message: '未找到该语种对应的展厅。' };
  if (!h.swappable) {
    return {
      ok: false, code: 'LANG_CLOSED',
      message: `${h.code} ${h.name} 今日未开放换带，按展厅当日安排不得新增送审条目。`,
    };
  }
  return { ok: true, resolution: r, hall: h };
}

// 新增送审条目；记录提交瞬间的原句/静默与原来源校次号（不可变快照）。
export function submitReview(state, input = {}) {
  const decision = evaluateSubmission(state, input);
  if (!decision.ok) return decision;
  const { resolution: r, hall: h } = decision;
  state.reviewSeq += 1;
  const id = 'SS-' + String(state.reviewSeq).padStart(4, '0');
  const record = {
    id,
    sentence: Number(input.sentence),
    book: Number(input.book),
    lang: h.code,
    dialect: h.dialect,
    status: r.status, // text | silence
    source: r.source, // 来源校次号
    payload: r.status === STATUS.SILENCE
      ? { kind: 'silence', note: r.note || '讲述人刻意留下的静默' }
      : { kind: 'text', text: r.text },
    path: Array.isArray(r.path) ? [...r.path] : [],
    strategy: input.mode || state.strategy || 'lazy',
    day: state.day,
    createdAt: Date.now(),
  };
  state.reviews.set(id, record);
  return { ok: true, review: record };
}

// 送审号全局可读：不按当前语种过滤，因此另一语种的送审号带回浏览器仍读得回原句与原来源。
export function readReview(state, id) {
  if (id == null) return null;
  const key = String(id).trim().toUpperCase();
  return state.reviews.get(key) || null;
}

export function listReviews(state) {
  return [...state.reviews.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

// ---------------------------------------------------------------- 64 稿演练

// 固定脚本：前 32 句，每句连收两稿；办稿校次从 0 起逐句 +1，到 13 后回到 0（s % 14）。
export function drillPlan() {
  const plan = [];
  let n = 0;
  for (let s = 0; s < FIRST_SENTENCES; s++) {
    const book = s % WORK_WRAP;
    plan.push({
      n: ++n, sentence: s, book, kind: 'silence', action: 'silence',
      label: `第${n}稿｜句号 ${s}｜办稿校次 ${book}：把条目换成静默`,
    });
    plan.push({
      n: ++n, sentence: s, book, kind: 'delete', action: 'delete',
      label: `第${n}稿｜句号 ${s}｜办稿校次 ${book}：删除该条目`,
    });
  }
  return plan;
}

function compactResult(r) {
  return { status: r.status, code: STATUS_CODE[r.status], source: r.source == null ? -1 : r.source };
}

function trialOneHall(state, sentence, book, lang, mode) {
  const d = evaluateSubmission(state, { sentence, book, lang, mode });
  if (!d.ok) return { lang, ok: false, code: d.code, message: d.message, tape: false };
  const h = d.hall;
  return {
    lang, ok: true, code: 'OK', status: d.resolution.status, source: d.resolution.source,
    tape: !h.resting,
    block: h.resting ? 'HALL_RESTING' : null,
    message: h.resting ? '允许送审登记；展厅临休，字幕带交件暂缓' : '可送审，并可交当日字幕带',
  };
}

// 执行单稿并立即核全 128 本这一句 + 向四个展厅试送（试送为闸门判定，不额外造条目）。
export function applyDrillStep(state, step, mode = state.strategy || 'lazy') {
  const rev = applyRevision(state, { book: step.book, sentence: step.sentence, kind: step.kind });
  const v = verifyAll(state, step.sentence, mode);
  const rec = {
    n: step.n, sentence: step.sentence, book: step.book,
    action: step.action, label: step.label,
    revId: rev.id, affected: rev.affected,
    vc: v.vc, vs: v.vs, counts: v.counts,
    r0: compactResult(resolve(state, 0, step.sentence, mode)),
    r1: compactResult(resolve(state, 1, step.sentence, mode)),
    trials: state.halls.map((h) => trialOneHall(state, step.sentence, step.book, h.code, mode)),
    seedReadback: state.seedIds.map((id) => {
      const r = readReview(state, id);
      return { id, readable: !!r, status: r ? r.status : null, source: r ? r.source : null };
    }),
  };
  return rec;
}

// 在全新状态上跑完 64 稿；onStep 可用于 UI 逐稿刷新。
export function runDrill(state, mode = state.strategy || 'lazy', onStep) {
  const records = [];
  for (const step of drillPlan()) {
    const rec = applyDrillStep(state, step, mode);
    records.push(rec);
    if (typeof onStep === 'function') onStep(rec);
  }
  state.drill = { ranAt: Date.now(), mode, records };
  return records;
}

// 头两份勘误的规格断言（供自检与 UI 核验面板共用）。
export function headErrataExpectations() {
  return [
    { key: 'errata1-book0', step: 1, book: 0, sentence: 0, expect: { status: STATUS.SILENCE, source: 0 } },
    { key: 'errata1-book1', step: 1, book: 1, sentence: 0, expect: { status: STATUS.SILENCE, source: 0 } },
    { key: 'errata2-book0', step: 2, book: 0, sentence: 0, expect: { status: STATUS.MISSING, source: null } },
    { key: 'errata2-book1', step: 2, book: 1, sentence: 0, expect: { status: STATUS.MISSING, source: null } },
  ];
}

// ---------------------------------------------------------------- 性能基准

export function medianOf3(xs) {
  const a = [...xs].sort((p, q) => p - q);
  return a[Math.floor(a.length / 2)];
}

// 预热后三遍取中：计时区间只含“一份改稿 + 核全 128 本”，展厅交件不计入。
export function benchmarkRevisionVerify({ mode = 'lazy', runs = 3, warmup = 1, sentence = 7, book = 5 } = {}) {
  const samples = [];
  const total = warmup + runs;
  for (let i = 0; i < total; i++) {
    const st = createState(); // 每次用全新校本，初始化不计入
    if (mode === 'compiled') ensureCompiled(st); // 预热整理（首次建表不计入计时）
    const t0 = nowMs();
    applyRevision(st, { book, sentence, kind: 'silence' }); // 改稿
    verifyAll(st, sentence, mode);                            // 核句（全 128 本）
    const dt = nowMs() - t0;
    if (i >= warmup) samples.push(dt);
  }
  const median = medianOf3(samples);
  return { mode, samples: samples.map((x) => Number(x.toFixed(3))), median: Number(median.toFixed(3)), limitMs: 100, pass: median < 100 };
}

export function benchmarkBoth() {
  return {
    lazy: benchmarkRevisionVerify({ mode: 'lazy' }),
    compiled: benchmarkRevisionVerify({ mode: 'compiled' }),
    at: new Date().toISOString(),
  };
}

// 两套方案的查句/整理微基准（用于报价页实测对比）。
export function benchmarkLookup({ runs = 2000 } = {}) {
  const lazyState = createState();
  const compiledState = createState();
  ensureCompiled(compiledState);
  const pick = (i) => ({ b: i % BOOK_COUNT, s: (i * 37) % SENTENCE_COUNT });

  let t = nowMs();
  let sink = 0;
  for (let i = 0; i < runs; i++) { const { b, s } = pick(i); sink += resolveChain(lazyState, b, s).source ?? -1; }
  const lazyMs = nowMs() - t;

  t = nowMs();
  sink = 0;
  for (let i = 0; i < runs; i++) { const { b, s } = pick(i); sink += compiledResolve(compiledState, b, s).source ?? -1; }
  const compiledMs = nowMs() - t;

  // 一份改稿后重整受影响方言的耗时（甲方案的收稿成本）。
  const editState = createState();
  t = nowMs();
  applyRevision(editState, { book: 5, sentence: 7, kind: 'silence' });
  ensureCompiled(editState);
  const reorgMs = nowMs() - t;

  return { runs, lazyLookupMs: Number(lazyMs.toFixed(3)), compiledLookupMs: Number(compiledMs.toFixed(3)), reorgAffectedMs: Number(reorgMs.toFixed(3)), sink };
}

// 浏览器脚本堆读数（Chromium 系）；非 Chromium 返回 null。
export function heapUsedBytes() {
  const mem = globalThis.performance && globalThis.performance.memory;
  return mem ? mem.usedJSHeapSize : null;
}

// ---------------------------------------------------------------- 规格自检

export function selfCheck() {
  const checks = [];
  const add = (name, pass, detail = '') => checks.push({ name, pass: !!pass, detail });

  add('校本编号 0..127 / 每方言 32 本', BOOK_COUNT === 128 && BOOKS_PER_DIALECT === 32 && DIALECT_COUNT === 4);

  const st0 = createState();
  add('演练借链 0→1，其余 i→i-1', st0.books[0].parent === 1 && st0.books[1].parent === 0 && st0.books[127].parent === 126);
  add('300 句初稿全在 0 本', st0.books[0].entries.size === SENTENCE_COUNT && [...st0.books[0].entries.values()].every((e) => e.kind === 'text'));
  add('29 本奇数句静默', st0.books[29].entries.size === 150 && st0.books[29].entries.get(1).kind === 'silence' && !st0.books[29].entries.has(0));

  let r = resolve(st0, 0, 0);
  add('初始 0 本 0 句=正文且来源 0', r.status === 'text' && r.source === 0 && typeof r.text === 'string');
  r = resolve(st0, 29, 1);
  add('29 本 1 句=静默且来源 29', r.status === 'silence' && r.source === 29);
  r = resolve(st0, 30, 1);
  add('30 本 1 句借到 29 的静默即停', r.status === 'silence' && r.source === 29);
  r = resolve(st0, 1, 2);
  add('1 本 2 句借到 0 的正文', r.status === 'text' && r.source === 0);
  r = resolve(st0, 127, 0);
  add('127 本 0 句沿全局紧前链到 0 取正文', r.status === 'text' && r.source === 0);

  // 两种策略在初始态全量等价。
  let equiv = true; let firstDiff = '';
  const cA = verifyAll(st0, 0, 'lazy').vc;
  const cB = verifyAll(st0, 0, 'compiled').vc;
  for (let b = 0; b < BOOK_COUNT; b++) if (cA[b] !== cB[b]) { equiv = false; firstDiff = 'book' + b; break; }
  add('lazy 与 compiled 核 0 句 128 本一致', equiv, firstDiff);

  // 头两份勘误（逐步）。
  const plan = drillPlan();
  const st = createState();
  const rec1 = applyDrillStep(st, plan[0], 'lazy');
  add('勘误一後 0 本查 0 句=静默来源 0', rec1.r0.status === 'silence' && rec1.r0.source === 0);
  add('勘误一後 1 本查 0 句=静默来源 0', rec1.r1.status === 'silence' && rec1.r1.source === 0);
  add('勘误一後全 128 本均静默来源 0', rec1.counts.silence === 128 && rec1.counts.text === 0 && rec1.counts.missing === 0
    && [...rec1.vs].every((x) => x === 0));
  const rec2 = applyDrillStep(st, plan[1], 'lazy');
  add('撤条後 0 本 0 句=缺译', rec2.r0.status === 'missing' && rec2.r0.source === -1);
  add('撤条後 1 本 0 句=缺译（0↔1 回环）', rec2.r1.status === 'missing');
  add('撤条後全 128 本均缺译', rec2.counts.missing === 128);

  // 跑完 64 稿后的关键不变量。
  const stFull = createState();
  const records = runDrill(stFull, 'lazy');
  add('演练共 64 稿（32 句 × 2）', records.length === 64);
  for (const s of [0, 14, 28]) {
    const rr = resolve(stFull, 0, s);
    add(`完整演练後句号 ${s} 在 0/1 环上缺译`, rr.status === 'missing');
  }
  const r1s = resolve(stFull, 1, 1);
  add('句号 1 临时静默撤条後回落到 0 本旧正文', r1s.status === 'text' && r1s.source === 0);
  const r29s3 = resolve(stFull, 29, 3);
  add('29 本原有奇数静默不受演练影响', r29s3.status === 'silence' && r29s3.source === 29);

  // 送审闸门与快照、跨语种读回。
  const stR = createState();
  const closed = submitReview(stR, { sentence: 0, book: 0, lang: 'D3' }); // D3 默认未开放
  add('未开放语种新增送审被拒 LANG_CLOSED', closed.ok === false && closed.code === 'LANG_CLOSED');
  const noSrc = submitReview(stR, { sentence: 0, book: 0, lang: 'D0' }); // 先制造缺译
  applyDrillStep(stR, drillPlan()[0], 'lazy');
  applyDrillStep(stR, drillPlan()[1], 'lazy');
  const miss = submitReview(stR, { sentence: 0, book: 0, lang: 'D0' });
  add('缺译句送审被拒 NO_SOURCE', miss.ok === false && miss.code === 'NO_SOURCE');
  const sil = submitReview(stR, { sentence: 1, book: 29, lang: 'D1' });
  add('带源静默允许送审', sil.ok === true && sil.review.status === 'silence' && sil.review.source === 29);
  const cross = readReview(stR, stR.seedIds[1]); // SS-0002 属于 D1
  add('另一语种送审号可全局读回原句与原来源', !!cross && cross.lang === 'D1' && cross.status === 'silence' && cross.source === 29);
  applyRevision(stR, { book: 29, sentence: 1, kind: 'delete' });
  const again = readReview(stR, sil.review.id);
  add('送审号保存不可变快照（源条目後改不影响读回）', again && again.status === 'silence' && again.source === 29);

  // 自定义回环与链顶。
  const stC = createState();
  setParent(stC, 5, 6); setParent(stC, 6, 5);
  const rc = resolve(stC, 5, 12);
  add('自定义 5↔6 空链回环报缺译', rc.status === 'missing' && rc.cycle === true);
  applyRevision(stC, { book: 6, sentence: 12, kind: 'silence' });
  const rc2 = resolve(stC, 5, 12);
  add('回环上遇静默即停并标来源 6', rc2.status === 'silence' && rc2.source === 6);
  setParent(stC, 7, null);
  const rc3 = resolve(stC, 7, 12);
  add('链顶无记载报缺译（非回环）', rc3.status === 'missing' && rc3.cycle === false);

  // 性能。
  const bench = benchmarkBoth();
  add('改稿+核句中位 <100ms（lazy）', bench.lazy.pass, bench.lazy.median + 'ms');
  add('改稿+核句中位 <100ms（compiled）', bench.compiled.pass, bench.compiled.median + 'ms');

  const failed = checks.filter((c) => !c.pass);
  return { ok: failed.length === 0, total: checks.length, failed: failed.length, checks, benchmark: bench };
}
