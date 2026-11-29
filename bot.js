'use strict';
// Bot players and the learning-mode coach.
//
// A bot only ever uses what a real player in its seat would know: its own cards (once it
// has looked), the pot, the stake and the opponent's public betting in this hand.
// The coach gives the human advice using the same reasoning, from the human's seat.
const { percentile, describe, cardText } = require('./cards');

function botAvatar(letter, c1, c2) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><rect x="17" y="24" width="30" height="26" rx="7" fill="none" stroke="#e3c690" stroke-width="2.5"/><circle cx="26" cy="36" r="3" fill="#e3c690"/><circle cx="38" cy="36" r="3" fill="#e3c690"/><path d="M32 24v-6" stroke="#e3c690" stroke-width="2.5" stroke-linecap="round"/><circle cx="32" cy="16" r="2.5" fill="#e3c690"/></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

const BOTS = {
  bot_easy: { id: 'bot_easy', level: 'easy', username: 'bot.easy', name: 'Rookie', bot: true, avatar: botAvatar('EASY', '#2d5a47', '#16302a') },
  bot_medium: { id: 'bot_medium', level: 'medium', username: 'bot.medium', name: 'Ace', bot: true, avatar: botAvatar('MEDIUM', '#4a4a2a', '#24240f') },
  bot_hard: { id: 'bot_hard', level: 'hard', username: 'bot.hard', name: 'Maestro', bot: true, avatar: botAvatar('HARD', '#5a2d2d', '#2a1414') },
};
const BOT_FOR_LEVEL = { easy: 'bot_easy', medium: 'bot_medium', hard: 'bot_hard' };
const isBot = (id) => Object.prototype.hasOwnProperty.call(BOTS, id);

// Strategy settings per level (the coach uses 'hard', without the random bluffs).
const TUNE = {
  medium: { blindRounds: 1, seeStake: 4, readBase: 0.1, readBet: 0.12, readRaise: 0.22, readMax: 0.8, trust: 0.8, packMult: 1.1, raiseEq: 0.78, chaalEq: 0.55, showPut: 6, noise: 0.16, blindRaise: 0, bluff: 0, slow: 0 },
  // Tuned by simulation (tens of thousands of hands against Medium and the earlier Hard).
  hard: { blindRounds: 3, seeStake: 4, readBase: 0.2, readBet: 0.06, readRaise: 0.35, readMax: 0.8, trust: 0.8, packMult: 1.1, raiseEq: 0.78, chaalEq: 0.55, showPut: 12, noise: 0, blindRaise: 0.15, bluff: 0.1, slow: 0.3 },
};

const pct = (x) => `${Math.round(x * 100)}%`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/* ------------------------------------------------------------------ */
/* Reading the table                                                  */
/* ------------------------------------------------------------------ */

// What the opponent's public betting suggests about their hand.
function readOpponent(h, opp, oppName, k) {
  if (!h.seen[opp]) {
    return { blind: true, t: 0, bets: 0, raises: 0, text: `${oppName} is still blind, so their cards could be anything.` };
  }
  let after = false, bets = 0, raises = 0;
  for (const e of h.log) {
    if (e.u !== opp) continue;
    if (e.t === 'see') { after = true; continue; }
    if (after && (e.t === 'chaal' || e.t === 'raise')) bets++;
    if (after && e.t === 'raise') raises++;
  }
  // t = the weakest hand they are likely to hold, as a percentile.
  const t = clamp(k.readBase + k.readBet * (bets - raises) + k.readRaise * raises, 0, k.readMax);
  const text = bets === 0
    ? `${oppName} has looked at their cards but hasn't bet since.`
    : `${oppName} has bet ${bets}× since looking${raises ? ` (raised ${raises}×)` : ''}. That usually means a hand better than about ${pct(t)} of all hands.`;
  return { blind: false, t, bets, raises, text };
}

// Chance of winning a show against an opponent whose hand is likely at or above percentile t.
// Some weight (1 - trust) stays on "any hand" because players bluff and reads are imperfect.
function equity(p, t, trust) {
  if (t <= 0) return p;
  return trust * clamp((p - t) / (1 - t), 0, 1) + (1 - trust) * p;
}

