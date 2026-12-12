// scripts/build.mjs — 用 esbuild 打包压缩初始入口并按视图代码分割；产出 dist/。
// esbuild 仅为构建期工具（package.json 保持零运行依赖）。
// 若环境没有可用 esbuild，脚本在触碰 dist/ 之前安全退出，仓库内已构建的 dist/ 仍可直接托管。
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DIST = path.join(ROOT, 'dist');

async function loadEsbuild() {
  const candidates = [
    'esbuild',
    path.join(ROOT, 'node_modules/esbuild/lib/main.js'),
    '/tmp/build-tools/node_modules/esbuild/lib/main.js',
  ];
  for (const spec of candidates) {
    try {
      const mod = await import(spec);
      const eb = mod.default && typeof mod.default.build === 'function' ? mod.default : mod;
      if (eb && typeof eb.build === 'function') return eb;
    } catch { /* 尝试下一个 */ }
  }
  console.warn('[build] 未找到可用 esbuild，跳过构建（保留仓库内已有 dist/）。');
  return null;
}

const esbuild = await loadEsbuild();
if (!esbuild) process.exit(0);

// 确认工具可用后再清理输出目录，避免误删已有产物。
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT, 'app.js')],
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2020'],
  splitting: true,
  charset: 'utf8',
  outdir: DIST,
  chunkNames: 'chunks/[name]-[hash]',
  legalComments: 'none',
  logLevel: 'info',
});

await esbuild.build({
  entryPoints: [path.join(ROOT, 'styles.css')],
  minify: true,
  outfile: path.join(DIST, 'styles.css'),
  legalComments: 'none',
  logLevel: 'info',
});

console.log('[build] done -> dist/');
