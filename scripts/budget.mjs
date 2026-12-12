// scripts/budget.mjs — 校验“目录程序初传最多 32 kB”
// 口径：index.html 首屏加载的脚本闭包 = dist/app.js 及其顶层静态 import 的 chunk
// （与浏览器 performance resource 中 initiatorType=script 的首屏集合一致）。
// 四个视图 chunk 为动态 import，进入对应标签才下载，不计入初传。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const BUDGET = 32 * 1024;

function read(rel) { return fs.readFileSync(path.join(ROOT, rel)); }

if (!fs.existsSync(path.join(DIST, 'app.js'))) {
  console.warn('缺少 dist/app.js，请先运行 npm run build');
  process.exit(2);
}

// 跟随顶层静态 import（构建产物中形如 from"./chunks/xxx.js"）。
const seen = new Set();
const queue = ['dist/app.js'];
const closure = [];
while (queue.length) {
  const rel = queue.shift();
  if (seen.has(rel)) continue;
  seen.add(rel);
  const buf = read(rel);
  closure.push({ rel, buf });
  const src = buf.toString('utf8');
  for (const m of src.matchAll(/from\s*["'](\.\/[^"']+)["']/g)) {
    const next = path.posix.normalize(path.join(path.posix.dirname(rel.replaceAll('\\', '/')), m[1]));
    queue.push(next);
  }
}

let jsRaw = 0;
let jsGz = 0;
for (const { rel, buf } of closure) {
  const g = zlib.gzipSync(buf, { level: 9 });
  jsRaw += buf.length;
  jsGz += g.length;
  console.log(`${rel.padEnd(34)} raw ${String(buf.length).padStart(6)} B  ${(buf.length / 1024).toFixed(2).padStart(7)} kB   gzip ${(g.length / 1024).toFixed(2)} kB`);
}
const css = read('dist/styles.css');
const html = read('index.html');
const cssGz = zlib.gzipSync(css, { level: 9 }).length;
const htmlGz = zlib.gzipSync(html, { level: 9 }).length;

console.log('-'.repeat(80));
console.log(`首屏脚本闭包合计   raw ${jsRaw} B (${(jsRaw / 1024).toFixed(2)} kB) / gzip ${jsGz} B (${(jsGz / 1024).toFixed(2)} kB) / 预算 ${BUDGET} B (32 kB)`);
console.log(`样式 ${(css.length / 1024).toFixed(2)} kB(gz ${(cssGz / 1024).toFixed(2)}) · 文档 ${(html.length / 1024).toFixed(2)} kB(gz ${(htmlGz / 1024).toFixed(2)})`);
console.log(`全部首屏资源       raw ${((jsRaw + css.length + html.length) / 1024).toFixed(2)} kB / gzip ${((jsGz + cssGz + htmlGz) / 1024).toFixed(2)} kB`);

const chunkDir = path.join(DIST, 'chunks');
if (fs.existsSync(chunkDir)) {
  const lazy = fs.readdirSync(chunkDir).filter((f) => !closure.some((c) => c.rel.endsWith(f)));
  if (lazy.length) {
    console.log('\n按需分块（进入对应视图时才传）：');
    for (const f of lazy.sort()) {
      const st = fs.statSync(path.join(chunkDir, f));
      console.log(`  chunks/${f.padEnd(32)} ${(st.size / 1024).toFixed(2)} kB`);
    }
  }
}

if (jsRaw > BUDGET) {
  console.error(`\n✗ 首屏脚本闭包原始体积 ${(jsRaw / 1024).toFixed(2)} kB 超过 32 kB。`);
  process.exit(1);
}
console.log('\n✓ 目录程序初传脚本闭包满足 ≤ 32 kB（服务器 gzip 后传输更小）。');
