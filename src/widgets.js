// src/widgets.js — 跨视图共享的 DOM 构件与资源/堆探针
import * as E from './engine.js';
import { h, clear } from './dom.js';
import { session, S } from './session.js';

export const STATUS_BADGE = (st) => h('span', {
  class: 'badge ' + st, testid: 'status-badge', text: E.STATUS_LABEL[st] || st,
});

export function bookOptions(selected) {
  return E.DIALECT_NAMES.map((name, d) => h('optgroup', { label: `${name}（${d * 32}–${d * 32 + 31}）` },
    ...Array.from({ length: 32 }, (_, k) => {
      const id = d * 32 + k;
      return h('option', { value: id, selected: id === selected, text: `${id}（${name}）` });
    })));
}

export function langOptions(selected) {
  return S().halls.map((hl) => h('option', {
    value: hl.code, selected: hl.code === selected,
    text: `${hl.code} ${hl.name}｜${hl.swappable ? '当日可换带' : '今日未开放'}${hl.resting ? '｜临休' : ''}`,
  }));
}

// 128 本目录网格；圆点表示当前句号在该本视点下的解析状态。
export function buildCatalogGrid(state, sentence, selectedBook, onPick, mode) {
  const verify = E.verifyAll(state, sentence, mode || session.mode);
  return E.DIALECT_NAMES.map((name, d) => {
    const buttons = Array.from({ length: 32 }, (_, k) => {
      const id = d * 32 + k;
      const row = verify.rows[id];
      const dot = h('span', { class: 'dot ' + row.status[0], title: `${E.STATUS_LABEL[row.status]} · 来源 ${row.source ?? '—'}` });
      return h('button', {
        type: 'button', class: 'book-btn' + (id === selectedBook ? ' sel' : ''),
        testid: `catalog-book-${id}`,
        title: `校次 ${id}｜${E.STATUS_LABEL[row.status]}${row.source != null ? '｜来源 ' + row.source : ''}`,
        onclick: () => onPick(id),
      }, String(id), dot);
    });
    return h('div', { class: 'dialect-group', testid: `catalog-dialect-${d}` },
      h('div', { class: 'dialect-head' }, h('b', { text: `${d + 1}. ${name}` }),
        h('span', { text: `校次 ${d * 32}–${d * 32 + 31} · 圆点=句号 ${sentence} 的核稿结果` })),
      h('div', { class: 'catalog' }, ...buttons));
  });
}

export function chainChips(state, book, sentence, result) {
  const chain = E.resolveChain(state, book, sentence).path;
  const nodes = [];
  chain.forEach((id, i) => {
    const entry = state.books[id].entries.get(sentence);
    let cls = 'chip';
    let label = String(id);
    if (entry) { cls += entry.kind === 'silence' ? ' has-sil' : ' has-text'; label += entry.kind === 'silence' ? '·静默' : '·有文'; }
    else label += '·空';
    if (i > 0) nodes.push(h('span', { class: 'chip arrow', text: '→' }));
    const isLoop = result.status === E.STATUS.MISSING && result.cycle
      && id === chain[chain.length - 1] && i === chain.length - 1;
    if (isLoop) cls += ' loop';
    nodes.push(h('span', { class: cls, testid: `chain-node-${i}`, title: `校次 ${id}`, text: label }));
  });
  if (result.status === E.STATUS.MISSING && result.cycle) {
    nodes.push(h('span', { class: 'chip arrow', text: '↺' }), h('span', { class: 'chip loop', text: '绕回原链，无文字' }));
  }
  return h('div', { class: 'chain', testid: 'chain' }, ...nodes);
}

export function resultPanel(state, book, sentence, mode, prefix = 'resolve') {
  const r = E.resolve(state, book, sentence, mode);
  const lazyR = E.resolveChain(state, book, sentence);
  const agree = lazyR.status === r.status && (lazyR.source ?? -1) === (r.source ?? -1);
  const box = h('div', { class: 'result-box ' + r.status, testid: prefix + '-result' });
  box.append(h('div', { class: 'row spread' },
    STATUS_BADGE(r.status),
    h('span', { class: 'badge ' + (agree ? 'ok' : 'warn'), testid: 'strategy-agree',
      text: `甲乙两案${agree ? '一致' : '分歧'}` })));
  if (r.status === E.STATUS.TEXT) {
    box.append(h('div', { class: 'sentence-text', testid: prefix + '-text', text: r.text }));
  } else if (r.status === E.STATUS.SILENCE) {
    box.append(h('div', { class: 'silence-mark', testid: prefix + '-silence', text: '〔 静 默 〕' }));
    box.append(h('div', { class: 'muted', text: r.note || '口述者刻意留下的静默；回查在此停止，不再向上借译文。' }));
  } else {
    box.append(h('div', { class: 'sentence-text', testid: prefix + '-missing',
      text: r.cycle ? '借链绕回原链，沿途均无记载 —— 缺译。' : '沿上级校次走到链顶，仍无记载 —— 缺译。' }));
  }
  box.append(h('div', { class: 'src-line', testid: prefix + '-source' },
    '核稿来源校次号：', h('b', { testid: prefix + '-source-book', text: r.source == null ? '无' : String(r.source) }),
    h('span', { class: 'muted', text: `　（视点校次 ${book} · 句号 ${sentence} · ${mode === 'compiled' ? '对照本定位' : '逐链追源'}）` })));
  box.append(chainChips(state, book, sentence, r));
  return box;
}

