// 发版时生成 ota.json：网页资源每个文件的 SHA-256 和大小，用更新私钥签名。
// 游戏里「检查更新」读 main 分支上的这份清单，再到 v<版本号> 这个 tag 下载文件，所以清单要和网页文件一起提交。
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const key = createPrivateKey(await readFile(process.env.OTA_KEY || join(root, 'ota-signing-key.pem')));

// 只收进仓库里有的文件（含还没 git add 的新文件）：玩家是从 GitHub / jsDelivr 按仓库路径下载的
const paths = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'index.html', 'css', 'img', 'js'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean).sort();
const files = {};
for (const p of paths) {
  const b = await readFile(join(root, p));
  files[p] = [createHash('sha256').update(b).digest('hex'), b.length];
}

// 更新说明取发布说明里「更新重点」那几条
const md = await readFile(join(root, `docs/releases/v${pkg.version}.md`), 'utf8').catch(() => '');
const sec = md.split(/^## /m).find(s => s.startsWith('更新重点'));
const notes = sec ? sec.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2).replace(/[`*]/g, '')) : [];
if (!notes.length) console.warn(`⚠ docs/releases/v${pkg.version}.md 里没找到「更新重点」，更新说明是空的`);

const data = JSON.stringify({ version: pkg.version, shell: pkg.otaShell, notes, files });
const sig = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' }).toString('base64');
await writeFile(join(root, 'ota.json'), JSON.stringify({ data, sig }) + '\n');
console.log(`ota.json -> ${pkg.version}（最低安装包 ${pkg.otaShell}），${paths.length} 个文件`);
