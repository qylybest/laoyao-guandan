const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// 在线更新下载的网页放在用户数据目录的 ota/<版本>/，state.json 记着现在用哪一版、哪一版下载好了在等着试
const BUILTIN = path.join(__dirname, '..', 'dist-web');
const OTA = path.join(app.getPath('userData'), 'ota');
const STATE = path.join(OTA, 'state.json');
const PAGE = 'https://github.com/qylybest/laoyao-guandan/releases/latest';
// 和 js/ota.js 里的是同一把公钥
const PUBKEY = crypto.createPublicKey({
  key: Buffer.from('MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEpR9XUaEPGC57Gq2RbhGDj8eHSPH8sx9/E8VF5dpbP4Sg+ykTEvX5nw4Gyi7O5LBmsvq9C0otshO8mOeUu+YeDg==', 'base64'),
  format: 'der',
  type: 'spki',
});
const VER = /^\d+\.\d+\.\d+$/;

let state = {};
let bundle = BUILTIN;   // 这次打开的网页目录
let trial = null;       // 正在试的新版：进了大厅（ota:ready）才算装好

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const dirOf = v => path.join(OTA, v);
const has = v => VER.test(v || '') && fs.existsSync(path.join(dirOf(v), 'index.html'));

function save() {
  fs.mkdirSync(OTA, { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state));
}

// Windows 上杀毒软件正扫着的文件删不掉：先留着，下次再删
function remove(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true, maxRetries: 3 });
  } catch (e) { /* 留着 */ }
}

function manifest(dir) {
  try {
    return JSON.parse(JSON.parse(fs.readFileSync(path.join(dir, 'ota.json'), 'utf8')).data);
  } catch (e) {
    return null;
  }
}

// 清单里的相对路径只能落在 base 里面
function inside(base, p) {
  const f = path.resolve(base, p);
  if (!f.startsWith(base + path.sep)) throw new Error('路径不对');
  return f;
}

// 下载好还没试过的新版先试；试过却没进大厅的作废。换了安装包，之前更新的网页都作废，用安装包自带的
function pick() {
  try {
    state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch (e) {
    state = {};
  }
  if (state.app !== app.getVersion()) {
    remove(OTA);
    state = { app: app.getVersion() };
    save();
  }
  const p = state.pending;
  if (p && !p.tries && has(p.version)) {
    p.tries = 1;
    save();
    trial = p.version;
    return dirOf(p.version);
  }
  if (p) {
    remove(dirOf(p.version));
    delete state.pending;
    save();
  }
  return has(state.current) ? dirOf(state.current) : BUILTIN;
}

ipcMain.handle('ota:info', () => {
  const m = manifest(bundle);
  return {
    pkg: app.getVersion(),
    web: m ? m.version : app.getVersion(),
    notes: m ? m.notes : [],
    files: m ? m.files : {},
    pending: state.pending ? state.pending.version : null,
  };
});

ipcMain.handle('ota:put', (e, v, p, data) => {
  if (!VER.test(v)) throw new Error('版本号不对');
  const f = inside(dirOf(`${v}.part`), p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, Buffer.from(data));
});

// 验签名，没下载的文件从现在这一版里拷，逐个核对；返回还缺的文件，不缺就记为下载好了
ipcMain.handle('ota:commit', (e, raw) => {
  const { data, sig } = JSON.parse(raw);
  if (!crypto.verify('sha256', Buffer.from(data), { key: PUBKEY, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64'))) {
    throw new Error('签名不对');
  }
  const man = JSON.parse(data);
  if (!VER.test(man.version)) throw new Error('版本号不对');
  const part = dirOf(`${man.version}.part`);
  fs.mkdirSync(part, { recursive: true });
  const need = [];
  for (const [p, [h]] of Object.entries(man.files)) {
    const f = inside(part, p);
    if (fs.existsSync(f) && sha(fs.readFileSync(f)) === h) continue;
    let b = null;
    try {
      b = fs.readFileSync(inside(bundle, p));
    } catch (err) { /* 现在这一版没有这个文件 */ }
    if (b && sha(b) === h) {
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, b);
    } else {
      need.push(p);
    }
  }
  if (need.length) return need;
  fs.writeFileSync(path.join(part, 'ota.json'), raw);
  remove(dirOf(man.version));
  try {
    fs.renameSync(part, dirOf(man.version));
  } catch (err) {
    // 刚写完的文件被杀毒软件占着时文件夹改不了名，就拷一份
    fs.cpSync(part, dirOf(man.version), { recursive: true });
    remove(part);
  }
  state.pending = { version: man.version, tries: 0 };
  save();
  return [];
});

ipcMain.handle('ota:restart', e => {
  const p = state.pending;
  if (!p || !has(p.version)) throw new Error('没有下载好的新版');
  p.tries = 1;
  save();
  trial = p.version;
  bundle = dirOf(p.version);
  BrowserWindow.fromWebContents(e.sender).loadFile(path.join(bundle, 'index.html'));
});

ipcMain.handle('ota:ready', () => {
  if (!trial) return null;
  const v = trial;
  trial = null;
  state.current = v;
  delete state.pending;
  save();
  for (const d of fs.readdirSync(OTA)) {
    if (d !== v && d !== 'state.json') remove(path.join(OTA, d));
  }
  return v;
});

ipcMain.handle('ota:open', (e, url) => {
  if (url === PAGE) shell.openExternal(url);
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#12807f',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      devTools: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  Menu.setApplicationMenu(null);
  try {
    bundle = pick();
  } catch (e) {
    // 更新目录出了问题也得能打开游戏
    bundle = BUILTIN;
    trial = null;
  }
  win.loadFile(path.join(bundle, 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
