// app.js — 口述史校录台启动入口：路由、视图懒加载、window.OralHistory 自动化钩子
// 首屏只静态打入校录台（desk）及其共享构件；收录/展厅/演练/报价在首次进入时按需分块加载。
import * as E from './src/engine.js';
import { $, clear } from './src/dom.js';
import { session, S, resetSession } from './src/session.js';
import { setRerender } from './src/nav.js';
import { heapProbeCycles, programMetrics, runBenchmark } from './src/widgets.js';
import { renderDesk } from './src/views/desk.js';

const viewRoot = () => $('#view');

const LOADERS = {
  desk: async () => renderDesk,
  intake: () => import('./src/views/intake.js').then((m) => m.renderIntake),
  hall: () => import('./src/views/hall.js').then((m) => m.renderHall),
  drill: () => import('./src/views/drill.js').then((m) => m.renderDrill),
  quote: () => import('./src/views/quote.js').then((m) => m.renderQuote),
};

function paintNav() {
  document.querySelectorAll('nav.tabs button[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === session.view);
  });
}

let mountSeq = 0;
async function mount() {
  const root = viewRoot();
  if (!root) return;
  const seq = ++mountSeq;
  clear(root);
  root.append(Object.assign(document.createElement('div'), { className: 'muted', textContent: '正在载入校录台…' }));
  const loader = LOADERS[session.view] || LOADERS.desk;
  let render;
  try {
    render = await loader();
  } catch (err) {
    clear(root);
    root.append(Object.assign(document.createElement('div'), {
      className: 'result-box missing', textContent: '视图加载失败：' + (err && err.message ? err.message : err),
    }));
    return;
  }
  if (seq !== mountSeq) return; // 已有更新的导航，丢弃过期渲染
  clear(root);
  render(root);
  paintNav();
}

function go(view) {
  session.view = LOADERS[view] ? view : 'desk';
  const hash = '#/' + session.view;
  if (location.hash !== hash) history.replaceState(null, '', hash);
  paintNav();
  mount();
}

window.addEventListener('hashchange', () => {
  session.view = (location.hash.replace('#/', '') || 'desk').split('?')[0] || 'desk';
  mount();
});

// 顶部导航（静态外壳中的按钮）事件委托。
document.querySelector('nav.tabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (btn) go(btn.dataset.view);
});

setRerender(() => { mount(); });

/* ------------------------------------------------------------ 全局自动化 API */
function refreshAfterApi() { mount(); }

window.OralHistory = {
  version: '1.0.0',
  E,
  get state() { return session.state; },
  get session() { return session; },
  get mode() { return session.mode; },
  setMode(m) { session.mode = m === 'compiled' ? 'compiled' : 'lazy'; refreshAfterApi(); },
  resolve: (book, sentence, mode) => E.resolve(S(), book, sentence, mode || session.mode),
  resolveChain: (book, sentence) => E.resolveChain(S(), book, sentence),
  verifyAll: (sentence, mode) => E.verifyAll(S(), sentence, mode || session.mode),
  setParent: (book, parent) => { const r = E.setParent(S(), book, parent); refreshAfterApi(); return r; },
  putText: (book, sentence, text) => { const r = E.applyRevision(S(), { book, sentence, kind: 'text', text }); refreshAfterApi(); return r; },
  markSilence: (book, sentence, note) => { const r = E.applyRevision(S(), { book, sentence, kind: 'silence', note }); refreshAfterApi(); return r; },
  deleteEntry: (book, sentence) => { const r = E.applyRevision(S(), { book, sentence, kind: 'delete' }); refreshAfterApi(); return r; },
  applyDraft: (draft) => { const r = E.applyRevision(S(), draft); refreshAfterApi(); return r; },
  drillPlan: E.drillPlan,
  nextDrillStep() {
    const plan = E.drillPlan();
    const i = session.drill.cursor;
    if (i >= plan.length) return null;
    const rec = E.applyDrillStep(S(), plan[i], session.mode);
    session.drill.records.push(rec);
    session.drill.cursor++;
    refreshAfterApi();
    return rec;
  },
  runHeadErrata() {
    resetSession();
    const plan = E.drillPlan();
    for (let i = 0; i < 2; i++) {
      session.drill.records.push(E.applyDrillStep(S(), plan[i], session.mode));
    }
    session.drill.cursor = 2;
    refreshAfterApi();
    return session.drill.records;
  },
  runDrill(mode) {
    resetSession();
    const recs = E.runDrill(S(), mode || session.mode);
    session.drill.records = recs;
    session.drill.cursor = recs.length;
    refreshAfterApi();
    return recs;
  },
  reset() { resetSession(); refreshAfterApi(); },
  submitReview: (input) => E.submitReview(S(), input),
  readReview: (id) => E.readReview(S(), id),
  listReviews: () => E.listReviews(S()),
  setHallFlag: (lang, flag, value) => { const h = E.setHallFlag(S(), lang, flag, value); refreshAfterApi(); return h; },
  setLanguageOpen: (lang, open) => { const h = E.setHallFlag(S(), lang, 'swappable', open); refreshAfterApi(); return h; },
  setHallResting: (lang, resting) => { const h = E.setHallFlag(S(), lang, 'resting', resting); refreshAfterApi(); return h; },
  benchmark: (mode) => (mode ? E.benchmarkRevisionVerify({ mode }) : E.benchmarkBoth()),
  benchmarkLookup: E.benchmarkLookup,
  selfCheck: E.selfCheck,
  runBenchmark,
  programMetrics,
  heapProbe: heapProbeCycles,
  go,
};

/* ------------------------------------------------------------ 启动 */
// 同步快照首屏静态闭包（入口 + 静态导入的共享块）；懒加载视图块不在其中。
session.bootResources = performance.getEntriesByType('resource').map((e) => e.name);
paintNav();
mount();
if (session.intake.readId && session.view === 'desk') {
  // ?review=SS-xxxx：把另一语种的送审号直接带回浏览器，落到收录台读回。
  go('intake');
}
console.info('[口述史校录台] ready；自动化钩子见 window.OralHistory；自检 OralHistory.selfCheck()');
