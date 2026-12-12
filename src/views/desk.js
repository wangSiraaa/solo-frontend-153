// src/views/desk.js — 视图一：校录台（默认首屏，进入初始包）
import * as E from '../engine.js';
import { h } from '../dom.js';
import { session, S } from '../session.js';
import { rerender } from '../nav.js';
import { bookOptions, buildCatalogGrid, resultPanel } from '../widgets.js';
import { toast } from '../dom.js';

export function renderDesk(root) {
  const d = session.desk;
  root.append(
    h('section', { class: 'card', style: 'margin-bottom:14px' },
      h('h2', { text: '校录台 · 选择校次与句号' },
        h('span', { class: 'badge gray', testid: 'dialect-badge', text: `${E.DIALECT_NAMES[E.dialectOf(d.book)]} · 校次 ${d.book}` })),
      h('div', { class: 'row', style: 'gap:14px' },
        h('label', { class: 'fld' }, '视点校次（0–127）',
          h('select', {
            testid: 'book-select', 'aria-label': '视点校次',
            onchange: (e) => { d.book = Number(e.target.value); rerender(); },
          }, ...bookOptions(d.book))),
        h('label', { class: 'fld' }, '句号（从 0 起，共 300）',
          h('input', {
            type: 'number', min: '0', max: '299', value: d.sentence, testid: 'sentence-input',
            style: 'width:130px', onchange: (e) => { d.sentence = Math.max(0, Math.min(299, Number(e.target.value) || 0)); rerender(); },
          })),
        h('div', { class: 'fld' }, '句号翻页',
          h('div', { class: 'row' },
            h('button', { class: 'btn ghost sm', testid: 'sentence-prev', onclick: () => { d.sentence = (d.sentence + 299) % 300; rerender(); }, text: '上一句' }),
            h('button', { class: 'btn ghost sm', testid: 'sentence-next', onclick: () => { d.sentence = (d.sentence + 1) % 300; rerender(); }, text: '下一句' }))),
        h('div', { class: 'fld' }, '回查方案',
          h('div', { class: 'pill-tabs', testid: 'strategy-toggle', role: 'tablist' },
            h('button', { type: 'button', class: session.mode === 'lazy' ? 'active' : '', testid: 'mode-lazy',
              onclick: () => { session.mode = 'lazy'; rerender(); }, text: '乙 · 点句追来源' }),
            h('button', { type: 'button', class: session.mode === 'compiled' ? 'active' : '', testid: 'mode-compiled',
              onclick: () => { session.mode = 'compiled'; rerender(); }, text: '甲 · 整理对照本' }))),
        h('label', { class: 'fld' }, '本校本的上级（每校次单独指定）',
          h('select', {
            testid: 'parent-select', 'aria-label': '上级校次',
            onchange: (e) => {
              E.setParent(S(), d.book, e.target.value === '' ? null : Number(e.target.value));
              toast(`校次 ${d.book} 的上级已改为 ${e.target.value === '' ? '链顶' : e.target.value}`);
              rerender();
            },
          }, h('option', { value: '', selected: S().books[d.book].parent == null, text: '链顶（无上级）' }),
            ...Array.from({ length: 128 }, (_, id) => h('option', {
              value: id, selected: S().books[d.book].parent === id,
              text: `校次 ${id}${E.dialectOf(id) === E.dialectOf(d.book) ? '（同方言）' : '（跨方言）'}`,
            }))))),
    ),
    h('div', { class: 'grid cols-2' },
      h('section', { class: 'card' },
        h('h2', { text: '核稿回查 · 第一条有记载的句子' }),
        resultPanel(S(), d.book, d.sentence, session.mode),
        h('p', { class: 'muted', text: '规则：遇到显式静默条目即停在该本并标静默与来源校次号；只有绕回原链仍无文字才报缺译。' })),
      h('section', { class: 'card' },
        h('h2', { text: `校次 ${d.book} 的自存条目（收录/改稿）` }),
        renderEntryEditor(S(), d.book, d.sentence))),
    h('section', { class: 'card' },
      h('h2', { text: '整套校本目录（每三十二本同一方言）' },
        h('span', { class: 'muted', text: '点任意校本切换视点；圆点为当前句号的核稿状态' })),
      h('div', { id: 'catalog-grid', testid: 'catalog-grid' },
        ...buildCatalogGrid(S(), d.sentence, d.book, (id) => { d.book = id; rerender(); }, session.mode))),
  );
}

function renderEntryEditor(state, book, sentence) {
  const entry = state.books[book].entries.get(sentence) || null;
  const wrap = h('div', { testid: 'entry-editor' });
  wrap.append(h('div', { class: 'row', style: 'margin-bottom:8px' },
    h('span', { class: 'badge ' + (entry ? (entry.kind === 'silence' ? 'silence' : 'text') : 'gray'), testid: 'entry-state',
      text: entry ? (entry.kind === 'silence' ? '本本条：静默' : '本本条：正文') : '本本条：无自存条目（将向上借）' })));
  const ta = h('textarea', { testid: 'entry-text', placeholder: '录入该句正文；留空保存则使用生成的初稿文本' });
  ta.value = entry && entry.kind === 'text' ? entry.text : E.sentenceText(sentence);
  wrap.append(ta);
  wrap.append(h('div', { class: 'row', style: 'margin-top:10px' },
    h('button', {
      class: 'btn ok sm', testid: 'save-text',
      onclick: () => {
        E.applyRevision(state, { book, sentence, kind: 'text', text: ta.value });
        toast(`校次 ${book} · 句号 ${sentence} 已存入正文`); rerender();
      }, text: '存入正文',
    }),
    h('button', {
      class: 'btn seal sm', testid: 'mark-silence',
      onclick: () => {
        E.applyRevision(state, { book, sentence, kind: 'silence' });
        toast(`校次 ${book} · 句号 ${sentence} 已标为静默（回查在此停止）`); rerender();
      }, text: '换成静默',
    }),
    h('button', {
      class: 'btn ghost sm', testid: 'delete-entry',
      onclick: () => {
        E.applyRevision(state, { book, sentence, kind: 'delete' });
        toast(`校次 ${book} · 句号 ${sentence} 的条目已删除`); rerender();
      }, text: '删除条目',
    })));
  wrap.append(h('p', { class: 'muted', style: 'margin-top:10px',
    text: `每次改稿只写当前校次；甲方案会把受影响方言（${E.affectedDialects(state, book).map((x) => 'D' + x).join('、') || '—'}）的对照本表置脏重整。` }));
  return wrap;
}
