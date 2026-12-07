/**
 * 打 WebUI 面板产物:src/webui/client.ts → dist/webui.js。
 *
 * 面板在浏览器侧跑,只对 `cortico/*` 做 import type,产物里没有框架代码。
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const pkgDir = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(pkgDir, 'dist');

await build({
  entryPoints: [join(pkgDir, 'src/webui/client.ts')],
  outfile: join(outDir, 'webui.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
  logLevel: 'info',
});

console.log('built dist/webui.js');