export function renderReviewRecord(r) {
  const box = h('div', { class: 'result-box ' + r.status, testid: 'readback-record' });
  box.append(h('div', { class: 'row spread' },
    h('span', { class: 'review-id', testid: 'readback-id', text: r.id }),
    h('span', { class: 'row' }, h('span', { class: 'badge gray', testid: 'readback-lang', text: '语种 ' + r.lang }), STATUS_BADGE(r.status))));
  box.append(h('div', { class: 'src-line', testid: 'readback-source',
    text: `原来源校次号：${r.source}　|　原句号：${r.sentence}　|　登记日：${r.day}` }));
  if (r.status === E.STATUS.SILENCE) {
    box.append(h('div', { class: 'silence-mark', testid: 'readback-silence', text: '〔 静 默 〕' }));
    box.append(h('div', { class: 'muted', text: r.payload.note || '讲述人刻意留下的静默' }));
  } else {
    box.append(h('div', { class: 'sentence-text', testid: 'readback-text', text: r.payload.text }));
  }
  box.append(h('p', { class: 'muted', style: 'margin-bottom:0', text: '读回的是送审时固化的快照；此后源校次改稿或语种开放状态变化，都不影响此号读回。' }));
  return box;
}

export function runBenchmark() {
  if (!session.bench) session.bench = { both: E.benchmarkBoth(), lookup: E.benchmarkLookup() };
  return session.bench;
}

export function programMetrics() {
  const entries = performance.getEntriesByType('resource');
  const bootSet = new Set(session.bootResources || []);
  const isFirstParty = (e) => {
    try {
      const p = new URL(e.name, location.href).pathname;
      return p.startsWith('/dist/') || p.endsWith('/styles.css') || p.endsWith('/app.js') || p.startsWith('/src/');
    } catch { return false; }
  };
  // 启动快照缺失时（如外部直接调用）退化为全部一方资源。
  const bootEntries = entries.filter((e) => isFirstParty(e) && (!bootSet.size || bootSet.has(e.name)));
  const scriptEntries = bootEntries.filter((e) => e.initiatorType === 'script');
  const cssEntries = bootEntries.filter((e) => e.initiatorType === 'css' || /\.css($|\?)/.test(e.name));
  const nav = performance.getEntriesByType('navigation')[0];
  const sum = (arr, k) => arr.reduce((a, e) => a + (e[k] || 0), 0);
  const files = bootEntries.map((e) => ({
    name: new URL(e.name, location.href).pathname.split('/').pop(),
    kind: e.initiatorType,
    raw: e.decodedBodySize || 0,
    wire: e.transferSize || 0,
    cached: e.transferSize === 0,
  }));
  const scriptRawBytes = sum(scriptEntries, 'decodedBodySize');
  const scriptWireBytes = sum(scriptEntries, 'transferSize');
  const cssRawBytes = sum(cssEntries, 'decodedBodySize');
  const docRaw = nav ? nav.decodedBodySize || 0 : 0;
  const rawBytes = scriptRawBytes + cssRawBytes + docRaw;
  const wireBytes = (nav ? nav.transferSize || 0 : 0) + sum(bootEntries, 'transferSize');
  // “目录程序初传 ≤ 32 kB”按首屏脚本闭包的未压缩体积验收（与系列任务的原始字节口径一致）。
  return {
    files, scriptRawBytes, scriptWireBytes, cssRawBytes, docRaw, rawBytes, wireBytes,
    budget: 32 * 1024, pass: scriptRawBytes <= 32 * 1024,
  };
}

// 20 次目录网格挂载/卸载循环的脚本堆探针（Chromium performance.memory）。
export async function heapProbeCycles(cycles = 20) {
  const before = E.heapUsedBytes();
  const host = h('div', { 'aria-hidden': 'true', style: 'position:fixed;left:-10000px;top:0;width:1200px' });
  document.body.append(host);
  let peak = before || 0;
  for (let i = 0; i < cycles; i++) {
    clear(host);
    host.append(...buildCatalogGrid(S(), session.desk.sentence, session.desk.book, () => {}, session.mode));
    await new Promise((r) => setTimeout(r, 0));
    const used = E.heapUsedBytes();
    if (used != null) peak = Math.max(peak, used);
  }
  clear(host);
  host.remove();
  await new Promise((r) => setTimeout(r, 60));
  if (typeof window.gc === 'function') { try { window.gc(); } catch { /* 未暴露 GC 时忽略 */ } await new Promise((r) => setTimeout(r, 60)); }
  const after = E.heapUsedBytes();
  return {
    cycles, before, after, peak,
    delta: before != null && after != null ? after - before : null,
    peakDelta: before != null ? peak - before : null,
    limit: 6 * 1024 * 1024,
    pass: after != null ? (after - before) <= 6 * 1024 * 1024 : null,
  };
}
