// 打包前把网页原样复制到 dist-web/，给 Electron / Capacitor 装进安装包。
import { rm, mkdir, cp, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-web');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const f of ['index.html', 'css', 'img', 'js', 'ota.json']) {
  await cp(join(root, f), join(out, f), { recursive: true });
}
console.log('web bundle ->', out);

// 游戏靠包里的 ota.json 认自己是哪一版、哪些文件不用重新下载，网页改过就得重新生成
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const { version, files } = JSON.parse(JSON.parse(await readFile(join(out, 'ota.json'), 'utf8')).data);
const stale = [];
for (const [p, [h]] of Object.entries(files)) {
  const b = await readFile(join(out, p)).catch(() => null);
  if (!b || createHash('sha256').update(b).digest('hex') !== h) stale.push(p);
}
if (version !== pkg.version || stale.length) {
  console.warn(`⚠ ota.json（${version}）和现在的网页对不上${stale.length ? `：${stale.join('、')}` : ''}。发版前先运行 npm run ota`);
}
