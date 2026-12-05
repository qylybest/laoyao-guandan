// 打包前把网页原样复制到 dist-web/，给 Electron / Capacitor 装进安装包。
import { rm, mkdir, cp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-web');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const f of ['index.html', 'css', 'img', 'js']) {
  await cp(join(root, f), join(out, f), { recursive: true });
}
console.log('web bundle ->', out);
