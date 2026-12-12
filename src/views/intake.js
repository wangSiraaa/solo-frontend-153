// src/views/intake.js — 视图二：收录台（送审闸门 + 跨语种送审号读回 + 在册清单）
import * as E from '../engine.js';
import { h, clear, toast } from '../dom.js';
import { session, S } from '../session.js';
import { bookOptions, langOptions, resultPanel, renderReviewRecord, STATUS_BADGE } from '../widgets.js';

export function renderIntake(root) {
  const it = session.intake;
  const formCard = h('section', { class: 'card' });
  const preview = h('div', { testid: 'intake-preview' });
  const errorBox = h('div', { class: 'result-box missing', testid: 'submit-error', style: 'display:none' });
  const okBox = h('div', { testid: 'submit-ok' });

  function refreshPreview() {
    clear(preview);
    preview.append(resultPanel(S(), it.book, it.sentence, session.mode, 'intake-resolve'));
  }
  function showError(msg) {
    errorBox.style.display = '';
    clear(errorBox);
    errorBox.append(h('strong', { text: '不予送审：' }), document.createTextNode(msg));
  }
  function clearError() { errorBox.style.display = 'none'; }

  formCard.append(
    h('h2', { text: '收录台 · 把有来源的句子送进展厅字幕带' }),
    h('p', { class: 'muted', text: '只有核稿得到来源（正文来源校次号，或带源静默的标记校次号）的句子可送；缺译句一律拒收。静默同样可以送审，字幕带以停顿标记呈现。' }),
    h('div', { class: 'row', style: 'gap:12px;align-items:flex-end' },
      h('label', { class: 'fld' }, '句号',
        h('input', { type: 'number', min: '0', max: '299', value: it.sentence, testid: 'intake-sentence', style: 'width:110px',
          oninput: (e) => { it.sentence = Number(e.target.value) || 0; clearError(); refreshPreview(); },
          onchange: (e) => { it.sentence = Math.max(0, Math.min(299, Number(e.target.value) || 0)); refreshPreview(); } })),
      h('label', { class: 'fld' }, '来源视点校次',
        h('select', { testid: 'intake-book', onchange: (e) => { it.book = Number(e.target.value); clearError(); refreshPreview(); } }, ...bookOptions(it.book))),
      h('label', { class: 'fld' }, '目标语种 / 展厅（当日安排）',
        h('select', { testid: 'intake-lang', onchange: (e) => { it.lang = e.target.value; clearError(); } }, ...langOptions(it.lang)))),
    preview, errorBox, okBox,
    h('div', { class: 'row', style: 'margin-top:10px' },
      h('button', { class: 'btn seal', testid: 'submit-review', onclick: onSubmit, text: '送审 · 新增送审条目' }),
      h('span', { class: 'muted', text: '闸门：有来源 + 该语种今日开放换带；展厅临休只暂缓现场交件。' })));

  function onSubmit() {
    clearError(); clear(okBox);
    const res = E.submitReview(S(), { sentence: it.sentence, book: it.book, lang: it.lang, mode: session.mode });
    if (!res.ok) { showError(res.message); toast('送审被拒：' + res.code, true); return; }
    const r = res.review;
    okBox.append(h('div', { class: 'result-box ' + r.status, testid: 'submit-ok-box' },
      h('div', { class: 'row spread' },
        h('span', { class: 'review-id', testid: 'review-id', text: r.id }),
        STATUS_BADGE(r.status),
        h('span', { class: 'badge ' + (E.langOpenToday(S(), r.lang) ? 'ok' : 'warn'), text: r.lang + ' · ' + (E.langOpenToday(S(), r.lang) ? '当日可换带' : '未开放') })),
      h('div', { class: 'src-line' }, '已登记送审条目；原句与原来源已固化为快照。来源校次号：', h('b', { testid: 'submitted-source', text: String(r.source) })),
      r.status === 'silence'
        ? h('div', { class: 'silence-mark', text: '〔 静 默 〕' })
        : h('div', { class: 'sentence-text', text: r.payload.text })));
    toast('送审成功，送审号 ' + r.id);
    refreshList();
  }

  const readCard = h('section', { class: 'card' });
  const readResult = h('div', { testid: 'readback' });
  readCard.append(
    h('h2', { text: '送审号读回 · 不按当前语种过滤' }),
    h('p', { class: 'muted', text: '把任一语种的送审号带回浏览器（或用 ?review=送审号 打开本页），都能读回提交时的原句与原来源校次号。' }),
    h('div', { class: 'row' },
      h('input', { type: 'text', value: it.readId, placeholder: '例如 SS-0001', testid: 'read-id', style: 'width:220px',
        oninput: (e) => { it.readId = e.target.value; } }),
      h('button', { class: 'btn', testid: 'read-btn', onclick: doRead, text: '读回原句与来源' })),
    readResult);

  function doRead() {
    const id = it.readId.trim();
    const rec = E.readReview(S(), id);
    clear(readResult);
    if (!rec) {
      readResult.append(h('div', { class: 'result-box missing', testid: 'readback-missing',
        text: `未找到送审号「${id}」。送审号只在当前校录台会话的登记册中。` }));
      return;
    }
    it.lastRead = rec;
    readResult.append(renderReviewRecord(rec));
  }

  const listCard = h('section', { class: 'card' });
  const listBody = h('div', { testid: 'review-list-body' });
  listCard.append(h('h2', { text: '在册送审条目（跨语种全局可读）' }), listBody);

  function refreshList() {
    clear(listBody);
    const recs = E.listReviews(S());
    if (!recs.length) { listBody.append(h('p', { class: 'muted', text: '暂无送审条目。' })); return; }
    const table = h('table', { class: 'tbl', testid: 'review-table' });
    table.append(h('thead', {}, h('tr', {},
      ...['送审号', '语种', '句号', '状态', '来源校次', '提交内容摘要', '操作'].map((x) => h('th', { text: x })))));
    const tb = h('tbody');
    for (const r of recs) {
      tb.append(h('tr', { testid: `review-row-${r.id}` },
        h('td', {}, h('span', { class: 'review-id', text: r.id })),
        h('td', { text: r.lang }),
        h('td', { text: String(r.sentence) }),
        h('td', {}, STATUS_BADGE(r.status)),
        h('td', { testid: `review-source-${r.id}`, text: String(r.source) }),
        h('td', { text: r.status === 'silence' ? '〔静默〕' : (r.payload.text || '').slice(0, 26) + '…' }),
        h('td', {}, h('button', {
          class: 'btn ghost sm', testid: `read-${r.id}`,
          onclick: () => { it.readId = r.id; const input = document.querySelector('[data-testid="read-id"]'); if (input) input.value = r.id; doRead(); }, text: '读回',
        }))));
    }
    table.append(tb);
    listBody.append(h('div', { class: 'tbl-wrap', style: 'max-height:300px' }, table));
  }

  root.append(h('div', { class: 'grid cols-2', style: 'margin-bottom:14px' }, formCard, readCard), listCard);
  refreshPreview();
  refreshList();
  if (it.readId) doRead();
}
