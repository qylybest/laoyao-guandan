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
  // 结算烟花一发两种颜色：外圈一种，里面一种
  const SHELLS = [['#ff4d6d', '#ffd23f'], ['#4dd2ff', '#ffffff'], ['#7dff8a', '#fff36b'], ['#ff9bf0', '#b07cff'], ['#ffc21a', '#fff6c2'], ['#ff7a2f', '#ffe066']];
  const RAIN = ['#d6ecff', '#b9dcff', '#eef7ff'];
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
  let ambient = null;   // 结算框开着时每帧调一次：放烟花或者下雨
  let ambientHost = null;
  const parts = [];
  const tracks = [];

  function setup(host) {
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'fx-layer';
      layer.setAttribute('aria-hidden', 'true');
      canvas = document.createElement('canvas');
      canvas.className = 'fx-canvas';
      layer.appendChild(canvas);
      ctx = canvas.getContext('2d');
    }
    // 牌型特效画在牌桌上，结算的烟花、小雨画在弹窗里，同一张画布搬来搬去
    if (layer.parentNode !== host) host.appendChild(layer);
    W = host.clientWidth;
    H = host.clientHeight;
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
    if (ambient) {
      try { ambient(dt); } catch (e) { ambient = null; }
    }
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
    raf = ambient || parts.length || tracks.length ? requestAnimationFrame(frame) : 0;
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
    // 雨丝：顺着下落方向的细线，一路落到底都不变淡
    if (p.t === 'rain') {
      ctx.globalAlpha = p.a;
      ctx.strokeStyle = p.c;
      ctx.lineWidth = p.s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      return;
    }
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

  // 上一个特效还没放完：停掉它没到点的后续和逐帧动画，大字淡出，已经飞出去的粒子让它自己散掉
  function retire() {
    gen++;
    tracks.length = 0;
    for (const old of layer.querySelectorAll('.fx-scene')) {
      old.classList.add('fx-leave');
      setTimeout(() => old.remove(), 200);
    }
  }

  // box 是出牌那一家的出牌区，特效以那几张牌为中心
  function show(table, pattern, box) {
    const k = kind(pattern);
    if (!k || document.hidden) return;
    stopResult();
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
    retire();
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

  /* ---------- 结算：结算框开着就一直放 ---------- */

  // 结算框几乎占满屏幕，只有左右两条露在外面，烟花、水花都放在这两条里：返回这一条的中线和宽度
  function strip(box, left) {
    const o = layer.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const room = Math.max(0, left ? b.left - o.left : o.right - b.right);
    return { mid: left ? room / 2 : W - room / 2, room };
  }

  // 一发烟花：拖着金色的尾巴升上去，到顶炸开。花的大小按露出来的那一条算，整朵都看得见
  function rocket(box, left, grand) {
    const { mid, room } = strip(box, left);
    const R = Math.max(36 * U, room * rnd([0.42, 0.55]));
    const x = mid + rnd([-0.08, 0.08]) * room;
    const y = R + 12 + Math.random() * Math.max(0, H * 0.62 - R);
    const x0 = x + rnd([-0.3, 0.3]) * room;
    const y0 = H + 10;
    const pal = pick(SHELLS);
    track((k, dt) => {
      const e = 1 - (1 - k) ** 2;
      // 尾巴按时间撒火星，高刷屏上不会多出一倍
      if (Math.random() < dt * 60) burst(x0 + (x - x0) * e, y0 + (y - y0) * e, 1, { t: 'glow', c: GOLD, v: [0, 20], g: 40, life: [0.2, 0.32], s: [3, 5] });
      if (k >= 1) bloom(x, y, R / U, pal, grand);
    }, rnd([650, 900]));
  }

  // r 是花的半径（按 13.5px 字号算，burst 里会再乘 U）
  function bloom(x, y, r, [outer, inner], grand) {
    burst(x, y, 1, { t: 'glow', c: ['#ffffff'], v: [0, 0], life: [0.2, 0.28], s: [r * 0.45, r * 0.55] });
    if (grand && Math.random() < 0.35) {
      // 金色垂柳：飞得慢、拖得长，慢慢往下垂
      burst(x, y, 44, { t: 'spark', c: GOLD, v: [r * 1.2, r * 1.6], drag: 1, g: 160, life: [1.6, 2.2], s: [1.8, 2.6] });
    } else {
      // 外圈的火花速度差不多，炸出来是一个圆；里面一团慢一些，换一种颜色
      burst(x, y, grand ? 48 : 42, { t: 'spark', c: [outer], v: [r * 1.8, r * 2], drag: 1.6, g: 90, life: [1, 1.4], s: [2.2, 3.2] });
      burst(x, y, grand ? 24 : 20, { t: 'spark', c: [inner], v: [r * 0.6, r * 1.2], drag: 1.8, g: 90, life: [0.8, 1.2], s: [1.8, 2.6] });
    }
    burst(x, y, 12, { t: 'glow', c: [outer, inner], v: [r * 0.3, r * 1.2], drag: 2, g: 60, life: [0.5, 0.9], s: [4, 9] });
    // 散开以后噼里啪啦闪几下
    later(rnd([500, 750]), () => burst(x, y, 14, { t: 'glow', c: ['#fffbe0'], v: [0, 30], life: [0.12, 0.3], s: [2, 4], r: r * 1.6 }));
  }

  const RAIN_ANG = Math.PI / 2 - 0.22;   // 雨斜着往右下方落
  function drizzle(box, dt, wet) {
    // 雨量跟着屏幕宽度走，宽屏窄屏看着一样密
    wet.drops += dt * W * 0.14;
    for (; wet.drops >= 1; wet.drops--) {
      const v = rnd([620, 820]);
      const life = (H + 40) / (v * U * Math.sin(RAIN_ANG));
      burst(rnd([-0.2, 1]) * W, -20, 1, { t: 'rain', c: RAIN, v: [v, v], ang: RAIN_ANG, spread: 0, life: [life, life], s: [1, 1.8], a: 0.25 + Math.random() * 0.3 });
    }
    // 落到底溅起的水花
    wet.splash += dt * 10;
    for (; wet.splash >= 1; wet.splash--) {
      const left = Math.random() < 0.5;
      const d = Math.random() * strip(box, left).room;
      burst(left ? d : W - d, H - rnd([2, 12]), 3, { t: 'glow', c: RAIN, v: [60, 150], ang: -Math.PI / 2, spread: 1.6, g: 520, life: [0.25, 0.4], s: [1.6, 2.6] });
    }
  }

  // kind：win 放烟花，grand（打过 A）放得更密、还有金色垂柳，lose 下小雨。host 是弹窗，画在结算框后面
  function result(host, kind) {
    stopResult();
    const box = host.querySelector('.modal-box');
    if (calm.matches || !box) return;
    setup(host);
    if (!W || !H) return;
    retire();
    ambientHost = host;
    host.classList.add(kind === 'lose' ? 'fx-rain' : 'fx-night');
    const grand = kind === 'grand';
    const wet = { drops: 0, splash: 0 };
    let next = 0;
    let left = Math.random() < 0.5;
    let salvo = 3;   // 一打开先左右各连放两发
    ambient = dt => {
      if (host.clientWidth !== W || host.clientHeight !== H) setup(host);
      if (kind === 'lose') return drizzle(box, dt, wet);
      next -= dt;
      if (next > 0) return;
      left = !left;
      rocket(box, left, grand);
      next = salvo-- > 0 ? 0.15 : grand ? rnd([0.28, 0.45]) : rnd([0.35, 0.6]);
    };
    run();
  }

  // 结算框关掉：不再放新的，天上还没散的火花、雨丝自己落完
  function stopResult() {
    if (!ambientHost) return;
    ambientHost.classList.remove('fx-night', 'fx-rain');
    ambientHost = null;
    ambient = null;
    gen++;
    tracks.length = 0;
  }

  // 打过 A 的开场，cup 是从天而降的奖杯：落地那一刻炸出金币、彩纸和金光，两边礼炮跟着喷彩带，
  // 之后金粉一直往下飘；开场结束时 result() 接着放烟花
  function champion(host, cup) {
    stopResult();
    if (calm.matches) return;
    setup(host);
    if (!W || !H) return;
    retire();
    later(600, () => {
      const o = layer.getBoundingClientRect();
      const r = cup.getBoundingClientRect();
      const x = r.left + r.width / 2 - o.left;
      const y = r.top + r.height / 2 - o.top;
      burst(x, y, 1, { t: 'glow', c: ['#fff6c2'], v: [0, 0], life: [0.3, 0.4], s: [110, 130] });
      burst(x, y, 50, { t: 'coin', c: GOLD, v: [300, 850], drag: 1.2, g: 640, life: [1.4, 2], s: [9, 14], spin: 10, up: -300 });
      burst(x, y, 80, { t: 'chip', c: CONFETTI, v: [250, 900], drag: 1.6, g: 380, life: [1.8, 2.6], s: [4, 7], spin: 14, up: -240 });
      burst(x, y, 60, { t: 'spark', c: GOLD, v: [400, 1100], drag: 2.4, g: 300, life: [0.5, 1], s: [1.6, 3.4] });
    });
    later(950, () => {
      for (const left of [true, false]) {
        burst(left ? 0 : W, H, 70, { t: 'chip', c: CONFETTI, v: [800, 1400], ang: left ? -Math.PI / 3 : -Math.PI * 2 / 3, spread: 0.5, drag: 1.5, g: 420, life: [2, 3], s: [4, 7], spin: 14 });
      }
    });
    track((k, dt) => {
      if (k > 0.2 && Math.random() < dt * 24) burst(Math.random() * W, -8, 1, { t: 'glow', c: GOLD, v: [40, 90], ang: Math.PI / 2, spread: 0.5, g: 20, life: [2.2, 3.2], s: [2.5, 4.5] });
    }, 3400);
  }

  function clear() {
    stopResult();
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

  function saturate(ac, b, node, k) {
    if (!b.curves[k]) {
      const c = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) c[i] = Math.tanh(k * (i / 511.5 - 1)) / Math.tanh(k);
      b.curves[k] = c;
    }
    const ws = ac.createWaveShaper();
    ws.curve = b.curves[k];
    ws.oversample = '2x';
    return node.connect(ws);
  }

  // 一个音。drive 给低频加失真：手机小喇叭放不出几十赫兹，靠失真出来的泛音才听得见"轰"
  function tone(ac, b, o) {
    const osc = ac.createOscillator();
    osc.type = o.type || 'sine';
    ramp(osc.frequency, o.at, o.f, true);
    let node = osc;
    if (o.drive) node = saturate(ac, b, node, o.drive);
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

  // 一段滤过的噪声：爆裂、呼啸、镲片、碎屑都是它。drive 加失真，爆炸的气浪听着更"炸"
  function hiss(ac, b, o) {
    const src = ac.createBufferSource();
    src.buffer = b.noise;
    const f = ac.createBiquadFilter();
    f.type = o.type || 'bandpass';
    ramp(f.frequency, o.at, o.f, true);
    f.Q.value = o.q || 1;
    let node = src.connect(f);
    if (o.drive) node = saturate(ac, b, node, o.drive);
    envelope(ac, b, node, o);
    src.start(o.at, Math.random() * (2 - Math.min(o.dur, 1.9)));
    src.stop(o.at + o.dur + 0.05);
  }

  // 木琴、铃铛：基音加一个不和谐的高泛音，起音极快、很快衰减
  function strike(ac, b, f, at, vol, o = {}) {
    tone(ac, b, { f, at, dur: o.ring || 0.35, vol, attack: 0.002 });
    tone(ac, b, { f: f * (o.ratio || 3.98), at, dur: (o.ring || 0.35) * 0.45, vol: vol * 0.35, attack: 0.001 });
    if (o.click !== false) hiss(ac, b, { at, dur: 0.02, vol: vol * 0.6, f: 3000, q: 0.8 });
  }

  // 炸开那一下要脆：全频的"啪"、中高频的爆裂、从亮往暗关的气浪在前，带失真的低频"咚"垫在底下。
  // 低频不能给太响：特效总线按最响的成分整体压限，低频一重，清脆的部分就跟着被压闷了
  function boom(ac, b, at, big) {
    const len = big ? 0.8 : 0.55;
    const air = big ? 1 : 0.75;
    hiss(ac, b, { at, dur: 0.08, vol: 1, type: 'highpass', f: 400, attack: 0.001 });
    hiss(ac, b, { at, dur: 0.25, vol: 0.8, f: [[0, 3200], [0.25, 900]], q: 0.8, attack: 0.002 });
    hiss(ac, b, { at, dur: air, vol: 0.8, type: 'lowpass', f: [[0, 7000], [0.12, 2600], [air, 260]], q: 0.7, attack: 0.003, drive: 3 });
    tone(ac, b, { at, dur: len, vol: 0.5, f: [[0, 170], [0.08, 70], [len, 40]], drive: 6 });
    hiss(ac, b, { at: at + 0.02, dur: big ? 1.7 : 1.2, vol: 0.3, type: 'lowpass', f: [[0, 800], [1.1, 70]], attack: 0.03 });
    // 碎屑噼里啪啦，左右散开
    for (let i = 0; i < (big ? 30 : 20); i++) {
      hiss(ac, b, { at: at + 0.04 + Math.random() * (big ? 1.1 : 0.8), dur: 0.01 + Math.random() * 0.03, vol: 0.2 + Math.random() * 0.35, f: 1500 + Math.random() * 5500, q: 1.5, pan: Math.random() * 1.6 - 0.8 });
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
      // 六张以上隔一拍再炸一声、低一点，听着像连环炸
      if (isBig(p)) {
        const t = at + 0.16;
        hiss(ac, b, { at: t, dur: 0.07, vol: 0.65, type: 'highpass', f: 400, attack: 0.001 });
        hiss(ac, b, { at: t, dur: 0.7, vol: 0.65, type: 'lowpass', f: [[0, 5000], [0.1, 1800], [0.7, 200]], q: 0.7, attack: 0.003, drive: 3 });
        tone(ac, b, { at: t, dur: 0.7, vol: 0.4, f: [[0, 130], [0.1, 55], [0.7, 32]], drive: 6 });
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

  // 打过 A 的号角：小军鼓滚奏，奖杯落地时铜管"当当当—当—当—当——"，最后一个长和弦配定音鼓、镲和铃声
  function fanfare(ac) {
    if (ac.state === 'suspended') ac.resume();
    const b = busOf(ac);
    const at = ac.currentTime + 0.05;
    for (let t = 0; t < 0.5; t += 0.045 - t * 0.03) hiss(ac, b, { at: at + t, dur: 0.05, vol: 0.1 + t * 0.55, f: 2000, q: 0.7 });
    // tone() 的音一起就往下衰减，像敲出来的；铜管要吹住，这里单独接：起音、保持、再收
    const horn = (fs, t, dur, vol = 0.06) => fs.forEach(f => {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      ramp(lp.frequency, at + t, [[0, 600], [0.06, 3200], [dur, 1300]], true);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, at + t);
      g.gain.exponentialRampToValueAtTime(vol, at + t + 0.03);
      g.gain.linearRampToValueAtTime(vol * 0.7, at + t + dur * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, at + t + dur);
      o.connect(lp).connect(g).connect(b.in);
      o.start(at + t);
      o.stop(at + t + dur + 0.05);
    });
    const C = [262, 330, 392, 523];
    tone(ac, b, { at: at + 0.55, dur: 0.7, vol: 0.6, f: [[0, 98], [0.7, 82]], drive: 3 });
    horn(C, 0.55, 0.15);
    horn(C, 0.73, 0.15);
    horn(C, 0.91, 0.15);
    horn([349, 440, 523, 698], 1.09, 0.4);
    horn([392, 494, 587, 784], 1.52, 0.32);
    horn([523, 659, 784, 1047], 1.88, 1.7, 0.07);
    tone(ac, b, { at: at + 1.88, dur: 0.9, vol: 0.7, f: [[0, 131], [0.9, 98]], drive: 3 });
    hiss(ac, b, { at: at + 1.88, dur: 2, vol: 0.32, type: 'highpass', f: 5500 });
    [1047, 1319, 1568, 2093, 2637].forEach((f, i) => strike(ac, b, f, at + 2 + i * 0.07, 0.09, { ratio: 2.76, ring: 0.9, click: false }));
  }

  return { kind, length, loud, show, sound, clear, result, stopResult, champion, fanfare };
})();
