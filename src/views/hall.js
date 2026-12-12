// src/views/hall.js — 视图三：展厅（自维护当日可换带语种 / 临休；当日字幕带）
import * as E from '../engine.js';
import { h } from '../dom.js';
import { S } from '../session.js';
import { rerender } from '../nav.js';
import { STATUS_BADGE } from '../widgets.js';
import { toast } from '../dom.js';

export function renderHall(root) {
  root.append(
    h('section', { class: 'card', style: 'margin-bottom:14px' },
      h('h2', { text: '展厅 · 当日可换带语种由展厅自行维护' }),
      h('p', { class: 'muted', text: `今天是 ${S().day}。勾选“当日可换带”表示该语种字幕带今天允许换带、收录台可新增送审条目；取消即对新条目关门（已有送审号与字幕带仍可读）。“临休”表示展厅临时休息，字幕带现场交件暂缓。` })),
    h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(280px,1fr))', testid: 'hall-grid' },
      ...S().halls.map((hl) => renderHallCard(hl))));
}

function renderHallCard(hl) {
  const recs = E.listReviews(S()).filter((r) => r.lang === hl.code);
  const card = h('section', { class: 'hall-card' + (hl.swappable ? '' : ' closed'), testid: `hall-card-${hl.code}` });
  card.append(
    h('div', { class: 'row spread' },
      h('h3', { style: 'margin:0', text: `${hl.code} · ${hl.name}` }),
      h('span', { class: 'badge ' + (hl.swappable ? 'ok' : 'gray'), testid: `hall-open-badge-${hl.code}`,
        text: hl.swappable ? '当日可换带' : '今日未开放' })),
    h('div', { class: 'row', style: 'margin:8px 0;gap:16px' },
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', testid: `hall-open-${hl.code}`, checked: hl.swappable,
          onchange: (e) => { E.setHallFlag(S(), hl.code, 'swappable', e.target.checked); toast(`${hl.code} 当日可换带=${e.target.checked ? '开放' : '关闭'}`); rerender(); } }),
        h('span', { text: '当日可换带（控制新增送审）' })),
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', testid: `hall-rest-${hl.code}`, checked: hl.resting,
          onchange: (e) => { E.setHallFlag(S(), hl.code, 'resting', e.target.checked); toast(`${hl.code} 临休=${e.target.checked ? '是' : '否'}`); rerender(); } }),
        h('span', { text: '临休（暂停交件）' }))),
    h('div', { class: 'row' },
      h('span', { class: 'badge ' + (hl.resting ? 'warn' : 'text'), testid: `hall-rest-badge-${hl.code}`, text: hl.resting ? '临休中' : '正常开放' }),
      h('span', { class: 'muted', text: `在册送审 ${recs.length} 条` })),
    h('div', { class: 'tape', testid: `tape-${hl.code}` },
      recs.length ? recs.map((r) => h('div', { class: 'tape-item', testid: `tape-item-${r.id}` },
        h('span', { class: 'review-id', text: r.id }),
        STATUS_BADGE(r.status),
        h('span', { text: r.status === 'silence' ? `句号 ${r.sentence}：〔静默〕` : `句号 ${r.sentence}：${(r.payload.text || '').slice(0, 20)}…` }),
        h('span', { class: 'muted', text: `源 ${r.source}` })))
        : h('div', { class: 'muted', text: '今日字幕带暂无在册条目。' })));
  return card;
}
