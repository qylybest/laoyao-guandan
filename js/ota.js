'use strict';
/* 在线更新：只换网页文件（牌桌、规则、特效、音效都在网页里），安卓和 Windows 的外壳不动；外壳也改了的版本，提示去下载安装包。
   清单 ota.json 用发布私钥签了名，每个文件再按清单核对 SHA-256，有一处对不上就不装。
   新版先试着打开，进了大厅才算装好；没进去，下次打开还是原来的版本 */
const OTA = (() => {
  const REPO = 'qylybest/laoyao-guandan';
  // 先连 GitHub；国内常连不上，再换 jsDelivr 镜像
  const SOURCES = [
    { list: `https://raw.githubusercontent.com/${REPO}/main/ota.json`, file: (v, p) => `https://raw.githubusercontent.com/${REPO}/v${v}/${p}` },
    { list: `https://cdn.jsdelivr.net/gh/${REPO}@main/ota.json`, file: (v, p) => `https://cdn.jsdelivr.net/gh/${REPO}@v${v}/${p}` },
  ];
  const PAGE = `https://github.com/${REPO}/releases/latest`;
  // 和 electron/main.js 里的是同一把公钥
  const PUBKEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEpR9XUaEPGC57Gq2RbhGDj8eHSPH8sx9/E8VF5dpbP4Sg+ykTEvX5nw4Gyi7O5LBmsvq9C0otshO8mOeUu+YeDg==';

  const cap = window.Capacitor;
  const P = (cap && cap.Plugins) || {};
  const android = !!(cap && cap.getPlatform && cap.getPlatform() === 'android' && P.Filesystem && P.App && P.WebView);
  const shell = window.laoyaoShell;   // Electron 的 preload 给的
  const supported = (android || !!shell) && !!(window.crypto && crypto.subtle);
  const DATA = 'DATA';
  const PENDING = 'ota/pending.json';

  const cmp = (a, b) => {
    const x = a.split('.').map(Number), y = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    return 0;
  };
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  function base64(b) {
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }

  async function get(url, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return new Uint8Array(await r.arrayBuffer());
    } finally {
      clearTimeout(t);
    }
  }

  let key = null;
  async function open(raw) {
    const { data, sig } = JSON.parse(raw);
    key = key || crypto.subtle.importKey('spki', bytes(PUBKEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await key, bytes(sig), new TextEncoder().encode(data))) throw new Error('签名不对');
    const man = JSON.parse(data);
    if (!/^\d+\.\d+\.\d+$/.test(man.version)) throw new Error('版本号不对');
    if (!Object.keys(man.files).every(p => p.split('/').every(s => s && s !== '.' && s !== '..'))) throw new Error('路径不对');
    return man;
  }

  const readPending = () => P.Filesystem.readFile({ path: PENDING, directory: DATA, encoding: 'utf8' }).then(r => JSON.parse(r.data)).catch(() => null);
  const writePending = p => P.Filesystem.writeFile({ path: PENDING, data: JSON.stringify(p), directory: DATA, encoding: 'utf8', recursive: true });
  const dropPending = () => P.Filesystem.deleteFile({ path: PENDING, directory: DATA }).catch(() => {});
  const dirOf = async v => (await P.Filesystem.getUri({ path: `ota/${v}`, directory: DATA })).uri.replace(/^file:\/\//, '');

  // 现在用的：安装包版本、网页版本和它的文件清单、下载好还没换上的版本
  async function here() {
    if (shell) return shell.info();
    const mine = await fetch('ota.json').then(r => r.json()).then(j => JSON.parse(j.data)).catch(() => null);
    const pkg = android ? (await P.App.getInfo()).version : null;
    const pend = android ? await readPending() : null;
    return { pkg, web: mine ? mine.version : pkg, notes: mine ? mine.notes : [], files: mine ? mine.files : {}, pending: pend && pend.version };
  }

  async function check() {
    const now = await here();
    for (const src of SOURCES) {
      let raw, man;
      try {
        raw = new TextDecoder().decode(await get(`${src.list}?t=${Date.now()}`, 8000));
        man = await open(raw);
      } catch (e) {
        continue;
      }
      if (cmp(man.version, now.web) <= 0) return { state: 'latest', now };
      if (cmp(now.pkg, man.shell) < 0) return { state: 'reinstall', now, man };
      if (now.pending === man.version) return { state: 'ready', now, man };
      const size = Object.entries(man.files).reduce((n, [p, [h, len]]) => n + (now.files[p] && now.files[p][0] === h ? 0 : len), 0);
      return { state: 'update', now, man, raw, src, size };
    }
    return { state: 'offline', now };
  }

  // 只下载变了的文件，没变的从现在这一版里拷；progress 收到 0–1
  async function download(res, progress) {
    const { man, now } = res;
    const order = [res.src, ...SOURCES.filter(s => s !== res.src)];
    const same = (p, h) => now.files[p] && now.files[p][0] === h;
    let done = 0;
    async function pull(p) {
      const [h, len] = man.files[p];
      for (const s of order) {
        const b = await get(s.file(man.version, p), 60000).catch(() => null);
        if (b && await sha(b) === h) {
          done += len;
          progress(Math.min(1, done / (res.size || 1)));
          return b;
        }
      }
      throw new Error(`下载不了 ${p}`);
    }
    if (shell) {
      let need = Object.keys(man.files).filter(p => !same(p, man.files[p][0]));
      for (let i = 0; need.length && i < 2; i++) {
        for (const p of need) await shell.put(man.version, p, await pull(p));
        // 主进程再验一遍签名，从现在这一版拷没变的文件、逐个核对，返回还缺哪些
        need = await shell.commit(res.raw);
      }
      if (need.length) throw new Error('文件不全');
      return;
    }
    const dir = `ota/${man.version}`;
    await P.Filesystem.rmdir({ path: dir, directory: DATA, recursive: true }).catch(() => {});
    for (const [p, [h]] of Object.entries(man.files)) {
      let b = same(p, h) ? await get(p, 10000).catch(() => null) : null;
      if (!b || await sha(b) !== h) b = await pull(p);
      await P.Filesystem.writeFile({ path: `${dir}/${p}`, data: base64(b), directory: DATA, recursive: true });
    }
    await P.Filesystem.writeFile({ path: `${dir}/ota.json`, data: res.raw, directory: DATA, encoding: 'utf8' });
    await writePending({ version: man.version, tries: 0 });
  }

  // 安卓：先换过去试，进了大厅（boot 里）才固定下来，没进去的话下次打开还是原来那一版
  async function apply(pend) {
    pend.tries = 1;
    await writePending(pend);
    await P.WebView.setServerBasePath({ path: await dirOf(pend.version) });
  }

  async function restart() {
    if (shell) return shell.restart();
    return apply(await readPending());
  }

  // 进了大厅以后调：刚换上的新版到这儿就算装好了，返回它的版本号
  async function boot() {
    if (!supported) return null;
    if (shell) return shell.ready();
    const pend = await readPending();
    const { path } = await P.WebView.getServerBasePath();
    if (pend) {
      if (path === await dirOf(pend.version)) {
        await P.WebView.persistServerBasePath();
        await dropPending();
        await tidy(pend.version);
        return pend.version;
      }
      // 下载好了还没重启：这次打开就换上。换上过却没进大厅，或者后来装了更新的安装包：这一版不要了
      if (!pend.tries && cmp(pend.version, (await here()).web) > 0) return apply(pend).then(() => null);
      await dropPending();
    }
    await tidy(path.includes('/ota/') ? path.replace(/\/+$/, '').split('/').pop() : null);
    return null;
  }

  // 只留正在用的那一版
  async function tidy(keep) {
    const { files } = await P.Filesystem.readdir({ path: 'ota', directory: DATA }).catch(() => ({ files: [] }));
    for (const f of files) {
      const name = typeof f === 'string' ? f : f.name;
      if (name !== keep && name !== 'pending.json') await P.Filesystem.rmdir({ path: `ota/${name}`, directory: DATA, recursive: true }).catch(() => {});
    }
  }

  function openPage() {
    if (shell) return shell.open(PAGE);
    location.href = PAGE;   // 安卓外壳会把站外链接交给系统浏览器
  }

  return { supported, here, check, download, restart, boot, openPage };
})();