function situation(h, me, opp, oppName, rules, k) {
  const seen = h.seen[me];
  const cost = seen ? h.stake * 2 : h.stake;
  const canRaise = h.stake * 2 <= rules.maxStake;
  const raiseCost = seen ? h.stake * 4 : h.stake * 2;
  const myBets = h.log.filter((e) => e.u === me && (e.t === 'chaal' || e.t === 'raise')).length;
  const read = readOpponent(h, opp, oppName, k);
  const cards = h.cards[me];
  const p = seen ? percentile(cards) : null;
  const eq = seen ? equity(p, read.t, k.trust) : null;
  const need = cost / (h.pot + cost);
  return { h, me, opp, oppName, rules, seen, cost, canRaise, raiseCost, myBets, read, cards, p, eq, need, boot: rules.boot };
}

/* ------------------------------------------------------------------ */
/* Core strategy (Medium / Hard bots and the coach)                   */
/* ------------------------------------------------------------------ */

function shouldSee(s, level, k) {
  const { h, read, myBets, boot } = s;
  if (level === 'medium') {
    if (myBets >= k.blindRounds) return 'it has already played one blind round';
    if (h.stake >= k.seeStake * boot) return `the stake has climbed to ${h.stake}`;
    if (!read.blind && read.raises) return 'the opponent raised after looking';
    return null;
  }
  if (myBets >= k.blindRounds) return `${k.blindRounds} blind round${k.blindRounds > 1 ? 's are' : ' is'} enough; continuing blind now is pure guessing`;
  if (h.stake >= k.seeStake * boot) return `the stake has climbed to ${h.stake}, so mistakes are getting expensive`;
  if (!read.blind && read.raises) return `${s.oppName} raised after looking, which signals strength`;
  if (!read.blind && read.bets >= 2) return `${s.oppName} keeps betting after looking`;
  return null;
}

// Returns { type, why: [reasons...] }. rnd: random source (Math.random), or null for deterministic.
function strategy(s, level, rnd) {
  const k = TUNE[level];
  const { h, read, cost, canRaise, need, boot } = s;
  const why = [];
  const R = rnd || (() => 1); // deterministic: every "random" branch is skipped

  if (!s.seen) {
    const reason = shouldSee(s, level, k);
    if (reason) return { type: 'see', why: [`Time to look: ${reason}.`] };
    if (read.blind && canRaise && h.stake < 4 * boot && R() < k.blindRaise) {
      return { type: 'raise', why: ['Raising blind while the opponent is also blind: it costs little and puts pressure on them.'] };
    }
    why.push(`Blind bets cost half of a seen bet (${cost} instead of ${cost * 2}).`);
    why.push(read.blind ? 'Both players are blind, so nobody has an information edge yet.' : read.text);
    return { type: 'chaal', why };
  }

  let eq = s.eq;
  if (k.noise && rnd) eq = clamp(eq + (rnd() - 0.5) * k.noise, 0, 1);

  why.push(`Hand: ${describe(s.cards)}, which beats ${pct(s.p)} of all possible hands.`);
  why.push(read.text);
  why.push(`Estimated chance of winning a show: ${pct(eq)}.`);
  why.push(`Pot odds: paying ${cost} into a pot of ${h.pot} needs at least ${pct(need)} to break even.`);

  if (eq < need * k.packMult) {
    if (rnd && (read.blind || read.t <= 0.1) && h.pot <= 12 * boot && canRaise && rnd() < k.bluff) {
      return { type: 'raise', why: [...why, 'Bluff: the hand is weak, but the opponent has shown no strength, so a raise may push them to pack.'] };
    }
    return { type: 'pack', why: [...why, 'The winning chance is below what the price requires, so folding loses the least.'] };
  }
  if (eq >= k.raiseEq && canRaise) {
    if (rnd && s.p > 0.97 && rnd() < k.slow) {
      return { type: 'chaal', why: [...why, 'Slow-play: the hand is a monster, so just calling keeps the opponent in and lets the pot grow.'] };
    }
    return { type: 'raise', why: [...why, 'Strong favourite: raising builds a bigger pot while ahead.'] };
  }
  if (eq >= k.chaalEq) {
    return { type: 'chaal', why: [...why, 'Ahead more often than not: keep betting, no need to show yet.'] };
  }
  if (h.put[s.me] >= k.showPut * boot || h.stake >= 4 * boot) {
    return { type: 'show', why: [...why, 'Close to a coin flip with a lot already in: asking for a show settles it instead of paying more rounds.'] };
  }
  return { type: 'chaal', why: [...why, 'Close to a coin flip but still cheap: one more round is fine.'] };
}

