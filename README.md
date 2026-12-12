# 口述史校录台（solo-frontend-153 / fe-sec-153）

为口述史展览的四种地方话构建的**浏览器校录台**：四种方言各 32 个校次、共 128 本可单独选听的译本；
把口述者刻意留下的**静默**作为一等记载沿借链回查，并把有来源（含带源静默）的句子送入收录/展厅流程，
执行展厅“当日可换带语种”限制与跨语种送审号读回。

零运行时第三方依赖：浏览器端是原生 ES Module（构建产物在 `dist/`，源码在 `src/`），
服务端只用 Node 自带 `http/fs/zlib`。

## 运行

```bash
node server.mjs          # 或 npm start / node server.js；默认 http://localhost:8080
PORT=9000 node server.mjs
```

`server.mjs` 提供 gzip、ETag/304、`Cache-Control` 与路径穿越防护。
也可以用任意静态服务器托管本目录（入口 `index.html` → `dist/app.js`），例如：

```bash
python3 -m http.server 8080
```

> 若修改了 `src/` 或 `app.js`，运行 `npm run build`（需要 esbuild；构建脚本在缺少 esbuild 时安全跳过，
> 仓库内已附带构建好的 `dist/`）。

## 自检

```bash
npm test          # Node 内置 test runner：引擎语义 7 组测试（含 300 句×128 本两策略全量等价、64 稿时序）
npm run budget    # 校验首屏脚本闭包原始体积 ≤ 32 KiB
npm run e2e       # Playwright 端到端 41 项（需要 playwright；缺失时安全跳过）
```

`scripts/e2e.mjs` 会在 8153 端口拉起隔离服务，用 Chromium（无缓存、`--expose-gc`、CDP 堆 GC）
实测全部题目条款，报告写到 `/tmp/oh-e2e-report.json`，截图在 `/tmp/oh-shots/`。
在缺少系统库的极简 arm64 容器里，可先把 deb 依赖解压到 `/tmp/chromelibs`，脚本会自动注入 `LD_LIBRARY_PATH`。

浏览器打开后也可在控制台运行 `OralHistory.selfCheck()`（32 项确定性断言，含两策略全量比对与性能基准）。

## 题目场景与实现对照

| 题目约定 | 实现 |
| --- | --- |
| 四种地方话各 32 校次，校本 0..127，每 32 本同一方言 | `src/engine.js`：`BOOK_COUNT=128`，`dialectOf(id)=floor(id/32)`；校录台目录按 4 组各 32 本渲染（`data-testid=catalog-dialect-0..3`、`catalog-book-0..127`） |
| 每个校次单独指定上级；同方言两次校录可有不同借译 | 每本一个 `parent`；校录台“上级”下拉逐本设置（`parent-select` / `OralHistory.setParent`），可跨方言、可设链顶 |
| 从当前本往上查第一条有记载句；记载为空即停并标静默；绕回原链仍无文报缺译 | `resolveChain()` 三态 `text/silence/missing`：命中静默条目立即 `status=silence,source=该本号`；`visited` 环检测返回 `missing`；链顶无文同样缺译 |
| 核稿显示来源校次号 | 结果面板 `source-book`、128 本核表 `verify-source-N`、流水 `r0/r1.source` |
| 演练图：0 借 1，其余借紧前一本（0↔1 成环） | `createState()`：`parent[0]=1`，`parent[i]=i-1` |
| 300 句初稿全在 0 本；29 本奇数句静默；其余本无自存条目 | 工厂数据与题目完全一致（0 本 300 条 text；29 本 150 条奇数 silence） |
| 前 32 句每句连收两稿：先把办稿校次条目换成静默，再删除；办稿校次 `s mod 14`，到 13 回 0 | `drillPlan()` 64 步；`applyDrillStep()` 每稿后立即 `verifyAll(128)` 并对四展厅试送、回读旧号 |
| 头两份勘误：先都静默且来源 0；撤条后 0/1 均缺译 | 演练页“头两份勘误”面板 `head-1-b0/head-1-b1/head-2-b0/head-2-b1` 实时 PASS/FAIL；E2E 与单测锁定 |
| 只准有来源句送字幕带；静默也能送审 | `evaluateSubmission()`：`missing → NO_SOURCE` 拒收；`silence` 生成静默快照送审条目 |
| 展厅自维护当日可换带语种；未开放语种不得新增送审条目 | 展厅页开关 `hall-open-D0..D3`（`setHallFlag/setLanguageOpen`）；关闭时 `submitReview → LANG_CLOSED` 且不写册 |
| 另一语种送审号带回浏览器仍读回原句与原来源 | 送审号全局 Map + 不可变快照（`payload/source` 固化）；读回不按语种过滤；支持 `?review=SS-0002` 直达；`read-review` 面板 |
| 每稿到后核全 128 本并在可换带/临休展厅试送；旧号照旧可读 | 每步记录 128 本紧凑编码（`vc:Uint8Array`、`vs:Int16Array`）、四厅 `trials` 判定、种子号 `seedReadback` |
| 预热后三遍取中，改稿与核句 <100ms，展厅交件另计 | `benchmarkRevisionVerify()` 预热 1 + 3 次取中，计时只含 `applyRevision + verifyAll(128)`；演练页一键实测两方案。本机 Chromium 实测 lazy≈0.3ms、compiled≈2.9ms |
| 目录程序初传 ≤32kB，重查不重传 | esbuild 压缩 + 视图动态分块；首屏脚本闭包（app + 静态共享块）原始 ≈28.6 KiB（`npm run budget`）；模块缓存 + ETag/304；E2E 断言每脚本 URL 只请求一次 |
| 二十次退出再回收，堆至多增 6MB | 视图随路由整体卸载、仅节点级监听；`heapProbeCycles(20)` 探针；E2E 用 CDP `HeapProfiler.collectGarbage` 测 20 次 desk↔quote 往返，实测增量 ≈0.34 MB；应用探针结果 `-7.59 MB`（GC 回收） |
| 两套报价都含静默回查与当天换带限制 | “两套报价”页：甲（整理对照本）/乙（逐链追源）实测对比 + 共同硬性条款 + 12 行验收矩阵 |

