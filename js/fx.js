'use strict';
/* 关键牌型特效：火球、飞机、金冠这些大件用 DOM + CSS，火花、彩带画在 Canvas 上，音效用 Web Audio 现场合成，不带任何图片和音频文件 */
const FX = (() => {
  // ms：画面时长；delay：大字晚多久出来（天王炸也是金冠砸下来的时刻）；loud：响的时候压低背景音乐
  const SPEC = {
    bomb: { ms: 1500, loud: true },
    jokerbomb: { title: '四大天王！', ms: 2400, delay: 560, loud: true },
    sflush: { title: '同花顺！', ms: 1800, loud: true },
    plate: { title: '钢板！', ms: 1700, delay: 250, loud: true },
    tube: { title: '三连对！', ms: 1500 },
    straight: { title: '顺子！', ms: 1400 },
    // 三带二太常见，只让牌轻轻跳一下，不出大字、不震屏
    fullhouse: { ms: 800 },
  };
  const CN_NUM = '零一二三四五六七八九十';
  const FIRE = ['#fff4c4', '#ffd23f', '#ff9a1f', '#ff5a1f', '#ff3b1f'];
  const EMBER = ['#ffb347', '#ff7a2f', '#ffd23f'];
  const SMOKE = ['#3b2a26', '#4a3a36', '#2c2424'];
  const GOLD = ['#fff6c2', '#ffe066', '#ffc21a', '#ffad0a'];
  const RAINBOW = ['#ff5f6d', '#ffc371', '#fff36b', '#6bff9e', '#5ad1ff', '#b07cff'];
  const CONFETTI = ['#ff4d6d', '#ffd23f', '#4dd2ff', '#7dff8a', '#ff9bf0', '#ffffff'];
  const GREEN = ['#f4ffe0', '#b6ff8a', '#6bff9e', '#3fe07a'];
  const STEEL = ['#ffffff', '#cfe8ff', '#8cc8ff'];
  const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  const kind = p => (p && SPEC[p.type] ? p.type : null);
  const isBig = p => p.type === 'bomb' && p.len >= 6;
  const length = p => SPEC[p.type].ms + (isBig(p) ? 400 : 0);
  const loud = p => !!SPEC[p.type].loud;
  const title = p => (p.type === 'bomb' ? (p.len >= 5 ? `${CN_NUM[p.len]}张炸弹！` : '炸弹！') : SPEC[p.type].title);

  /* ---------- 舞台：特效层、粒子、逐帧动画 ---------- */

  let layer = null;
  let canvas = null;
  let ctx = null;
  let W = 0;
  let H = 0;
  let S = 1;       // 画布像素 / CSS 像素
  let REM = 16;
  let U = 1;       // 粒子速度、大小的缩放，跟着页面字号走，大屏小屏看起来一样
  let raf = 0;
  let last = 0;
  let gen = 0;     // clear() 时加一，还没到点的 later() 就不再执行
  const parts = [];
  const tracks = [];

  function setup(table) {
    if (!layer || !layer.isConnected) {
      layer = document.createElement('div');
      layer.className = 'fx-layer';
      layer.setAttribute('aria-hidden', 'true');
      canvas = document.createElement('canvas');
      canvas.className = 'fx-canvas';
      layer.appendChild(canvas);
      table.appendChild(layer);
      ctx = canvas.getContext('2d');
    }
    W = table.clientWidth;
    H = table.clientHeight;
    REM = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    U = REM / 13.5;
    // 粒子本来就是虚的光点，画布分辨率封顶，省下大屏和高清屏上每帧的填充开销
    S = Math.min(window.devicePixelRatio || 1, 1.5, 1600 / Math.max(W, 1));
    const cw = Math.round(W * S);
    const ch = Math.round(H * S);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  const later = (ms, fn) => {
    const g = gen;
    setTimeout(() => g === gen && fn(), ms);
  };

  function run() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  // fn(k, dt) 在 ms 毫秒内每帧调用一次，k 从 0 走到 1
  function track(fn, ms) {
    tracks.push({ fn, ms, t0: performance.now() });
    run();
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000);
    last = now;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (let i = tracks.length - 1; i >= 0; i--) {
      const tr = tracks[i];
      const k = Math.min(1, Math.max(0, (now - tr.t0) / tr.ms));
      // 一段动画出错就丢掉它，不能让整帧停掉、粒子定格在牌桌上
      let ok = true;
      try { tr.fn(k, dt); } catch (e) { ok = false; }
      if (k >= 1 || !ok) tracks.splice(i, 1);
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.age >= p.life) {
        parts[i] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      const f = Math.exp(-p.drag * dt);
      p.vx *= f;
      p.vy = p.vy * f + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      draw(p, p.age / p.life);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    raf = parts.length || tracks.length ? requestAnimationFrame(frame) : 0;
  }

  /* ---------- 粒子 ---------- */

  const sprites = new Map();
  function sprite(key, paint) {
    let c = sprites.get(key);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = 64;
      paint(c.getContext('2d'));
      sprites.set(key, c);
    }
    return c;
  }
  const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  };
  // 渐变透明要用同一种颜色的 0 透明度收尾，用透明黑会在边上带出一圈灰
  const glow = c => sprite('g' + c, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255, 255, 255, 1)');
    r.addColorStop(0.22, rgba(c, 0.95));
    r.addColorStop(0.5, rgba(c, 0.35));
    r.addColorStop(1, rgba(c, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  const puff = c => sprite('p' + c, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, rgba(c, 1));
    r.addColorStop(0.6, rgba(c, 0.45));
    r.addColorStop(1, rgba(c, 0));
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  const coin = () => sprite('coin', g => {
    const r = g.createRadialGradient(24, 22, 2, 32, 32, 30);
    r.addColorStop(0, '#fffbe0');
    r.addColorStop(0.45, '#ffd23f');
    r.addColorStop(0.85, '#e09400');
    r.addColorStop(1, '#9a5c00');
    g.fillStyle = r;
    g.beginPath();
    g.arc(32, 32, 30, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(140, 80, 0, .7)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(32, 32, 20, 0, Math.PI * 2);
    g.stroke();
  });
  const sym = (s, c) => sprite('s' + s + c, g => {
    g.font = 'bold 48px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 6;
    g.strokeStyle = '#ffffff';
    g.strokeText(s, 32, 34);
    g.fillStyle = c;
    g.fillText(s, 32, 34);
  });

  function draw(p, k) {
    const s = p.s * (1 + p.grow * k);
    const a = (1 - k) * p.a;
    if (p.t === 'glow' || p.t === 'spark') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      if (p.t === 'glow') {
        ctx.drawImage(glow(p.c), p.x - s, p.y - s, s * 2, s * 2);
        return;
      }
      // 火花画成顺着速度方向的短线，飞得越快拖得越长
      ctx.strokeStyle = p.c;
      ctx.lineWidth = s * (1 - k * 0.6);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      return;
    }
    ctx.globalCompositeOperation = 'source-over';
    if (p.t === 'smoke') {
      ctx.globalAlpha = a * (1 - k);
      ctx.drawImage(puff(p.c), p.x - s, p.y - s, s * 2, s * 2);
      return;
    }
    // 金币、彩纸、花色：落下时翻转
    ctx.globalAlpha = Math.min(1, (1 - k) * 3) * p.a;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    if (p.t === 'coin') {
      ctx.scale(Math.abs(Math.cos(p.rot * 2)) + 0.08, 1);
      ctx.drawImage(coin(), -s, -s, s * 2, s * 2);
    } else if (p.t === 'chip') {
      ctx.scale(1, Math.cos(p.rot * 1.7));
      ctx.fillStyle = p.c;
      ctx.fillRect(-s, -s * 0.45, s * 2, s * 0.9);
    } else {
      ctx.drawImage(sym(p.txt, p.c), -s, -s, s * 2, s * 2);
    }
    ctx.restore();
  }

  const rnd = ([a, b]) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];

  // 从 (x, y) 炸出 n 个粒子。速度、重力、大小按 13.5px 的页面字号写，实际按 U 缩放
  function burst(x, y, n, o) {
    for (let i = 0; i < n && parts.length < 520; i++) {
      const ang = o.ang === undefined ? Math.random() * Math.PI * 2 : o.ang + (Math.random() - 0.5) * o.spread;
      const v = rnd(o.v) * U;
      const r = (o.r || 0) * U;
      parts.push({
        t: o.t, c: pick(o.c), txt: o.txt,
        x: x + (Math.random() - 0.5) * r, y: y + (Math.random() - 0.5) * r,
        vx: Math.cos(ang) * v, vy: Math.sin(ang) * v + (o.up || 0) * U,
        g: (o.g || 0) * U, drag: o.drag || 0, life: rnd(o.life), age: 0,
        s: rnd(o.s) * U, grow: o.grow || 0, a: o.a || 1,
        rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * (o.spin || 0),
      });
    }
    run();
  }

  // 以 (x, y) 为中心旋转的金色光芒
  function rays(x, y, k) {
    const R = Math.max(W, H) * (0.35 + 0.65 * (1 - (1 - k) ** 3));
    const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    grd.addColorStop(0, 'rgba(255, 236, 150, .75)');
    grd.addColorStop(0.45, 'rgba(255, 200, 60, .3)');
    grd.addColorStop(1, 'rgba(255, 180, 40, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = k < 0.12 ? k / 0.12 : k > 0.7 ? (1 - k) / 0.3 : 1;
    ctx.translate(x, y);
    ctx.rotate(k * 0.8);
    ctx.fillStyle = grd;
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const a0 = (i / 18) * Math.PI * 2;
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, a0, a0 + 0.17);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  // 斜着从左扫到右的彩虹光带
  function prism(k) {
    const bw = W * 0.36;
    const cx = -bw + (W + bw * 2) * k;
    const grd = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    const stops = ['rgba(255, 95, 109, 0)', ...RAINBOW, 'rgba(176, 124, 255, 0)'];
    stops.forEach((c, i) => grd.addColorStop(i / (stops.length - 1), c));
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.55 * Math.sin(Math.PI * k);
    ctx.translate(cx, H / 2);
    ctx.rotate(0.32);
    ctx.translate(-cx, -H / 2);
    ctx.fillStyle = grd;
    ctx.fillRect(cx - bw / 2, -H * 0.5, bw, H * 2);
    ctx.restore();
  }

  // 顺着出牌那一行从左游到右的绿色光带
  function ribbon(y, k) {
    const head = -W * 0.1 + W * 1.3 * k;
    const tail = head - W * 0.75;
    const grd = ctx.createLinearGradient(tail, 0, head, 0);
    grd.addColorStop(0, 'rgba(110, 255, 160, 0)');
    grd.addColorStop(0.75, 'rgba(160, 255, 190, .55)');
    grd.addColorStop(1, 'rgba(255, 255, 235, .95)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
    ctx.strokeStyle = grd;
    ctx.lineCap = 'round';
    const wave = x => y + Math.sin((x / W) * 9 - k * 7) * 1.1 * REM;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const x = tail + ((head - tail) * i) / 24;
      if (i) ctx.lineTo(x, wave(x));
      else ctx.moveTo(x, wave(x));
    }
    ctx.lineWidth = 2.4 * REM;
    ctx.stroke();
    ctx.lineWidth = 0.6 * REM;
    ctx.stroke();
    ctx.restore();
    burst(head, wave(head), 1, { t: 'glow', c: GREEN, v: [20, 90], drag: 2, life: [0.3, 0.6], s: [6, 11] });
  }

  /* ---------- 画面 ---------- */

  const CROWN = i => `<svg viewBox="0 0 64 50"><defs><linearGradient id="fxCrown${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8c4"/><stop offset=".55" stop-color="#ffc927"/><stop offset="1" stop-color="#d98208"/></linearGradient></defs><path d="M5 17l13 11L32 7l14 21 13-11-5 24H10z" fill="url(#fxCrown${i})" stroke="#8a4b00" stroke-width="2.2" stroke-linejoin="round"/><rect x="9" y="40" width="46" height="8" rx="2.5" fill="url(#fxCrown${i})" stroke="#8a4b00" stroke-width="2.2"/><circle cx="32" cy="29" r="4.2" fill="#ff2d55"/><circle cx="19" cy="32" r="3" fill="#3fb6ff"/><circle cx="45" cy="32" r="3" fill="#3fb6ff"/><circle cx="5" cy="17" r="3.2" fill="#fff3b0"/><circle cx="32" cy="7" r="3.6" fill="#fff3b0"/><circle cx="59" cy="17" r="3.2" fill="#fff3b0"/></svg>`;
  const PLANE = '<svg viewBox="0 0 160 72"><path d="M17 36h14L23 7h-11z" fill="#ff4d5a" stroke="#c22f3b" stroke-width="1.5" stroke-linejoin="round"/><path d="M10 31c0-3 2-5 6-5h102c14 0 28 4 36 12-8 8-22 12-36 12H16c-4 0-6-2-6-5z" fill="#ffffff" stroke="#b9c8d8" stroke-width="1.5"/><path d="M11 40h143c-8 7-22 10-36 10H16c-3 0-5-2-5-5z" fill="#e1ebf5"/><path d="M13 36.5h130" stroke="#ff4d5a" stroke-width="3.4"/><path d="M127 29h12c6 1 11 3 14 7h-26z" fill="#4cc3ff" stroke="#2b8fc4" stroke-width="1.2"/><g fill="#4cc3ff"><circle cx="42" cy="32" r="2.6"/><circle cx="52" cy="32" r="2.6"/><circle cx="62" cy="32" r="2.6"/><circle cx="72" cy="32" r="2.6"/><circle cx="82" cy="32" r="2.6"/><circle cx="92" cy="32" r="2.6"/><circle cx="102" cy="32" r="2.6"/><circle cx="112" cy="32" r="2.6"/></g><path d="M14 41h20l-9 12H15z" fill="#e03a47" stroke="#b72a35" stroke-width="1.2" stroke-linejoin="round"/><path d="M68 42h30L80 68H65z" fill="#ff4d5a" stroke="#c22f3b" stroke-width="1.5" stroke-linejoin="round"/><rect x="74" y="51" width="18" height="8" rx="4" fill="#c9d6e3" stroke="#93a6ba" stroke-width="1.2"/></svg>';

  function piece(st, cls) {
    const d = document.createElement('div');
    d.className = cls;
    st.scene.appendChild(d);
    return d;
  }

  function ring(st, at, cls, delay) {
    const d = piece(st, 'fx-ring' + (cls ? ' ' + cls : ''));
    if (at) {
      d.style.setProperty('--x', `${at.x}px`);
      d.style.setProperty('--y', `${at.y}px`);
    }
    if (delay) d.style.animationDelay = `${delay}ms`;
  }

  // 震完把 class 摘掉：牌桌是靠 display 切换显示的，class 留着的话，从大厅回到牌桌会再震一遍
  const SHAKES = ['shake', 'shake-soft', 'shake-hard', 'shake-huge'];
  let shakeN = 0;
  function shake(cls) {
    const t = layer.parentNode;
    const n = ++shakeN;
    t.classList.remove(...SHAKES);
    void t.offsetWidth;
    t.classList.add(cls);
    setTimeout(() => n === shakeN && t.classList.remove(cls), 900);
  }

  // 桌上刚打出的牌跟着动；--i 是第几张，--g 是第几组（三连对两张一组，钢板三张一组）
  function hop(st, cls, group) {
    st.cards.forEach((c, i) => {
      c.style.setProperty('--i', i);
      if (group) c.style.setProperty('--g', group(i));
      c.classList.add(cls);
    });
  }

  function centerOf(st, els) {
    const rs = els.map(e => e.getBoundingClientRect());
    if (!rs.length) return { x: st.x, y: st.y };
    const l = Math.min(...rs.map(r => r.left));
    const r = Math.max(...rs.map(x => x.right));
    const t = Math.min(...rs.map(x => x.top));
    const b = Math.max(...rs.map(x => x.bottom));
    const o = layer.getBoundingClientRect();
    return { x: (l + r) / 2 - o.left, y: (t + b) / 2 - o.top };
  }

  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

  // 大字别压住刚打出来的牌：从中间往上下挪，挑遮挡最少的高度。
  // 刚出的这手牌最不能挡，其次是自己的手牌和出牌按钮，别家之前出的牌挡一点没关系
  function addTitle(st, text, k, ms) {
    const d = piece(st, `fx-title fx-t-${k}`);
    d.textContent = text;
    d.dataset.text = text;
    d.style.animation = 'none';
    const table = layer.parentNode;
    const boxes = [
      ...[...table.querySelectorAll('.played')].filter(b => b.firstChild).map(b => [b, b === st.box ? 4 : 1]),
      ...[...table.querySelectorAll('#hand .card, .actions.show > *')].map(n => [n, 2]),
    ].map(([n, w]) => [n.getBoundingClientRect(), w]);
    let best = null;
    for (const f of [0.42, 0.32, 0.52, 0.24, 0.6]) {
      d.style.top = `${f * 100}%`;
      const r = d.getBoundingClientRect();
      const cost = boxes.reduce((sum, [b, w]) => sum + w * overlap(r, b), 0);
      if (!best || cost < best.cost) best = { f, cost, r };
      if (!cost) break;
    }
    const delay = SPEC[k].delay || 0;
    d.style.top = `${best.f * 100}%`;
    d.style.animation = '';
    d.style.animationDuration = `${ms - delay}ms`;
    d.style.animationDelay = `${delay}ms`;
    const o = layer.getBoundingClientRect();
    return { x: best.r.left + best.r.width / 2 - o.left, y: best.r.top + best.r.height / 2 - o.top };
  }

  // 炸弹爆开：闪光、火球、冲击波、火花、浓烟、往上飘的余烬，再震屏。fire、ember 是火花和余烬的颜色
  function blast(st, big, fire = FIRE, ember = EMBER) {
    const { x, y } = st;
    piece(st, 'fx-flash');
    piece(st, 'fx-fireball');
    for (let i = 0; i < (big ? 3 : 2); i++) ring(st, null, '', i * 90);
    if (big) piece(st, 'fx-vignette');
    burst(x, y, big ? 90 : 60, { t: 'spark', c: fire, v: [300, 950], drag: 2.4, g: 420, life: [0.45, 1], s: [1.6, 3.6], r: 16 });
    burst(x, y, big ? 46 : 30, { t: 'glow', c: fire, v: [100, 520], drag: 2, g: 150, life: [0.5, 1.2], s: [6, 15], r: 24 });
    burst(x, y, big ? 16 : 10, { t: 'smoke', c: SMOKE, v: [30, 140], drag: 1.2, g: -30, life: [1, 1.6], s: [26, 48], grow: 2.2, a: 0.32, r: 24 });
    later(180, () => burst(x, y, big ? 30 : 18, { t: 'glow', c: ember, v: [20, 120], drag: 0.8, g: -70, life: [0.9, 1.6], s: [3, 7], r: 50 }));
    shake(big ? 'shake-huge' : 'shake-hard');
  }

  const DRAW = {
    bomb(st, p) {
      blast(st, isBig(p));
      hop(st, 'fx-quake');
    },

    // 四顶金冠在四个角弹出来，加速砸到大小王上炸开
    jokerbomb(st) {
      const { x, y } = st;
      const hit = SPEC.jokerbomb.delay;
      piece(st, 'fx-dim');
      [[0.1, 0.16], [0.9, 0.16], [0.1, 0.84], [0.9, 0.84]].forEach(([fx, fy], i) => {
        const c = piece(st, 'fx-crown');
        c.innerHTML = CROWN(i);
        const sx = fx * W;
        const sy = fy * H;
        const spin = i % 2 ? -1 : 1;
        track(k => {
          const e = k < 0.3 ? 0 : ((k - 0.3) / 0.7) ** 2;
          const pop = Math.min(1, k / 0.18);
          const cx = sx + (x - sx) * e;
          const cy = sy + (y - sy) * e;
          c.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%) rotate(${(1 - e) * 360 * spin}deg) scale(${pop * (1.4 - 0.6 * e)})`;
          if (e) burst(cx, cy, 1, { t: 'glow', c: [GOLD[i]], v: [0, 30], life: [0.3, 0.4], s: [7, 11] });
          if (k >= 1) c.classList.add('fx-gone');
        }, hit);
      });
      later(hit, () => {
        piece(st, 'fx-flash');
        for (let i = 0; i < 4; i++) ring(st, null, '', i * 80);
        track(k => rays(x, y, k), 1700);
        burst(x, y, 36, { t: 'coin', c: GOLD, v: [250, 720], drag: 1.2, g: 640, life: [1.1, 1.7], s: [8, 13], spin: 10, up: -260 });
        burst(x, y, 60, { t: 'glow', c: GOLD, v: [120, 650], drag: 2, g: 120, life: [0.6, 1.3], s: [6, 14] });
        burst(x, y, 50, { t: 'spark', c: GOLD, v: [350, 1000], drag: 2.4, g: 300, life: [0.4, 0.9], s: [1.6, 3.4] });
        burst(x, y, 50, { t: 'chip', c: CONFETTI, v: [200, 700], drag: 1.6, g: 420, life: [1.2, 1.8], s: [4, 7], spin: 14, up: -200 });
        shake('shake-huge');
      });
      hop(st, 'fx-crowned');
    },

    // 同花顺也是炸弹，比五张炸弹还大：照样炸开，只是火球和火花是彩虹色，接着一道彩虹扫过，炸出这手牌的花色
    sflush(st) {
      const { x, y } = st;
      blast(st, false, RAINBOW, RAINBOW);
      track(prism, 1000);
      // 红桃级牌是配出来的，不算它的花色
      const n = {};
      for (const c of st.cards) {
        const s = !c.classList.contains('wild') && c.querySelector('.cc-suit');
        if (s) n[s.textContent] = (n[s.textContent] || 0) + 1;
      }
      const suit = Object.keys(n).sort((a, b) => n[b] - n[a])[0] || '♠';
      burst(x, y, 30, { t: 'sym', txt: suit, c: RAINBOW, v: [200, 640], drag: 1.6, g: 260, life: [0.9, 1.5], s: [10, 18], spin: 5 });
      hop(st, 'fx-prism');
    },

    // 钢板（也叫飞机）：一架飞机拉着尾烟从左下飞到右上，两组三张依次跳起，大字落定时"当当"两声
    plate(st) {
      const plane = piece(st, 'fx-plane');
      plane.innerHTML = PLANE;
      const pw = plane.offsetWidth;
      const p0 = [-0.14 * W, 0.64 * H];
      const p1 = [0.5 * W, 0.28 * H];
      const p2 = [1.14 * W, 0.14 * H];
      track((k, dt) => {
        const u = 1 - k;
        const px = u * u * p0[0] + 2 * u * k * p1[0] + k * k * p2[0];
        const py = u * u * p0[1] + 2 * u * k * p1[1] + k * k * p2[1];
        const ang = Math.atan2(u * (p1[1] - p0[1]) + k * (p2[1] - p1[1]), u * (p1[0] - p0[0]) + k * (p2[0] - p1[0]));
        plane.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%) rotate(${ang}rad)`;
        const tx = px - Math.cos(ang) * pw * 0.46;
        const ty = py - Math.sin(ang) * pw * 0.46;
        burst(tx, ty, dt > 0.02 ? 3 : 2, { t: 'smoke', c: ['#ffffff'], v: [5, 25], drag: 1, life: [0.8, 1], s: [7, 10], grow: 1.6, a: 0.5, r: 4 });
      }, 1150);
      for (let i = 0; i < 8; i++) {
        const s = piece(st, 'fx-speed');
        s.style.top = `${12 + Math.random() * 66}%`;
        s.style.width = `${18 + Math.random() * 22}%`;
        s.style.animationDelay = `${Math.random() * 350}ms`;
      }
      later(720, () => {
        const c = st.title || st;
        burst(c.x, c.y, 26, { t: 'spark', c: STEEL, v: [250, 700], drag: 3, g: 200, life: [0.3, 0.7], s: [1.4, 2.6] });
        shake('shake-soft');
      });
      hop(st, 'fx-lift', i => Math.floor(i / 3));
    },

    // 三连对：三对牌一对比一对跳得高，像上台阶，每跳一下亮一圈、撒一把彩纸
    tube(st) {
      piece(st, 'fx-glow');
      hop(st, 'fx-pairs', i => Math.floor(i / 2));
      for (let g = 0; g < 3; g++) {
        later(390 + g * 160, () => {
          const c = centerOf(st, st.cards.slice(g * 2, g * 2 + 2));
          ring(st, c, 'fx-pop');
          burst(c.x, c.y, 16, { t: 'glow', c: GOLD, v: [90, 360], drag: 2.4, g: 80, life: [0.4, 0.9], s: [4, 10] });
          burst(c.x, c.y, 12, { t: 'chip', c: CONFETTI, v: [160, 420], drag: 1.8, g: 380, life: [0.7, 1.2], s: [3, 5], spin: 12, up: -160 });
        });
      }
    },

    // 顺子：一道光带顺着牌游过去，五张牌依次跳起，最后一把火花朝右冲出去
    straight(st) {
      const y = st.y;
      track(k => ribbon(y, k), 650);
      hop(st, 'fx-wave');
      st.cards.forEach((card, i) => later(370 + i * 80, () => {
        const c = centerOf(st, [card]);
        burst(c.x, c.y, 10, { t: 'glow', c: GREEN, v: [80, 300], drag: 2.4, g: 60, life: [0.4, 0.8], s: [4, 9] });
      }));
      later(760, () => {
        const c = centerOf(st, st.cards.slice(-1));
        burst(c.x, c.y, 30, { t: 'spark', c: GREEN, v: [400, 1000], ang: 0, spread: 0.7, drag: 2.2, g: 60, life: [0.4, 0.8], s: [1.4, 3] });
      });
    },

    fullhouse(st) {
      ring(st, null, 'fx-soft');
      burst(st.x, st.y, 14, { t: 'glow', c: GOLD, v: [70, 240], drag: 2.6, g: 50, life: [0.4, 0.8], s: [4, 9] });
      hop(st, 'fx-hop');
    },
  };

  // box 是出牌那一家的出牌区，特效以那几张牌为中心
  function show(table, pattern, box) {
    const k = kind(pattern);
    if (!k || document.hidden) return;
    setup(table);
    if (!W || !H) return;
    const o = layer.getBoundingClientRect();
    const wrap = box && box.querySelector('.played-cards');
    const r = wrap && wrap.getBoundingClientRect();
    const st = {
      box,
      cards: wrap ? [...wrap.children] : [],
      x: r ? r.left + r.width / 2 - o.left : W / 2,
      y: r ? r.top + r.height / 2 - o.top : H * 0.42,
    };
    // 上一个特效还没放完：停掉它没到点的后续和逐帧动画，已经飞出去的粒子让它自己散掉
    gen++;
    tracks.length = 0;
    for (const old of layer.querySelectorAll('.fx-scene')) {
      old.classList.add('fx-leave');
      setTimeout(() => old.remove(), 200);
    }
    const ms = length(pattern);
    st.scene = document.createElement('div');
    st.scene.className = `fx-scene fx-${k}${isBig(pattern) ? ' fx-big' : ''}`;
    st.scene.style.setProperty('--x', `${st.x}px`);
    st.scene.style.setProperty('--y', `${st.y}px`);
    layer.appendChild(st.scene);
    const text = title(pattern);
    if (text) st.title = addTitle(st, text, k, ms);
    if (!calm.matches) DRAW[k](st, pattern);
    const scene = st.scene;
    setTimeout(() => scene.remove(), ms + 100);
  }

  function clear() {
    gen++;
    parts.length = 0;
    tracks.length = 0;
    if (!layer) return;
    layer.querySelectorAll('.fx-scene').forEach(n => n.remove());
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  /* ---------- 音效 ---------- */

  const buses = new WeakMap();
  function busOf(ac) {
    let b = buses.get(ac);
    if (b) return b;
    // 爆炸声叠在语音和背景音乐上容易削波：特效声先过一道压限，峰值压在语音之下
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 6;
    comp.ratio.value = 12;
    comp.attack.value = 0.002;
    comp.release.value = 0.25;
    const out = ac.createGain();
    out.gain.value = 0.6;
    comp.connect(out).connect(ac.destination);
    const noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    b = { in: comp, noise, curves: {} };
    buses.set(ac, b);
    return b;
  }

  // v 是数字就定值；是 [[秒, 值], …] 就按时间滑过去
  function ramp(param, at, v, exp) {
    if (typeof v === 'number') return param.setValueAtTime(v, at);
    v.forEach(([t, x], i) => {
      if (!i) param.setValueAtTime(x, at + t);
      else if (exp) param.exponentialRampToValueAtTime(x, at + t);
      else param.linearRampToValueAtTime(x, at + t);
    });
  }

  // 起音、衰减的音量包络，再按需要加声像，接进特效总线
  function envelope(ac, b, node, o) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, o.at);
    g.gain.exponentialRampToValueAtTime(o.vol, o.at + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, o.at + o.dur);
    node.connect(g);
    if (o.pan && ac.createStereoPanner) {
      const p = ac.createStereoPanner();
      ramp(p.pan, o.at, o.pan, false);
      g.connect(p).connect(b.in);
    } else {
      g.connect(b.in);
    }
  }

  // 一个音。drive 给低频加失真：手机小喇叭放不出几十赫兹，靠失真出来的泛音才听得见"轰"
  function tone(ac, b, o) {
    const osc = ac.createOscillator();
    osc.type = o.type || 'sine';
    ramp(osc.frequency, o.at, o.f, true);
    let node = osc;
    if (o.drive) {
      const k = o.drive;
      if (!b.curves[k]) {
        const c = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) c[i] = Math.tanh(k * (i / 511.5 - 1)) / Math.tanh(k);
        b.curves[k] = c;
      }
      const ws = ac.createWaveShaper();
      ws.curve = b.curves[k];
      ws.oversample = '2x';
      node = node.connect(ws);
    }
    if (o.lp) {
      const f = ac.createBiquadFilter();
      f.type = 'lowpass';
      ramp(f.frequency, o.at, o.lp, true);
      node = node.connect(f);
    }
    envelope(ac, b, node, o);
    osc.start(o.at);
    osc.stop(o.at + o.dur + 0.05);
  }

  // 一段滤过的噪声：爆裂、呼啸、镲片、碎屑都是它
  function hiss(ac, b, o) {
    const src = ac.createBufferSource();
    src.buffer = b.noise;
    const f = ac.createBiquadFilter();
    f.type = o.type || 'bandpass';
    ramp(f.frequency, o.at, o.f, true);
    f.Q.value = o.q || 1;
    envelope(ac, b, src.connect(f), o);
    src.start(o.at, Math.random() * (2 - Math.min(o.dur, 1.9)));
    src.stop(o.at + o.dur + 0.05);
  }

  // 木琴、铃铛：基音加一个不和谐的高泛音，起音极快、很快衰减
  function strike(ac, b, f, at, vol, o = {}) {
    tone(ac, b, { f, at, dur: o.ring || 0.35, vol, attack: 0.002 });
    tone(ac, b, { f: f * (o.ratio || 3.98), at, dur: (o.ring || 0.35) * 0.45, vol: vol * 0.35, attack: 0.001 });
    if (o.click !== false) hiss(ac, b, { at, dur: 0.02, vol: vol * 0.6, f: 3000, q: 0.8 });
  }

  function boom(ac, b, at, big) {
    const len = big ? 0.8 : 0.55;
    hiss(ac, b, { at, dur: 0.07, vol: 0.9, type: 'highpass', f: 1600 });
    tone(ac, b, { at, dur: len, vol: 1, f: [[0, 150], [len, 40]], drive: 5 });
    hiss(ac, b, { at, dur: big ? 0.7 : 0.5, vol: 0.8, f: [[0, 1000], [0.5, 160]], q: 0.7 });
    hiss(ac, b, { at: at + 0.01, dur: big ? 1.7 : 1.1, vol: 0.5, type: 'lowpass', f: [[0, 600], [1.1, 60]], attack: 0.02 });
    // 碎屑噼里啪啦
    for (let i = 0; i < (big ? 16 : 9); i++) {
      hiss(ac, b, { at: at + 0.08 + Math.random() * (big ? 0.9 : 0.6), dur: 0.02 + Math.random() * 0.03, vol: 0.1 + Math.random() * 0.2, f: 2200 + Math.random() * 3000, q: 2 });
    }
  }

  // 钢板相撞的"当"：几个不成倍数的泛音
  function clang(ac, b, at, k) {
    for (const [f, vol, dur] of [[523, 0.22, 0.9], [1243, 0.14, 0.6], [1987, 0.1, 0.45], [2711, 0.07, 0.35], [3420, 0.05, 0.25]]) {
      tone(ac, b, { at, dur, vol, f: f * k, attack: 0.002 });
    }
    hiss(ac, b, { at, dur: 0.03, vol: 0.35, type: 'highpass', f: 3000 });
  }

  const SOUND = {
    bomb(ac, b, at, p) {
      boom(ac, b, at, isBig(p));
      // 六张以上再补一声更低的，听着像连环炸
      if (isBig(p)) {
        tone(ac, b, { at: at + 0.13, dur: 0.7, vol: 0.9, f: [[0, 110], [0.7, 32]], drive: 6 });
        hiss(ac, b, { at: at + 0.13, dur: 0.6, vol: 0.6, f: [[0, 700], [0.6, 120]], q: 0.7 });
      }
    },
    jokerbomb(ac, b, at) {
      // 金冠飞来时一路往上蹿的呼啸，砸到的那一刻炸开
      const hit = SPEC.jokerbomb.delay / 1000;
      hiss(ac, b, { at, dur: hit + 0.02, vol: 0.5, f: [[0, 300], [hit, 3200]], q: 1.4, attack: hit - 0.06 });
      tone(ac, b, { at, dur: hit + 0.02, vol: 0.14, type: 'triangle', f: [[0, 130], [hit, 520]], attack: hit - 0.06 });
      boom(ac, b, at + hit, true);
      // 号角：大三和弦的锯齿波，低通慢慢打开再合上，听着像铜管
      for (const f of [262, 330, 392, 523]) {
        tone(ac, b, { at: at + hit + 0.02, dur: 1.5, vol: 0.09, type: 'sawtooth', f, attack: 0.05, lp: [[0, 500], [0.2, 2600], [1.5, 800]] });
      }
      hiss(ac, b, { at: at + hit, dur: 1.8, vol: 0.3, type: 'highpass', f: 6000 });
      [1047, 1319, 1568, 2093].forEach((f, i) => strike(ac, b, f, at + hit + 0.32 + i * 0.09, 0.12, { ratio: 2.76, ring: 0.7, click: false }));
    },
    sflush(ac, b, at) {
      // 先和炸弹一样"轰"一声，紧跟着竖琴从低刮到高
      boom(ac, b, at, false);
      hiss(ac, b, { at: at + 0.08, dur: 0.7, vol: 0.22, f: [[0, 600], [0.6, 4000]], q: 0.9, attack: 0.3 });
      [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760, 2093, 2349].forEach((f, i) => {
        strike(ac, b, f, at + 0.12 + i * 0.028, 0.13, { ratio: 2, ring: 0.5, click: false });
      });
      for (let i = 0; i < 8; i++) strike(ac, b, 2200 + Math.random() * 2000, at + 0.5 + Math.random() * 0.55, 0.05, { ratio: 2.4, ring: 0.3, click: false });
    },
    plate(ac, b, at) {
      // 飞机从左边呼啸到右边：音高先升后降（多普勒），声像从左扫到右
      const pan = [[0, -0.85], [1.15, 0.85]];
      hiss(ac, b, { at, dur: 1.2, vol: 0.5, f: [[0, 420], [0.55, 2100], [1.2, 520]], q: 1.1, attack: 0.5, pan });
      tone(ac, b, { at, dur: 1.2, vol: 0.1, type: 'sawtooth', f: [[0, 190], [0.55, 215], [1.2, 140]], attack: 0.5, lp: 1100, pan });
      clang(ac, b, at + 0.72, 1);
      clang(ac, b, at + 0.86, 0.94);
    },
    tube(ac, b, at) {
      // 一对一声"叮叮"，三对一级比一级高，和牌跳起来的节拍对上
      [659, 784, 1047].forEach((f, g) => {
        const t = at + 0.39 + g * 0.16;
        strike(ac, b, f, t, 0.2);
        strike(ac, b, f, t + 0.07, 0.14);
      });
      [1568, 2093, 2637].forEach((f, i) => strike(ac, b, f, at + 0.9 + i * 0.045, 0.07, { ratio: 2.4, ring: 0.4, click: false }));
    },
    straight(ac, b, at) {
      [523, 587, 659, 784, 880].forEach((f, i) => strike(ac, b, f, at + 0.37 + i * 0.08, 0.18, { ratio: 3 }));
      hiss(ac, b, { at: at + 0.72, dur: 0.45, vol: 0.25, f: [[0, 800], [0.4, 4200]], q: 0.9, attack: 0.15 });
      strike(ac, b, 1047, at + 0.82, 0.09, { ratio: 2.4, ring: 0.6, click: false });
      strike(ac, b, 1568, at + 0.82, 0.07, { ratio: 2.4, ring: 0.6, click: false });
    },
    fullhouse(ac, b, at) {
      strike(ac, b, 784, at + 0.2, 0.1, { ratio: 2.4, ring: 0.45, click: false });
      strike(ac, b, 1047, at + 0.3, 0.1, { ratio: 2.4, ring: 0.55, click: false });
    },
  };

  function sound(ac, pattern) {
    const k = kind(pattern);
    if (!k) return;
    if (ac.state === 'suspended') ac.resume();
    SOUND[k](ac, busOf(ac), ac.currentTime + 0.02, pattern);
  }

  return { kind, length, loud, show, sound, clear };
})();
