'use strict';
/* 界面渲染：牌面、手牌、座位、出牌区、横幅、弹窗、语音 */
const UI = (() => {
  const $ = id => document.getElementById(id);
  const el = {};
  const SEAT_CLASS = ['seat-me', 'seat-right', 'seat-top', 'seat-left'];
  const ROLE = ['我', '下家', '对家', '上家'];
  const AVATARS = ['me', 'xiaoli', 'laowang', 'laozhang'].map(n => `img/avatar-${n}.jpg`);
  const NAMES = ['我', '小李', '老王', '老张'];
  let voiceOn = true;
  let musicOn = true;
  let voice = null;
  // 一局结束亮出的剩牌。窄屏上要按桌宽重新分行，转屏后再排一次
  let revealState = [null, null, null, null];
  let revealResize = 0;

  function init() {
    for (const id of ['lobby', 'table', 'hand', 'banner', 'toast', 'actions', 'turnTip', 'btnPass', 'btnHint', 'btnPlay',
      'modal', 'modalBox', 'hudLevel', 'hudUs', 'hudThem', 'hudWild', 'counter']) el[id] = $(id);
    el.seats = [0, 1, 2, 3].map(p => $('seat' + p));
    el.played = [0, 1, 2, 3].map(p => $('played' + p));
    if (window.speechSynthesis) {
      // 苹果的 Eddy、Flo、Grandma 等是机器腔，有婷婷等自然人声时优先用后者
      const robotic = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/;
      const pick = () => {
        const vs = speechSynthesis.getVoices();
        const cn = vs.filter(v => /zh[-_]CN/i.test(v.lang));
        voice = cn.find(v => !robotic.test(v.name)) || cn[0] || vs.find(v => /^zh/i.test(v.lang)) || null;
      };
      pick();
      speechSynthesis.onvoiceschanged = pick;
    }
    // 浏览器要求先有一次点击才能出声
    document.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('resize', () => {
      clearTimeout(revealResize);
      revealResize = setTimeout(() => { if (revealState.some(Boolean)) layoutSideReveals(); }, 120);
    });
  }

  function show(screen) {
    el.lobby.classList.toggle('active', screen === 'lobby');
    el.table.classList.toggle('active', screen === 'table');
  }

  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- 牌面 ---------- */

  function cardEl(c, level) {
    const d = document.createElement('div');
    const joker = c.rank >= Cards.SJ;
    const red = joker ? c.rank === Cards.BJ : c.suit === 'H' || c.suit === 'D';
    const wild = Cards.isWild(c, level);
    const isLevel = !joker && c.rank === level;
    d.className = 'card' + (red ? ' red' : '') + (joker ? (c.rank === Cards.BJ ? ' joker big' : ' joker small') : '') +
      (isLevel ? ' level' : '') + (wild ? ' wild' : '');
    d.dataset.id = c.id;
    if (joker) {
      const big = c.rank === Cards.BJ;
      d.innerHTML = `<div class="cc-top"><span class="cc-rank">${big ? '大' : '小'}</span><span class="cc-rank">王</span></div><div class="cc-pic"></div>`;
    } else {
      const r = Cards.rankText(c.rank);
      const s = Cards.SUIT_SYMBOL[c.suit];
      const badge = wild ? '<i class="cc-badge">配</i>' : isLevel ? '<i class="cc-badge">级</i>' : '';
      d.innerHTML = `<div class="cc-top"><span class="cc-rank${r === '10' ? ' ten' : ''}">${r}</span><span class="cc-suit">${s}</span></div><div class="cc-big">${s}</div>${badge}`;
    }
    return d;
  }

  /* ---------- 手牌（一列一列竖着叠，列由 Sorter 排好） ---------- */

  function renderHand(cols, level, opts = {}) {
    const hand = el.hand;
    const R = rem();
    hand.classList.toggle('peek', !!opts.peek);
    const n = Math.max(cols.length, 1);
    const gap = 0.35 * R;
    const width = hand.clientWidth - 2 * R;
    const cw = Math.max(2.4 * R, Math.min(5.8 * R, (width - gap * (n - 1)) / n));
    const ch = cw * 1.38;
    const maxStack = Math.max(4, ...cols.map(c => c.cards.length));
    const limit = Math.min(19 * R, el.table.clientHeight * 0.42) - (opts.peek ? 2.2 * R : 0);
    let step = ch * 0.36;
    if (ch + step * (maxStack - 1) > limit) step = Math.max(ch * (opts.peek ? 0.12 : 0.22), (limit - ch) / (maxStack - 1));
    const H = ch + step * (maxStack - 1) + (cols.some(c => c.label) ? 1.7 * R : 0) + (opts.peek ? 2.2 * R : 0);
    el.table.style.setProperty('--hand-h', `${H + 0.3 * R}px`);
    hand.style.setProperty('--cw', `${cw}px`);
    hand.style.setProperty('--ch', `${ch}px`);
    hand.style.setProperty('--step', `${step}px`);
    hand.style.gap = `${gap}px`;
    hand.classList.toggle('dealing', !!opts.dealing);
    hand.dataset.peek = opts.peek || '';
    hand.innerHTML = '';
    let k = 0;
    for (const col of cols) {
      const d = document.createElement('div');
      d.className = 'col' + (col.group ? ` grp ${col.group}` : '');
      d.style.height = `${ch + step * (col.cards.length - 1)}px`;
      if (col.label) {
        const t = document.createElement('div');
        t.className = 'col-tag' + (col.red ? ' red' : '');
        t.textContent = col.label;
        d.appendChild(t);
      }
      col.cards.forEach((c, i) => {
        const ce = cardEl(c, level);
        ce.style.top = `${i * step}px`;
        ce.style.zIndex = i + 1;
        if (opts.sel && opts.sel.has(c.id)) ce.classList.add('sel');
        if (opts.dim && opts.dim.has(c.id)) ce.classList.add('dim');
        if (opts.pick && opts.pick.has(c.id)) ce.classList.add('pick');
        if (opts.dealing) ce.style.animationDelay = `${(k++) * 18}ms`;
        d.appendChild(ce);
      });
      hand.appendChild(d);
    }
  }

  // 只改选中状态，不重画手牌（拖选、双击时保持流畅）
  function markHand(sel) {
    for (const ce of el.hand.querySelectorAll('.card')) ce.classList.toggle('sel', sel.has(+ce.dataset.id));
  }

  /* ---------- 座位 ---------- */

  function setupSeats(myName) {
    for (let p = 0; p < 4; p++) {
      const s = el.seats[p];
      s.className = `seat ${SEAT_CLASS[p]} ${p === 2 ? 'partner' : p === 0 ? 'me' : 'opponent'}`;
      const name = p === 0 ? myName : NAMES[p];
      s.innerHTML = `
        <div class="seat-avatar"><img src="${AVATARS[p]}" alt=""><span class="place-badge"></span></div>
        <div class="seat-info">
          <div class="seat-name">${escapeHTML(name)}${name === ROLE[p] ? '' : `<em>${ROLE[p]}</em>`}</div>
          <div class="seat-count">剩 <b>27</b> 张</div>
          <div class="seat-think">思考中…</div>
        </div>`;
    }
  }

  function updateSeat(p, count, place) {
    const s = el.seats[p];
    const cnt = s.querySelector('.seat-count');
    cnt.innerHTML = count ? `${count <= 10 && p !== 0 ? '仅剩' : '剩'} <b>${count}</b> 张` : '已出完';
    cnt.classList.toggle('low', p !== 0 && count > 0 && count <= 6);
    const badge = s.querySelector('.place-badge');
    badge.className = 'place-badge' + (place ? ` show p${place}` : '');
    badge.textContent = place ? Engine.PLACE_NAME[place - 1] : '';
  }

  function setTurn(p) {
    el.seats.forEach((s, i) => s.classList.toggle('active', i === p && p !== 0));
    if (p > 0) el.seats[p].querySelector('.bubble')?.remove();
  }

  // 留到这局打完：下一局 setupSeats 重写座位时一起清掉
  const TRIBUTE_LABEL = { gong: '贡牌', huan: '还牌', kang: '抗贡' };
  function markTribute(p, cards, level, kind) {
    const t = document.createElement('div');
    t.className = `tribute ${kind}`;
    const wrap = document.createElement('div');
    wrap.className = 'tribute-cards';
    for (const c of cards) wrap.appendChild(cardEl(c, level));
    const lab = document.createElement('b');
    lab.textContent = TRIBUTE_LABEL[kind];
    t.append(wrap, lab);
    el.seats[p].appendChild(t);
  }

  /* ---------- 牌桌信息 ---------- */

  function renderHud(match, level) {
    el.hudLevel.textContent = Cards.rankText(level);
    el.hudUs.textContent = Cards.rankText(match.levels[0]);
    el.hudThem.textContent = Cards.rankText(match.levels[1]);
    el.hudWild.textContent = '♥' + Cards.rankText(level);
  }

  function renderPlayed(p, act, level, note) {
    const box = el.played[p];
    box.classList.remove('reveal-tight');
    box.innerHTML = '';
    if (!act) return;
    if (act.pass) {
      box.innerHTML = '<div class="pass-text">不出</div>';
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'played-cards';
    for (const c of Sorter.order(act.cards, act.pattern, level)) wrap.appendChild(cardEl(c, level));
    box.appendChild(wrap);
    const text = note || (act.pattern.type === 'single' || act.pattern.type === 'pair' ? '' : Cards.describe(act.pattern));
    if (text) {
      const lab = document.createElement('div');
      lab.className = 'played-label' + (!note && Cards.isBomb(act.pattern) ? ' bomb' : '');
      lab.textContent = text;
      box.appendChild(lab);
    }
  }

  // 左右剩牌一行最多几张。宽屏仍是 10 张；窄屏按桌子中间剩下的宽度算，两家的牌才不会叠在一起
  function revealRowCap() {
    const font = rem();
    const cw = Math.max(3.2 * font, 34);
    const inset = 19 * font;
    const tableW = el.table.clientWidth || window.innerWidth;
    const half = (tableW - inset * 2 - font * .6) / 2;
    const cap = Math.floor((half / cw - .48) / .52 + 1e-6);
    return Math.max(4, Math.min(10, cap));
  }

  function revealRowLen(n, cap) {
    if (n <= cap) return n;
    return Math.ceil(n / Math.ceil(n / cap));
  }

  function revealRowWidth(n, cap) {
    if (!n) return 0;
    const font = rem();
    const cw = Math.max(3.2 * font, 34);
    const k = revealRowLen(n, cap);
    return cw * (.48 + .52 * k);
  }

  function paintReveal(p, cap) {
    const saved = revealState[p];
    const box = el.played[p];
    box.classList.remove('reveal-tight');
    box.innerHTML = '';
    if (!saved) return;
    const sorted = Cards.sortCards(saved.cards, saved.level);
    const per = p === 2 ? sorted.length : revealRowLen(sorted.length, cap);
    for (let i = 0; i < sorted.length; i += per) {
      const wrap = document.createElement('div');
      wrap.className = 'played-cards reveal';
      for (const c of sorted.slice(i, i + per)) wrap.appendChild(cardEl(c, saved.level));
      box.appendChild(wrap);
    }
    const lab = document.createElement('div');
    lab.className = 'played-label';
    lab.textContent = `剩 ${saved.cards.length} 张`;
    box.appendChild(lab);
  }

  // 分行以后矮屏可能伸出屏幕。上移并叠紧各行，每张仍露出点数和花色
  function fitRevealHeight() {
    const tableH = el.table.clientHeight;
    for (const p of [1, 3]) {
      const box = el.played[p];
      if (!box.querySelector('.reveal')) continue;
      box.classList.remove('reveal-tight');
      if (box.offsetTop + box.offsetHeight > tableH - 2) box.classList.add('reveal-tight');
    }
  }

  function layoutSideReveals() {
    const font = rem();
    const inset = 19 * font;
    const tableW = el.table.clientWidth || window.innerWidth;
    const span = tableW - inset * 2 - font * .6;
    let cap = 10;
    const left = revealState[3], right = revealState[1];
    if (left && right && revealRowWidth(left.cards.length, 10) + revealRowWidth(right.cards.length, 10) > span) {
      cap = revealRowCap();
    }
    if (right) paintReveal(1, cap);
    if (left) paintReveal(3, cap);
    if (revealState[2]) paintReveal(2, 10);
    fitRevealHeight();
  }

  // 一局结束时亮出没出完的牌。左右两家超过 10 张就分行；窄屏上两家同时亮牌时，一行再少放几张
  function revealHand(p, cards, level) {
    revealState[p] = { cards: cards.slice(), level };
    layoutSideReveals();
  }

  function clearPlayed() {
    revealState = [null, null, null, null];
    for (let p = 0; p < 4; p++) renderPlayed(p, null);
  }

  /* ---------- 记牌器 ---------- */

  // cells: [{ t: 标签, n: 外面还剩几张, cls }]，传 null 隐藏
  function renderCounter(cells) {
    el.counter.classList.toggle('show', !!cells);
    if (!cells) return;
    el.counter.innerHTML = cells.map(c =>
      `<div class="cnt${c.n ? '' : ' zero'}${c.cls ? ' ' + c.cls : ''}"><span>${c.t}</span><b>${c.n}</b></div>`).join('');
  }

  /* ---------- 气泡与特效 ---------- */

  function bubble(p, text) {
    const s = el.seats[p];
    const old = s.querySelector('.bubble');
    if (old) old.remove();
    const b = document.createElement('div');
    b.className = 'bubble';
    b.textContent = text;
    b.style.visibility = 'hidden';
    s.appendChild(b);
    // 等这一帧的座位、出牌都摆好再量；手牌堆得很高时上家下面没空地，与其压住别的东西，不如这句不说
    requestAnimationFrame(() => {
      if (covers(b)) return b.remove();
      b.style.visibility = '';
    });
    setTimeout(() => b.remove(), 2600);
  }

  function covers(node) {
    node.style.animation = 'none';
    const a = node.getBoundingClientRect();
    node.style.animation = '';
    return [...el.table.querySelectorAll('.hud > *, .seat-avatar, .seat-info, .place-badge, .tribute, .played > *, .actions.show > *, .tool-btn, #hand .card')]
      .some(n => {
        const r = n.getBoundingClientRect();
        return r.width > 0 && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
      });
  }

  // 关键牌型的画面和音效在 fx.js。画面跟「牌型特效」开关，声音跟「语音和音效」开关
  let fxOn = true;
  function setFx(on) {
    fxOn = on;
    if (!on) FX.clear();
  }

  // 返回画面要占用多久（毫秒），没有特效时是 0
  function celebrate(p, pattern) {
    if (!FX.kind(pattern)) return 0;
    if (fxOn) quietly(() => FX.show(el.table, pattern, el.played[p]));
    if (voiceOn && actx) {
      if (FX.loud(pattern)) duckMusic(FX.length(pattern));
      quietly(() => FX.sound(actx, pattern));
    }
    return fxOn ? FX.length(pattern) : 0;
  }

  // 结算框后面的烟花、小雨，也跟「牌型特效」开关；结算框一关就停
  function resultFx(kind) {
    if (fxOn) quietly(() => FX.result(el.modal, kind));
  }

  // 结算时「看看牌面」：收起结算框和烟花，露出各家亮出来的牌，点「回到结算」再打开
  function reviewTable(kind) {
    el.modal.classList.add('review');
    el.table.classList.add('review');
    quietly(FX.clear);
    $('btnReviewBack').onclick = () => {
      endReview();
      resultFx(kind);
    };
    return false;
  }

  function endReview() {
    el.modal.classList.remove('review');
    el.table.classList.remove('review');
  }

  // 打过 A：结算框先收着，奖杯从天而降、大字砸下来，号角响完或者点一下，再换成这一场的总结。
  // 换的时候奖杯和大字飞进总结里各自的位置（View Transitions；不支持的系统直接换）。兑现 false 表示开场被打断
  let intro = null;
  function champion() {
    if (voiceOn && actx) {
      duckMusic(4500);
      quietly(() => FX.fanfare(actx));
    }
    if (!fxOn || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(true);
    const node = document.createElement('div');
    node.className = 'champ-show';
    node.innerHTML = `<div class="cs-cup"><i></i><img src="img/icons/trophy.webp" alt=""></div>
      <b class="cs-title">过A成功</b><div class="cs-sub">恭喜！我方赢得整场比赛</div>`;
    el.modal.appendChild(node);
    el.modal.classList.add('champ-intro');
    el.modal.addEventListener('click', reveal);
    quietly(() => FX.champion(el.modal, node.querySelector('img')));
    return new Promise(resolve => {
      intro = { node, resolve, timer: setTimeout(reveal, 3400) };
    });
  }

  function reveal() {
    if (!intro || intro.leaving) return;
    intro.leaving = true;
    intro.resolve(true);
    const swap = () => {
      endIntro(false);
      resultFx('grand');
    };
    if (document.startViewTransition) document.startViewTransition(swap);
    else swap();
  }

  function endIntro(aborted) {
    if (!intro) return;
    clearTimeout(intro.timer);
    intro.node.remove();
    el.modal.classList.remove('champ-intro');
    el.modal.removeEventListener('click', reveal);
    if (aborted) intro.resolve(false);
    intro = null;
  }

  // 音效、录音和背景音乐共用一个 AudioContext，第一次点击时创建
  let actx = null;
  let musicGain = null;
  let musicTimer = 0;
  let musicNext = 0;

  // 轻柔的五声音阶背景音乐。程序合成，不引入版权不明的音频文件，也不增加安装包体积。
  // 每次提前排好一轮，AudioContext 在页面退到后台时会暂停，回来后从下一轮自然接上。
  const MUSIC_STEP = .3;
  const MUSIC_MELODY = [
    72, 76, 79, 76, 74, 72, 69, 0, 72, 74, 76, 79, 81, 79, 76, 0,
    79, 81, 84, 81, 79, 76, 74, 0, 72, 74, 76, 72, 69, 67, 69, 72,
  ];
  const MUSIC_BASS = [48, 55, 57, 55, 53, 57, 55, 48];

  function unlockAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!actx && AC) actx = new AC();
    if (!actx) return;
    if (actx.state === 'suspended') actx.resume();
    if (musicOn) startMusic();
  }

  function musicNote(midi, at, dur, vol, type) {
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type;
    o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + .06);
    g.gain.setValueAtTime(vol, at + dur * .62);
    g.gain.exponentialRampToValueAtTime(.0001, at + dur);
    o.connect(g).connect(musicGain);
    o.start(at);
    o.stop(at + dur + .02);
  }

  function scheduleMusic() {
    musicTimer = 0;
    if (!musicOn || !actx || !musicGain) return;
    if (actx.state !== 'running') {
      musicTimer = setTimeout(scheduleMusic, 1000);
      return;
    }
    const start = Math.max(actx.currentTime + .08, musicNext);
    MUSIC_MELODY.forEach((midi, i) => {
      if (midi) musicNote(midi, start + i * MUSIC_STEP, MUSIC_STEP * .82, .11, 'triangle');
      if (i % 4 === 0) musicNote(MUSIC_BASS[i / 4], start + i * MUSIC_STEP, MUSIC_STEP * 2.7, .075, 'sine');
      if (midi && i % 8 === 4) musicNote(midi + 12, start + i * MUSIC_STEP, MUSIC_STEP * .55, .035, 'sine');
    });
    musicNext = start + MUSIC_MELODY.length * MUSIC_STEP;
    musicTimer = setTimeout(scheduleMusic, Math.max(1000, (musicNext - actx.currentTime - 1) * 1000));
  }

  function startMusic() {
    if (!musicOn || !actx || musicTimer || musicGain) return;
    musicGain = actx.createGain();
    musicGain.gain.value = .13;
    musicGain.connect(actx.destination);
    musicNext = 0;
    scheduleMusic();
  }

  function stopMusic() {
    clearTimeout(musicTimer);
    musicTimer = 0;
    musicNext = 0;
    if (!musicGain || !actx) return;
    const gain = musicGain;
    musicGain = null;
    gain.gain.cancelScheduledValues(actx.currentTime);
    gain.gain.setTargetAtTime(0, actx.currentTime, .04);
    setTimeout(() => quietly(() => gain.disconnect()), 300);
  }

  function setMusic(on) {
    musicOn = on;
    if (!on) return stopMusic();
    if (actx) {
      if (actx.state === 'suspended') actx.resume();
      startMusic();
    }
  }

  // 特效声、结算音乐响的时候压低背景音乐；几段叠在一起时，等最后一段放完才恢复
  let duckUntil = 0;
  let duckTimer = 0;
  function duckMusic(ms) {
    if (!musicGain) return;
    const gain = musicGain;
    gain.gain.setTargetAtTime(.035, actx.currentTime, .05);
    duckUntil = Math.max(duckUntil, Date.now() + ms);
    clearTimeout(duckTimer);
    duckTimer = setTimeout(() => {
      if (musicOn && musicGain === gain) gain.gain.setTargetAtTime(.13, actx.currentTime, .2);
    }, duckUntil - Date.now());
  }

  // 过牌音效：指节在木桌上叩两下，第二下轻些、落点稍偏所以音高略低。
  // 木桌的共振频率固定、20 毫秒左右就衰减下去；音高往下滑或者低频拖长，听起来就成了敲鼓
  function knockKnock() {
    if (!voiceOn || !actx) return;
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime + 0.01;
    for (const [at, vol, pitch] of [[0, 1, 1], [0.15, 0.8, 0.98]]) {
      const t = t0 + at;
      // 桌面的几个共振：[频率 Hz, 音量, 衰减完的秒数]，800Hz 上下最响
      for (const [f, peak, len] of [[350, 0.12, 0.053], [515, 0.18, 0.058], [825, 0.24, 0.062], [1140, 0.16, 0.053], [1670, 0.1, 0.04]]) {
        const o = actx.createOscillator();
        o.frequency.value = f * pitch;
        const g = actx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak * vol, t + 0.0015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(actx.destination);
        o.start(t);
        o.stop(t + len + 0.01);
      }
      // 指节碰到桌面的脆响
      const n = Math.floor(actx.sampleRate * 0.005);
      const buf = actx.createBuffer(1, n, actx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
      const src = actx.createBufferSource();
      src.buffer = buf;
      const bp = actx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2800;
      bp.Q.value = 0.7;
      const g = actx.createGain();
      g.gain.value = 0.18 * vol;
      src.connect(bp).connect(g).connect(actx.destination);
      src.start(t);
    }
  }

  // 结算音乐：赢了是欢快的 C 大调，输了是缓慢下行的 A 小调。每个音是 [MIDI 音高, 开始秒, 时长秒]
  const TUNES = {
    win: [
      { type: 'triangle', vol: 0.28, notes: [[67, 0, .12], [72, .12, .12], [76, .24, .12], [79, .36, .12], [84, .48, .3],
        [79, .78, .12], [84, .9, .12], [88, 1.02, .36], [86, 1.38, .12], [88, 1.5, .12], [89, 1.62, .12], [86, 1.74, .12], [84, 1.86, 1.2]] },
      { type: 'triangle', vol: 0.08, notes: [[72, 1.86, 1.3], [76, 1.86, 1.3], [79, 1.86, 1.3]] },
      { type: 'sine', vol: 0.25, notes: [[48, 0, .45], [43, .48, .5], [48, 1.02, .35], [43, 1.38, .45], [48, 1.86, 1.3]] },
      { type: 'sine', vol: 0.06, notes: [[96, 2, .2], [100, 2.1, .2], [103, 2.2, .2], [108, 2.3, .5]] },
    ],
    lose: [
      { type: 'triangle', vol: 0.28, attack: 0.06, vib: 0.006, notes: [[76, 0, .5], [74, .45, .5], [72, .9, .5], [71, 1.35, .75], [69, 2.05, 1.6]] },
      { type: 'sine', vol: 0.08, attack: 0.2, notes: [[57, 0, .95], [60, 0, .95], [64, 0, .95], [53, .9, .5], [57, .9, .5], [60, .9, .5],
        [52, 1.35, .75], [56, 1.35, .75], [59, 1.35, .75], [57, 2.05, 1.7], [60, 2.05, 1.7], [64, 2.05, 1.7]] },
    ],
  };

  function tune(win) {
    if (!voiceOn || !actx) return;
    if (actx.state === 'suspended') actx.resume();
    duckMusic(4200);
    const t0 = actx.currentTime + 0.05;
    for (const part of TUNES[win ? 'win' : 'lose']) {
      const attack = part.attack || 0.01;
      for (const [midi, at, dur] of part.notes) {
        const t = t0 + at;
        const o = actx.createOscillator();
        o.type = part.type;
        o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
        const g = actx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(part.vol, t + attack);
        g.gain.setValueAtTime(part.vol, t + Math.max(attack, dur * 0.6));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(actx.destination);
        if (part.vib) {
          const lfo = actx.createOscillator();
          const depth = actx.createGain();
          lfo.frequency.value = 5;
          depth.gain.value = o.frequency.value * part.vib;
          lfo.connect(depth).connect(o.frequency);
          lfo.start(t);
          lfo.stop(t + dur);
        }
        o.start(t);
        o.stop(t + dur);
      }
    }
  }

  // 声音只是点缀：浏览器的 Web Audio 出错时静默跳过，不能因此卡住牌局
  function quietly(fn) {
    try { fn(); } catch (e) { /* 忽略 */ }
  }
  const playTune = win => quietly(() => tune(win));
  const knock = () => quietly(knockKnock);

  /* ---------- 操作区 ---------- */

  function showActions(mode, tip) {
    el.actions.classList.add('show');
    el.turnTip.textContent = tip || '';
    el.turnTip.className = 'turn-tip';
    el.btnPass.classList.toggle('hidden', mode === 'return');
    el.btnPass.disabled = mode === 'lead';
    el.btnPlay.classList.remove('off');
    el.btnPlay.textContent = mode === 'return' ? '确定还贡' : '出牌';
  }

  function hideActions() {
    el.actions.classList.remove('show');
  }

  let bannerTimer = 0;
  function banner(html, ms = 1500, cls = '') {
    clearTimeout(bannerTimer);
    el.banner.className = cls ? `banner ${cls}` : 'banner';
    el.banner.innerHTML = html;
    el.banner.classList.add('show');
    el.toast.classList.remove('show');
    return new Promise(resolve => {
      bannerTimer = setTimeout(() => {
        el.banner.classList.remove('show');
        resolve();
      }, ms);
    });
  }

  let toastTimer = 0;
  function toast(text, kind = '') {
    clearTimeout(toastTimer);
    el.toast.textContent = text;
    el.toast.className = 'toast show ' + kind;
    toastTimer = setTimeout(() => { el.toast.className = 'toast ' + kind; }, 2200);
  }

  /* ---------- 弹窗 ---------- */

  function modal(html, buttons, cls) {
    quietly(FX.stopResult);
    endReview();
    endIntro(true);
    el.modalBox.className = cls ? `modal-box ${cls}` : 'modal-box';
    el.modalBox.innerHTML = html + (buttons.length ? `<div class="m-buttons">${buttons.map((b, i) =>
      `<button class="m-btn ${b.cls || ''}" data-i="${i}">${b.text}</button>`).join('')}</div>` : '');
    el.modal.classList.add('show');
    return new Promise(resolve => {
      el.modalBox.querySelectorAll('.m-btn').forEach(btn => {
        btn.onclick = () => {
          const b = buttons[+btn.dataset.i];
          if (b.keep && b.keep() === false) return;
          closeModal();
          resolve(b.value);
        };
      });
    });
  }

  function closeModal() {
    el.modal.classList.remove('show');
    endReview();
    endIntro(true);
    quietly(FX.stopResult);
  }

  /* ---------- 语音 ---------- */

  // 每句都排在前一句后面念，谁也不打断谁；speechEnd 在队列全部念完时兑现
  let speechEnd = Promise.resolve();
  let speechGen = 0;   // 关掉语音时加一，还在排队的录音就不再播
  const talking = new Set();   // Chrome 会回收没人引用的 utterance，被回收的就不再发 end 事件
  const CLIPS = typeof VOICE_CLIPS === 'undefined' ? {} : VOICE_CLIPS;
  const clipBuffers = new Map();

  function setVoice(on) {
    voiceOn = on;
    if (on) return;
    speechGen++;
    for (const s of talking) if (s.stop) s.stop();
    if (window.speechSynthesis) speechSynthesis.cancel();
    speechEnd = Promise.resolve();
  }

  function clipBuffer(text) {
    let p = clipBuffers.get(text);
    if (!p) {
      const bytes = Uint8Array.from(atob(CLIPS[text]), c => c.charCodeAt(0));
      p = new Promise((resolve, reject) => actx.decodeAudioData(bytes.buffer, resolve, reject));
      clipBuffers.set(text, p);
    }
    return p;
  }

  // 录音用 Web Audio 放：file:// 打开也能用，而且和音效共用点击时解锁的 AudioContext，手机上不会被拦
  function playClip(text) {
    const gen = speechGen;
    speechEnd = Promise.all([speechEnd, clipBuffer(text)]).then(([, buf]) => new Promise(resolve => {
      if (gen !== speechGen) return resolve();
      if (actx.state === 'suspended') actx.resume();
      const src = actx.createBufferSource();
      src.buffer = buf;
      src.connect(actx.destination);
      const done = () => { talking.delete(src); resolve(); };
      src.onended = done;
      // 页面切到后台时 onended 可能不来，按录音时长兜底，免得牌局卡住
      setTimeout(done, buf.duration * 1000 + 500);
      talking.add(src);
      src.start(0);
    })).catch(() => {});
    return speechEnd;
  }

  function speak(text) {
    if (!voiceOn || !text) return speechEnd;
    if (actx && CLIPS[text]) return playClip(text);
    if (!window.speechSynthesis) return speechEnd;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    if (voice) u.voice = voice;
    u.rate = 1.05;
    const prev = speechEnd;
    speechEnd = new Promise(resolve => {
      const done = () => { talking.delete(u); resolve(); };
      u.onend = u.onerror = done;
      // 个别浏览器偶尔不发 end 事件：从前一句念完算起，按字数估个上限
      prev.then(() => setTimeout(done, 1500 + text.length * 300));
    });
    talking.add(u);
    speechSynthesis.speak(u);
    return speechEnd;
  }
  const speechDone = () => speechEnd;

  // 按牌桌上的叫法念牌。单独一个字母会被语音引擎念成"大写J"，所以 J/Q/A 用钩/圈/尖，K 只在词组里出现
  const CN_NUM = '零一二三四五六七八九十';
  const SAY_RANK = { 11: '钩', 12: '圈', 13: 'K', 14: '尖', 16: '小王', 17: '大王' };
  const sayRank = r => SAY_RANK[r] || CN_NUM[r];

  function playSpeech(pattern, cards, level) {
    const n = cards.find(c => !Cards.isWild(c, level)) || cards[0];
    switch (pattern.type) {
      case 'single': return cards[0].rank === 13 ? '老K' : sayRank(cards[0].rank);
      case 'pair': return '对' + sayRank(n.rank);
      case 'triple': return '三个' + sayRank(n.rank);
      case 'bomb': return pattern.len >= 6 ? `${CN_NUM[pattern.len]}个${sayRank(n.rank)}，炸弹` : '炸弹';
      default: return Cards.describe(pattern);
    }
  }

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  return {
    NAMES, AVATARS, init, show, sleep, cardEl, renderHand, markHand, setupSeats, updateSeat, setTurn, markTribute,
    renderHud, renderPlayed, revealHand, clearPlayed, renderCounter, bubble, celebrate, resultFx, reviewTable, champion,
    showActions, hideActions, banner, toast, modal, closeModal, setVoice, setFx, setMusic, speak, speechDone, playSpeech, playTune, knock, escapeHTML, el,
  };
})();
