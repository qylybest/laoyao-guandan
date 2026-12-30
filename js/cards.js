'use strict';
/* 掼蛋规则核心：牌、牌型识别、大小比较、出牌枚举（含逢人配） */
const Cards = (() => {
  const SUITS = ['S', 'H', 'C', 'D'];
  const SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦', J: '' };
  const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3, J: 4 };
  const SJ = 16;
  const BJ = 17;
  const RANK_TEXT = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 16: '小王', 17: '大王' };
  const TYPE_NAME = {
    single: '单张', pair: '对子', triple: '三张', fullhouse: '三带二', straight: '顺子',
    tube: '三连对', plate: '钢板', bomb: '炸弹', sflush: '同花顺', jokerbomb: '天王炸',
  };
  const PAIR_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, SJ, BJ];

  const rankText = r => RANK_TEXT[r] || String(r);
  // 单张/对子/三张/炸弹比较用的大小：大王 > 小王 > 级牌 > A > K > … > 2
  const power = (rank, level) => (rank >= SJ ? rank : rank === level ? 15 : rank);
  // 红桃级牌 = 逢人配（万能牌）
  const isWild = (card, level) => card.suit === 'H' && card.rank === level;
  // 顺子类牌型中位置 1 表示 A（A2345）
  const seqRank = pos => (pos === 1 ? 14 : pos);

  function createDeck() {
    const deck = [];
    for (let d = 0; d < 2; d++) {
      for (const suit of SUITS) {
        for (let rank = 2; rank <= 14; rank++) deck.push({ id: deck.length, suit, rank });
      }
      deck.push({ id: deck.length, suit: 'J', rank: SJ });
      deck.push({ id: deck.length, suit: 'J', rank: BJ });
    }
    return deck;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function sortCards(cards, level) {
    return cards.slice().sort((a, b) =>
      power(b.rank, level) - power(a.rank, level) ||
      isWild(a, level) - isWild(b, level) ||
      SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] ||
      a.id - b.id);
  }

  function cardText(card) {
    return card.rank >= SJ ? rankText(card.rank) : SUIT_SYMBOL[card.suit] + rankText(card.rank);
  }

  /* ---------- 牌型 ---------- */

  const mk = (type, key, len) => ({ type, key, len });

  // 炸弹等级：4张 < 5张 < 同花顺 < 6张 < … < 10张 < 天王炸
  function bombLevel(p) {
    if (!p) return 0;
    if (p.type === 'jokerbomb') return 100;
    if (p.type === 'sflush') return 5.5;
    if (p.type === 'bomb') return p.len;
    return 0;
  }
  const isBomb = p => bombLevel(p) > 0;

  // a 能否压过 b（b 为空表示自由出牌）
  function beats(a, b) {
    if (!b) return true;
    const la = bombLevel(a);
    const lb = bombLevel(b);
    if (la || lb) return la !== lb ? la > lb : a.key > b.key;
    return a.type === b.type && a.len === b.len && a.key > b.key;
  }

  function fitsWindow(cnt, nat, start, width, per) {
    let inside = 0;
    for (let i = 0; i < width; i++) {
      const c = cnt[seqRank(start + i)];
      if (c > per) return false;
      inside += c;
    }
    return inside === nat;
  }

  // 返回一手牌所有可能的牌型解释（逢人配可能带来多种解释）
  function analyze(cards, level) {
    const n = cards.length;
    const out = [];
    if (!n) return out;
    const cnt = new Array(18).fill(0);
    let w = 0;
    let nat = 0;
    let suit = null;
    let flush = true;
    for (const c of cards) {
      if (isWild(c, level)) { w++; continue; }
      cnt[c.rank]++;
      nat++;
      if (suit === null) suit = c.suit;
      else if (c.suit !== suit) flush = false;
    }
    const jokers = cnt[SJ] + cnt[BJ];
    const distinct = [];
    for (let r = 2; r <= BJ; r++) if (cnt[r]) distinct.push(r);

    if (n === 4 && cnt[SJ] === 2 && cnt[BJ] === 2) out.push(mk('jokerbomb', BJ, 4));

    if (jokers === 0 && distinct.length <= 1) {
      const p = power(distinct.length ? distinct[0] : level, level);
      const type = n === 1 ? 'single' : n === 2 ? 'pair' : n === 3 ? 'triple' : 'bomb';
      if (n <= 10) out.push(mk(type, p, n));
    } else if (jokers === nat && w === 0 && distinct.length === 1 && n <= 2) {
      out.push(mk(n === 1 ? 'single' : 'pair', distinct[0], n));
    }

    if (jokers === 0) {
      if (n === 5) {
        for (let s = 10; s >= 1; s--) {
          if (!fitsWindow(cnt, nat, s, 5, 1)) continue;
          out.push(mk('straight', s + 4, 5));
          if (flush) out.push(mk('sflush', s + 4, 5));
        }
      } else if (n === 6) {
        for (let s = 12; s >= 1; s--) if (fitsWindow(cnt, nat, s, 3, 2)) out.push(mk('tube', s + 2, 6));
        for (let s = 13; s >= 1; s--) if (fitsWindow(cnt, nat, s, 2, 3)) out.push(mk('plate', s + 1, 6));
      }
    }

    if (n === 5) {
      for (let t = 2; t <= 14; t++) {
        if (cnt[t] > 3) continue;
        for (const p of PAIR_RANKS) {
          if (p === t || cnt[p] > 2 || cnt[t] + cnt[p] !== nat) continue;
          if (p >= SJ && cnt[p] !== 2) continue;
          if (3 - cnt[t] + 2 - cnt[p] !== w) continue;
          out.push(mk('fullhouse', power(t, level), 5));
        }
      }
    }

    const seen = new Set();
    return out.filter(p => {
      const k = p.type + p.key;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function describe(p) {
    if (!p) return '';
    if (p.type === 'bomb') return p.len === 4 ? '炸弹' : `${p.len}张炸弹`;
    return TYPE_NAME[p.type];
  }

  /* ---------- 出牌枚举 ---------- */

  function handInfo(cards, level) {
    const byRank = [];
    for (let r = 0; r <= BJ; r++) byRank.push([]);
    const wilds = [];
    for (const c of cards) (isWild(c, level) ? wilds : byRank[c.rank]).push(c);
    return { byRank, wilds, level };
  }

  const mkPlay = (cards, type, key) => ({ cards, pattern: mk(type, key, cards.length) });

  // 从某点数取 k 张（不足用逢人配补），返回 { nat, wild } 或 null
  function pull(info, r, k, budget) {
    const nat = info.byRank[r];
    if (r >= SJ) return nat.length >= k ? { nat: nat.slice(0, k), wild: 0 } : null;
    const use = Math.min(k, nat.length);
    const need = k - use;
    if (need > budget || (use === 0 && r !== info.level)) return null;
    return { nat: nat.slice(0, use), wild: need };
  }

  function sameRankPlays(info, size, minKey, type, out) {
    const w = info.wilds.length;
    for (const r of PAIR_RANKS) {
      if (r >= SJ && size > 2) continue;
      const key = power(r, info.level);
      if (key <= minKey) continue;
      const got = pull(info, r, size, size === 1 && r !== info.level ? 0 : w);
      if (got) out.push(mkPlay(got.nat.concat(info.wilds.slice(0, got.wild)), type, key));
    }
  }

  function fullHousePlays(info, minKey, out, pairOptions = 3) {
    const w = info.wilds.length;
    for (let t = 2; t <= 14; t++) {
      const key = power(t, info.level);
      if (key <= minKey) continue;
      const tp = pull(info, t, 3, w);
      if (!tp) continue;
      const opts = [];
      for (const p of PAIR_RANKS) {
        if (p === t) continue;
        const pp = pull(info, p, 2, w - tp.wild);
        if (!pp) continue;
        const exact = info.byRank[p].length === 2 ? 0 : 3;
        opts.push({ pp, cost: pp.wild * 10 + exact + power(p, info.level) * 0.1 });
      }
      opts.sort((a, b) => a.cost - b.cost);
      for (const { pp } of opts.slice(0, pairOptions)) {
        const cards = tp.nat.concat(pp.nat, info.wilds.slice(0, tp.wild + pp.wild));
        out.push(mkPlay(cards, 'fullhouse', key));
      }
    }
  }

  function seqPlays(info, width, per, type, minKey, out) {
    const w = info.wilds.length;
    for (let s = 1; s + width - 1 <= 14; s++) {
      const top = s + width - 1;
      if (top <= minKey) continue;
      const cards = [];
      let need = 0;
      for (let i = 0; i < width; i++) {
        const nat = info.byRank[seqRank(s + i)];
        const use = Math.min(per, nat.length);
        for (let j = 0; j < use; j++) cards.push(nat[j]);
        need += per - use;
      }
      if (need > w) continue;
      for (let j = 0; j < need; j++) cards.push(info.wilds[j]);
      out.push(mkPlay(cards, type, top));
    }
  }

  function sflushPlays(info, out) {
    const w = info.wilds.length;
    for (const suit of SUITS) {
      const has = [];
      let n = 0;
      for (let r = 2; r <= 14; r++) {
        has[r] = info.byRank[r].find(x => x.suit === suit);
        if (has[r]) n++;
      }
      if (n + w < 5) continue;
      for (let s = 1; s <= 10; s++) {
        const cards = [];
        let need = 0;
        for (let i = 0; i < 5; i++) {
          const c = has[seqRank(s + i)];
          if (c) cards.push(c);
          else need++;
        }
        if (need > w) continue;
        for (let j = 0; j < need; j++) cards.push(info.wilds[j]);
        out.push(mkPlay(cards, 'sflush', s + 4));
      }
    }
  }

  function bombPlays(info, out) {
    const w = info.wilds.length;
    for (let r = 2; r <= 14; r++) {
      const nat = info.byRank[r];
      for (let n = 4; n <= nat.length + w && n <= 10; n++) {
        const use = Math.min(n, nat.length);
        out.push(mkPlay(nat.slice(0, use).concat(info.wilds.slice(0, n - use)), 'bomb', power(r, info.level)));
      }
    }
    sflushPlays(info, out);
    if (info.byRank[SJ].length === 2 && info.byRank[BJ].length === 2) {
      out.push(mkPlay(info.byRank[SJ].concat(info.byRank[BJ]), 'jokerbomb', BJ));
    }
  }

  // 列出手牌中所有能压过 target 的出法
  function findBeats(cards, level, target) {
    const info = handInfo(cards, level);
    const out = [];
    if (target && !isBomb(target)) {
      const k = target.key;
      switch (target.type) {
        case 'single': sameRankPlays(info, 1, k, 'single', out); break;
        case 'pair': sameRankPlays(info, 2, k, 'pair', out); break;
        case 'triple': sameRankPlays(info, 3, k, 'triple', out); break;
        case 'fullhouse': fullHousePlays(info, k, out); break;
        case 'straight': seqPlays(info, 5, 1, 'straight', k, out); break;
        case 'tube': seqPlays(info, 3, 2, 'tube', k, out); break;
        case 'plate': seqPlays(info, 2, 3, 'plate', k, out); break;
        default: break;
      }
    }
    const bombs = [];
    bombPlays(info, bombs);
    for (const b of bombs) if (beats(b.pattern, target)) out.push(b);
    return out;
  }

  // 首出时所有可选出法（每种牌型/点数取一个代表）
  function allPlays(cards, level) {
    const info = handInfo(cards, level);
    const out = [];
    sameRankPlays(info, 1, 0, 'single', out);
    sameRankPlays(info, 2, 0, 'pair', out);
    sameRankPlays(info, 3, 0, 'triple', out);
    fullHousePlays(info, 0, out, PAIR_RANKS.length);
    seqPlays(info, 5, 1, 'straight', 0, out);
    seqPlays(info, 3, 2, 'tube', 0, out);
    seqPlays(info, 2, 3, 'plate', 0, out);
    bombPlays(info, out);
    return out;
  }

  // 一堆牌（通常是未知牌）里每种牌型能组成的最大值，用于记牌判断"大牌"
  function maxKeys(cards, level) {
    const info = handInfo(cards, level);
    const res = {};
    const take = (type, fill) => {
      const arr = [];
      fill(arr);
      let m = -1;
      for (const p of arr) if (p.pattern.key > m) m = p.pattern.key;
      res[type] = m;
    };
    take('single', a => sameRankPlays(info, 1, 0, 'single', a));
    take('pair', a => sameRankPlays(info, 2, 0, 'pair', a));
    take('triple', a => sameRankPlays(info, 3, 0, 'triple', a));
    take('fullhouse', a => fullHousePlays(info, 0, a, 1));
    take('straight', a => seqPlays(info, 5, 1, 'straight', 0, a));
    take('tube', a => seqPlays(info, 3, 2, 'tube', 0, a));
    take('plate', a => seqPlays(info, 2, 3, 'plate', 0, a));
    return res;
  }

  function canBomb(cards, level) {
    const info = handInfo(cards, level);
    const w = info.wilds.length;
    for (let r = 2; r <= 14; r++) if (info.byRank[r].length + w >= 4) return true;
    if (info.byRank[SJ].length === 2 && info.byRank[BJ].length === 2) return true;
    const a = [];
    sflushPlays(info, a);
    return a.length > 0;
  }

  // 从多个解释中挑出能压过 target 的。同花顺本身就是顺子，仍按同花顺出。
  // 万能牌既能凑成炸弹、又能凑成别的牌型时，两种都留下，让玩家自己选。
  function choosePatterns(cards, level, target) {
    const all = analyze(cards, level).filter(p => beats(p, target));
    if (!all.length) return [];
    const bombs = all.filter(isBomb).sort((a, b) => bombLevel(b) - bombLevel(a) || b.key - a.key);
    const byType = new Map();
    for (const p of all) {
      if (isBomb(p)) continue;
      const cur = byType.get(p.type);
      if (!cur || p.key > cur.key) byType.set(p.type, p);
    }
    const plains = [...byType.values()];
    const flushOnly = plains.length > 0 && plains.every(p => p.type === 'straight') && bombs.every(p => p.type === 'sflush');
    if (bombs.length && (!plains.length || flushOnly)) return [bombs[0]];
    if (bombs.length) return [bombs[0], ...plains];
    return plains;
  }

  return {
    SUITS, SUIT_SYMBOL, SJ, BJ, TYPE_NAME,
    rankText, power, isWild, seqRank, createDeck, shuffle, sortCards, cardText,
    bombLevel, isBomb, beats, analyze, describe, choosePatterns,
    handInfo, findBeats, allPlays, sflushPlays, bombPlays, maxKeys, canBomb,
  };
})();

if (typeof module !== 'undefined') module.exports = Cards;
