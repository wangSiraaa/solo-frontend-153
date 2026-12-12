// src/views/drill.js — 视图四：64 稿演练、头两份勘误核验、核全 128 本、性能/资源/堆/自检
import * as E from '../engine.js';
import { h, clear } from '../dom.js';
import { session, S, resetSession } from '../session.js';
import { rerender } from '../nav.js';
import { STATUS_BADGE, runBenchmark, programMetrics, heapProbeCycles } from '../widgets.js';
import { toast } from '../dom.js';

export function renderDrill(root) {
  const d = session.drill;

  const headDefs = [
    { testid: 'head-1-b0', idx: 0, key: 'r0', title: '勘误一（首稿：0 本句号 0 换成静默）后 · 查 0 本', expect: '静默 · 来源 0' },
    { testid: 'head-1-b1', idx: 0, key: 'r1', title: '勘误一後 · 查同方言 1 本（1 借 0）', expect: '静默 · 来源 0' },
    { testid: 'head-2-b0', idx: 1, key: 'r0', title: '勘误二（撤条：删除 0 本句号 0）后 · 查 0 本', expect: '缺译' },
    { testid: 'head-2-b1', idx: 1, key: 'r1', title: '勘误二後 · 查 1 本（0↔1 回环）', expect: '缺译' },
  ];
  const headList = h('ul', { class: 'check-list', testid: 'head-checks' }, ...headDefs.map((def) => {
    const rec = d.records[def.idx];
    let cls = '';
    let detail = '待执行：点“下一稿”收勘误';
    if (rec) {
      const cr = rec[def.key];
      const got = cr.status === 'missing' ? '缺译' : `${E.STATUS_LABEL[cr.status]} · 来源 ${cr.source}`;
      const ok = def.expect.startsWith('静默')
        ? cr.status === 'silence' && cr.source === 0
        : cr.status === 'missing';
      cls = ok ? 'pass' : 'fail';
      detail = `实际：${got}（期望 ${def.expect}）`;
    }
    return h('li', { class: cls, testid: def.testid }, h('b', { text: def.title }), h('div', { class: 'muted', text: detail }));
  }));

  const progress = h('span', { class: 'badge gray', testid: 'drill-progress', text: `已收 ${d.cursor}/64 稿` });

  const verifySentence = h('input', { type: 'number', min: '0', max: '299', value: 0, testid: 'verify-sentence', style: 'width:110px' });
  const verifyBody = h('div', { testid: 'verify-table-body' });
  function doVerify() {
    const s = Math.max(0, Math.min(299, Number(verifySentence.value) || 0));
    const v = E.verifyAll(S(), s, session.mode);
    clear(verifyBody);
    verifyBody.append(h('div', { class: 'row', style: 'margin:6px 0' },
      h('span', { class: 'badge text', text: `正文 ${v.counts.text}` }),
      h('span', { class: 'badge silence', text: `静默 ${v.counts.silence}` }),
      h('span', { class: 'badge missing', text: `缺译 ${v.counts.missing}` })));
    const table = h('table', { class: 'tbl', testid: 'verify-table' });
    table.append(h('thead', {}, h('tr', {}, h('th', { text: '校本' }), h('th', { text: '方言' }), h('th', { text: '核稿结果' }), h('th', { text: '来源校次号' }))));
    const tb = h('tbody');
    for (const row of v.rows) {
      tb.append(h('tr', { testid: `verify-row-${row.book}` },
        h('td', { class: 'review-id', text: String(row.book) }),
        h('td', { text: E.DIALECT_NAMES[row.dialect] }),
        h('td', {}, STATUS_BADGE(row.status)),
        h('td', { testid: `verify-source-${row.book}`, text: row.source == null ? '—' : String(row.source) })));
    }
    table.append(tb);
    verifyBody.append(h('div', { class: 'tbl-wrap' }, table));
  }

  const logBox = h('div', { testid: 'drill-log' });
  function renderLog() {
    clear(logBox);
    if (!d.records.length) {
      logBox.append(h('p', { class: 'muted', text: '尚未收稿。脚本：句号 0..31 各连收两稿；办稿校次 0,1,…,13,0,1,…（s mod 14）。每稿到后立即核全 128 本这一句，并向四个展厅试送。' }));
      return;
    }
    for (const rec of d.records) logBox.append(renderStepLog(rec));
  }

  const benchBox = h('div', { testid: 'bench-result' });
  function metricCard(title, value, pass, sub) {
    return h('div', { class: 'card', style: 'box-shadow:none;background:#fbf8f0' },
      h('div', { class: 'muted', text: title }),
      h('div', { class: 'metric ' + (pass ? 'good' : 'bad'), testid: 'bench-metric' },
        document.createTextNode(value), h('small', { text: pass ? ' 达标(<100ms)' : ' 超标' })),
      h('div', { class: 'muted', text: sub }));
  }
  function renderBench() {
    const b = runBenchmark();
    const L = b.both.lazy, C = b.both.compiled, Lk = b.lookup;
    clear(benchBox);
    benchBox.append(
      h('div', { class: 'grid cols-3' },
        metricCard('乙 · 逐链追源（改稿+核全128 中位）', L.median + ' ms', L.pass, `三遍样本 ${L.samples.join(' / ')} ms（预热 1 次后取中）`),
        metricCard('甲 · 整理对照本（改稿+核全128 中位）', C.median + ' ms', C.pass, `三遍样本 ${C.samples.join(' / ')} ms（含受影响方言重整）`),
        metricCard('查句 2000 次 / 重整', `${Lk.lazyLookupMs} / ${Lk.compiledLookupMs} ms`, true, `乙追链 / 甲定位；甲一次改稿重整受影响方言 ${Lk.reorgAffectedMs} ms`)),
      h('p', { class: 'muted', text: '计时区间仅含“一份改稿 + 核全 128 本”，预热后三遍取中，门槛 < 100 ms；展厅交件（换带作业/外部传输）另计，不在此区间。' }));
  }

  const budgetBox = h('div', { testid: 'budget-result' });
  function renderBudget() {
    const m = programMetrics();
    clear(budgetBox);
    budgetBox.append(
      h('div', { class: 'row spread', style: 'margin-bottom:6px' },
        h('div', {},
          h('div', { class: 'muted', text: '首屏目录程序 · 脚本闭包（预算 32 kB）' }),
          h('div', { class: 'metric ' + (m.pass ? 'good' : 'bad'), style: 'font-size:22px', testid: 'budget-script-bytes', text: (m.scriptRawBytes / 1024).toFixed(2) + ' kB' })),
        h('span', { class: 'badge ' + (m.pass ? 'ok' : 'missing'), testid: 'budget-pass', text: m.pass ? '达标 ≤ 32 kB' : '超标' })),
      h('div', { class: 'muted', style: 'margin-bottom:8px', testid: 'budget-meta',
        text: `脚本线上传输 ${(m.scriptWireBytes / 1024).toFixed(2)} kB（gzip/缓存）；CSS ${(m.cssRawBytes / 1024).toFixed(2)} kB；文档 ${(m.docRaw / 1024).toFixed(2)} kB；全部首屏资源原始 ${(m.rawBytes / 1024).toFixed(2)} kB / 传输 ${(m.wireBytes / 1024).toFixed(2)} kB` }));
    const table = h('table', { class: 'tbl', testid: 'budget-files-table' });
    table.append(h('thead', {}, h('tr', {},
      h('th', { text: '首屏文件' }), h('th', { text: '类型' }), h('th', { text: '原始 kB' }), h('th', { text: '传输 kB' }))));
    const tb = h('tbody');
    for (const f of m.files) {
      tb.append(h('tr', { testid: `budget-file-${f.name}` },
        h('td', { class: 'review-id', text: f.name }),
        h('td', { text: f.kind }),
        h('td', { text: (f.raw / 1024).toFixed(2) }),
        h('td', { text: (f.wire / 1024).toFixed(2) + (f.cached ? '（缓存）' : '') })));
    }
    table.append(tb);
    budgetBox.append(h('div', { class: 'tbl-wrap', style: 'max-height:220px' }, table),
      h('p', { class: 'muted', style: 'margin-bottom:0', text: '重查句子只在内存引擎中进行，不会重新下载目录程序；四个视图为按需分块，进入对应标签才传。构建产物经 esbuild 压缩，服务器对文本资源开 gzip 并带 ETag/Cache-Control。' }));
  }

  const heapBox = h('div', { testid: 'heap-result' });
  const selfBox = h('div', { testid: 'selftest-result' });
  function renderSelf(report) {
    clear(selfBox);
    selfBox.append(h('div', { class: 'row', style: 'margin-bottom:6px' },
      h('span', { class: 'badge ' + (report.ok ? 'ok' : 'missing'), testid: 'selftest-summary',
        text: `规格自检 ${report.total - report.failed}/${report.total} 通过` })));
    selfBox.append(h('ul', { class: 'check-list' },
      ...report.checks.map((c) => h('li', { class: c.pass ? 'pass' : 'fail', text: c.name + (c.detail ? `（${c.detail}）` : '') }))));
  }

  root.append(
    h('section', { class: 'card', style: 'margin-bottom:14px' },
      h('h2', { text: '64 稿演练 · 每份勘误到后立即核全 128 本并试送展厅' }, progress),
      h('div', { class: 'row' },
        h('button', { class: 'btn seal', testid: 'drill-next', onclick: doNext, text: '下一稿（连收）' }),
        h('button', { class: 'btn', testid: 'drill-run-all', onclick: doRunAll, text: '一键跑完 64 稿' }),
        h('button', { class: 'btn ghost', testid: 'drill-reset', onclick: doReset, text: '复位（重建初始校本）' }),
        h('span', { class: 'muted', text: '办稿校次序列：句号 s → 校次 s mod 14；每句先“换静默”再“删条目”。' }))),
    h('section', { class: 'card', style: 'margin-bottom:14px' }, h('h2', { text: '头两份勘误 · 同方言 D0 的 0 本与 1 本' }), headList),
    h('div', { class: 'grid cols-2', style: 'margin-bottom:14px' },
      h('section', { class: 'card' },
        h('h2', { text: '核全 128 本的某一句' }),
        h('div', { class: 'row', style: 'margin-bottom:8px' }, verifySentence,
          h('button', { class: 'btn sm', testid: 'verify-btn', onclick: doVerify, text: '立即核句' })),
        verifyBody),
      h('section', { class: 'card' },
        h('h2', { text: '性能与资源预算' }),
        h('div', { class: 'row', style: 'margin-bottom:8px' },
          h('button', { class: 'btn sm ok', testid: 'bench-run', onclick: () => { renderBench(); toast('基准完成：预热 + 三遍取中'); }, text: '运行性能基准' }),
          h('button', {
            class: 'btn sm ghost', testid: 'heap-probe',
            onclick: async (e) => {
              e.target.disabled = true;
              heapBox.append(h('span', { class: 'muted', text: ' 20 次目录退出/进入中…' }));
              const r = await heapProbeCycles(20);
              clear(heapBox);
              if (r.delta == null) {
                heapBox.append(h('p', { class: 'muted', text: '当前浏览器未暴露 performance.memory（请用 Chromium 系或 CDP 堆快照复测）。' }));
              } else {
                heapBox.append(h('div', { class: 'kv' },
                  h('dt', { text: '进入前脚本堆' }), h('dd', { text: (r.before / 1048576).toFixed(2) + ' MB' }),
                  h('dt', { text: '20 次循环後' }), h('dd', { text: (r.after / 1048576).toFixed(2) + ' MB' }),
                  h('dt', { text: '增量' }),
                  h('dd', {}, h('b', { class: 'badge ' + (r.pass ? 'ok' : 'missing'), testid: 'heap-delta',
                    text: `${(r.delta / 1048576).toFixed(2)} MB（上限 6 MB，${r.pass ? '达标' : '超标'}）` }))));
              }
              e.target.disabled = false;
            },
            text: '20 次退出再回收堆探针',
          })),
        benchBox, budgetBox, heapBox),
    ),
    h('section', { class: 'card', style: 'margin-bottom:14px' },
      h('h2', { text: '规格自检（引擎确定性断言，32 项）' },
        h('button', { class: 'btn sm ghost', testid: 'selftest-run', onclick: () => renderSelf(E.selfCheck()), text: '运行自检' })),
      selfBox),
    h('section', { class: 'card' }, h('h2', { text: '收稿/核句流水（每稿一条，含 128 本紧凑快照与展厅试送）' }), logBox),
  );

  doVerify();
  renderLog();
  renderBudget();
  renderBench();
  if (d.records.length) renderSelf(E.selfCheck());
}

