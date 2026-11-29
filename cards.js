'use strict';
// Cards, hand ranking and hand-strength helpers shared by the game engine and the bots.
const crypto = require('crypto');

const HAND_NAMES = ['', 'High Card', 'Pair', 'Color', 'Sequence', 'Pure Sequence', 'Trail'];

function newDeck() {
  const d = [];
  for (const s of ['s', 'h', 'd', 'c']) for (let r = 2; r <= 14; r++) d.push({ r, s });
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// Returns a comparable score array: [category, tiebreakers...]
function evaluate(cards) {
  const rs = cards.map((c) => c.r).sort((a, b) => b - a);
  const flush = cards.every((c) => c.s === cards[0].s);
  let seq = 0;
  if (rs[0] === 14 && rs[1] === 13 && rs[2] === 12) seq = 100;     // A-K-Q (highest)
  else if (rs[0] === 14 && rs[1] === 3 && rs[2] === 2) seq = 99;   // A-2-3 (second highest)
  else if (rs[0] - 1 === rs[1] && rs[1] - 1 === rs[2]) seq = rs[0];
  if (rs[0] === rs[2]) return [6, rs[0]];
  if (seq && flush) return [5, seq];
  if (seq) return [4, seq];
  if (flush) return [3, ...rs];
  if (rs[0] === rs[1]) return [2, rs[0], rs[2]];
  if (rs[1] === rs[2]) return [2, rs[1], rs[0]];
  return [1, ...rs];
}

function compare(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Single number that orders hands the same way compare() does.
const scoreKey = (s) => (((s[0] * 128 + (s[1] || 0)) * 128 + (s[2] || 0)) * 128) + (s[3] || 0);

// All 22,100 possible three-card hands, sorted by strength, for percentile lookups.
const ALL_KEYS = (() => {
  const deck = [];
  for (const s of ['s', 'h', 'd', 'c']) for (let r = 2; r <= 14; r++) deck.push({ r, s });
  const keys = [];
  for (let i = 0; i < 52; i++) for (let j = i + 1; j < 52; j++) for (let k = j + 1; k < 52; k++) {
    keys.push(scoreKey(evaluate([deck[i], deck[j], deck[k]])));
  }
  return Float64Array.from(keys).sort();
})();

function countBelow(key, strict) {
  let lo = 0, hi = ALL_KEYS.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (strict ? ALL_KEYS[mid] < key : ALL_KEYS[mid] <= key) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// Share of all possible hands this hand beats (ties count half). 0..1
function percentile(cards) {
  const key = scoreKey(evaluate(cards));
  const below = countBelow(key, true);
  const ties = countBelow(key, false) - below;
  return (below + ties / 2) / ALL_KEYS.length;
}

const RANK = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const PLURAL = { 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces', 6: 'Sixes' };
const rn = (r) => RANK[r] || String(r);
const plural = (r) => PLURAL[r] || `${r}s`;

// Human-readable hand, e.g. "Pair of 7s", "Sequence Q-J-10".
function describe(cards) {
  const e = evaluate(cards);
  const rs = cards.map((c) => c.r).sort((a, b) => b - a);
  const run = rs[0] === 14 && rs[1] === 3 ? 'A-2-3' : rs.map(rn).join('-');
  switch (e[0]) {
    case 6: return `Trail of ${plural(e[1])}`;
    case 5: return `Pure sequence ${run}`;
    case 4: return `Sequence ${run}`;
    case 3: return `Color, ${rn(e[1])} high`;
    case 2: return `Pair of ${plural(e[1])}`;
    default: return `High card ${rn(e[1])}`;
  }
}

const cardText = (cards) => cards.map((c) => rn(c.r) + { s: '♠', h: '♥', d: '♦', c: '♣' }[c.s]).join(' ');

module.exports = { HAND_NAMES, newDeck, evaluate, compare, percentile, describe, cardText };
