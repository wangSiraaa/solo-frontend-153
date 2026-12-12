// src/views/quote.js — 视图五：两套报价对照 + 硬性条款验收矩阵
import * as E from '../engine.js';
import { h } from '../dom.js';
import { runBenchmark } from '../widgets.js';

function complianceRow(clause, behavior, hook) {
  return h('tr', {}, h('td', { text: clause }), h('td', { text: behavior }), h('td', {}, h('code', { class: 'k', text: hook })));
}

export function renderQuote(root) {
  const b = runBenchmark();
  const L = b.both.lazy, C = b.both.compiled, Lk = b.lookup;
  root.append(
    h('section', { class: 'card', style: 'margin-bottom:14px' },
      h('h2', { text: '两套浏览器校录台报价 · 均包含静默回查与展厅当天换带限制' }),
      h('p', { class: 'muted', text: '两套方案共用同一套领域规则与闸门，仅“来源解析的组织方式”不同；在校录台顶部切换“回查方案”可对任意句子比对两案结果（界面会显示“甲乙两案一致”）。' })),
    h('div', { class: 'grid cols-2', style: 'margin-bottom:14px' },
      h('section', { class: 'card', testid: 'quote-plan-a' },
        h('h2', { text: '方案甲 · 整理好的整套对照本' }, h('span', { class: 'badge text', text: '查句一次定位' })),
        h('ul', { class: 'check-list' },
          h('li', { class: 'pass', text: '收稿后按方言重整 32 校次 × 300 句的对照结果（状态码 + 来源校次号紧凑表）。' }),
          h('li', { class: 'pass', text: `点句查表即得结论：2000 次定位实测 ${Lk.compiledLookupMs} ms（约 ${(Lk.compiledLookupMs / 2000 * 1000).toFixed(2)} µs/次）。` }),
          h('li', { class: 'fail', text: `新收一份改稿要重新整理受影响方言：本演练全局紧前借链下，校次 5 一改波及 D0–D3，重整约 ${Lk.reorgAffectedMs} ms。` }),
          h('li', { class: 'pass', text: `改稿 + 核全 128 本（含重整）预热三遍取中 ${C.median} ms，<100 ms 达标：${C.pass ? '是' : '否'}。` }),
          h('li', { text: '最适合：字幕很少改、展厅高频查句与核稿。' })),
        h('div', { class: 'quote-block', text: '报价包含：对照本整理器、受影响方言反向闭包与增量置脏/重整、来源校次号展示、静默即停语义、收录台送审闸门、展厅当日可换带语种维护、跨语种送审号读回、性能与堆预算验收。' })),
      h('section', { class: 'card', testid: 'quote-plan-b' },
        h('h2', { text: '方案乙 · 保留各本来稿，点句时追来源' }, h('span', { class: 'badge seal', text: '收稿便宜' })),
        h('ul', { class: 'check-list' },
          h('li', { class: 'pass', text: '每本只保存自己的来稿条目；收稿就是一次 Map 写入/删除，不重整任何表。' }),
          h('li', { class: 'pass', text: `点句时沿每本单独指定的上级实时回溯，链长即成本：2000 次追链实测 ${Lk.lazyLookupMs} ms；碰上好几层借译会慢一些。` }),
          h('li', { class: 'pass', text: `改稿 + 核全 128 本预热三遍取中 ${L.median} ms，<100 ms 达标：${L.pass ? '是' : '否'}。` }),
          h('li', { class: 'pass', text: '静默条目同样在回溯第一时间命中并停止；0↔1 回环与链顶无文都正确报缺译（见演练头两份勘误）。' }),
          h('li', { text: '最适合：改稿频繁、借译层数不多、需要保留每校次原始来稿的校录现场。' })),
        h('div', { class: 'quote-block', text: '报价包含：来稿条目编辑、逐链回溯与环检测、来源链可视化、核全 128 本、静默回查（绝不透借旧译文）、收录台送审闸门、展厅当日换带限制、旧送审号跨语种可读、20 次进出目录堆增量 ≤6 MB 与初传 ≤32 kB 验收。' }))),
    h('section', { class: 'card', testid: 'quote-clauses' },
      h('h2', { text: '两套报价共同的硬性条款（验收口径）' }),
      h('p', { class: 'quote-block', testid: 'quote-mandatory', text:
        '两套报价都必须完整包含以下两条，且不因选用甲（整理对照本）或乙（逐链追源）而打折：\n' +
        '一、静默回查：从当前校次沿每本单独指定的上级回溯，遇到第一条有记载的句子时，若该记载是口述者刻意留下的静默（空记载标记），立即停在这一本并标“静默”与来源校次号，绝不再向下借用旧译文（修复“喇叭在静默处念起借来的旧译文”）；只有绕回原链仍无文字才报缺译。\n' +
        '二、展厅当天的换带限制：展厅自行维护当日可换带的语种；未开放语种不得新增送审条目，缺译无来源不得送审，带源静默可以送审；但任何已生成的送审号（含另一语种的号）带回浏览器都必须读回原句与原来源。\n' +
        '另含验收数字：改稿与核句预热后三遍取中累计 < 100 ms（展厅交件另计）、目录程序初传 ≤ 32 kB 且重查不重传、二十次退出再回收堆增量 ≤ 6 MB。' }),
      h('div', { class: 'tbl-wrap' },
        h('table', { class: 'tbl', testid: 'compliance-table' },
          h('thead', {}, h('tr', {}, h('th', { text: '题目条款' }), h('th', { text: '落地行为' }), h('th', { text: '验收钩子' }))),
          h('tbody', {},
            complianceRow('四种地方话各 32 校次，共 128 本；校本 0..127', '方言 d=floor(id/32)，目录按四组各 32 本渲染', 'catalog-dialect-0..3 / OralHistory.state.books'),
            complianceRow('每校次单独指定上级；同方言两次校录可有不同借译', '校录台“上级”下拉可逐本设置，借链实时生效；默认演练图 0→1、其余→前一本', 'parent-select / setParent()'),
            complianceRow('第一条有记载句；记载为空即停并标静默与来源；绕回原链无文报缺译', 'resolve() 三态 text/silence/missing；静默带 source 即停；visited 环检测', 'resolve(book,sentence) / 演练头两份面板'),
            complianceRow('核稿显示来源校次号', '每个结果与 128 本核表都显示 source 校次号', 'source-book / verify-source-N'),
            complianceRow('0 借 1、其余借紧前；0 与 1 可成环借不到', '头两份勘误：一後 0/1 均静默源 0 且全 128 同源；撤条後 0/1 与全 128 均缺译', 'head-1-b0…head-2-b1'),
            complianceRow('只准有来源句送字幕带；静默也能送审', 'submitReview 对 missing 返回 NO_SOURCE；silence 生成静默快照条目', 'submit-review / submit-error'),
            complianceRow('展厅维护当日可换带语种；未开放语种不得新增送审条目', '展厅开关 swappable；evaluateSubmission 返回 LANG_CLOSED 且不写册', 'hall-open-D0..D3'),
            complianceRow('另一语种送审号带回浏览器仍读回原句与原来源', '送审号全局 Map + 不可变快照；读回不按语种过滤；支持 ?review= 直达', 'read-id / readback / readReview(id)'),
            complianceRow('每稿到后核全 128 本并试送可换带与临休展厅；旧号可读', 'applyDrillStep 产出 128 本紧凑快照、四厅试送判定与种子号读回状态', 'drill-log / runDrill()'),
            complianceRow('预热三遍取中，改稿与核句 <100ms，展厅交件另计', 'benchmarkBoth() 预热 1 + 3 次取中；演练页可一键实测两方案', 'bench-run / OralHistory.benchmark()'),
            complianceRow('目录程序初传 ≤32kB；重查不重传', '零依赖原生 ESM + esbuild 压缩分块；scripts/budget.mjs 校验 dist 初始包；资源面板列传输体积', 'budget-result / npm run budget'),
            complianceRow('二十次退出再回收，堆至多增 6MB', '视图随路由整体卸载、监听器随节点回收；heapProbeCycles(20) 实测', 'heap-probe / OralHistory.heapProbe()'),
          ),
        ),
      ),
    ),
  );
};