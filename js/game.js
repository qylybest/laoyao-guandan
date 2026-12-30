'use strict';
/* 对局引擎（纯逻辑，无界面）：发牌、进贡还贡、出牌轮转、接风、升级 */
const Engine = (() => {
  const C = typeof Cards !== 'undefined' ? Cards : require('./cards.js');
  const A = typeof AI !== 'undefined' ? AI : require('./ai.js');

  // 座位：0 自己(下) 1 下家(右) 2 对家(上) 3 上家(左)，出牌顺序 0→1→2→3
  const teamOf = p => p % 2;
  const partnerOf = p => (p + 2) % 4;
  const PLACE_NAME = ['头游', '二游', '三游', '末游'];

  function newMatch() {
    return { levels: [2, 2], levelTeam: null, lastOrder: null, roundNo: 0 };
  }

  const roundLevel = m => (m.levelTeam === null ? m.levels[0] : m.levels[m.levelTeam]);

  function createRound(match) {
    const level = roundLevel(match);
    const deck = C.shuffle(C.createDeck());
    const hands = [0, 1, 2, 3].map(p => C.sortCards(deck.slice(p * 27, p * 27 + 27), level));
    return {
      level,
      levelTeam: match.levelTeam,
      hands,
      played: [],
      out: [false, false, false, false],
      order: [],
      current: 0,
      lastPlay: null,
      trick: [null, null, null, null],
    };
  }

  function sortHand(round, p) {
    round.hands[p] = C.sortCards(round.hands[p], round.level);
  }

  function moveCard(round, from, to, card) {
    round.hands[from] = round.hands[from].filter(c => c.id !== card.id);
    round.hands[to].push(card);
    sortHand(round, to);
  }

  // 根据上一局名次决定进贡方案
  function planTribute(match, round) {
    const prev = match.lastOrder;
    if (!prev) return null;
    const [p1, p2, p3, p4] = prev;
    const dbl = teamOf(p3) === teamOf(p4);
    const givers = dbl ? [p3, p4] : [p4];
    const bigJokers = givers.reduce((s, g) => s + round.hands[g].filter(c => c.rank === C.BJ).length, 0);
    if (bigJokers >= 2) return { resist: true, givers, leader: p1 };
    return { resist: false, dbl, givers, p1, p2 };
  }

  // 执行进贡：返回 [{ from, to, card }]，并给出先出牌的人
  function doTribute(round, plan, pick = A.chooseTribute) {
    const level = round.level;
    const cardOf = g => pick(round.hands[g], level);
    let moves;
    let leader;
    if (!plan.dbl) {
      const g = plan.givers[0];
      moves = [{ from: g, to: plan.p1, card: cardOf(g) }];
      leader = g;
    } else {
      const [a, b] = plan.givers;
      const ca = cardOf(a);
      const cb = cardOf(b);
      const pa = C.power(ca.rank, level);
      const pb = C.power(cb.rank, level);
      let first = pa > pb ? a : b;
      if (pa === pb) first = (plan.p1 + 1) % 4;
      const second = first === a ? b : a;
      moves = [
        { from: first, to: plan.p1, card: first === a ? ca : cb },
        { from: second, to: plan.p2, card: first === a ? cb : ca },
      ];
      leader = first;
    }
    for (const m of moves) moveCard(round, m.from, m.to, m.card);
    return { moves, leader };
  }

  function canReturn(card, level) {
    return card.rank <= 10 && card.rank !== level;
  }

  function doReturn(round, from, to, card) {
    moveCard(round, from, to, card);
  }

  function viewFor(round, p) {
    return {
      me: p,
      level: round.level,
      hand: round.hands[p],
      counts: round.hands.map(h => h.length),
      out: round.out.slice(),
      order: round.order.slice(),
      lastPlay: round.lastPlay,
      played: round.played,
    };
  }

  // 同花顺本身就是顺子。若按顺子记下，更大的杂色顺子也能管上，这一手就打错了。
  function flushPattern(cards, level, pattern) {
    if (!pattern || pattern.type !== 'straight' || !cards) return pattern;
    return C.analyze(cards, level).find(p => p.type === 'sflush' && p.key === pattern.key && p.len === pattern.len) || pattern;
  }

  function restoreFlush(round, log) {
    if (!round) return;
    if (round.lastPlay) round.lastPlay.pattern = flushPattern(round.lastPlay.cards, round.level, round.lastPlay.pattern);
    if (round.trick) {
      for (let p = 0; p < 4; p++) {
        const t = round.trick[p];
        if (t && t.cards) t.pattern = flushPattern(t.cards, round.level, t.pattern);
      }
    }
    if (!log) return;
    for (const e of log) if (e && e.cards) e.pattern = flushPattern(e.cards, round.level, e.pattern);
  }

  // 校验并规范化一手牌：返回 pattern 或 null
  function validate(round, p, cards, pattern) {
    if (!cards || !cards.length) return null;
    const ids = new Set(round.hands[p].map(c => c.id));
    if (cards.some(c => !ids.has(c.id)) || new Set(cards.map(c => c.id)).size !== cards.length) return null;
    const target = round.lastPlay && round.lastPlay.pattern;
    const all = C.analyze(cards, round.level).filter(x => C.beats(x, target));
    if (!all.length) return null;
    if (pattern) {
      const same = all.find(x => x.type === pattern.type && x.key === pattern.key && x.len === pattern.len);
      if (same) return flushPattern(cards, round.level, same);
    }
    return flushPattern(cards, round.level, C.choosePatterns(cards, round.level, target)[0]);
  }

  function play(round, p, cards, pattern) {
    const ids = new Set(cards.map(c => c.id));
    round.hands[p] = round.hands[p].filter(c => !ids.has(c.id));
    round.played.push(...cards);
    if (!round.lastPlay) round.trick = [null, null, null, null];
    pattern = flushPattern(cards, round.level, pattern);
    round.lastPlay = { player: p, cards, pattern };
    round.trick[p] = { cards, pattern };
    let finished = false;
    if (!round.hands[p].length) {
      round.out[p] = true;
      round.order.push(p);
      finished = true;
    }
    return { finished, place: finished ? round.order.length : 0 };
  }

  function pass(round, p) {
    round.trick[p] = { pass: true };
  }

  const isRoundOver = r => (r.out[0] && r.out[2]) || (r.out[1] && r.out[3]);

  // 轮到下一位；一轮结束时返回 { trickOver, leader, jiefeng }
  function advance(round) {
    let p = round.current;
    for (let i = 0; i < 4; i++) {
      p = (p + 1) % 4;
      if (round.lastPlay && p === round.lastPlay.player) {
        let leader = p;
        let jiefeng = false;
        if (round.out[p]) {
          leader = partnerOf(p);
          jiefeng = true;
        }
        round.lastPlay = null;
        round.current = leader;
        return { trickOver: true, leader, jiefeng };
      }
      if (!round.out[p]) {
        round.current = p;
        return { trickOver: false };
      }
    }
    return { trickOver: false };
  }

  // 结算：返回名次、升级数、是否打过 A
  // 这一局的名次和升级，不改动 match：结算之前就要知道这一局是不是打过 A 了
  function outcome(match, round) {
    const order = round.order.slice();
    // 双上时这一局提前结束，剩下两家都还没出完。剩牌少的更接近出完，排在前面。
    const rest = [];
    for (let p = 0; p < 4; p++) if (!order.includes(p)) rest.push(p);
    rest.sort((a, b) => round.hands[a].length - round.hands[b].length || a - b);
    order.push(...rest);
    const first = order[0];
    const W = teamOf(first);
    const matePos = order.indexOf(partnerOf(first));
    const up = matePos === 1 ? 3 : matePos === 2 ? 2 : 1;
    const gameOver = match.levels[W] === 14 && match.levelTeam === W && up === 3;
    return { order, winnerTeam: W, up, gameOver };
  }

  function settle(match, round) {
    const res = outcome(match, round);
    const W = res.winnerTeam;
    const before = match.levels.slice();
    if (!res.gameOver) match.levels[W] = Math.min(14, match.levels[W] + res.up);
    match.levelTeam = W;
    match.lastOrder = res.order;
    match.roundNo++;
    return { ...res, before, after: match.levels.slice() };
  }

  return {
    teamOf, partnerOf, PLACE_NAME,
    newMatch, roundLevel, createRound, sortHand,
    planTribute, doTribute, canReturn, doReturn,
    viewFor, validate, play, pass, isRoundOver, advance, outcome, settle, restoreFlush,
  };
})();

if (typeof module !== 'undefined') module.exports = Engine;
