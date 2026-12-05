'use strict';
/* 游戏流程：大厅 → 发牌 → 进贡 → 出牌 → 结算，以及真人玩家的操作 */
const App = (() => {
  const $ = id => document.getElementById(id);
  const STORE_KEY = 'guandan.classic.v1';
  const SPEED = { slow: 1700, normal: 1050, fast: 550 };
  const HUMAN = 0;
  const ROLE = ['我', '下家', '对家', '上家'];
  const FULL_DECK = Cards.createDeck();
  const rt = r => Cards.rankText(r);

  const st = {
    settings: { name: '我', speed: 'normal', voice: true, music: true, fx: true, sortMode: 'rank', counter: true },
    // win/lose 是整场比赛（打过 A）的胜负；rounds 是打完的局数，firsts 是我方拿到头游（赢）的局数
    stats: { win: 0, lose: 0, rounds: 0, firsts: 0 },
    match: null,
    round: null,
    token: 0,
    sel: new Set(),
    pick: new Set(),
    pending: null,
    groups: [],
    auto: false,
    log: [],
    trickNo: 0,
  };

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      Object.assign(st.settings, d.settings || {});
      Object.assign(st.stats, d.stats || {});
      st.match = d.match || null;
    } catch (e) { /* 本地存储不可用时照常游戏 */ }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ settings: st.settings, stats: st.stats, match: st.match }));
    } catch (e) { /* 忽略 */ }
  }

  const nameOf = p => (p === HUMAN ? '您' : UI.NAMES[p]);
  const seatName = p => (p === HUMAN ? st.settings.name : UI.NAMES[p]);
  const cardName = c => Cards.cardText(c);
  const single = c => ({ cards: [c], pattern: { type: 'single', key: 0, len: 1 } });
  const pickOne = a => a[Math.floor(Math.random() * a.length)];
  const isReturn = () => !!st.pending && st.pending.mode === 'return';

  /* ---------- 大厅 ---------- */

  // 称号按赢的局数升级：每个称号 3 颗星，每颗星要赢 per 局；3 颗星集满后再赢 per 局升下一个称号
  const TITLES = [['掼蛋新手', 1], ['掼蛋能手', 2], ['掼蛋高手', 3], ['掼蛋大师', 5], ['掼蛋宗师', 8]];
  function rankOf(wins) {
    let left = wins;
    let i = 0;
    while (i + 1 < TITLES.length && left >= TITLES[i][1] * 4) left -= TITLES[i++][1] * 4;
    const [title, per] = TITLES[i];
    const stars = Math.min(3, Math.floor(left / per));
    const next = TITLES[i + 1];
    let hint = '已是最高称号';
    if (stars < 3) hint = `再赢 ${per * (stars + 1) - left} 局得一颗星`;
    else if (next) hint = `再赢 ${per * 4 - left} 局升为${next[0]}`;
    return { i, title, stars, hint };
  }
  const starText = n => '★'.repeat(n) + '☆'.repeat(3 - n);

  function renderLobby() {
    $('lobbyName').textContent = st.settings.name;
    $('lobbyRounds').textContent = `共打 ${st.stats.rounds} 局 · 赢 ${st.stats.firsts} 局`;
    $('lobbyStats').textContent = `整场比赛 胜 ${st.stats.win} 场 · 负 ${st.stats.lose} 场`;
    const rank = rankOf(st.stats.firsts);
    $('lobbyStars').textContent = starText(rank.stars);
    $('lobbyTitle').textContent = rank.title;
    $('lobbyHint').textContent = rank.hint;
    const m = st.match;
    $('progressTip').textContent = m
      ? `比赛进行中：我方打 ${rt(m.levels[0])}　对方打 ${rt(m.levels[1])}`
      : '新比赛从 2 打起，先打过 A 的一方获胜';
    $('btnQuickText').textContent = m ? '继续比赛' : '快速开始';
    $('btnRestart').hidden = !m;
  }

  function confirmRestart() {
    const m = st.match;
    if (!m) return startGame();
    UI.modal(`<h2>重新开始？</h2><p class="m-sub">现在这场比赛（我方打 ${rt(m.levels[0])}、对方打 ${rt(m.levels[1])}）就不打了，<br>双方都从 2 重新打起。</p>`,
      [{ text: '从 2 重新打', value: true }, { text: '算了', value: false, cls: 'gray' }])
      .then(ok => {
        if (!ok) return;
        st.match = null;
        save();
        startGame();
      });
  }

  function bind() {
    $('btnQuick').onclick = startGame;
    $('btnClassic').onclick = startGame;
    $('btnRestart').onclick = confirmRestart;
    $('btnRules').onclick = showRules;
    $('btnTableRules').onclick = showRules;
    $('btnSettings').onclick = showSettings;
    $('btnTableSettings').onclick = showSettings;
    $('btnProfile').onclick = showSettings;
    $('btnAbout').onclick = showAbout;
    $('btnExit').onclick = confirmExit;
    $('btnPlay').onclick = onPlay;
    $('btnPass').onclick = onPass;
    $('btnHint').onclick = onHint;
    $('btnTools').onclick = () => toggleTools();
    $('btnSort').onclick = () => {
      toggleSortMenu();
      toggleTools(false);
    };
    $('sortMenu').onclick = e => {
      const b = e.target.closest('button');
      if (b) onSort(b.dataset.sort);
    };
    $('btnCounter').onclick = () => {
      setCounter(!st.settings.counter);
      toggleTools(false);
    };
    $('btnLog').onclick = () => {
      toggleTools(false);
      showLog();
    };
    $('btnAuto').onclick = () => {
      setAuto(!st.auto);
      toggleTools(false);
    };
    $('btnAutoOff').onclick = () => setAuto(false);
    bindHand();
    document.addEventListener('keydown', onKey);
    let t = 0;
    window.addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(() => { if (st.round) drawHand(); }, 120);
    });
  }

  function startGame() {
    if (!st.match) st.match = Engine.newMatch();
    UI.show('table');
    UI.speak('开始游戏');
    runMatch();
  }

  function gotoLobby() {
    st.token++;
    if (st.pending) {
      clearTimeout(st.pending.timer);
      clearTimeout(st.pending.autoTimer);
      clearTimeout(st.pending.remind);
    }
    st.pending = null;
    st.round = null;
    setAuto(false);
    toggleSortMenu(false);
    UI.hideActions();
    UI.closeModal();
    renderLobby();
    UI.show('lobby');
  }

  function confirmExit() {
    pauseWhile(UI.modal(
      '<h2>回到大厅？</h2><p class="m-sub">这一局还没打完，退出后这一局作废；<br>之前打完的局和级数会保留，下次可以接着打。</p>',
      [{ text: '继续打牌', value: false }, { text: '回到大厅', value: true, cls: 'gray' }])
      .then(ok => ok && gotoLobby()));
  }

  // 牌桌上打开弹窗时，电脑暂停出牌
  let paused = 0;
  let resumers = [];
  async function pauseWhile(promise) {
    paused++;
    try {
      return await promise;
    } finally {
      if (!--paused) resumers.splice(0).forEach(f => f());
    }
  }
  const wait = async ms => {
    await UI.sleep(ms);
    while (paused) await new Promise(r => resumers.push(r));
  };

  /* ---------- 一场比赛 / 一局 ---------- */

  async function runMatch() {
    const token = ++st.token;
    for (;;) {
      const res = await playRound(token);
      if (token !== st.token || !res) return;
      const before = rankOf(st.stats.firsts);
      st.stats.rounds++;
      if (res.winnerTeam === 0) st.stats.firsts++;
      if (res.gameOver) {
        if (res.winnerTeam === 0) st.stats.win++;
        else st.stats.lose++;
        st.match = null;
      }
      save();
      const choice = await showResult(res, before);
      if (token !== st.token) return;
      if (choice === 'lobby') return gotoLobby();
      if (!st.match) st.match = Engine.newMatch();
    }
  }

  function refreshSeats() {
    const r = st.round;
    for (let p = 0; p < 4; p++) UI.updateSeat(p, r.hands[p].length, r.out[p] ? r.order.indexOf(p) + 1 : 0);
    renderCounter();
  }

  function drawHand(opts = {}) {
    const r = st.round;
    if (!r) return;
    const mode = st.settings.sortMode === 'smart' ? 'rank' : st.settings.sortMode;
    const mate = r.hands[2];
    if (r.out[HUMAN] && mate.length) {
      UI.renderHand(Sorter.columns(mate, r.level, 'rank', []), r.level, { peek: `${UI.FACES[2]} ${nameOf(2)} · 还剩 ${mate.length} 张` });
      return;
    }
    const hand = r.hands[HUMAN];
    const ids = new Set(hand.map(c => c.id));
    st.groups = st.groups.filter(g => g.ids.every(id => ids.has(id)));
    for (const id of st.sel) if (!ids.has(id)) st.sel.delete(id);
    const dim = isReturn() ? new Set(hand.filter(c => !Engine.canReturn(c, r.level)).map(c => c.id)) : null;
    UI.renderHand(Sorter.columns(hand, r.level, mode, st.groups), r.level,
      { sel: st.sel, dim, pick: st.pick, dealing: opts.dealing });
  }

  async function playRound(token) {
    const m = st.match;
    const r = Engine.createRound(m);
    const alive = () => token === st.token;
    st.round = r;
    st.sel.clear();
    st.pick.clear();
    st.groups = [];
    st.log = [];
    st.trickNo = 1;
    if (st.settings.sortMode === 'smart') applySmart();
    UI.setupSeats(st.settings.name);
    UI.renderHud(m, r.level);
    UI.clearPlayed();
    UI.hideActions();
    UI.setTurn(-1);
    refreshSeats();
    drawHand({ dealing: true });
    await UI.banner(`第 ${m.roundNo + 1} 局　本局打 ${rt(r.level)}<small>红桃 ${rt(r.level)} 是万能牌（逢人配）</small>`, 2400);
    if (!alive()) return null;

    const leader = await tributePhase(r, m, alive);
    if (leader === null || !alive()) return null;
    r.current = leader;

    for (;;) {
      const p = r.current;
      UI.setTurn(p);
      UI.renderPlayed(p, null);
      let act;
      if (p === HUMAN) {
        act = await waitHumanPlay(Engine.viewFor(r, p));
      } else {
        const t0 = Date.now();
        act = AI.decide(Engine.viewFor(r, p));
        // 我出完后，对家的思考时间就用来在托盘里亮出他要出的牌
        if (act && p === 2 && r.out[HUMAN]) {
          UI.markHand(new Set(act.cards.map(c => c.id)));
          UI.el.hand.dataset.peek = `${UI.FACES[2]} ${nameOf(2)}要出${Cards.describe(act.pattern)} ↑`;
        }
        const delay = SPEED[st.settings.speed] * (act ? 1 : 0.6) * (r.out[HUMAN] ? 0.7 : 1);
        // 上一句念完才亮牌：语音是排队念的，不等的话会越落越后，和桌面对不上
        await UI.speechDone();
        await wait(Math.max(150, delay - (Date.now() - t0)));
      }
      if (!alive()) return null;

      const pat = act && Engine.validate(r, p, act.cards, act.pattern);
      if (act && !pat) act = null;
      if (!act && !r.lastPlay) {
        const low = Cards.sortCards(r.hands[p], r.level).pop();
        act = single(low);
      }
      if (act) {
        const pattern = pat || Engine.validate(r, p, act.cards, null);
        const res = Engine.play(r, p, act.cards, pattern);
        st.log.push({ trick: st.trickNo, p, cards: act.cards, pattern });
        UI.renderPlayed(p, { cards: act.cards, pattern }, r.level);
        UI.speak(UI.playSpeech(pattern, act.cards, r.level));
        const fxMs = celebrateCombo(p, pattern);
        if (p === HUMAN || (p === 2 && r.out[HUMAN])) drawHand();
        refreshSeats();
        const left = r.hands[p].length;
        if (p !== HUMAN && left > 0 && left <= 2) {
          UI.toast(`${UI.NAMES[p]} 只剩 ${left} 张牌了`, 'info');
          // 报牌念完再轮到下一家，轮到您时也能先听清楚再出牌
          await UI.speak(`${UI.NAMES[p]}只剩${left === 1 ? '一' : '两'}张`);
          if (!alive()) return null;
        }
        if (res.finished) {
          const place = Engine.PLACE_NAME[res.place - 1];
          st.log.push({ trick: st.trickNo, note: `${seatName(p)} 出完了（${place}）` });
          UI.setTurn(-1);
          if (p === HUMAN) chat(2, ['厉害！', '干得漂亮！'], 0.9);
          else chat(p, ['我先走一步啦', '出完啦！'], 0.9);
          // 这一手打完整局就结束了：名次直接看结算框，不再多停一下
          if (Engine.isRoundOver(r)) break;
          // 最后一手带了牌型特效：等特效放得差不多再报"出完了"，横幅和特效大字不叠在一起
          if (fxMs) {
            await wait(fxMs - 300);
            if (!alive()) return null;
          }
          await UI.banner(`${nameOf(p)} 出完了！<small>${place}</small>`, 1400);
          if (!alive()) return null;
        }
      } else {
        Engine.pass(r, p);
        st.log.push({ trick: st.trickNo, p, pass: true });
        UI.renderPlayed(p, { pass: true }, r.level);
        UI.knock();
      }
      if (Engine.isRoundOver(r)) break;

      const adv = Engine.advance(r);
      if (adv.trickOver) {
        st.trickNo++;
        UI.setTurn(-1);
        await wait(950);
        if (!alive()) return null;
        UI.clearPlayed();
        if (adv.jiefeng) {
          st.log.push({ trick: st.trickNo, note: `${seatName(adv.leader)} 接风` });
          if (adv.leader === HUMAN) chat(2, ['交给你了！', '接着打！'], 0.9);
          UI.speak('接风');
          await UI.banner(`${nameOf(adv.leader)} 接风，接着出牌`, 1300);
          if (!alive()) return null;
        }
      }
    }
    UI.setTurn(-1);
    setAuto(false);
    const rest = [1, 2, 3].filter(p => r.hands[p].length);
    rest.forEach(p => UI.revealHand(p, r.hands[p], r.level));
    // 结算音乐马上响，摊开的牌给大家看一眼就出结算框
    UI.playTune(Engine.teamOf(r.order[0]) === 0);
    await wait(rest.length ? 1200 : 400);
    if (!alive()) return null;
    return Engine.settle(m, r);
  }

  // 电脑打出好牌自己吆喝一声；您打出来时对家夸一句
  const COMBO_CHAT = {
    plate: ['钢板起飞！', '看我的钢板'],
    tube: ['三连对走一个', '连对来了'],
    straight: ['顺子走一个', '顺起来了'],
  };
  // 返回特效画面要占用多久（毫秒）
  function celebrateCombo(p, pattern) {
    const ms = UI.celebrate(p, pattern);
    if (Cards.isBomb(pattern)) {
      if (p === HUMAN) chat(2, ['好炸！', '漂亮！', '炸得好！'], 0.7);
      else chat(p, ['炸！', '看我的！', '不好意思，炸了'], 0.5);
    } else {
      const lines = COMBO_CHAT[pattern.type];
      if (lines) {
        if (p === HUMAN) chat(2, ['漂亮！', '好牌！'], 0.3);
        else chat(p, lines, 0.3);
      }
    }
    return ms;
  }

  // 电脑偶尔说句话，像真人一样
  let lastChat = 0;
  function chat(p, lines, chance) {
    if (p === HUMAN || Math.random() > chance || Date.now() - lastChat < 2500) return;
    lastChat = Date.now();
    UI.bubble(p, pickOne(lines));
  }

  /* ---------- 进贡 / 还贡 ---------- */

  async function tributePhase(r, m, alive) {
    const plan = Engine.planTribute(m, r);
    if (!plan) {
      const leader = Math.floor(Math.random() * 4);
      await UI.banner(`第一局，随机由 ${nameOf(leader)} 先出牌`, 1600);
      return alive() ? leader : null;
    }
    if (plan.resist) {
      st.log.push({ trick: 0, note: `${plan.givers.map(seatName).join('、')} 有两个大王，抗贡` });
      for (const g of plan.givers) {
        const jokers = r.hands[g].filter(c => c.rank === Cards.BJ);
        if (jokers.length) UI.markTribute(g, jokers, r.level, 'kang');
      }
      UI.speak('抗贡');
      await UI.banner(`抗贡！<small>${plan.givers.map(nameOf).join('、')} 手里有两个大王，不用进贡</small>`, 2600);
      if (!alive()) return null;
      await UI.banner(`由头游 ${nameOf(plan.leader)} 先出牌`, 1500);
      return alive() ? plan.leader : null;
    }

    const t = Engine.doTribute(r, plan);
    for (const mv of t.moves) {
      st.log.push({ trick: 0, note: `${seatName(mv.from)} 进贡 ${cardName(mv.card)} 给 ${seatName(mv.to)}` });
      UI.renderPlayed(mv.from, single(mv.card), r.level, `进贡给${nameOf(mv.to)}`);
      UI.markTribute(mv.to, [mv.card], r.level, 'gong');
      if (mv.to === HUMAN) st.pick.add(mv.card.id);
    }
    drawHand();
    refreshSeats();
    UI.speak('进贡');
    await UI.banner(t.moves.map(mv => `${nameOf(mv.from)} 进贡 ${cardName(mv.card)} 给 ${nameOf(mv.to)}`).join('<br>'), 2800);
    if (!alive()) return null;

    for (const mv of t.moves) {
      let card;
      if (mv.to === HUMAN) {
        card = await waitHumanReturn(mv.from);
        if (!alive()) return null;
      } else {
        await wait(700);
        if (!alive()) return null;
        card = AI.chooseReturn(r.hands[mv.to], r.level);
      }
      Engine.doReturn(r, mv.to, mv.from, card);
      st.log.push({ trick: 0, note: `${seatName(mv.to)} 还贡 ${cardName(card)} 给 ${seatName(mv.from)}` });
      st.pick.delete(card.id);
      if (mv.from === HUMAN) st.pick.add(card.id);
      UI.renderPlayed(mv.to, single(card), r.level, `还贡给${nameOf(mv.from)}`);
      UI.markTribute(mv.from, [card], r.level, 'huan');
      drawHand();
      refreshSeats();
      await wait(1300);
      if (!alive()) return null;
    }
    await UI.banner(`由 ${nameOf(t.leader)} 先出牌`, 1500);
    if (!alive()) return null;
    UI.clearPlayed();
    st.pick.clear();
    if (st.settings.sortMode === 'smart') applySmart();
    drawHand();
    return t.leader;
  }

  /* ---------- 真人玩家操作 ---------- */

  function waitHumanPlay(view) {
    return new Promise(resolve => {
      const lead = !view.lastPlay;
      const target = lead ? null : view.lastPlay.pattern;
      const p = (st.pending = { mode: 'play', view, resolve, hints: null, hintIdx: 0, timer: 0, autoTimer: 0, remind: 0 });
      const none = !lead && !Cards.findBeats(view.hand, view.level, target).length;
      p.tip = none ? '没有大过上家的牌' : lead ? '轮到您出牌' : view.lastPlay.player === 2 ? '对家的牌，可以不管' : '轮到您跟牌';
      if (Cards.choosePatterns(view.hand, view.level, target).length) {
        st.sel = new Set(view.hand.map(c => c.id));
        UI.toast('剩下的牌可以一次出完，已帮您选好', 'info');
      }
      UI.showActions(lead ? 'lead' : 'follow', p.tip);
      markSel();
      if (none) {
        if (!st.auto) UI.toast('没有能管上的牌，自动不出', 'info');
        p.timer = setTimeout(() => finishHuman(null), 1700);
      } else {
        p.remind = setTimeout(() => { if (!paused) UI.speak('该您出牌了'); }, 20000);
      }
      if (st.auto) autoAct(p);
    });
  }

  function waitHumanReturn(giver) {
    return new Promise(resolve => {
      const p = (st.pending = { mode: 'return', resolve, timer: 0, autoTimer: 0 });
      st.sel.clear();
      UI.showActions('return', `选一张 10 以下的牌还给${nameOf(giver)}`);
      drawHand();
      if (st.auto) autoAct(p);
    });
  }

  function finishHuman(value) {
    const p = st.pending;
    if (!p) return;
    clearTimeout(p.timer);
    clearTimeout(p.autoTimer);
    clearTimeout(p.remind);
    st.pending = null;
    UI.hideActions();
    st.sel.clear();
    drawHand();
    p.resolve(value);
  }

  function selectedCards() {
    return st.round.hands[HUMAN].filter(c => st.sel.has(c.id));
  }

  // 选牌后马上告诉老人：选中的是什么牌型、能不能出
  function markSel() {
    UI.markHand(st.sel);
    const p = st.pending;
    if (!p || p.mode !== 'play') return;
    const cards = selectedCards();
    const target = p.view.lastPlay && p.view.lastPlay.pattern;
    const pats = cards.length ? Cards.choosePatterns(cards, st.round.level, target) : [];
    let tip = p.tip;
    if (pats.length) tip = `已选 ${cards.length} 张：${Cards.describe(pats[0])}`;
    else if (cards.length) tip = target && Cards.analyze(cards, st.round.level).length ? '这手牌管不上' : `已选 ${cards.length} 张，凑不成牌型`;
    UI.el.turnTip.textContent = tip;
    UI.el.btnPlay.classList.toggle('off', !pats.length);
  }

  async function onPlay() {
    const p = st.pending;
    if (!p) return;
    const r = st.round;
    const cards = selectedCards();
    if (p.mode === 'return') {
      if (cards.length !== 1) return UI.toast('请只选一张牌');
      if (!Engine.canReturn(cards[0], r.level)) return UI.toast('只能还 10 或以下的牌（级牌不行）');
      return finishHuman(cards[0]);
    }
    if (!cards.length) return UI.toast('请先点选要出的牌，或点「提示」');
    const target = p.view.lastPlay && p.view.lastPlay.pattern;
    const pats = Cards.choosePatterns(cards, r.level, target);
    if (!pats.length) {
      const valid = Cards.analyze(cards, r.level).length > 0;
      return UI.toast(valid && target ? '这手牌管不上，换几张或点「不出」' : '这几张牌凑不成牌型');
    }
    let pattern = pats[0];
    if (pats.length > 1) {
      pattern = await UI.modal('<h2>您想怎么出？</h2><p class="m-sub">万能牌可以当成不同的牌，请选一种：</p>',
        pats.map(x => ({ text: patternText(x), value: x }))
          .concat([{ text: '再想想', value: null, cls: 'gray' }]));
      if (!pattern || st.pending !== p) return;
    }
    finishHuman({ cards, pattern });
  }

  function patternText(x) {
    const shape = { straight: [5, 1], tube: [3, 2], plate: [2, 3] }[x.type];
    if (!shape) return Cards.describe(x);
    let s = '';
    for (let pos = x.key - shape[0] + 1; pos <= x.key; pos++) s += rt(Cards.seqRank(pos)).repeat(shape[1]);
    return `${Cards.describe(x)} ${s}`;
  }

  function onPass() {
    const p = st.pending;
    if (!p || p.mode !== 'play') return;
    if (!p.view.lastPlay) return UI.toast('您是第一个出牌的，必须出牌');
    finishHuman(null);
  }

  function onHint() {
    const p = st.pending;
    if (!p) return;
    const r = st.round;
    if (p.mode === 'return') {
      st.sel = new Set([AI.chooseReturn(r.hands[HUMAN], r.level).id]);
      return markSel();
    }
    if (!p.hints) {
      const seen = new Set();
      p.hints = AI.hints(p.view).filter(h => {
        const k = h.pass ? 'pass' : h.cards.map(cardName).sort().join();
        return !seen.has(k) && seen.add(k);
      });
    }
    if (!p.hints.length) return UI.toast('没有能管上的牌，马上自动不出', 'info');
    const h = p.hints[p.hintIdx % p.hints.length];
    p.hintIdx++;
    if (h.pass) {
      st.sel.clear();
      markSel();
      return UI.toast('建议这手不出，点「不出」即可', 'info');
    }
    st.sel = new Set(h.cards.map(c => c.id));
    markSel();
  }

  /* ---------- 手牌操作：点选、划选、双击整列、右键出牌、键盘 ---------- */

  let drag = null;
  let lastTap = null;
  let pointerType = 'mouse';

  // 双击时一起选的牌：理好的列选整列，否则选所有同点数的牌（理好的列除外）
  function buddies(id) {
    const g = st.groups.find(x => x.ids.includes(id));
    if (g) return { ids: g.ids };
    const hand = st.round.hands[HUMAN];
    const card = hand.find(c => c.id === id);
    if (!card) return { ids: [] };
    const grouped = new Set(st.groups.flatMap(x => x.ids));
    return { ids: hand.filter(c => c.rank === card.rank && !grouped.has(c.id)).map(c => c.id) };
  }

  const setSel = (id, on) => (on ? st.sel.add(id) : st.sel.delete(id));

  function clearSel() {
    if (!st.sel.size) return;
    st.sel.clear();
    markSel();
  }

  function pickReturn(id) {
    const card = st.round.hands[HUMAN].find(c => c.id === id);
    if (!card || !Engine.canReturn(card, st.round.level)) return UI.toast('只能还 10 或以下的牌（级牌不行）');
    st.sel = new Set([id]);
    markSel();
  }

  function bindHand() {
    const hand = UI.el.hand;
    const table = UI.el.table;
    const watchTip = () => UI.toast(`您已出完，下面是${nameOf(2)}的牌，只能看`, 'info');
    table.addEventListener('pointerdown', e => {
      pointerType = e.pointerType;
      if (!e.target.closest('.tools')) toggleTools(false);
      if (!e.target.closest('#sortMenu, #btnSort')) toggleSortMenu(false);
      if (e.button === 0 && (e.target === table || e.target === hand) && !isReturn()) clearSel();
    });
    hand.addEventListener('pointerdown', e => {
      const ce = e.target.closest('.card');
      if (!ce || e.button !== 0 || !st.round) return;
      e.preventDefault();
      if (hand.classList.contains('peek')) return watchTip();
      const id = +ce.dataset.id;
      if (isReturn()) return pickReturn(id);
      const b = buddies(id);
      const now = Date.now();
      if (lastTap && lastTap.id === id && now - lastTap.t < 450) {
        const off = lastTap.all;
        b.ids.forEach(i => setSel(i, !off));
        lastTap = null;
        drag = null;
      } else {
        lastTap = { t: now, id, all: b.ids.every(i => st.sel.has(i)) };
        drag = { on: !st.sel.has(id), last: id };
        setSel(id, drag.on);
      }
      markSel();
    });
    hand.addEventListener('pointermove', e => {
      if (!drag) return;
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const ce = t && t.closest('#hand .card');
      if (!ce || +ce.dataset.id === drag.last) return;
      drag.last = +ce.dataset.id;
      lastTap = null;
      setSel(drag.last, drag.on);
      markSel();
    });
    const end = () => { drag = null; };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    table.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (pointerType !== 'mouse' || !st.round) return;
      if (hand.classList.contains('peek')) return watchTip();
      if (!st.pending) return UI.toast('还没轮到您出牌', 'info');
      onPlay();
    });
  }

  function onKey(e) {
    if (!st.round || UI.el.modal.classList.contains('show') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'enter') onPlay();
    else if (k === 'p') onPass();
    else if (k === 't' || k === 'h') onHint();
    else if (k === 's') onSort('smart');
    else if (k === 'escape' || k === 'backspace') {
      toggleSortMenu(false);
      clearSel();
    } else return;
    e.preventDefault();
  }

  /* ---------- 理牌 ---------- */

  function toggleTools(show) {
    const tools = $('btnTools').parentElement;
    const on = show === undefined ? !tools.classList.contains('open') : show;
    tools.classList.toggle('open', on);
    $('btnTools').setAttribute('aria-expanded', on);
    $('btnTools').querySelector('i').textContent = on ? '✕' : '🧰';
    $('btnTools').querySelector('span').textContent = on ? '收起' : '工具';
  }

  function toggleSortMenu(show) {
    const menu = $('sortMenu');
    const on = show === undefined ? !menu.classList.contains('show') : show;
    menu.classList.toggle('show', on);
    $('btnSort').classList.toggle('on', on);
    if (on) menu.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.sort === st.settings.sortMode));
  }

  function applySmart() {
    const r = st.round;
    const manual = st.groups.filter(g => g.manual);
    const used = new Set(manual.flatMap(g => g.ids));
    st.groups = manual.concat(Sorter.smartGroups(r.hands[HUMAN].filter(c => !used.has(c.id)), r.level));
  }

  function applySortMode(mode) {
    st.settings.sortMode = mode;
    st.groups = st.groups.filter(g => g.manual);
    if (mode === 'smart') applySmart();
  }

  function onSort(kind) {
    const r = st.round;
    if (!r) return;
    toggleSortMenu(false);
    if (kind === 'lock') {
      const cards = selectedCards();
      if (!cards.length) return UI.toast('请先点选要理成一列的牌');
      const g = Sorter.manualGroup(cards, r.level);
      if (!g) return UI.toast(`一列最多放 ${Sorter.MAX_GROUP} 张牌`);
      st.groups = st.groups.filter(x => !x.ids.some(id => st.sel.has(id))).concat(g);
      st.sel.clear();
    } else if (kind === 'reset') {
      st.groups = [];
      st.settings.sortMode = 'rank';
    } else {
      applySortMode(kind);
      if (kind === 'smart') {
        const n = st.groups.filter(g => !g.manual).length;
        UI.toast(n ? `已把 ${n} 组炸弹、顺子等单独放好` : '没有能单独理出来的炸弹或顺子', 'info');
      }
    }
    save();
    drawHand();
  }

  /* ---------- 记牌器 / 托管 / 出牌记录 ---------- */

  function setCounter(on) {
    st.settings.counter = on;
    save();
    $('btnCounter').classList.toggle('on', on);
    renderCounter();
  }

  // 记牌器：外面（另外三家手里）每种牌还剩几张
  function renderCounter() {
    const r = st.round;
    if (!r || !st.settings.counter) return UI.renderCounter(null);
    const seen = new Set(r.played.concat(r.hands[HUMAN]).map(c => c.id));
    const left = new Array(18).fill(0);
    let wild = 0;
    for (const c of FULL_DECK) {
      if (seen.has(c.id)) continue;
      if (Cards.isWild(c, r.level)) wild++;
      else left[c.rank]++;
    }
    const cells = [
      { t: '大王', n: left[Cards.BJ] },
      { t: '小王', n: left[Cards.SJ] },
      { t: '配', n: wild, cls: 'wd' },
      { t: '级', n: left[r.level], cls: 'lv' },
    ];
    for (let k = 14; k >= 2; k--) if (k !== r.level) cells.push({ t: rt(k), n: left[k] });
    UI.renderCounter(cells);
  }

  function setAuto(on) {
    st.auto = on;
    $('btnAuto').classList.toggle('on', on);
    UI.el.table.classList.toggle('auto', on);
    const p = st.pending;
    if (!p) return;
    clearTimeout(p.autoTimer);
    if (on) autoAct(p);
  }

  function autoAct(p) {
    const go = () => {
      if (st.pending !== p || !st.auto) return;
      if (paused) {
        p.autoTimer = setTimeout(go, 300);
        return;
      }
      const r = st.round;
      finishHuman(p.mode === 'return' ? AI.chooseReturn(r.hands[HUMAN], r.level) : AI.decide(p.view));
    };
    p.autoTimer = setTimeout(go, 700);
  }

  function miniCard(c) {
    const red = c.rank === Cards.BJ || c.suit === 'H' || c.suit === 'D';
    return `<i class="mini${red ? ' red' : ''}${Cards.isWild(c, st.round.level) ? ' wild' : ''}">${cardName(c)}</i>`;
  }

  function showLog() {
    const r = st.round;
    if (!r) return;
    let html = '';
    let cur = null;
    for (const e of st.log) {
      if (e.trick !== cur) {
        if (cur !== null) html += '</div>';
        cur = e.trick;
        html += `<div class="log-trick"><h4>${cur ? `第 ${cur} 轮` : '进贡 / 还贡'}</h4>`;
      }
      if (e.note) {
        html += `<p class="log-note">${UI.escapeHTML(e.note)}</p>`;
        continue;
      }
      html += `<div class="log-row"><span class="log-who ${e.p % 2 ? 'them' : 'us'}">${UI.FACES[e.p]} ${UI.escapeHTML(seatName(e.p))}</span>`;
      if (e.pass) {
        html += '<span class="log-pass">不出</span>';
      } else {
        html += Sorter.order(e.cards, e.pattern, r.level).map(miniCard).join('');
        if (e.pattern.type !== 'single' && e.pattern.type !== 'pair') {
          html += `<span class="log-type${Cards.isBomb(e.pattern) ? ' bomb' : ''}">${Cards.describe(e.pattern)}</span>`;
        }
      }
      html += '</div>';
    }
    if (cur !== null) html += '</div>';
    pauseWhile(UI.modal(`<h2>出牌记录</h2>${html || '<p class="m-sub">这一局还没有人出牌</p>'}`, [{ text: '关闭', value: true }]));
    UI.el.modalBox.scrollTop = UI.el.modalBox.scrollHeight;
  }

  /* ---------- 结算 ---------- */

  function showResult(res, before) {
    const us = res.winnerTeam === 0;
    const after = rankOf(st.stats.firsts);
    let rankUp = '';
    if (after.i > before.i) rankUp = `🎉 升级为${after.title}！`;
    else if (after.stars > before.stars) rankUp = `⭐ 获得一颗星　${after.title} ${starText(after.stars)}`;
    const team = us ? '我方' : '对方';
    const how = res.up === 3 ? '双上' : res.up === 2 ? '拿了一、三名' : '拿了一、四名';
    const rows = res.order.map((p, i) =>
      `<tr><td class="r-place">${Engine.PLACE_NAME[i]}</td><td class="${p % 2 === 0 ? 'r-us' : 'r-them'}"><img class="r-face" src="${UI.AVATARS[p]}" alt="">${UI.escapeHTML(seatName(p))}${seatName(p) === ROLE[p] ? '' : `（${ROLE[p]}）`}</td></tr>`).join('');
    let title;
    let upText;
    if (res.gameOver) {
      title = us ? '🎉 恭喜！我方打过 A' : '对方打过 A 了';
      upText = us ? '我方赢得整场比赛！' : '这场比赛对方赢了，再来一场吧！';
    } else {
      title = us ? '🎉 这一局我方赢了' : '这一局对方赢了';
      const W = res.winnerTeam;
      if (res.before[W] === 14) upText = `${team}已经打到 A：要在打本方 A 的那一局拿下头游和二游（双上），才算过 A`;
      else if (res.after[W] === 14 && res.before[W] + res.up > 14) upText = `${team}${how}，直接升到 A`;
      else upText = `${team}${how}，升 ${res.up} 级`;
    }
    UI.speak(res.gameOver ? (us ? '恭喜，我方获胜' : '对方获胜') : (us ? '我方赢了' : '对方赢了'));
    if (after.i > before.i) UI.speak(`恭喜升级为${after.title}`);
    const levels = `我方打 ${rt(res.after[0])}　对方打 ${rt(res.after[1])}`;
    const next = res.gameOver ? '' : `<p class="m-sub">下一局打 ${rt(res.after[res.winnerTeam])}</p>`;
    return UI.modal(
      `<div class="result-stamp"><b>老姚<br>掼蛋</b><small>姚苏洋 研发</small></div>
       <h2>${title}</h2><table class="result-table">${rows}</table>
       <div class="result-up ${us ? 'win' : 'lose'}">${upText}</div>${rankUp ? `<div class="result-rank">${rankUp}</div>` : ''}
       <div class="result-levels">${levels}</div>${next}`,
      [{ text: res.gameOver ? '再来一场' : '下一局', value: 'next' }, { text: '回到大厅', value: 'lobby', cls: 'gray' }]);
  }

  /* ---------- 规则 / 设置 / 关于 ---------- */

  const SIGN = '<div class="m-sign"><span class="seal">姚苏<br>洋印</span>老姚掼蛋 · 姚苏洋 为老爸研发</div>';

  function showAbout() {
    UI.modal(`<h2>关于老姚掼蛋</h2><div class="about">
      <div class="about-title">老姚掼蛋</div>
      <p>这是<b>姚苏洋</b>专门为老爸<b>老姚</b>研发的单机掼蛋。<br>不用联网、不用注册，三位电脑高手随时陪您打牌。</p>
      <p class="about-wish">祝老爸天天开心，把把双上！</p>
      <div class="m-sign"><span class="seal">姚苏<br>洋印</span>儿子 苏洋 · 2026 年</div>
    </div>`, [{ text: '知道了', value: true }]);
  }

  function showRules() {
    pauseWhile(UI.modal(`<h2>掼蛋规则（经典玩法）</h2><div class="rules">
      <h3>一、基本玩法</h3>
      <p>4 人两两一队，<b>坐在您对面的是队友</b>。两副牌共 108 张，每人 27 张。先出完牌的是"头游"。</p>
      <h3>二、级牌和万能牌</h3>
      <p>本局打几，几就是<b>级牌</b>：比 A 大，只比大小王小。<b>红桃级牌是万能牌</b>（逢人配），可以当成除大小王以外的任何牌。</p>
      <h3>三、可以出的牌型</h3>
      <ul>
        <li>单张、对子、三张</li>
        <li>三带二：三张一样的带一对，如 77788</li>
        <li>顺子：正好 5 张连着的牌，如 34567</li>
        <li>三连对：3 个连着的对子，如 334455</li>
        <li>钢板（也叫飞机）：2 个连着的三张，如 333444</li>
        <li>炸弹：4 张或更多一样的牌；5 张同花色的顺子（同花顺）也是炸弹</li>
        <li>天王炸：4 张大小王，最大</li>
      </ul>
      <h3>四、比大小</h3>
      <p>大王 &gt; 小王 &gt; 级牌 &gt; A &gt; K &gt; … &gt; 2。跟牌要出<b>同样牌型、同样张数、更大</b>的牌；炸弹能管所有不是炸弹的牌。炸弹之间张数多的大，同花顺比 5 张炸弹大、比 6 张炸弹小。</p>
      <h3>五、接风</h3>
      <p>有人出完最后一手牌，其他人都不要时，由<b>他的队友</b>接着出牌。</p>
      <h3>六、进贡和还贡</h3>
      <p>从第二局起，上局末游把手里最大的一张牌（红桃级牌除外）进贡给头游；如果一队包揽最后两名，两人都要进贡。收到进贡的人还一张 10 或以下的牌。要进贡的一方如果有两个大王，可以<b>抗贡</b>。</p>
      <h3>七、升级和获胜</h3>
      <p>头游那队升级：队友二游（双上）升 3 级，三游升 2 级，末游升 1 级。从 2 打起，<b>先打过 A 的一队获胜</b>（打本方 A 的那局要拿下头游和二游，也就是双上）。</p>
      <h3>八、战绩和称号</h3>
      <p>每打完一副牌算一局，我方有人拿到头游就<b>赢一局</b>；从 2 打过 A 才算<b>赢一整场</b>。称号按赢的局数升级：新手 → 能手 → 高手 → 大师 → 宗师，每个称号<b>集满 3 颗星后再赢</b>就升级，越往上每颗星要赢的局越多。</p>
      <h3>操作小提示</h3>
      <ul>
        <li>点一下牌就选中（变蓝），再点「出牌」；按住在牌上划过，可以一次选好几张</li>
        <li>在一张牌上<b>快速点两下</b>，同样点数的牌全部选中；再快速点两下全部放下</li>
        <li>点桌面空白的地方，放下所有选中的牌</li>
        <li>用电脑玩：<b>鼠标右键 = 出牌</b>；回车出牌、P 不出、T 提示、S 智能理牌、Esc 放下选中的牌</li>
        <li>不知道怎么出就点<b>「提示」</b>，多点几次可以换别的出法</li>
        <li><b>理牌</b>：智能理牌把炸弹、同花顺、顺子等单独放一列；也可以按点数、花色、张数排，或把选中的牌理成一列</li>
        <li><b>记牌器</b>：显示另外三家手里每种牌还剩几张，出完的会变灰</li>
        <li><b>托管</b>：电脑替您出牌，随时可以取消；<b>记录</b>：查看这一局每一轮谁出了什么</li>
        <li>打出炸弹、天王炸、同花顺、钢板、三连对、顺子时有专属特效和音效；不想看特效，可以在「设置」里关掉<b>「牌型特效」</b></li>
        <li>您先出完以后，下方会亮出<b>对家的牌</b>，可以看队友怎么打</li>
      </ul>
    </div>`, [{ text: '知道了', value: true }]));
  }

  async function showSettings() {
    const s = st.settings;
    const seg = (key, opts) => `<div class="seg" data-key="${key}">${opts.map(([v, t]) =>
      `<button data-v="${v}" class="${String(s[key]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const done = pauseWhile(UI.modal(`<h2>设置</h2>
      <div class="set-row"><span>我的名字</span><input class="name-input" id="setName" maxlength="6" value="${UI.escapeHTML(s.name)}"></div>
      <div class="set-row"><span>电脑出牌速度</span>${seg('speed', [['slow', '慢'], ['normal', '中'], ['fast', '快']])}</div>
      <div class="set-row"><span>语音和音效</span>${seg('voice', [[true, '开'], [false, '关']])}</div>
      <div class="set-row"><span>背景音乐</span>${seg('music', [[true, '开'], [false, '关']])}</div>
      <div class="set-row"><span>牌型特效</span>${seg('fx', [[true, '开'], [false, '关']])}</div>
      <div class="set-row"><span>理牌方式</span>${seg('sortMode', [['smart', '智能'], ['rank', '点数'], ['suit', '花色'], ['count', '张数']])}</div>
      <div class="set-row"><span>记牌器</span>${seg('counter', [[true, '开'], [false, '关']])}</div>${SIGN}`,
    [{ text: '保存', value: true }]));
    const box = UI.el.modalBox;
    box.querySelectorAll('.seg[data-key] button').forEach(b => {
      b.onclick = () => b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    });
    await done;
    const on = key => box.querySelector(`.seg[data-key="${key}"] button.on`).dataset.v;
    const mode = on('sortMode');
    const modeChanged = mode !== s.sortMode;
    Object.assign(st.settings, {
      name: $('setName').value.trim() || '我',
      speed: on('speed'),
      voice: on('voice') === 'true',
      music: on('music') === 'true',
      fx: on('fx') === 'true',
    });
    UI.setVoice(st.settings.voice);
    UI.setMusic(st.settings.music);
    UI.setFx(st.settings.fx);
    if (st.round && modeChanged) applySortMode(mode);
    else st.settings.sortMode = mode;
    setCounter(on('counter') === 'true');
    renderLobby();
    if (st.round) {
      const n = UI.el.seats[0].querySelector('.seat-name');
      if (n) n.innerHTML = `${UI.escapeHTML(st.settings.name)}<em>我</em>`;
      drawHand();
    }
  }

  function init() {
    UI.init();
    load();
    UI.setVoice(st.settings.voice);
    UI.setMusic(st.settings.music);
    UI.setFx(st.settings.fx);
    $('btnCounter').classList.toggle('on', st.settings.counter);
    bind();
    renderLobby();
    UI.show('lobby');
  }

  init();
  return { state: st };
})();
