// src/session.js — 浏览器会话状态（引擎状态 + UI 选择 + 演练游标 + 基准缓存）
import * as E from './engine.js';

const initialQuery = new URLSearchParams(location.search);

export const session = {
  state: E.createState(),
  mode: 'lazy', // lazy=方案乙 逐链追源；compiled=方案甲 整理对照本
  view: (location.hash.replace('#/', '') || 'desk').split('?')[0] || 'desk',
  desk: { book: 0, sentence: 0 },
  intake: {
    sentence: 0, book: 0, lang: 'D0',
    readId: initialQuery.get('review') || '',
    lastRead: null,
  },
  drill: { cursor: 0, records: [] },
  bench: null,
  bootResources: [], // 启动瞬间已加载的资源 URL（首屏初传闭包）
};

export const S = () => session.state;

export function resetSession() {
  session.state = E.createState();
  session.drill = { cursor: 0, records: [] };
  session.intake.lastRead = null;
}