/* ------------------------------------------------------------------ */
/* Easy bot: plays by gut                                             */
/* ------------------------------------------------------------------ */
function easyStrategy(s, rnd) {
  const { h, canRaise, boot } = s;
  if (!s.seen) {
    if (rnd() < 0.35) return { type: 'see', why: ['Felt like peeking.'] };
    const r = rnd();
    if (r < 0.12 && canRaise) return { type: 'raise', why: ['Raised blind on a hunch.'] };
    if (r < 0.2 && h.pot >= 8 * boot) return { type: 'show', why: ['Got impatient and asked for a show without looking.'] };
    return { type: 'chaal', why: ['Stayed blind and called; it does not think much about it.'] };
  }
  const base = [`Hand: ${describe(s.cards)} (beats ${pct(s.p)} of hands).`];
  const r = rnd();
  if (s.p < 0.2 && r < 0.5) return { type: 'pack', why: [...base, 'Did not like its cards and gave up.'] };
  if ((s.p > 0.8 && r < 0.6) || (r > 0.9 && canRaise)) {
    return canRaise ? { type: 'raise', why: [...base, s.p > 0.8 ? 'Liked its cards and raised.' : 'Raised on a whim, ignoring the odds.'] } : { type: 'chaal', why: [...base, 'Wanted to raise but the stake is maxed.'] };
  }
  if (r < 0.12 && h.pot >= 10 * boot) return { type: 'show', why: [...base, 'Asked for a show; Rookie gets curious when the pot is big.'] };
  return { type: 'chaal', why: [...base, 'Kept calling without weighing the price, a typical beginner habit.'] };
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */
const ACTION_LABEL = { see: 'Look at cards', chaal: 'Chaal', raise: 'Raise', show: 'Show', pack: 'Pack' };

// Text shown during the hand: never reveals the bot's cards or strength.
function publicReason(type, s, name, why) {
  if (type === 'see') return `${name} looked at its cards. ${why[0].replace(/^Time to look: /, 'Why: ')}`;
  if (!s.seen) {
    if (type === 'raise') return `${name} raised without looking: pure pressure, not information.`;
    if (type === 'show') return `${name} asked for a show while still blind.`;
    return `${name} stayed blind: blind bets cost half and give nothing away.`;
  }
  if (type === 'raise') return `${name} raised. Strong hand or a bluff? Its full reasoning appears after the hand.`;
  if (type === 'chaal') return `${name} called. The decision used its hidden cards, so the full reasoning appears after the hand.`;
  return null; // pack/show end the hand, so the full reason is shown
}

// Decide the bot's next move. Returns { type, pub, full }.
function decide(h, botId, oppId, oppName, rules, botProfile = BOTS[botId]) {
  const bot = botProfile;
  const s = situation(h, botId, oppId, oppName, rules, TUNE[bot.level] || TUNE.medium);
  const res = bot.level === 'easy' ? easyStrategy(s, Math.random) : strategy(s, bot.level, Math.random);
  let type = res.type;
  if (type === 'raise' && !s.canRaise) type = 'chaal';
  const full = `${bot.name}${s.seen ? ` held ${cardText(s.cards)}` : ' was blind'}. ` + res.why.join(' ');
  return { type, pub: publicReason(type, s, bot.name, res.why) || full, full };
}

// Advice for a human player on their turn (deterministic, no bluffs).
function coach(h, me, oppId, oppName, rules) {
  const s = situation(h, me, oppId, oppName, rules, TUNE.hard);
  let { type, why } = strategy(s, 'hard', null);
  if (type === 'raise' && !s.canRaise) type = 'chaal';
  const amount = type === 'raise' ? s.raiseCost : type === 'see' || type === 'pack' ? null : s.cost;
  const label = type === 'chaal' && !s.seen ? 'Play blind' : ACTION_LABEL[type];
  return { type, amount, label, why: why.map((w) => w.replace(/^Hand:/, 'Your hand:')) };
}

module.exports = { TUNE, BOTS, BOT_FOR_LEVEL, isBot, decide, coach, ACTION_LABEL };
