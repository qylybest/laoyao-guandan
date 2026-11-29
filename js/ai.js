'use strict';
/* 掼蛋 AI：最优拆牌估值 + 记牌 + 队友配合 + 炸弹时机 */
const AI = (() => {
  const C = typeof Cards !== 'undefined' ? Cards : require('./cards.js');
  const { SJ, BJ, power, seqRank } = C;

  const T = 7;      // 每多一手牌的代价
  const BOSS = 8;   // 记牌后确认无人能管（不计炸弹）的牌组价值
  const BOMB_BASE = [0, 0, 0, 0, 9, 11, 15, 18, 21, 24, 27];
  const BOMBISH = { bomb: true, sflush: true, jokerbomb: true };
  const LOW_KEY = { single: 2, pair: 2, triple: 2, fullhouse: 2, straight: 5, tube: 3, plate: 2 };
  const POW9 = Array.from({ length: 14 }, (_, i) => 9 ** i);
  const FULL_DECK = C.createDeck();

  /* ---------- 牌组估值 ---------- */

  function baseValue(type, key, len) {
    switch (type) {
      case 'single': return key - 10;
      case 'pair': return key - 9;
      case 'triple': return key - 8.5;
      case 'fullhouse': return key - 8;
      case 'straight': return (key - 10) * 0.8 + 2;
      case 'tube': return (key - 10) * 0.8 + 2.5;
      case 'plate': return (key - 10) * 0.8 + 3;
      case 'bomb': return BOMB_BASE[len] + (key - 2) * 0.1;
      case 'sflush': return 13 + (key - 5) * 0.1;
      case 'jokerbomb': return 30;
      default: return 0;
    }
  }

  function isBossKey(type, key, len, ctx) {
    if (!ctx || BOMBISH[type]) return false;
    if (len > ctx.maxOppCards) return true;
    return key >= ctx.max[type];
  }

  function groupValue(type, key, len, ctx) {
    const v = baseValue(type, key, len);
    return isBossKey(type, key, len, ctx) ? Math.max(v, BOSS) : v;
  }

  /* ---------- 最优拆牌（记忆化搜索） ---------- */

  function code(cnt) {
    let c = 0;
    for (let r = 2; r <= 14; r++) c += cnt[r] * POW9[r - 2];
    return c;
  }

  // 剩余的同点数牌：单/对/三/炸，逢人配分配到 a1/a2 点数，三张自动带最小的对子
  function sameRankScore(S, cnt, a1, a2, out) {
    const { level, ctx, sj, bj } = S;
    let score = 0;
    const trips = [];
    const pairs = [];
    for (let r = 2; r <= 14; r++) {
      const extra = (a1 === r) + (a2 === r);
      const n = cnt[r] + extra;
      if (!n) continue;
      const p = power(r, level);
      const type = n === 1 ? 'single' : n === 2 ? 'pair' : n === 3 ? 'triple' : 'bomb';
      const v = groupValue(type, p, n, ctx);
      score += v - T;
      if (type === 'triple') trips.push([groupValue('fullhouse', p, 5, ctx) - v, r]);
      else if (type === 'pair') pairs.push([v, r]);
      if (out) out.push({ type, key: p, parts: [[r, cnt[r]]], wild: extra });
    }
    if (sj === 2 && bj === 2) {
      score += groupValue('jokerbomb', BJ, 4, ctx) - T;
      if (out) out.push({ type: 'jokerbomb', key: BJ, parts: [[SJ, 2], [BJ, 2]], wild: 0 });
    } else {
      for (const [r, n] of [[SJ, sj], [BJ, bj]]) {
        if (!n) continue;
        const type = n === 1 ? 'single' : 'pair';
        score += groupValue(type, r, n, ctx) - T;
        if (out) out.push({ type, key: r, parts: [[r, n]], wild: 0 });
      }
    }
    if (trips.length && pairs.length) {
      trips.sort((a, b) => b[0] - a[0]);
      pairs.sort((a, b) => a[0] - b[0]);
      const k = Math.min(trips.length, pairs.length);
      for (let i = 0; i < k; i++) {
        const gain = trips[i][0] + T - pairs[i][0];
        if (gain <= 0) break;
        score += gain;
        if (out) {
          const ti = out.findIndex(g => g.type === 'triple' && g.parts[0][0] === trips[i][1]);
          const pi = out.findIndex(g => g.type === 'pair' && g.parts[0][0] === pairs[i][1]);
          const t = out[ti];
          const pr = out[pi];
          out[ti] = { type: 'fullhouse', key: t.key, parts: t.parts.concat(pr.parts), wild: t.wild + pr.wild };
          out.splice(pi, 1);
        }
      }
    }
    return score;
  }

  function leafEval(S, cnt, cc, w) {
    const key = cc * 3 + w;
    const hit = S.leafMemo.get(key);
    if (hit) return hit;
    let best = null;
    const tryAlloc = (a1, a2) => {
      const s = sameRankScore(S, cnt, a1, a2, null);
      if (!best || s > best.score) best = { score: s, a1, a2 };
    };
    if (w === 0) tryAlloc(0, 0);
    else {
      const cand = [];
      for (let r = 2; r <= 14; r++) if (cnt[r] > 0 || r === S.level) cand.push(r);
      for (let i = 0; i < cand.length; i++) {
        if (w === 1) tryAlloc(cand[i], 0);
        else for (let j = i; j < cand.length; j++) tryAlloc(cand[i], cand[j]);
      }
    }
    const res = { score: best.score, seq: null, leaf: { cnt: cnt.slice(), a1: best.a1, a2: best.a2 } };
    S.leafMemo.set(key, res);
    return res;
  }

  function tryShape(S, r, cnt, cc, w, width, per, type, best) {
    const use = [];
    let need = 0;
    for (let i = 0; i < width; i++) {
      const u = Math.min(per, cnt[seqRank(r + i)]);
      use.push(u);
      need += per - u;
    }
    if (need > w) return best;
    let cc2 = cc;
    for (let i = 0; i < width; i++) {
      const rk = seqRank(r + i);
      cnt[rk] -= use[i];
      cc2 -= use[i] * POW9[rk - 2];
    }
    const sub = solveSeq(S, r, cnt, cc2, w - need);
    for (let i = 0; i < width; i++) cnt[seqRank(r + i)] += use[i];
    const score = sub.score + groupValue(type, r + width - 1, width * per, S.ctx) - T;
    if (score > best.score) best = { score, seq: { type, r, width, use, wild: need, next: sub.seq }, leaf: sub.leaf };
    return best;
  }

  // 从点数 r 起决定以 r 开头的顺子/三连对/钢板，之后剩下的交给 leafEval
  function solveSeq(S, r, cnt, cc, w) {
    if (r > 13) return leafEval(S, cnt, cc, w);
    const key = (cc * 3 + w) * 16 + r;
    let best = S.memo.get(key);
    if (best) return best;
    best = solveSeq(S, r + 1, cnt, cc, w);
    if (r <= 10) best = tryShape(S, r, cnt, cc, w, 5, 1, 'straight', best);
    if (r <= 12) best = tryShape(S, r, cnt, cc, w, 3, 2, 'tube', best);
    best = tryShape(S, r, cnt, cc, w, 2, 3, 'plate', best);
    S.memo.set(key, best);
    return best;
  }

  function makeGroup(cards, type, key, ctx) {
    const len = cards.length;
    return {
      cards,
      pattern: { type, key, len },
      v: groupValue(type, key, len, ctx),
      boss: isBossKey(type, key, len, ctx),
      bomb: !!BOMBISH[type],
    };
  }

  // 返回 { score, groups, weak }：最优拆法、总估值、非大牌非炸弹的手数
  function decompose(cards, level, ctx) {
    const info = C.handInfo(cards, level);
    const cnt = new Array(15).fill(0);
    for (let r = 2; r <= 14; r++) cnt[r] = info.byRank[r].length;
    const w = info.wilds.length;
    const S = { level, ctx, sj: info.byRank[SJ].length, bj: info.byRank[BJ].length, memo: new Map(), leafMemo: new Map() };
    const solve = (c, ww) => solveSeq(S, 1, c, code(c), ww);

    let best = { ...solve(cnt, w), sfs: [] };
    const sfs = [];
    C.sflushPlays(info, sfs);
    if (sfs.length) {
      const bySuitRank = new Map();
      for (const c of cards) {
        if (C.isWild(c, level)) continue;
        const k = c.suit + c.rank;
        bySuitRank.set(k, (bySuitRank.get(k) || 0) + 1);
      }
      const tryCombo = combo => {
        const c2 = cnt.slice();
        const left = new Map(bySuitRank);
        let ww = w;
        for (const sf of combo) {
          for (const card of sf.cards) {
            if (C.isWild(card, level)) { ww--; continue; }
            const k = card.suit + card.rank;
            const n = left.get(k) || 0;
            if (!n) return;
            left.set(k, n - 1);
            c2[card.rank]--;
          }
        }
        if (ww < 0) return;
        const res = solve(c2, ww);
        let score = res.score;
        for (const sf of combo) score += groupValue('sflush', sf.pattern.key, 5, ctx) - T;
        if (score > best.score) best = { ...res, score, sfs: combo };
      };
      for (let i = 0; i < sfs.length; i++) {
        tryCombo([sfs[i]]);
        for (let j = i + 1; j < sfs.length; j++) tryCombo([sfs[i], sfs[j]]);
      }
    }

    // 还原成具体的牌
    const pools = info.byRank.map(a => a.slice());
    const wilds = info.wilds.slice();
    const groups = [];
    for (const sf of best.sfs) {
      const cs = sf.cards.map(c => {
        if (C.isWild(c, level)) return wilds.shift();
        const a = pools[c.rank];
        return a.splice(a.findIndex(x => x.suit === c.suit), 1)[0];
      });
      groups.push(makeGroup(cs, 'sflush', sf.pattern.key, ctx));
    }
    for (let s = best.seq; s; s = s.next) {
      const cs = [];
      for (let i = 0; i < s.width; i++) cs.push(...pools[seqRank(s.r + i)].splice(0, s.use[i]));
      for (let i = 0; i < s.wild; i++) cs.push(wilds.shift());
      groups.push(makeGroup(cs, s.type, s.r + s.width - 1, ctx));
    }
    const leafGroups = [];
    sameRankScore(S, best.leaf.cnt, best.leaf.a1, best.leaf.a2, leafGroups);
    for (const g of leafGroups) {
      const cs = [];
      for (const [r, n] of g.parts) cs.push(...pools[r].splice(0, n));
      for (let i = 0; i < g.wild; i++) cs.push(wilds.shift());
      groups.push(makeGroup(cs, g.type, g.key, ctx));
    }
    const weak = groups.filter(g => !g.boss && !g.bomb).length;
    return { score: best.score, groups, weak };
  }

  /* ---------- 局面信息（只用公开信息 + 自己的手牌，不偷看） ---------- */

  // 同花色同点数的两张牌可以互换：每种牌一个随机数，求和当作手牌的键，不用排序
  const SUIT_IX = { S: 0, H: 1, C: 2, D: 3, J: 4 };
  const ZOBRIST = (() => {
    const rnd = mulberry(20261129);
    return Array.from({ length: 90 }, () => [(rnd() * 4294967296) | 0, (rnd() * 2097152) | 0]);
  })();

  function handKey(cards) {
    let a = 0;
    let b = 0;
    for (const c of cards) {
      const z = ZOBRIST[SUIT_IX[c.suit] * 18 + c.rank];
      a = (a + z[0]) | 0;
      b = (b + z[1]) & 0x1FFFFF;
    }
    return (a >>> 0) * 2097152 + b;
  }

  function buildCtx(view) {
    const { me, level, counts, out } = view;
    const known = new Set();
    for (const c of view.hand) known.add(c.id);
    for (const c of view.played) known.add(c.id);
    const pool = FULL_DECK.filter(c => !known.has(c.id));
    const partner = (me + 2) % 4;
    const opps = [(me + 1) % 4, (me + 3) % 4].filter(p => !out[p]);
    const oppCounts = opps.map(p => counts[p]);
    const maxOppCards = oppCounts.length ? Math.max(...oppCounts) : 0;
    const max = cached(MAX_CACHE, level + '|' + handKey(pool), () => C.maxKeys(pool, level));
    return {
      me, level, partner, opps, pool, max,
      // 拆牌估值只取决于手牌和这几项，推演时不同局面可以共用
      sig: `${level}|${maxOppCards}|${Object.values(max).join(',')}|`,
      maxOppCards,
      minOppCards: oppCounts.length ? Math.min(...oppCounts) : 99,
      oppCanBomb: maxOppCards >= 4 && C.canBomb(pool, level),
      partnerActive: !out[partner],
      partnerCount: out[partner] ? 0 : counts[partner],
      cache: new Map(),
    };
  }

  function evalHand(cards, ctx) {
    const k = handKey(cards);
    let r = ctx.cache.get(k);
    if (!r) {
      r = decompose(cards, ctx.level, ctx);
      ctx.cache.set(k, r);
    }
    return r;
  }

  const MAX_CACHE = new Map();
  const SCORE_CACHE = new Map();

  function cached(map, key, make) {
    let r = map.get(key);
    if (r === undefined) {
      if (map.size > 50000) map.clear();
      r = make();
      map.set(key, r);
    }
    return r;
  }

  // 只要估值和弱牌手数时用这个：结果里没有具体的牌，可以跨局面共用
  function evalScore(cards, ctx) {
    return cached(SCORE_CACHE, ctx.sig + handKey(cards), () => {
      const r = evalHand(cards, ctx);
      return { score: r.score, weak: r.weak, bombs: r.groups.filter(g => g.bomb).length };
    });
  }

  function without(hand, cards) {
    const ids = new Set(cards.map(c => c.id));
    return hand.filter(c => !ids.has(c.id));
  }

  // 估计这手牌能"守住"一轮的把握：0~1
  function strength(p, ctx) {
    if (C.isBomb(p)) return ctx.oppCanBomb ? 0.9 : 1;
    if (isBossKey(p.type, p.key, p.len, ctx)) return 1;
    const lo = LOW_KEY[p.type];
    const hi = Math.max(ctx.max[p.type], lo + 1);
    return Math.max(0, Math.min(1, (p.key - lo) / (hi - lo)));
  }

  function nextActive(view, p) {
    for (let i = 1; i <= 4; i++) {
      const q = (p + i) % 4;
      if (!view.out[q]) return q;
    }
    return p;
  }

  // 对手即将出完时的紧迫度
  function threat(n) {
    if (n <= 0) return 0;
    return [0, 20, 16, 12, 10, 8, 6, 4, 3, 2, 1.5][n] || 0;
  }

  function urgency(view, ctx, winner) {
    let u = threat(view.counts[winner]);
    const mate = (winner + 2) % 4;
    if (!view.out[mate]) u = Math.max(u, 0.6 * threat(view.counts[mate]));
    // 对家在这一轮里还能出手时，紧迫度降低
    for (let q = nextActive(view, view.me); q !== winner && q !== view.me; q = nextActive(view, q)) {
      if (q === ctx.partner) { u *= 0.6; break; }
    }
    return u;
  }

  const maxBy = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) ? b : a));

  /* ---------- 主动出牌 ---------- */

  function chooseLead(view, ctx) {
    const gs = evalHand(view.hand, ctx).groups;
    if (gs.length === 1) return gs[0];
    const weak = gs.filter(g => !g.boss && !g.bomb);
    const bosses = gs.filter(g => g.boss && !g.bomb);
    const bombs = gs.filter(g => g.bomb).sort((a, b) => a.v - b.v);

    if (weak.length === 0) return bosses.length ? maxBy(bosses, g => g.pattern.len) : bombs[0];
    if (weak.length === 1) {
      const last = weak[0];
      const risky = ctx.opps.some(o => view.counts[o] === last.pattern.len) && strength(last.pattern, ctx) < 0.8;
      // 有炸弹时先出弱牌、留炸弹收尾，出完后对家更容易接风
      if (bombs.length && !risky) return last;
      if (bosses.length) return maxBy(bosses, g => g.pattern.len);
      return bombs.length ? bombs[0] : last;
    }
    const feed = feedPartner(view, ctx, gs);
    if (feed) return feed;
    return pickLead(view, ctx, weak, bosses);
  }

  // 对家只剩一两张、下家对手不危险时：送最小的单张/对子让对家走
  function feedPartner(view, ctx, gs) {
    const n = ctx.partnerCount;
    if (!ctx.partnerActive || n > 2) return null;
    const next = nextActive(view, view.me);
    if (next !== ctx.partner && view.counts[next] <= n) return null;
    const level = view.level;
    const inBomb = new Set();
    for (const g of gs) if (g.bomb) for (const c of g.cards) inBomb.add(c.id);
    const free = view.hand.filter(c => !inBomb.has(c.id) && !C.isWild(c, level));
    if (n === 2) {
      const pairs = gs.filter(g => g.pattern.type === 'pair' && !g.boss).sort((a, b) => a.pattern.key - b.pattern.key);
      if (pairs.length) return pairs[0];
    }
    if (!free.length) return null;
    const low = free.reduce((a, b) => (power(b.rank, level) < power(a.rank, level) ? b : a));
    return { cards: [low], pattern: { type: 'single', key: power(low.rank, level), len: 1 } };
  }

  function leadScore(view, ctx, g) {
    const p = g.pattern;
    const st = strength(p, ctx);
    let s = -baseValue(p.type, p.key, p.len) + 0.5 * (p.len - 1);
    if (g.boss) s -= 6;
    for (const o of ctx.opps) {
      const n = view.counts[o];
      if (n === p.len) s -= 18 * (1 - st);
      else if (p.type === 'single' && n <= 3) s -= 5 * (1 - st);
      else if (p.type === 'pair' && n <= 4) s -= 3 * (1 - st);
    }
    // 对家快走完了：送他能接的小牌
    if (ctx.partnerActive && ctx.partnerCount <= 4 && ctx.minOppCards > 2 && p.len <= ctx.partnerCount) {
      s += (p.len === ctx.partnerCount ? 8 : 4) * (1 - st);
    }
    return s;
  }

  function pickLead(view, ctx, weak, bosses) {
    return maxBy(weak.concat(bosses), g => leadScore(view, ctx, g));
  }

  /* ---------- 跟牌 ---------- */

  function scoreFollows(view, ctx) {
    const cands = C.findBeats(view.hand, view.level, view.lastPlay.pattern);
    const base = evalScore(view.hand, ctx);
    return cands.map(play => {
      const rest = without(view.hand, play.cards);
      const r = rest.length ? evalScore(rest, ctx) : { score: 100, weak: 0 };
      return {
        play,
        gain: r.score - base.score,
        restWeak: r.weak,
        bomb: C.isBomb(play.pattern),
        st: strength(play.pattern, ctx),
        finish: rest.length === 0,
      };
    });
  }

  function followOpponent(view, ctx, opts) {
    let winner = view.lastPlay.player;
    let urg = 0;
    if (view.out[winner]) {
      // 对手刚出完：不压的话由他的对家接风，等于白送牌权
      winner = (winner + 2) % 4;
      if (!view.out[winner]) urg = urgency(view, ctx, winner) + 3;
    } else {
      urg = urgency(view, ctx, winner);
    }
    if (view.out.filter(x => !x).length === 2) urg += 4;   // 一对一残局，牌权至关重要
    const partnerLow = ctx.partnerActive && ctx.partnerCount <= 3;
    const bombsHeld = evalScore(view.hand, ctx).bombs;
    const bombCost = Math.max(0, (view.hand.length > 15 ? 4 : 2) - 1.5 * (bombsHeld - 1));
    let best = null;
    let bestS = -0.5;
    for (const o of opts) {
      let s = o.gain + urg * o.st;
      if (o.bomb) s -= bombCost;
      if (partnerLow) s += 3 * o.st;
      s += o.st * Math.max(0, 10 - 2 * o.restWeak);   // 拿到牌权后能顺利推进
      o.score = s;
      if (s > bestS) { bestS = s; best = o; }
    }
    return best;
  }

  function followPartner(view, ctx, opts) {
    const lp = view.lastPlay;
    const lpSt = strength(lp.pattern, ctx);
    for (const o of opts) o.score = o.gain - 10;
    // 接过来就能一路走完
    if (ctx.partnerCount > 2) {
      const fin = opts.filter(o => !o.bomb && o.restWeak === 0 && o.st >= 1);
      if (fin.length) return fin[0];
    }
    // 顶牌：下家对手快走完，对家的牌不够大
    const next = nextActive(view, view.me);
    if (ctx.opps.includes(next) && lpSt < 1) {
      const n = view.counts[next];
      if (n <= 2 || n === lp.pattern.len) {
        const tops = opts.filter(o => !o.bomb).sort((a, b) => b.st - a.st || b.gain - a.gain);
        if (tops.length && tops[0].st > lpSt) return tops[0];
      }
    }
    // 顺手跟掉小牌（对家牌多、局面安全时）
    if (ctx.partnerCount >= 8 && ctx.minOppCards >= 8 && lpSt < 0.5) {
      const cheap = opts.filter(o => !o.bomb && o.gain >= 9 && o.st < 0.6).sort((a, b) => b.gain - a.gain);
      if (cheap.length) return cheap[0];
    }
    return null;
  }

  function chooseFollow(view, ctx) {
    const opts = scoreFollows(view, ctx);
    if (!opts.length) return { choice: null, opts };
    const fin = opts.find(o => o.finish);
    if (fin) return { choice: fin, opts };
    const fromPartner = view.lastPlay.player === ctx.partner;
    const choice = fromPartner ? followPartner(view, ctx, opts) : followOpponent(view, ctx, opts);
    return { choice, opts };
  }

  /* ---------- 一对一残局：未知牌恰好就是对手的手牌，直接搜索必胜走法 ---------- */

  const OUT_OF_BUDGET = {};

  function duelMove(view, ctx, budget = 40000) {
    if (ctx.opps.length !== 1 || view.out.filter(x => !x).length !== 2) return undefined;
    const lp = view.lastPlay;
    if (lp && lp.player !== ctx.opps[0]) return undefined;
    const theirs = ctx.pool;
    if (theirs.length !== view.counts[ctx.opps[0]] || view.hand.length + theirs.length > 18) return undefined;
    const level = view.level;
    const memo = new Map();
    let nodes = 0;
    const lastKey = p => (p ? p.type + p.key + '_' + p.len : '-');
    const movesOf = (hand, last) => {
      const ms = last ? C.findBeats(hand, level, last) : C.allPlays(hand, level);
      return ms.sort((x, y) => y.cards.length - x.cards.length);
    };
    // 轮到 a 行动时 a 能否必胜（先出完者胜）
    const win = (a, b, last) => {
      if (++nodes > budget) throw OUT_OF_BUDGET;
      const key = handKey(a) + '|' + handKey(b) + '|' + lastKey(last);
      const hit = memo.get(key);
      if (hit !== undefined) return hit;
      const moves = movesOf(a, last);
      let res = moves.some(m => m.cards.length === a.length);
      for (let i = 0; !res && i < moves.length; i++) res = !win(b, without(a, moves[i].cards), moves[i].pattern);
      if (!res && last) res = !win(b, a, null);
      memo.set(key, res);
      return res;
    };
    try {
      const last = lp ? lp.pattern : null;
      for (const m of movesOf(view.hand, last)) {
        if (m.cards.length === view.hand.length || !win(theirs, without(view.hand, m.cards), m.pattern)) return m;
      }
      if (last && !win(theirs, view.hand, null)) return null;
    } catch (e) {
      if (e !== OUT_OF_BUDGET) throw e;
    }
    return undefined;
  }

  /* ---------- 推演：把别家的牌随机猜几遍，每种出法都按上面的打法打到这局结束，比谁升级多 ---------- */

  // 推演跑在主线程上，ms 是每步的思考上限：藏在电脑出牌前本来就有的停顿里，慢的设备上少猜几遍
  const SEARCH = { worlds: 96, minWorlds: 12, drop: 1, cands: 6, maxTotal: 60, z: 1.5, duelBudget: 0, ms: 700 };

  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 同一局面每次推演结果都一样
  function seededRandom(view) {
    let s = view.me * 1000003 + view.played.length * 7919;
    for (const c of view.hand) s = (Math.imul(s, 31) + c.id) | 0;
    return mulberry(s);
  }

  function shuffled(cards, rnd) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 把没见过的牌随机分给别家
  function sampleHands(view, ctx, rnd) {
    const pool = shuffled(ctx.pool, rnd);
    let k = 0;
    return view.counts.map((n, p) => {
      if (p === view.me) return view.hand;
      k += n;
      return pool.slice(k - n, k);
    });
  }

  function lowestSingle(hand, level) {
    const c = C.sortCards(hand, level).pop();
    return { cards: [c], pattern: { type: 'single', key: power(c.rank, level), len: 1 } };
  }

  // 从当前局面按 first 出牌，之后四家都用启发式打完；返回我方的升级数（输了为负）
  function playout(view, hands, first) {
    const level = view.level;
    const out = view.out.slice();
    const order = view.order.slice();
    let played = view.played;
    let lastPlay = view.lastPlay;
    let p = view.me;
    let act = first;
    for (let step = 0; step < 500; step++) {
      if (step) {
        const v = { me: p, level, hand: hands[p], counts: hands.map(h => h.length), out: out.slice(), order, lastPlay, played };
        act = heuristicDecide(v, buildCtx(v), SEARCH.duelBudget);
        if (!act && !lastPlay) act = lowestSingle(hands[p], level);
      }
      if (act) {
        hands[p] = without(hands[p], act.cards);
        played = played.concat(act.cards);
        lastPlay = { player: p, cards: act.cards, pattern: act.pattern };
        if (!hands[p].length) {
          out[p] = true;
          order.push(p);
          if (out[(p + 2) % 4]) break;
        }
      }
      let q = p;
      for (let i = 0; i < 4; i++) {
        q = (q + 1) % 4;
        if (lastPlay && q === lastPlay.player) {
          if (out[q]) q = (q + 2) % 4;
          lastPlay = null;
          break;
        }
        if (!out[q]) break;
      }
      p = q;
    }
    const first1 = order[0];
    const matePos = order.indexOf((first1 + 2) % 4);
    const up = matePos === 1 ? 3 : matePos === 2 ? 2 : 1;
    return first1 % 2 === view.me % 2 ? up : -up;
  }

  function playKey(play, level) {
    if (!play) return 'pass';
    const p = play.pattern;
    return p.type + p.key + '_' + p.len + ':' + play.cards.map(c => (C.isWild(c, level) ? 'w' : c.rank)).sort().join(',');
  }

  function searchCandidates(view, ctx, pick) {
    const list = [];
    const seen = new Set();
    const add = play => {
      const k = playKey(play, view.level);
      if (seen.has(k)) return;
      seen.add(k);
      list.push(play);
    };
    add(pick);
    if (!view.lastPlay) {
      const gs = evalHand(view.hand, ctx).groups.slice().sort((a, b) => leadScore(view, ctx, b) - leadScore(view, ctx, a));
      for (const g of gs) if (list.length < SEARCH.cands) add(asPlay(g));
    } else {
      add(null);
      const { opts } = chooseFollow(view, ctx);
      const plain = opts.filter(o => !o.bomb).sort((a, b) => b.gain - a.gain);
      const bombs = opts.filter(o => o.bomb).sort((a, b) => C.bombLevel(a.play.pattern) - C.bombLevel(b.play.pattern) || a.play.pattern.key - b.play.pattern.key);
      for (const o of plain.slice(0, 3)) add(o.play);
      for (const o of bombs.slice(0, 2)) add(o.play);
    }
    return list.slice(0, SEARCH.cands);
  }

  function searchDecide(view, ctx, pick) {
    const cands = searchCandidates(view, ctx, pick);
    const k = cands.length;
    if (k < 2) return pick;
    const rnd = seededRandom(view);
    const deadline = Date.now() + SEARCH.ms;
    // 每个候选和原选择在同一副猜牌下的结果差
    const sum = new Array(k).fill(0);
    const sq = new Array(k).fill(0);
    const alive = new Array(k).fill(true);
    let n = 0;
    const stat = i => {
      const mean = sum[i] / n;
      return { mean, se: Math.sqrt(Math.max(0, sq[i] / n - mean * mean) / n) };
    };
    while (n < SEARCH.worlds && Date.now() < deadline) {
      const hands = sampleHands(view, ctx, rnd);
      const base = playout(view, hands.slice(), cands[0]);
      for (let i = 1; i < k; i++) {
        if (!alive[i]) continue;
        const d = playout(view, hands.slice(), cands[i]) - base;
        sum[i] += d;
        sq[i] += d * d;
      }
      n++;
      // 明显不如原选择的候选不再推演，把时间留给拿不准的
      if (n >= SEARCH.minWorlds && n % 4 === 0) {
        let any = false;
        for (let i = 1; i < k; i++) {
          if (!alive[i]) continue;
          const { mean, se } = stat(i);
          if (mean + SEARCH.drop * se <= 0) alive[i] = false;
          else any = true;
        }
        if (!any) break;
      }
    }
    // 猜的遍数有限，只有明显更好才换掉原选择，否则容易被运气好的那几遍带偏
    let best = 0;
    let bestMean = 0;
    for (let i = 1; i < k && n; i++) {
      if (!alive[i]) continue;
      const { mean, se } = stat(i);
      if (mean - SEARCH.z * se > 0 && mean > bestMean) {
        best = i;
        bestMean = mean;
      }
    }
    return cands[best];
  }

  /* ---------- 对外接口 ---------- */

  const asPlay = g => ({ cards: g.cards, pattern: g.pattern });

  function heuristicPick(view, ctx) {
    if (!view.lastPlay) return asPlay(chooseLead(view, ctx));
    const { choice } = chooseFollow(view, ctx);
    return choice ? choice.play : null;
  }

  function heuristicDecide(view, ctx, budget) {
    const duel = duelMove(view, ctx, budget);
    return duel !== undefined ? duel : heuristicPick(view, ctx);
  }

  // 返回要出的牌 { cards, pattern }，或 null 表示不出
  function decide(view) {
    const ctx = buildCtx(view);
    const duel = duelMove(view, ctx);
    if (duel !== undefined) return duel;
    const pick = heuristicPick(view, ctx);
    const total = view.counts.reduce((s, n, p) => s + (view.out[p] ? 0 : n), 0);
    if (!SEARCH.worlds || total > SEARCH.maxTotal) return pick;
    return searchDecide(view, ctx, pick);
  }

  // 给真人玩家的提示列表；{ pass: true } 表示建议不出
  function hints(view) {
    const ctx = buildCtx(view);
    let list;
    if (!view.lastPlay) {
      const gs = evalHand(view.hand, ctx).groups;
      const first = chooseLead(view, ctx);
      const rest = gs.filter(g => g !== first).sort((a, b) => leadScore(view, ctx, b) - leadScore(view, ctx, a));
      list = [first, ...rest].map(asPlay);
    } else {
      const { choice, opts } = chooseFollow(view, ctx);
      const others = opts.filter(o => o !== choice).sort((a, b) => a.bomb - b.bomb || b.gain - a.gain);
      list = others.map(o => o.play);
      if (choice) list.unshift(choice.play);
      else if (opts.length) list.unshift({ pass: true });
    }
    const best = decide(view);
    if (best) list = [best, ...list];
    else if (view.lastPlay) list = [{ pass: true }, ...list.filter(h => !h.pass)];
    return list;
  }

  function staticScore(cards, level) {
    return decompose(cards, level, null).score;
  }

  // 进贡：必须是最大的牌（红桃级牌除外），同点数时挑对自己影响最小的
  function chooseTribute(hand, level) {
    const cands = hand.filter(c => !C.isWild(c, level));
    const top = Math.max(...cands.map(c => power(c.rank, level)));
    const tops = cands.filter(c => power(c.rank, level) === top);
    if (tops.length === 1) return tops[0];
    return maxBy(tops, c => staticScore(without(hand, [c]), level));
  }

  // 还贡：10 以下（不含级牌）里挑一张对自己影响最小的
  function chooseReturn(hand, level) {
    let cands = hand.filter(c => c.rank <= 10 && c.rank !== level);
    if (!cands.length) {
      const normal = hand.filter(c => !C.isWild(c, level));
      const low = Math.min(...normal.map(c => power(c.rank, level)));
      cands = normal.filter(c => power(c.rank, level) === low);
    }
    const seen = new Set();
    cands = cands.filter(c => {
      const k = c.suit + c.rank;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return maxBy(cands, c => staticScore(without(hand, [c]), level) - power(c.rank, level) * 0.01);
  }

  return { decide, hints, chooseTribute, chooseReturn, decompose, buildCtx };
})();

if (typeof module !== 'undefined') module.exports = AI;
