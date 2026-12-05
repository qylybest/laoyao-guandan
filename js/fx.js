'use strict';
/* 关键牌型全屏特效与合成音效：纯 CSS/Canvas + Web Audio，不依赖外网资源 */
const FX = (() => {
  const SPECIAL = new Set(['bomb', 'jokerbomb', 'sflush', 'plate', 'tube', 'straight', 'fullhouse']);
  const soft = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let layer = null;
  let canvas = null;
  let ctx = null;
  let anim = 0;
  let clearTimer = 0;

  function ensureLayer(table) {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div');
    layer.id = 'fxLayer';
    layer.className = 'fx-layer';
    layer.setAttribute('aria-hidden', 'true');
    canvas = document.createElement('canvas');
    canvas.className = 'fx-canvas';
    layer.appendChild(canvas);
    table.appendChild(layer);
    ctx = canvas.getContext('2d');
    return layer;
  }

  function resizeCanvas(table) {
    if (!canvas) return;
    const w = table.clientWidth;
    const h = table.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function clearVisual() {
    cancelAnimationFrame(anim);
    anim = 0;
    clearTimeout(clearTimer);
    if (layer) {
      layer.querySelectorAll('.fx-burst, .fx-flash, .fx-title, .fx-streak, .fx-ring').forEach(n => n.remove());
      layer.className = 'fx-layer';
    }
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function titleFor(pattern) {
    switch (pattern.type) {
      case 'jokerbomb': return '四大天王！';
      case 'sflush': return '同花顺！';
      case 'plate': return '钢板！';
      case 'tube': return '三连对！';
      case 'straight': return '顺子！';
      case 'fullhouse': return '三带二！';
      case 'bomb':
        return pattern.len >= 6 ? `${pattern.len}张炸弹！` : '炸弹！';
      default: return Cards.describe(pattern) + '！';
    }
  }

  function kindOf(pattern) {
    if (pattern.type === 'plate') return 'plane'; // 钢板用飞机式扫屏
    return pattern.type;
  }

  function shouldCelebrate(pattern) {
    return !!(pattern && SPECIAL.has(pattern.type));
  }

  /* ---------- 视觉 ---------- */

  function spawnTitle(host, text, kind) {
    const title = document.createElement('div');
    title.className = `fx-title fx-${kind}`;
    title.textContent = text;
    host.appendChild(title);
    return title;
  }

  function spawnFlash(host, kind) {
    const flash = document.createElement('div');
    flash.className = `fx-flash fx-${kind}`;
    host.appendChild(flash);
  }

  function spawnRings(host, kind, n) {
    for (let i = 0; i < n; i++) {
      const ring = document.createElement('div');
      ring.className = `fx-ring fx-${kind}`;
      ring.style.animationDelay = `${i * 0.08}s`;
      host.appendChild(ring);
    }
  }

  function spawnStreaks(host, kind, n) {
    for (let i = 0; i < n; i++) {
      const s = document.createElement('div');
      s.className = `fx-streak fx-${kind}`;
      s.style.setProperty('--fx-i', String(i));
      s.style.animationDelay = `${i * 0.05}s`;
      host.appendChild(s);
    }
  }

  function particles(kind, table) {
    if (soft || !ctx) return;
    const w = table.clientWidth;
    const h = table.clientHeight;
    const cx = w * 0.5;
    const cy = h * 0.42;
    const count = kind === 'jokerbomb' || kind === 'bomb' ? 42 : kind === 'sflush' ? 36 : 28;
    const items = [];
    const colors = {
      bomb: ['#ffef9a', '#ff7a2f', '#ff3b1f', '#fff'],
      jokerbomb: ['#ffe066', '#ff2d55', '#ffd700', '#fff4c2'],
      sflush: ['#7ef9ff', '#4da3ff', '#ff6ad5', '#ffe566', '#7dffb3'],
      plane: ['#b8f1ff', '#fff', '#7ad7ff', '#dff7ff'],
      tube: ['#ffe8a3', '#ffd36b', '#fff7d6', '#ffb347'],
      straight: ['#c8ff9a', '#7dffb3', '#fff', '#e8ffcf'],
      fullhouse: ['#ffd0e8', '#ff9ec7', '#fff', '#ffb6d9'],
    }[kind] || ['#fff', '#ffe08a'];

    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = (kind === 'straight' ? 90 : 140) + Math.random() * 180;
      items.push({
        x: cx + (Math.random() - 0.5) * 40,
        y: cy + (Math.random() - 0.5) * 30,
        vx: Math.cos(ang) * speed * (0.55 + Math.random()),
        vy: Math.sin(ang) * speed * (0.55 + Math.random()) - (kind === 'straight' ? 80 : 20),
        life: 0.55 + Math.random() * 0.55,
        age: 0,
        r: 2 + Math.random() * (kind === 'bomb' ? 5 : 3.5),
        color: colors[i % colors.length],
        spin: (Math.random() - 0.5) * 8,
      });
    }

    const t0 = performance.now();
    const tick = now => {
      const dt = Math.min(0.033, (now - t0) / 1000);
      // 用绝对时间算 age，避免 dt 累计误差；每帧重算相对 t0
      ctx.clearRect(0, 0, w, h);
      let alive = false;
      const elapsed = (now - t0) / 1000;
      for (const p of items) {
        p.age = elapsed;
        if (p.age >= p.life) continue;
        alive = true;
        const t = p.age;
        const x = p.x + p.vx * t;
        const y = p.y + p.vy * t + 180 * t * t;
        const alpha = 1 - p.age / p.life;
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = p.color;
        if (kind === 'tube' || kind === 'fullhouse') {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(p.spin * t);
          ctx.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(x, y, p.r * (0.7 + 0.3 * alpha), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (alive) anim = requestAnimationFrame(tick);
      else {
        anim = 0;
        ctx.clearRect(0, 0, w, h);
      }
    };
    anim = requestAnimationFrame(tick);
  }

  function playVisual(table, text, kind) {
    const host = ensureLayer(table);
    clearVisual();
    resizeCanvas(table);
    host.className = `fx-layer show fx-${kind}`;
    spawnFlash(host, kind);
    spawnTitle(host, text, kind);

    if (!soft) {
      if (kind === 'bomb' || kind === 'jokerbomb') spawnRings(host, kind, kind === 'jokerbomb' ? 4 : 3);
      if (kind === 'plane' || kind === 'straight' || kind === 'sflush') spawnStreaks(host, kind, kind === 'plane' ? 5 : 4);
      particles(kind, table);
    }

    table.classList.remove('shake', 'shake-hard', 'shake-soft');
    void table.offsetWidth;
    if (kind === 'bomb' || kind === 'jokerbomb') table.classList.add('shake-hard');
    else if (kind === 'sflush' || kind === 'plane') table.classList.add('shake');
    else table.classList.add('shake-soft');

    clearTimer = setTimeout(clearVisual, soft ? 900 : 1600);
  }

  /* ---------- 音效（Web Audio 程序合成） ---------- */

  function noiseBuffer(actx, seconds) {
    const n = Math.max(1, Math.floor(actx.sampleRate * seconds));
    const buf = actx.createBuffer(1, n, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.2;
    return buf;
  }

  function tone(actx, { type = 'sine', freq, at, dur, vol = 0.2, slideTo, dest }) {
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.04, dur * 0.2));
    g.gain.setValueAtTime(vol, at + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(dest || actx.destination);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  function playNoise(actx, { at, dur, vol, freqStart, freqEnd, q = 0.7, type = 'lowpass' }) {
    const src = actx.createBufferSource();
    src.buffer = noiseBuffer(actx, dur);
    const f = actx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freqStart, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), at + dur);
    f.Q.value = q;
    const g = actx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(actx.destination);
    src.start(at);
  }

  function sfxBomb(actx, big) {
    const t = actx.currentTime;
    playNoise(actx, { at: t, dur: big ? 1.15 : 0.85, vol: 0.95, freqStart: big ? 1200 : 800, freqEnd: 55 });
    playNoise(actx, { at: t, dur: 0.18, vol: 0.55, freqStart: 4200, freqEnd: 900, type: 'bandpass', q: 0.8 });
    tone(actx, { type: 'sine', freq: big ? 90 : 110, slideTo: 38, at: t, dur: big ? 0.7 : 0.45, vol: 0.55 });
    tone(actx, { type: 'triangle', freq: 180, slideTo: 55, at: t + 0.02, dur: 0.35, vol: 0.22 });
  }

  function sfxJoker(actx) {
    const t = actx.currentTime;
    // 四声号角，对应四大天王
    [392, 494, 587, 784].forEach((f, i) => {
      tone(actx, { type: 'sawtooth', freq: f, at: t + i * 0.09, dur: 0.28, vol: 0.12 });
      tone(actx, { type: 'triangle', freq: f * 2, at: t + i * 0.09, dur: 0.22, vol: 0.08 });
    });
    sfxBomb(actx, true);
    tone(actx, { type: 'sine', freq: 220, slideTo: 880, at: t + 0.35, dur: 0.55, vol: 0.18 });
  }

  function sfxSflush(actx) {
    const t = actx.currentTime;
    const notes = [523, 659, 784, 988, 1175, 1319];
    notes.forEach((f, i) => {
      tone(actx, { type: 'sine', freq: f, at: t + i * 0.055, dur: 0.28, vol: 0.14 });
      tone(actx, { type: 'triangle', freq: f * 2, at: t + i * 0.055 + 0.02, dur: 0.18, vol: 0.05 });
    });
    playNoise(actx, { at: t + 0.2, dur: 0.35, vol: 0.18, freqStart: 5000, freqEnd: 1200, type: 'bandpass', q: 1.2 });
  }

  function sfxPlane(actx) {
    const t = actx.currentTime;
    // 呼啸扫过 + 双击钢板感
    playNoise(actx, { at: t, dur: 0.55, vol: 0.35, freqStart: 2800, freqEnd: 420, type: 'bandpass', q: 0.9 });
    tone(actx, { type: 'sawtooth', freq: 620, slideTo: 180, at: t, dur: 0.5, vol: 0.1 });
    tone(actx, { type: 'square', freq: 180, at: t + 0.22, dur: 0.12, vol: 0.12 });
    tone(actx, { type: 'square', freq: 150, at: t + 0.36, dur: 0.14, vol: 0.14 });
    playNoise(actx, { at: t + 0.22, dur: 0.12, vol: 0.28, freqStart: 900, freqEnd: 200 });
    playNoise(actx, { at: t + 0.36, dur: 0.14, vol: 0.32, freqStart: 800, freqEnd: 160 });
  }

  function sfxTube(actx) {
    const t = actx.currentTime;
    // 三组对子轻跳
    [0, 0.14, 0.28].forEach((off, i) => {
      const base = 330 + i * 55;
      tone(actx, { type: 'triangle', freq: base, at: t + off, dur: 0.14, vol: 0.16 });
      tone(actx, { type: 'triangle', freq: base * 1.5, at: t + off + 0.03, dur: 0.12, vol: 0.1 });
      playNoise(actx, { at: t + off, dur: 0.05, vol: 0.12, freqStart: 2400, freqEnd: 900, type: 'bandpass', q: 1 });
    });
  }

  function sfxStraight(actx) {
    const t = actx.currentTime;
    const notes = [262, 294, 330, 349, 392];
    notes.forEach((f, i) => {
      tone(actx, { type: 'triangle', freq: f, at: t + i * 0.07, dur: 0.2, vol: 0.15 });
      tone(actx, { type: 'sine', freq: f * 2, at: t + i * 0.07 + 0.02, dur: 0.14, vol: 0.05 });
    });
  }

  function sfxFullhouse(actx) {
    const t = actx.currentTime;
    tone(actx, { type: 'triangle', freq: 294, at: t, dur: 0.16, vol: 0.14 });
    tone(actx, { type: 'triangle', freq: 370, at: t + 0.08, dur: 0.16, vol: 0.12 });
    tone(actx, { type: 'triangle', freq: 440, at: t + 0.16, dur: 0.22, vol: 0.14 });
    playNoise(actx, { at: t + 0.18, dur: 0.12, vol: 0.12, freqStart: 1800, freqEnd: 500, type: 'bandpass', q: 0.8 });
  }

  function playSfx(actx, kind) {
    if (!actx) return;
    if (actx.state === 'suspended') actx.resume();
    switch (kind) {
      case 'jokerbomb': return sfxJoker(actx);
      case 'sflush': return sfxSflush(actx);
      case 'plane': return sfxPlane(actx);
      case 'tube': return sfxTube(actx);
      case 'straight': return sfxStraight(actx);
      case 'fullhouse': return sfxFullhouse(actx);
      case 'bomb':
      default: return sfxBomb(actx, kind === 'bomb');
    }
  }

  function celebrate(table, pattern, actx, voiceOn) {
    if (!shouldCelebrate(pattern) || !table) return false;
    const kind = kindOf(pattern);
    const text = titleFor(pattern);
    playVisual(table, text, kind);
    if (voiceOn) {
      try { playSfx(actx, kind); } catch (e) { /* 忽略音效异常 */ }
    }
    return true;
  }

  return { shouldCelebrate, celebrate, titleFor, clearVisual };
})();
