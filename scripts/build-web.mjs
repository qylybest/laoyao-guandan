// 打包前把网页整理到 dist-web/：逻辑脚本压缩混淆，语音数据和静态资源原样复制。
// 源码仓库里的 js/ 保持可读，这里只产出给 Electron / Capacitor 装进安装包的那一份。
import { readFile, writeFile, rm, mkdir, cp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JavaScriptObfuscator from 'javascript-obfuscator';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist-web');

// voice-clips.js 是 base64 音频，混淆只会让体积翻倍，原样复制
const OBFUSCATE = ['cards.js', 'ai.js', 'game.js', 'sorter.js', 'ui.js', 'app.js'];
const COPY_JS = ['voice-clips.js'];

// renameGlobals 关掉：Engine / UI / Cards 等跨文件全局名要保持不变，否则文件之间对不上。
// 不开 controlFlowFlattening：电脑思考有时间上限，保留执行速度，靠改名 + 字符串数组达到不可读。
const options = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  identifierNamesGenerator: 'mangled',
  renameGlobals: false,
  numbersToExpressions: true,
  simplify: true,
  splitStrings: false,
  selfDefending: false,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
};

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'js'), { recursive: true });

await cp(join(root, 'index.html'), join(out, 'index.html'));
await cp(join(root, 'css'), join(out, 'css'), { recursive: true });
await cp(join(root, 'img'), join(out, 'img'), { recursive: true });
for (const f of COPY_JS) await cp(join(root, 'js', f), join(out, 'js', f));

for (const f of OBFUSCATE) {
  const code = await readFile(join(root, 'js', f), 'utf8');
  const res = JavaScriptObfuscator.obfuscate(code, options).getObfuscatedCode();
  await writeFile(join(out, 'js', f), res);
  console.log(`obfuscate ${f}: ${code.length} -> ${res.length}`);
}
console.log('web bundle ->', out);