function renderStepLog(rec) {
  const details = h('details', { class: 'drill-step', testid: `drill-step-${rec.n}` });
  details.append(h('summary', {},
    h('span', { class: 'badge ' + (rec.action === 'silence' ? 'silence' : 'missing'), text: rec.action === 'silence' ? '换静默' : '删条目' }),
    document.createTextNode(` ${rec.label}　`),
    h('span', { class: 'muted', text: `核128：文${rec.counts.text}/静${rec.counts.silence}/缺${rec.counts.missing}` })));
  const body = h('div', { style: 'margin:8px 0 4px' });
  body.append(h('div', { class: 'row', style: 'gap:8px' },
    h('span', { class: 'chip ' + (rec.r0.status === 'missing' ? 'loop' : rec.r0.status), testid: `step-${rec.n}-r0`,
      text: `查0本→${rec.r0.status === 'missing' ? '缺译' : E.STATUS_LABEL[rec.r0.status]}·源${rec.r0.source}` }),
    h('span', { class: 'chip ' + (rec.r1.status === 'missing' ? 'loop' : rec.r1.status), testid: `step-${rec.n}-r1`,
      text: `查1本→${rec.r1.status === 'missing' ? '缺译' : E.STATUS_LABEL[rec.r1.status]}·源${rec.r1.source}` }),
    h('span', { class: 'muted', text: `受影响方言：${rec.affected.map((x) => 'D' + x).join('、')}` })));
  const ttable = h('table', { class: 'tbl', style: 'margin-top:6px' });
  ttable.append(
    h('thead', {},
      h('tr', {},
        h('th', { text: '试送展厅' }),
        h('th', { text: '判定' }),
        h('th', { text: '结果说明' }))));
  const tb = h('tbody');
  for (const t of rec.trials) {
    tb.append(h('tr', { testid: `trial-${rec.n}-${t.lang}` },
      h('td', { class: 'review-id', text: t.lang }),
      h('td', {}, h('span', { class: 'badge ' + (t.ok ? 'ok' : 'missing'), text: t.code })),
      h('td', { text: t.message })));
  }
  ttable.append(tb);
  body.append(ttable);
  body.append(h('div', { class: 'muted', style: 'margin-top:6px',
    text: '旧送审号读回：' + rec.seedReadback.map((x) => `${x.id}=${x.readable ? '可读(' + (x.status === 'silence' ? '静默' : '正文') + ',源' + x.source + ')' : '丢失'}`).join('；') }));
  details.append(body);
  return details;
}

function doNext() {
  const plan = E.drillPlan();
  if (session.drill.cursor >= plan.length) { toast('64 稿已收完；可复位后重跑'); return; }
  const rec = E.applyDrillStep(S(), plan[session.drill.cursor], session.mode);
  session.drill.records.push(rec);
  session.drill.cursor++;
  rerender();
  toast(`第 ${rec.n} 稿已到并核完全 128 本`);
}
function doRunAll() {
  resetSession();
  const recs = E.runDrill(S(), session.mode);
  session.drill.records = recs;
  session.drill.cursor = recs.length;
  rerender();
  toast('64 稿演练完成；头两份勘误断言见上方核验面板');
}
function doReset() {
  resetSession();
  rerender();
  toast('已重建初始校本与预置送审号 SS-0001 / SS-0002');
}
