/**
 * 真机加载验证:按框架的加载器那套流程,从本机目录 import 这个包。
 *
 * 走的是框架自己的 `isWorldDefinition` 与 `resolveExtensionEntry`,
 * 不是我们自己写的判断——这样验出来的才是装载器会看到的样子。
 */
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const pkgDir = fileURLToPath(new URL('..', import.meta.url));
const scratchDir = mkdtempSync(join(tmpdir(), 'minimax-load-probe-'));
const { isWorldDefinition, resolveExtensionEntry } = await import('cortico/extensions.ts');
const { parseExtensionManifest } = await import('cortico/extensions/manifest.ts');
const { dryMountWorld } = await import('cortico/extensions/dry-mount.ts');

const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const parsed = parseExtensionManifest(pkg);
console.log('manifest ok:', parsed.ok);
if (!parsed.ok) {
  console.log('reasons:', parsed.reasons);
  process.exit(1);
}

const entry = resolveExtensionEntry(pkgDir, pkg);
console.log('入口:', entry);
const mod = (await import(pathToFileURL(entry).href)) as { default?: unknown };
const exported = mod.default;
console.log('是 WorldDefinition:', isWorldDefinition(exported));

const report = await dryMountWorld(exported as never, {
  scratchDir,
  packageDir: pkgDir,
  hasWebUiClient: Boolean(parsed.manifest.webUiClient),
});
console.log('\n干装载:');
for (const l of report.ok) console.log('  ok   ', l);
for (const l of report.warnings) console.log('  提醒 ', l);
for (const l of report.failures) console.log('  FAIL ', l);
rmSync(scratchDir, { recursive: true, force: true });
process.exit(report.failures.length ? 1 : 0);
