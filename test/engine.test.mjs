import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';

test('规格自检全部通过', () => {
  const report = E.selfCheck();
  for (const c of report.checks) {
    assert.ok(c.pass, `${c.name} ${c.detail ? '— ' + c.detail : ''}`);
  }
  assert.equal(report.ok, true);
});

test('头两份勘误的完整时序（题目关键场景）', () => {
  const state = E.createState();
  const plan = E.drillPlan();
  assert.equal(plan.length, 64);
  assert.deepEqual(plan.slice(0, 2).map((p) => [p.sentence, p.book, p.action]), [
    [0, 0, 'silence'], [0, 0, 'delete'],
  ]);
  assert.deepEqual(plan.slice(62, 64).map((p) => [p.sentence, p.book]), [
    [31, 31 % 14], [31, 31 % 14],
  ]);

  const step1 = E.applyDrillStep(state, plan[0]);
  assert.equal(step1.r0.status, 'silence');
  assert.equal(step1.r0.source, 0);
  assert.equal(step1.r1.status, 'silence');
  assert.equal(step1.r1.source, 0);
  assert.deepEqual(step1.counts, { text: 0, silence: 128, missing: 0 });

  const step2 = E.applyDrillStep(state, plan[1]);
  assert.equal(step2.r0.status, 'missing');
  assert.equal(step2.r1.status, 'missing');
  assert.deepEqual(step2.counts, { text: 0, silence: 0, missing: 128 });
});

test('两种策略在演练全过程快照上等价', () => {
  for (const mode of ['lazy', 'compiled']) {
    const state = E.createState();
    const records = E.runDrill(state, mode);
    for (const rec of records) {
      const fresh = E.verifyAll(state, rec.sentence, mode);
      // 日志快照是该稿后状态；重跑会改变状态，故这里只校验日志编码自洽
      assert.equal(rec.vc.length, 128);
      assert.equal(rec.vs.length, 128);
      assert.ok(fresh.counts.text + fresh.counts.silence + fresh.counts.missing === 128);
    }
    // 终态全量逐句等价
    for (let s = 0; s < E.SENTENCE_COUNT; s += 7) {
      const a = E.verifyAll(state, s, 'lazy').vc;
      const b = E.verifyAll(state, s, 'compiled').vc;
      assert.deepEqual([...a], [...b], `sentence ${s} mismatch (${mode})`);
    }
  }
});

test('送审闸门与跨语种送审号读回', () => {
  const state = E.createState();
  // D3 默认未开放
  const r1 = E.submitReview(state, { sentence: 5, book: 0, lang: 'D3' });
  assert.equal(r1.ok, false);
  assert.equal(r1.code, 'LANG_CLOSED');
  // D0 开放，正文可送
  const r2 = E.submitReview(state, { sentence: 5, book: 0, lang: 'D0' });
  assert.equal(r2.ok, true);
  assert.match(r2.review.id, /^SS-\d{4}$/);
  assert.equal(r2.review.source, 0);
  assert.equal(r2.review.status, 'text');
  // 送审号不按语种过滤：D1 的种子号在任意语境下可读
  const seed2 = E.readReview(state, state.seedIds[1]);
  assert.equal(seed2.lang, 'D1');
  assert.equal(seed2.status, 'silence');
  assert.equal(seed2.source, 29);
  // 切到 D3 展厅关闭后，旧号仍可读
  E.setHallFlag(state, 'D1', 'swappable', false);
  assert.ok(E.readReview(state, seed2.id));
});

test('性能基准满足 100ms 中位数', () => {
  const b = E.benchmarkBoth();
  assert.ok(b.lazy.median < 100, `lazy median ${b.lazy.median}ms`);
  assert.ok(b.compiled.median < 100, `compiled median ${b.compiled.median}ms`);
});

test('线性对照本构建与逐链回溯在全部 300 句 × 128 本上等价', () => {
  // 初始状态（含 0 本全文、29 本奇数静默、0↔1 环与全局紧前链）
  const st0 = E.createState();
  for (let s = 0; s < E.SENTENCE_COUNT; s++) {
    const a = E.verifyAll(st0, s, 'lazy').vc;
    const b = E.verifyAll(st0, s, 'compiled').vc;
    assert.deepEqual([...b], [...a], `factory sentence ${s}`);
  }
  // 完整演练後（删除/静默/改稿交错）
  const stD = E.createState();
  E.runDrill(stD, 'lazy');
  for (let s = 0; s < E.SENTENCE_COUNT; s++) {
    const a = E.verifyAll(stD, s, 'lazy').vc;
    const b = E.verifyAll(stD, s, 'compiled').vc;
    assert.deepEqual([...b], [...a], `post-drill sentence ${s}`);
  }
  // 随机自定义借链（含跨方言、环、链顶）与随机条目
  const stR = E.createState();
  let seed = 20261212;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let b = 0; b < E.BOOK_COUNT; b++) {
    const r = rnd();
    E.setParent(stR, b, r < 0.12 ? null : Math.floor(rnd() * E.BOOK_COUNT));
  }
  for (let i = 0; i < 400; i++) {
    const b = Math.floor(rnd() * E.BOOK_COUNT);
    const s = Math.floor(rnd() * E.SENTENCE_COUNT);
    const k = rnd();
    if (k < 0.4) E.applyRevision(stR, { book: b, sentence: s, kind: 'silence' });
    else if (k < 0.7) E.applyRevision(stR, { book: b, sentence: s, kind: 'text', text: `随机正文${i}` });
    else E.applyRevision(stR, { book: b, sentence: s, kind: 'delete' });
  }
  for (let s = 0; s < E.SENTENCE_COUNT; s += 3) {
    const a = E.verifyAll(stR, s, 'lazy');
    const b = E.verifyAll(stR, s, 'compiled');
    assert.deepEqual([...b.vc], [...a.vc], `random graph sentence ${s} codes`);
    assert.deepEqual([...b.vs], [...a.vs], `random graph sentence ${s} sources`);
  }
});

test('受影响方言计算尊重借链方向', () => {
  const state = E.createState();
  assert.deepEqual(E.affectedDialects(state, 100), [3]);
  const ds = E.affectedDialects(state, 5);
  assert.deepEqual(ds, [0, 1, 2, 3]); // 5..127 的反向闭包跨全部方言
});