## 两套架构（页面顶部可随时切换，结果互相校验“甲乙两案一致”）

- **方案甲 · 整理好的整套对照本**（`mode:'compiled'`）：收稿只改来稿并把受影响方言表置脏；
  下次查句前用“每句一次线性函数图求值”重建脏方言的 `32×300` 状态码/来源紧凑表，查句为一次下标定位。
  改稿成本是重整受影响方言（默认全局紧前链下，改 5 号本的反向闭包波及 D0–D3）。
- **方案乙 · 保留各本来稿，点句时追来源**（`mode:'lazy'`，默认）：收稿只是一次 Map 写/删，零重整；
  点句沿 `parent` 实时回溯，成本随借链层数增长，多层借译会慢一些。

两策略在初始态、64 稿演练后、以及随机借链/随机改稿上对全部 300 句×128 本做了逐格等价测试
（`test/engine.test.mjs`）。

## 浏览器自动化钩子

`window.OralHistory`（在 `dist/app.js` 执行后可用）：

```js
OralHistory.selfCheck()                 // 32 项断言 → { ok, total, failed, checks, benchmark }
OralHistory.resolve(book, sentence, mode?)   // { status:'text'|'silence'|'missing', source, path, text/note }
OralHistory.verifyAll(sentence, mode?)       // 128 行 { rows, vc, vs, counts }
OralHistory.runHeadErrata()             // 复位并只跑头两份勘误，返回两条快照
OralHistory.runDrill(mode?)             // 复位并跑完 64 稿
OralHistory.nextDrillStep()             // 逐稿
OralHistory.reset()                     // 重建初始校本与种子送审号 SS-0001/SS-0002
OralHistory.submitReview({sentence, book, lang, mode})
OralHistory.readReview('SS-0002')       // 跨语种全局读回快照
OralHistory.listReviews()
OralHistory.setLanguageOpen('D2', false) // 展厅当日换带开关
OralHistory.benchmark()                 // { lazy, compiled } 预热+三遍取中
OralHistory.programMetrics()            // 首屏体积/传输计量
OralHistory.heapProbe(20)               // 20 次目录挂载/卸载堆探针
```

关键 `data-testid`：`nav-desk/intake/hall/drill/quote`、`book-select`、`sentence-input`、
`parent-select`、`mode-lazy/mode-compiled`、`resolve-result/resolve-source-book/chain`、
`catalog-book-0..127`、`entry-editor/save-text/mark-silence/delete-entry`、
`submit-review/submit-error/review-id/submitted-source`、`read-id/read-btn/readback/readback-record`、
`hall-open-D0..D3/hall-rest-D0..D3/tape-D0..D3`、`drill-next/drill-run-all/drill-reset/drill-progress`、
`head-1-b0/head-1-b1/head-2-b0/head-2-b1`、`verify-table/verify-source-N`、
`bench-run/bench-result`、`budget-result`、`heap-probe/heap-delta`、`selftest-run/selftest-result`、
`quote-plan-a/quote-plan-b/quote-clauses/compliance-table`。

## 目录

```
index.html               外壳（导航 + 挂载点 + toast），引用 dist/ 产物
styles.css               全部样式（档案纸质感、状态色、目录网格、表格、响应式）
app.js                   启动入口：路由、懒加载、window.OralHistory
src/engine.js            纯领域引擎（数据工厂、两策略回溯/对照本、演练、送审、基准、自检）
src/dom.js               textNode 优先的 h() 构造器与 toast/clear
src/session.js           会话状态
src/nav.js               重绘总线
src/widgets.js           共享构件、资源计量、堆探针
src/views/desk.js        校录台（首屏，静态进初始包）
src/views/intake.js      收录台
src/views/hall.js        展厅
src/views/drill.js       演练核稿/性能资源/自检
src/views/quote.js       两套报价
server.mjs / server.js   零依赖静态服务（gzip/ETag/防穿越）/ 兼容入口
scripts/build.mjs        esbuild 压缩 + 视图分块 → dist/
scripts/budget.mjs       32 kB 预算校验（跟随静态 import 闭包）
scripts/e2e.mjs          Playwright 41 项端到端验收
test/engine.test.mjs     Node 单元/不变量测试
dist/                    已构建产物（首屏 app+共享块 ≈28.6 KiB 原始；四个视图按需分块）
```

## 安全说明

所有用户/改稿文本与来源文辞都通过 `textContent`/文本节点渲染，不经过 `innerHTML` 拼接；
E2E 注入 `<img onerror=...>` 用例确认只显示为原文、不执行、不产生注入节点。
静态服务器对路径做 `path.normalize` + 根目录前缀校验，`..` 与编码穿越均被拒（403/404）。
