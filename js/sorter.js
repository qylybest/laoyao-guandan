'use strict';
/* 理牌：把手牌排成一列一列（按点数 / 花色 / 张数），炸弹、顺子等可以理成单独的一列 */
const Sorter = (() => {
  const C = typeof Cards !== 'undefined' ? Cards : require('./cards.js');
  const A = typeof AI !== 'undefined' ? AI : require('./ai.js');
  const { SJ, power, isWild } = C;

  const SMART = { straight: true, tube: true, plate: true, sflush: true, bomb: true, jokerbomb: true };
  const SUIT_NAME = { S: '♠黑桃', H: '♥红桃', C: '♣梅花', D: '♦方块' };
  const SUIT_CHUNK = 5;
  const MAX_GROUP = 10;

  // 展示顺序：顺子类按点数排好，逢人配放到它顶替的位置
  function order(cards, pattern, level) {
    const wilds = cards.filter(c => isWild(c, level));
    const normals = cards.filter(c => !isWild(c, level));
    const shape = { straight: [5, 1], sflush: [5, 1], tube: [3, 2], plate: [2, 3] }[pattern.type];
    if (shape) {
      const [width, per] = shape;
      const start = pattern.key - width + 1;
      const out = [];
      const pool = normals.slice();
      for (let pos = start; pos <= pattern.key; pos++) {
        const r = C.seqRank(pos);
        for (let k = 0; k < per; k++) {
          const i = pool.findIndex(c => c.rank === r);
          out.push(i >= 0 ? pool.splice(i, 1)[0] : wilds.shift());
        }
      }
      return out.filter(Boolean).concat(pool, wilds);
    }
    const cnt = {};
    for (const c of normals) cnt[c.rank] = (cnt[c.rank] || 0) + 1;
    normals.sort((a, b) => cnt[b.rank] - cnt[a.rank] || b.rank - a.rank);
    if (pattern.type === 'fullhouse') {
      const tripRank = Object.keys(cnt).find(r => power(+r, level) === pattern.key);
      const trip = normals.filter(c => c.rank === +tripRank);
      const rest = normals.filter(c => c.rank !== +tripRank);
      const fill = wilds.splice(0, 3 - trip.length);
      return trip.concat(fill, rest, wilds);
    }
    return normals.concat(wilds);
  }

  function tag(pattern) {
    if (pattern.type === 'bomb' && pattern.len > 4) return `${pattern.len}张炸`;
    return C.describe(pattern);
  }

  // 智能理牌：按 AI 的最优拆法，把炸弹、同花顺、顺子、三连对、钢板各理成一列
  function smartGroups(cards, level) {
    return A.decompose(cards, level, null).groups
      .filter(g => SMART[g.pattern.type])
      .map(g => ({ ids: g.cards.map(c => c.id), pattern: g.pattern }));
  }

  // 手动理成一列：凑成牌型的会标上牌型名，凑不成也可以放在一起
  function manualGroup(cards, level) {
    if (!cards.length || cards.length > MAX_GROUP) return null;
    const pattern = C.choosePatterns(cards, level, null)[0] || null;
    return { ids: cards.map(c => c.id), pattern, manual: true };
  }

  function byRank(cards, level, mode) {
    const cols = [];
    for (const c of C.sortCards(cards, level)) {
      const p = power(c.rank, level);
      const col = cols[cols.length - 1];
      if (col && col.p === p) col.cards.push(c);
      else cols.push({ p, cards: [c] });
    }
    if (mode === 'count') cols.sort((a, b) => b.cards.length - a.cards.length || b.p - a.p);
    return cols.map(col => ({ cards: col.cards }));
  }

  function bySuit(cards, level) {
    const cols = [];
    const special = C.sortCards(cards.filter(c => c.rank >= SJ || isWild(c, level)), level);
    if (special.length) cols.push({ cards: special });
    for (const s of C.SUITS) {
      const cs = cards.filter(c => c.suit === s && !isWild(c, level)).sort((a, b) => b.rank - a.rank || a.id - b.id);
      const size = Math.ceil(cs.length / Math.ceil(cs.length / SUIT_CHUNK));
      for (let i = 0; i < cs.length; i += size) {
        cols.push({ cards: cs.slice(i, i + size), label: i ? '' : SUIT_NAME[s], red: s === 'H' || s === 'D' });
      }
    }
    return cols;
  }

  // 排成列：groups 是理好的组 [{ ids, pattern }]，放在右边（炸弹越大越靠右）；其余的牌按 mode 排在左边
  function columns(cards, level, mode, groups) {
    const byId = new Map(cards.map(c => [c.id, c]));
    const used = new Set();
    const fixed = [];
    for (const g of groups || []) {
      const cs = g.ids.map(id => byId.get(id));
      if (!cs.length || cs.some(c => !c || used.has(c.id))) continue;
      cs.forEach(c => used.add(c.id));
      const p = g.pattern;
      fixed.push({
        cards: p ? order(cs, p, level) : C.sortCards(cs, level),
        label: p ? tag(p) : '',
        group: C.isBomb(p) ? 'bomb' : 'normal',
        lvl: C.bombLevel(p),
        key: p ? p.key : 0,
      });
    }
    fixed.sort((a, b) => a.lvl - b.lvl || (a.lvl ? a.key - b.key : 0));
    const rest = cards.filter(c => !used.has(c.id));
    const free = mode === 'suit' ? bySuit(rest, level) : byRank(rest, level, mode);
    return free.concat(fixed);
  }

  return { order, smartGroups, manualGroup, columns, MAX_GROUP };
})();

if (typeof module !== 'undefined') module.exports = Sorter;
