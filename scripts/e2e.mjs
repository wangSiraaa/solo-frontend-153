// scripts/e2e.mjs — 端到端验收：拉起零依赖服务器 + Playwright/Chromium 实测题目条款。
// 依赖（仅自检用，运行时零依赖）：playwright 或 playwright-core；
// 本机若未安装，会尝试 /tmp/pwtool/node_modules/playwright；都没有则安全跳过。
// 用法：node scripts/e2e.mjs   （可用 E2E_PORT 改端口）
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 极简容器里 Chromium 可能缺系统库：若已把 deb 依赖解压到 /tmp/chromelibs 则注入库路径。
{
  const libRoot = '/tmp/chromelibs';
  if (existsSync(libRoot)) {
    const dirs = ['lib', 'lib/aarch64-linux-gnu', 'usr/lib', 'usr/lib/aarch64-linux-gnu']
      .map((sub) => path.join(libRoot, sub))
      .filter((d) => existsSync(d));
    process.env.LD_LIBRARY_PATH = [...dirs, process.env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');
  }
}

const PORT = Number(process.env.E2E_PORT || 8153);
const BASE = `http://127.0.0.1:${PORT}`;
const SHOT_DIR = '/tmp/oh-shots';
const REPORT = '/tmp/oh-e2e-report.json';
mkdirSync(SHOT_DIR, { recursive: true });

const checks = [];
function check(name, cond, detail) {
  checks.push({ name, pass: !!cond, detail: detail ?? null });
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${detail !== undefined && !cond ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadPlaywright() {
  for (const mod of ['playwright', 'playwright-core']) {
    try { const pw = require(mod); if (pw?.chromium) return pw; } catch { /* next */ }
  }
  try { return require('/tmp/pwtool/node_modules/playwright'); } catch { return null; }
}

async function waitForServer(logs) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { const r = await fetch(BASE + '/'); if (r.ok) return; } catch { /* */ }
    await sleep(200);
  }
  throw new Error('服务器启动超时\n' + logs.join('\n'));
}

const pw = loadPlaywright();
if (!pw) { console.log('跳过 E2E：未找到 playwright（可在 /tmp/pwtool 安装）。'); process.exit(0); }

const logs = [];
const server = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stdout.on('data', (b) => logs.push(b.toString().trimEnd()));
server.stderr.on('data', (b) => logs.push(b.toString().trimEnd()));
process.on('exit', () => server.kill('SIGKILL'));

let browser;
const errors = [];
const consoleErrors = [];
const requests = [];
try {
  await waitForServer(logs);
  browser = await pw.chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
      '--expose-gc', '--js-flags=--expose-gc', '--enable-precise-memory-info', '--no-first-run', '--disable-gpu'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'zh-CN' });
  await context.addInitScript(() => { try { performance.setResourceTimingBufferSize(4000); } catch { /* */ } });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e && e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType() }));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  // ---------- 0. 首屏目录 ----------
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('[data-testid=catalog-grid]', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="catalog-book-"]').length === 128, null, { timeout: 10000 });
  check('首屏渲染 128 个校本按钮', await page.$$eval('[data-testid^="catalog-book-"]', (e) => e.length) === 128);
  check('四个方言分组', await page.$$eval('[data-testid^="catalog-dialect-"]', (e) => e.length) === 4);
  check('五个主导航', await page.$$eval('nav.tabs button[data-view]', (e) => e.length) === 5);
  const deskText = await page.$eval('[data-testid=resolve-result]', (el) => el.className);
  check('默认 0 本 0 句解析为正文', deskText.includes('text'), deskText);
  const source0 = await page.$eval('[data-testid=resolve-source-book]', (el) => el.textContent);
  check('默认来源校次号为 0', source0 === '0', source0);
  await page.screenshot({ path: '/tmp/oh-shots/01-desk-default.png', fullPage: true });

  // 引擎 32 项规格自检（浏览器内同一套）
  const self = await page.evaluate(() => window.OralHistory.selfCheck());
  check('window.OralHistory.selfCheck() 32 项全过', self.ok && self.failed === 0, { total: self.total, failed: self.failed, bad: self.checks.filter((c) => !c.pass) });

  // 首屏预算（浏览器实测 Resource Timing + 应用快照口径）
  const metrics = await page.evaluate(() => window.OralHistory.programMetrics());
  check('首屏脚本闭包原始体积 ≤ 32 kB', metrics.pass && metrics.scriptRawBytes <= 32 * 1024, metrics);
  const scriptTiming = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter((e) => e.initiatorType === 'script').map((e) => ({ n: e.name.split('/').pop(), raw: e.decodedBodySize, wire: e.transferSize })));
  const scriptRawSum = scriptTiming.reduce((a, e) => a + (e.raw || 0), 0);
  check('Performance API 脚本原始合计 ≤ 32 kB（首屏）', scriptRawSum <= 32 * 1024, { scriptRawSum, scriptTiming });

  // ---------- 1. 头两份勘误（UI 逐步） ----------
  await page.click('[data-testid=nav-drill]');
  await page.waitForSelector('[data-testid=drill-next]', { timeout: 10000 });
  await page.waitForSelector('[data-testid=head-1-b0]');
  check('未收稿前头两份面板为待执行', (await page.getAttribute('[data-testid=head-1-b0]', 'class')) === '');

  await page.click('[data-testid=drill-next]');
  await page.waitForFunction(() => document.querySelector('[data-testid=drill-progress]')?.textContent.includes('1/64'), null, { timeout: 5000 });
  for (const id of ['head-1-b0', 'head-1-b1']) {
    const cls = await page.getAttribute(`[data-testid=${id}]`, 'class');
    const txt = await page.$eval(`[data-testid=${id}]`, (el) => el.textContent);
    check(`勘误一 ${id} 面板 PASS 且显示静默/来源0`, cls.includes('pass') && txt.includes('静默') && txt.includes('来源 0'), { cls, txt });
  }
  let api0 = await page.evaluate(() => ({ b0: window.OralHistory.resolve(0, 0), b1: window.OralHistory.resolve(1, 0) }));
  check('勘误一後 API：0/1 本均 silence 源 0', api0.b0.status === 'silence' && api0.b0.source === 0 && api0.b1.status === 'silence' && api0.b1.source === 0, api0);

  await page.click('[data-testid=drill-next]');
  await page.waitForFunction(() => document.querySelector('[data-testid=drill-progress]')?.textContent.includes('2/64'), null, { timeout: 5000 });
  for (const id of ['head-2-b0', 'head-2-b1']) {
    const cls = await page.getAttribute(`[data-testid=${id}]`, 'class');
    const txt = await page.$eval(`[data-testid=${id}]`, (el) => el.textContent);
    check(`勘误二 ${id} 面板 PASS 且显示缺译`, cls.includes('pass') && txt.includes('缺译'), { cls, txt });
  }
  api0 = await page.evaluate(() => ({ b0: window.OralHistory.resolve(0, 0), b1: window.OralHistory.resolve(1, 0) }));
  check('撤条後 API：0/1 本均 missing（0↔1 回环）', api0.b0.status === 'missing' && api0.b1.status === 'missing', api0);
  const verify0 = await page.evaluate(() => window.OralHistory.verifyAll(0));
  check('撤条後核全 128 本均缺译', verify0.counts.missing === 128, verify0.counts);
  await page.screenshot({ path: '/tmp/oh-shots/02-head-errata.png', fullPage: true });

  // 一键跑完 64 稿
  await page.click('[data-testid=drill-run-all]');
  await page.waitForFunction(() => document.querySelector('[data-testid=drill-progress]')?.textContent.includes('64/64'), null, { timeout: 15000 });
  const headClasses = await page.$$eval('[data-testid=head-checks] > li', (els) => els.map((e) => e.className));
  check('完整演练後头四份断言全 pass', headClasses.length === 4 && headClasses.every((c) => c.includes('pass')), headClasses);
  const fullInv = await page.evaluate(() => {
    const r = (s) => window.OralHistory.resolve(0, s).status;
    return { s0: r(0), s14: r(14), s28: r(28), s1b1: window.OralHistory.resolve(1, 1), s3b29: window.OralHistory.resolve(29, 3) };
  });
  check('完整演练不变量：0/14/28 缺译；句1回落0正文；29本奇数静默保留',
    fullInv.s0 === 'missing' && fullInv.s14 === 'missing' && fullInv.s28 === 'missing' &&
    fullInv.s1b1.status === 'text' && fullInv.s1b1.source === 0 &&
    fullInv.s3b29.status === 'silence' && fullInv.s3b29.source === 29, fullInv);
  const bench = await page.evaluate(() => window.OralHistory.benchmark());
  check('基准 lazy 中位 <100ms', bench.lazy.pass && bench.lazy.median < 100, bench.lazy);
  check('基准 compiled 中位 <100ms', bench.compiled.pass && bench.compiled.median < 100, bench.compiled);

  // 应用内堆探针按钮
  await page.click('[data-testid=heap-probe]');
  await page.waitForSelector('[data-testid=heap-delta]', { timeout: 30000 });
  const heapBadge = await page.$eval('[data-testid=heap-delta]', (el) => ({ cls: el.className, text: el.textContent }));
  check('20 次目录循环堆增量 ≤ 6MB（应用探针）', heapBadge.cls.includes('ok') && /达标/.test(heapBadge.text), heapBadge);

  // ---------- 2. 收录台闸门与跨语种读回 ----------
  await page.click('[data-testid=nav-intake]');
  await page.waitForSelector('[data-testid=submit-review]', { timeout: 10000 });
  // 当前是完整演练後状态：句号0 在 0 本缺译 → 默认送审必须被拒
  await page.waitForSelector('[data-testid=intake-resolve-result].missing', { timeout: 5000 });
  await page.click('[data-testid=submit-review]');
  await page.waitForSelector('[data-testid=submit-error]:not([style*="display: none"])', { timeout: 5000 });
  const errTxt = await page.$eval('[data-testid=submit-error]', (el) => el.textContent);
  check('缺译句送审被拒（NO_SOURCE）', /缺译|没有可送审的来源/.test(errTxt), errTxt);
  check('被拒时不产生成功条目', await page.$('[data-testid=submit-ok-box]') === null);
  const reviewCountAfterReject = await page.evaluate(() => window.OralHistory.listReviews().length);
  check('演练试送为判定不落册；初始在册仅 2 个种子号', reviewCountAfterReject === 2, reviewCountAfterReject);

  // 复位到新鲜校本后正常送审 D0
  await page.evaluate(() => window.OralHistory.reset());
  await page.waitForSelector('[data-testid=intake-resolve-text]', { timeout: 8000 });
  await page.click('[data-testid=submit-review]');
  await page.waitForSelector('[data-testid=submit-ok-box]', { timeout: 5000 });
  const newId = await page.$eval('[data-testid=review-id]', (el) => el.textContent.trim());
  const submittedSource = await page.$eval('[data-testid=submitted-source]', (el) => el.textContent);
  check('开放语种 D0 正文送审成功并给送审号', /^SS-\d{4}$/.test(newId) && submittedSource === '0', { newId, submittedSource });

  // 未开放语种 D3 新增被拒且不写册
  await page.selectOption('[data-testid=intake-lang]', 'D3');
  await page.click('[data-testid=submit-review]');
  await page.waitForFunction(() => {
    const e = document.querySelector('[data-testid=submit-error]');
    return e && e.style.display !== 'none' && /未开放/.test(e.textContent);
  }, null, { timeout: 5000 });
  const countAfterClosed = await page.evaluate(() => window.OralHistory.listReviews().length);
  check('未开放语种 D3 新增送审被拒（LANG_CLOSED）且不写册', countAfterClosed === 3, countAfterClosed);

  // 跨语种读回种子 SS-0002（D1 / 29 本静默源）
  await page.fill('[data-testid=read-id]', 'SS-0002');
  await page.click('[data-testid=read-btn]');
  await page.waitForSelector('[data-testid=readback-record]', { timeout: 5000 });
  const rb = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      id: q('[data-testid=readback-id]')?.textContent,
      lang: q('[data-testid=readback-lang]')?.textContent,
      source: q('[data-testid=readback-source]')?.textContent,
      silence: !!q('[data-testid=readback-silence]'),
    };
  });
  check('另一语种送审号 SS-0002 读回静默与原来源 29', rb.id === 'SS-0002' && rb.lang.includes('D1') && /29/.test(rb.source) && rb.silence, rb);
  // 列表里点 SS-0001 的读回按钮
  await page.click('[data-testid=read-SS-0001]');
  await page.waitForFunction(() => document.querySelector('[data-testid=readback-id]')?.textContent === 'SS-0001', null, { timeout: 5000 });
  const rb1Text = await page.$eval('[data-testid=readback-text]', (el) => el.textContent);
  check('SS-0001 读回 0 句原始初稿文本', /第000句/.test(rb1Text), rb1Text.slice(0, 60));
  await page.screenshot({ path: '/tmp/oh-shots/03-intake-readback.png', fullPage: true });

  // 快照不可变：改掉源条目后旧号读回不变
  await page.evaluate(() => window.OralHistory.deleteEntry(29, 1));
  const rbAfterEdit = await page.evaluate(() => window.OralHistory.readReview('SS-0002'));
  check('源条目删除後旧送审号快照仍读回静默源29', rbAfterEdit.status === 'silence' && rbAfterEdit.source === 29);
  await page.evaluate(() => window.OralHistory.reset());
  await page.waitForSelector('[data-testid=submit-review]', { timeout: 8000 });

  // URL 带回送审号（新页面 = 新会话，种子号确定性重建）
  const page2 = await context.newPage();
  const errs2 = [];
  page2.on('pageerror', (e) => errs2.push(String(e)));
  await page2.goto(BASE + '/?review=SS-0002', { waitUntil: 'domcontentloaded' });
  await page2.waitForSelector('[data-testid=readback-record]', { timeout: 15000 });
  const urlRb = await page2.evaluate(() => ({
    id: document.querySelector('[data-testid=readback-id]')?.textContent,
    lang: document.querySelector('[data-testid=readback-lang]')?.textContent,
    silence: !!document.querySelector('[data-testid=readback-silence]'),
    view: location.hash,
  }));
  check('?review=SS-0002 直达收录台并跨语种读回', urlRb.id === 'SS-0002' && urlRb.lang.includes('D1') && urlRb.silence, urlRb);
  check('直达页无页面错误', errs2.length === 0, errs2.slice(0, 3));
  await page2.close();

  // ---------- 3. 展厅当日换带维护 ----------
  await page.click('[data-testid=nav-hall]');
  await page.waitForSelector('[data-testid=hall-card-D0]', { timeout: 10000 });
  const d2Closed = await page.getAttribute('[data-testid=hall-card-D2]', 'class');
  const d2Badge = await page.$eval('[data-testid=hall-open-badge-D2]', (el) => el.textContent);
  check('默认 D2 语种当日未开放', d2Closed.includes('closed') && d2Badge.includes('未开放'), { d2Closed, d2Badge });
  const d1Rest = await page.$eval('[data-testid=hall-rest-badge-D1]', (el) => el.textContent);
  check('D1 展厅默认临休但旧号字幕带仍在', d1Rest.includes('临休') && await page.$('[data-testid=tape-item-SS-0002]') !== null, d1Rest);
  // 展厅自行开放 D2
  await page.check('[data-testid=hall-open-D2]');
  await page.waitForFunction(() => document.querySelector('[data-testid=hall-open-badge-D2]')?.textContent.includes('当日可换带'), null, { timeout: 5000 });
  // 收录台向新开放的 D2 送审
  await page.click('[data-testid=nav-intake]');
  await page.waitForSelector('[data-testid=submit-review]');
  await page.selectOption('[data-testid=intake-lang]', 'D2');
  await page.click('[data-testid=submit-review]');
  await page.waitForSelector('[data-testid=submit-ok-box]', { timeout: 5000 });
  const d2Id = await page.$eval('[data-testid=review-id]', (el) => el.textContent.trim());
  check('展厅开放 D2 後收录台可新增 D2 送审条目', /^SS-\d{4}$/.test(d2Id), d2Id);
  // 回到展厅关闭 D2：新条目仍在字幕带
  await page.click('[data-testid=nav-hall]');
  await page.waitForSelector('[data-testid=hall-card-D2]');
  await page.uncheck('[data-testid=hall-open-D2]');
  await page.waitForFunction(() => document.querySelector('[data-testid=hall-open-badge-D2]')?.textContent.includes('未开放'), null, { timeout: 5000 });
  check('关闭 D2 後刚送的条目仍在 D2 字幕带', await page.$(`[data-testid=tape-item-${d2Id}]`) !== null);
  await page.screenshot({ path: '/tmp/oh-shots/04-hall.png', fullPage: true });

  // ---------- 4. 20 次目录进出 + GC 堆增量 ----------
  const forceGc = async () => {
    await page.evaluate(() => { try { if (window.gc) { window.gc(); window.gc(); } } catch { /* */ } });
    await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
    await sleep(250);
  };
  await page.click('[data-testid=nav-desk]');
  await page.waitForSelector('[data-testid=catalog-grid]');
  await forceGc();
  const heapBefore = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : null);
  for (let i = 0; i < 20; i++) {
    await page.click('[data-testid=nav-desk]');
    await page.waitForSelector('[data-testid=catalog-grid]', { timeout: 8000 });
    await page.click('[data-testid=nav-quote]');
    await page.waitForSelector('[data-testid=quote-clauses]', { timeout: 8000 });
  }
  await forceGc();
  await sleep(500);
  const heapAfter = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : null);
  const heapDelta = heapBefore != null && heapAfter != null ? heapAfter - heapBefore : null;
  check('20 次退出目录/进入报价往返并 GC 后堆增量 ≤ 6 MB', heapDelta != null && heapDelta <= 6 * 1024 * 1024,
    { heapBefore, heapAfter, heapDeltaMiB: heapDelta == null ? null : (heapDelta / 1048576).toFixed(2) });

  // 重查不重传：入口脚本与各动态块在无缓存下每 URL 至多请求一次（模块缓存）
  const scriptReqs = requests.filter((r) => r.type === 'script' && r.url.includes('/dist/'));
  const counts = {};
  for (const r of scriptReqs) { const u = r.url.split('?')[0]; counts[u] = (counts[u] || 0) + 1; }
  const repeated = Object.entries(counts).filter(([, n]) => n > 1);
  check('程序脚本无重复请求（重查不重传/模块缓存）', repeated.length === 0, counts);

  // ---------- 5. XSS 安全：动态文本一律 textNode ----------
  await page.evaluate(() => window.OralHistory.reset());
  await page.click('[data-testid=nav-desk]');
  await page.waitForSelector('[data-testid=catalog-grid]');
  await page.fill('[data-testid=sentence-input]', '5');
  await page.dispatchEvent('[data-testid=sentence-input]', 'change');
  await page.waitForFunction(() => document.querySelector('[data-testid=resolve-source-book]')?.textContent === '0');
  await page.evaluate(() => window.OralHistory.putText(0, 5, '<img src=x onerror="window.__xssFired=1"><b>粗</b>'));
  // API 改稿触发了重绘（仍在 desk）；重新把句号切到 5 并等待文本
  await page.waitForFunction(() => {
    const t = document.querySelector('[data-testid=resolve-text]')?.textContent || '';
    return t.includes('onerror');
  }, null, { timeout: 5000 });
  const xssFired = await page.evaluate(() => window.__xssFired ?? null);
  const injectedImgs = await page.locator('#view img').count();
  const rawShown = await page.$eval('[data-testid=resolve-text]', (el) => el.textContent.includes('<img'));
  check('恶意句子按纯文本渲染（无注入执行/无 img 节点）', xssFired === null && injectedImgs === 0 && rawShown, { xssFired, injectedImgs });

  // ---------- 6. 报价页内容 ----------
  await page.click('[data-testid=nav-quote]');
  await page.waitForSelector('[data-testid=compliance-table]');
  const clauseTxt = await page.$eval('[data-testid=quote-clauses]', (el) => el.textContent);
  check('报价页包含静默回查与换带限制条款', clauseTxt.includes('静默回查') && clauseTxt.includes('当日可换带') && clauseTxt.includes('32 kB') && clauseTxt.includes('6 MB'));
  await page.screenshot({ path: '/tmp/oh-shots/05-quote.png', fullPage: true });

  // ---------- 7. 全局错误 ----------
  const seriousConsole = consoleErrors.filter((t) => !/Failed to load resource|favicon|404/.test(t));
  check('浏览器全程无未捕获页面错误', errors.length === 0, errors.slice(0, 5));
  check('控制台无严重脚本错误', seriousConsole.length === 0, seriousConsole.slice(0, 5));

  await context.close();
  await browser.close();
} catch (e) {
  check('E2E 执行未抛异常', false, String(e && e.stack || e));
  try { if (browser) await browser.close(); } catch { /* */ }
} finally {
  server.kill('SIGKILL');
  await sleep(200);
  const failed = checks.filter((c) => !c.pass).length;
  const report = { at: new Date().toISOString(), total: checks.length, failed, checks };
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(`\n== E2E 汇总：${checks.length - failed}/${checks.length} 通过；报告 ${REPORT}；截图 /tmp/oh-shots ==`);
  process.exit(failed ? 1 : 0);
}
