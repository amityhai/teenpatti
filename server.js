'use strict';
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { createStore } = require('./store');
const { HAND_NAMES, newDeck, evaluate, compare } = require('./cards');
const { BOTS, BOT_FOR_LEVEL, isBot, decide, coach } = require('./bot');

const PORT = Number(process.env.PORT) || 3000;

// Table rules
const BOOT = 10;              // ante each player puts in at the start of a hand
const MAX_STAKE = BOOT * 32;  // highest blind stake (seen players pay 2x)
const POT_LIMIT = BOOT * 256; // reaching this forces a show
const RULES = { boot: BOOT, maxStake: MAX_STAKE, potLimit: POT_LIMIT };

/* ------------------------------------------------------------------ */
/* Persistence (Supabase or local JSON file — see store.js)           */
/* ------------------------------------------------------------------ */
const store = createStore();
let db = { users: {}, sessions: {}, parties: {} };

let saveTimer = null;
let flushing = null;
async function flushNow() {
  if (flushing) { await flushing; }
  flushing = store.flush(db).catch((e) => { console.error('Save failed (will retry):', e.message); setTimeout(save, 3000); });
  await flushing;
  flushing = null;
}
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flushNow(); }, 300);
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => { clearTimeout(saveTimer); await flushNow(); process.exit(0); });
}

const rid = (n) => crypto.randomBytes(n * 2).toString('base64url').replace(/[-_]/g, '').slice(0, n);

/* ------------------------------------------------------------------ */
/* Users & sessions                                                   */
/* ------------------------------------------------------------------ */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const findByUsername = (u) => Object.values(db.users).find((x) => x.username === u.toLowerCase());
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, avatar: u.avatar || null, ...(u.bot ? { bot: u.level } : {}) });
const getUser = (id) => db.users[id] || BOTS[id];

function newSession(uid) {
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = { uid, at: Date.now() };
  save();
  return token;
}
function userFromToken(token) {
  const s = token && db.sessions[token];
  return s ? db.users[s.uid] : null;
}

/* ------------------------------------------------------------------ */
/* Cards & hand ranking                                               */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Game engine                                                        */
/* ------------------------------------------------------------------ */
const other = (p, uid) => p.members.find((m) => m !== uid);
const callCost = (h, uid) => (h.seen[uid] ? h.stake * 2 : h.stake);

const sortHand = (cs) => cs.sort((x, y) => y.r - x.r);

function startHand(p) {
  const [a, b] = p.members;
  p.dealer = p.dealer == null ? 0 : 1 - p.dealer;
  const deck = newDeck();
  p.hand = {
    no: p.played + 1,
    cards: { [a]: sortHand([deck.pop(), deck.pop(), deck.pop()]), [b]: sortHand([deck.pop(), deck.pop(), deck.pop()]) },
    seen: { [a]: false, [b]: false },
    put: { [a]: BOOT, [b]: BOOT },
    pot: BOOT * 2,
    stake: BOOT,
    dealer: p.members[p.dealer],
    turn: p.members[1 - p.dealer],
    status: 'playing',
    reveal: false,
    log: [{ t: 'boot', amt: BOOT }],
    result: null,
    startedAt: Date.now(),
  };
}

function finish(p, winner, reason) {
  const h = p.hand;
  const [a, b] = p.members;
  h.status = 'done';
  h.turn = null;
  const won = winner ? { [winner]: h.pot, [other(p, winner)]: 0 } : { [a]: h.pot / 2, [b]: h.pot / 2 };
  const net = { [a]: won[a] - h.put[a], [b]: won[b] - h.put[b] };
  for (const m of p.members) p.stats[m].chips += net[m];
  if (winner) p.stats[winner].wins++;
  p.played++;
  const ranks = h.reveal ? { [a]: evaluate(h.cards[a])[0], [b]: evaluate(h.cards[b])[0] } : null;
  h.result = { winner, reason, net, ranks };
  p.history.push({
    no: h.no, at: Date.now(), winner, reason, pot: h.pot, net, ranks,
    cards: h.reveal ? h.cards : null,
  });
  if (p.history.length > 1000) p.history.shift();
}

function showdown(p, reason) {
  const h = p.hand;
  const [a, b] = p.members;
  const c = compare(evaluate(h.cards[a]), evaluate(h.cards[b]));
  h.reveal = true;
  finish(p, c > 0 ? a : c < 0 ? b : null, reason);
}

function act(p, uid, type) {
  const h = p.hand;
  if (type === 'deal') {
    if (p.members.length < 2) throw new Error('Waiting for your friend to join');
    if (h && h.status === 'playing') throw new Error('A hand is already in progress');
    startHand(p);
    return;
  }
  if (!h || h.status !== 'playing') throw new Error('No hand in progress');
  if (type === 'see') {
    if (!h.seen[uid]) { h.seen[uid] = true; h.log.push({ u: uid, t: 'see' }); }
    return;
  }
  if (type === 'pack') {
    h.log.push({ u: uid, t: 'pack' });
    finish(p, other(p, uid), 'pack');
    return;
  }
  if (h.turn !== uid) throw new Error("It's not your turn");
  if (!['chaal', 'raise', 'show'].includes(type)) throw new Error('Unknown action');
  if (type === 'raise') {
    if (h.stake * 2 > MAX_STAKE) throw new Error('Stake limit reached');
    h.stake *= 2;
  }
  const amt = callCost(h, uid);
  h.put[uid] += amt;
  h.pot += amt;
  h.log.push({ u: uid, t: type, amt, stake: h.stake });
  if (type === 'show') return showdown(p, 'show');
  if (h.pot >= POT_LIMIT) return showdown(p, 'limit');
  h.turn = other(p, uid);
}

/* ------------------------------------------------------------------ */
/* Views (what each player is allowed to see)                         */
/* ------------------------------------------------------------------ */
const presence = new Map(); // partyId -> Map(uid -> socketCount)
const isOnline = (pid, uid) => (presence.get(pid)?.get(uid) || 0) > 0;

function view(p, uid) {
  const h = p.hand;
  let hand = null;
  if (h) {
    const opp = other(p, uid);
    const mine = h.seen[uid] || h.status === 'done' ? h.cards[uid] : null;
    const theirs = h.status === 'done' && h.reveal ? h.cards[opp] : null;
    hand = {
      no: h.no, pot: h.pot, stake: h.stake, turn: h.turn, dealer: h.dealer, seen: h.seen, put: h.put,
      status: h.status, result: h.result, logCount: h.log.length,
      log: h.log.slice(-14).map(({ full, ...e }) => (h.status === 'done' ? { ...e, full } : e)),
      myCards: mine, myRank: mine ? HAND_NAMES[evaluate(mine)[0]] : null,
      oppCards: theirs, oppRank: theirs ? HAND_NAMES[evaluate(theirs)[0]] : null,
    };
    if (p.bot && p.learning) {
      if (h.status === 'playing' && h.turn === uid) hand.coach = coach(h, uid, opp, getUser(opp).name, RULES);
      if (h.status === 'done') hand.review = h.log.filter((e) => e.u).map((e) => ({ u: e.u, t: e.t, amt: e.amt, full: e.full, adv: e.adv }));
    }
  }
  return {
    me: uid,
    rules: { ...RULES, handNames: HAND_NAMES },
    party: {
      id: p.id, createdAt: p.createdAt, played: p.played,
      members: p.members.map((m) => ({ ...publicUser(getUser(m)), online: isBot(m) || isOnline(p.id, m), ...p.stats[m] })),
      bot: p.bot || null,
      learning: !!p.learning,
      history: p.history.slice(-150),
    },
    hand,
  };
}

function partySummary(p, uid) {
  const opp = other(p, uid);
  const ou = opp && getUser(opp);
  return {
    id: p.id, played: p.played, createdAt: p.createdAt, bot: p.bot || null,
    lastAt: p.history.length ? p.history[p.history.length - 1].at : p.createdAt,
    me: p.stats[uid],
    opponent: ou ? { ...publicUser(ou), ...p.stats[opp] } : null,
  };
}

/* ------------------------------------------------------------------ */
/* HTTP API                                                           */
/* ------------------------------------------------------------------ */
const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '600kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function auth(req, res, next) {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const user = userFromToken(token);
  if (!user) return res.status(401).json({ error: 'Please sign in' });
  req.user = user;
  req.token = token;
  next();
}

app.post('/api/signup', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const name = String(req.body.name || '').trim().slice(0, 24) || username;
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username: 3–20 letters, numbers, _ or .' });
  if (password.length < 4) return res.status(400).json({ error: 'Password must be at least 4 characters' });
  if (findByUsername(username)) return res.status(409).json({ error: 'That username is taken' });
  const salt = crypto.randomBytes(16).toString('hex');
  const user = { id: rid(12), username, name, avatar: null, salt, hash: hashPw(password, salt), createdAt: Date.now() };
  db.users[user.id] = user;
  res.json({ token: newSession(user.id), user: publicUser(user) });
});

app.post('/api/login', (req, res) => {
  const user = findByUsername(String(req.body.username || '').trim());
  const password = String(req.body.password || '');
  const ok = user && crypto.timingSafeEqual(Buffer.from(hashPw(password, user.salt), 'hex'), Buffer.from(user.hash, 'hex'));
  if (!ok) return res.status(401).json({ error: 'Wrong username or password' });
  res.json({ token: newSession(user.id), user: publicUser(user) });
});

app.post('/api/logout', auth, (req, res) => {
  delete db.sessions[req.token];
  save();
  res.json({ ok: true });
});

app.get('/api/me', auth, (req, res) => {
  const parties = Object.values(db.parties)
    .filter((p) => p.members.includes(req.user.id))
    .map((p) => partySummary(p, req.user.id))
    .sort((a, b) => b.lastAt - a.lastAt);
  res.json({ user: publicUser(req.user), parties });
});

app.patch('/api/me', auth, (req, res) => {
  const u = req.user;
  if (typeof req.body.name === 'string') {
    const name = req.body.name.trim().slice(0, 24);
    if (!name) return res.status(400).json({ error: 'Name cannot be empty' });
    u.name = name;
  }
  if (req.body.avatar === null) u.avatar = null;
  else if (typeof req.body.avatar === 'string') {
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(req.body.avatar) || req.body.avatar.length > 400_000) {
      return res.status(400).json({ error: 'Image is too large or not supported' });
    }
    u.avatar = req.body.avatar;
  }
  save();
  for (const p of Object.values(db.parties)) if (p.members.includes(u.id)) broadcast(p.id);
  res.json({ user: publicUser(u) });
});

app.post('/api/parties', auth, (req, res) => {
  const uid = req.user.id;
  const botId = req.body.bot ? BOT_FOR_LEVEL[req.body.bot] : null;
  if (req.body.bot && !botId) return res.status(400).json({ error: 'Unknown bot level' });
  if (botId) {
    // One table per bot level, so the score against each bot keeps building up.
    const existing = Object.values(db.parties).find((p) => p.bot === req.body.bot && p.members[0] === uid);
    if (existing) {
      if (typeof req.body.learning === 'boolean') { existing.learning = req.body.learning; save(); }
      return res.json({ id: existing.id });
    }
  }
  const p = {
    id: rid(10), createdAt: Date.now(), createdBy: uid,
    members: botId ? [uid, botId] : [uid],
    stats: botId ? { [uid]: { chips: 0, wins: 0 }, [botId]: { chips: 0, wins: 0 } } : { [uid]: { chips: 0, wins: 0 } },
    played: 0, dealer: null, hand: null, history: [],
    ...(botId ? { bot: req.body.bot, learning: req.body.learning !== false } : {}),
  };
  db.parties[p.id] = p;
  save();
  res.json({ id: p.id });
});

app.post('/api/parties/:id/join', auth, (req, res) => {
  const p = db.parties[req.params.id];
  if (!p) return res.status(404).json({ error: 'This table does not exist' });
  const uid = req.user.id;
  if (!p.members.includes(uid)) {
    if (p.bot) return res.status(403).json({ error: 'This is a private practice table' });
    if (p.members.length >= 2) return res.status(403).json({ error: 'This table is private — it already has two players' });
    p.members.push(uid);
    p.stats[uid] = { chips: 0, wins: 0 };
    save();
    broadcast(p.id);
  }
  res.json({ ok: true });
});

app.get('/p/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

/* ------------------------------------------------------------------ */
/* Realtime                                                           */
/* ------------------------------------------------------------------ */
async function broadcast(pid) {
  const p = db.parties[pid];
  if (!p) return;
  const sockets = await io.in('p:' + pid).fetchSockets();
  for (const s of sockets) s.emit('state', view(p, s.data.uid));
}

const botTimers = new Map(); // partyId -> timeout
function scheduleBot(p) {
  const h = p.hand;
  if (!p.bot || !h || h.status !== 'playing' || !isBot(h.turn) || botTimers.has(p.id)) return;
  const botId = h.turn;
  const delay = process.env.BOT_FAST ? 5 : 900 + Math.random() * 900; // BOT_FAST is for automated tests
  botTimers.set(p.id, setTimeout(() => {
    botTimers.delete(p.id);
    const hand = p.hand;
    if (!hand || hand.status !== 'playing' || hand.turn !== botId) return;
    const human = other(p, botId);
    const d = decide(hand, botId, human, getUser(human).name, RULES);
    try {
      act(p, botId, d.type);
    } catch (e) {
      console.error('Bot move failed:', e.message);
      act(p, botId, 'chaal');
    }
    const e = hand.log[hand.log.length - 1];
    if (e.u === botId) { e.pub = d.pub; e.full = d.full; }
    save();
    broadcast(p.id);
    scheduleBot(p); // e.g. after looking at its cards it still has to bet
  }, delay));
}

function setPresence(pid, uid, delta) {
  if (!presence.has(pid)) presence.set(pid, new Map());
  const m = presence.get(pid);
  m.set(uid, Math.max(0, (m.get(uid) || 0) + delta));
}

io.use((socket, next) => {
  const user = userFromToken(socket.handshake.auth?.token);
  if (!user) return next(new Error('unauthorized'));
  socket.data.uid = user.id;
  socket.data.parties = new Set();
  next();
});

io.on('connection', (socket) => {
  const uid = socket.data.uid;
  const reply = (ack, payload) => typeof ack === 'function' && ack(payload);

  socket.on('join', (pid, ack) => {
    const p = db.parties[pid];
    if (!p || !p.members.includes(uid)) return reply(ack, { error: 'You are not part of this table' });
    if (!socket.data.parties.has(pid)) {
      socket.data.parties.add(pid);
      socket.join('p:' + pid);
      setPresence(pid, uid, +1);
    }
    reply(ack, { ok: true });
    broadcast(pid);
    scheduleBot(p);
  });

  socket.on('leave', (pid) => {
    if (!socket.data.parties.has(pid)) return;
    socket.data.parties.delete(pid);
    socket.leave('p:' + pid);
    setPresence(pid, uid, -1);
    broadcast(pid);
  });

  socket.on('act', ({ pid, type } = {}, ack) => {
    const p = db.parties[pid];
    if (!p || !p.members.includes(uid)) return reply(ack, { error: 'You are not part of this table' });
    const h = p.hand;
    const advice = p.bot && p.learning && h && h.status === 'playing' && h.turn === uid && type !== 'deal'
      ? coach(h, uid, other(p, uid), getUser(other(p, uid)).name, RULES) : null;
    try {
      act(p, uid, type);
    } catch (e) {
      return reply(ack, { error: e.message });
    }
    if (advice) {
      const e = p.hand.log[p.hand.log.length - 1];
      if (e.u === uid) e.adv = { type: advice.type, label: advice.label };
    }
    save();
    reply(ack, { ok: true });
    broadcast(pid);
    scheduleBot(p);
  });

  socket.on('settings', ({ pid, learning } = {}, ack) => {
    const p = db.parties[pid];
    if (!p || !p.members.includes(uid) || !p.bot) return reply(ack, { error: 'Not available here' });
    p.learning = !!learning;
    save();
    reply(ack, { ok: true });
    broadcast(pid);
  });

  socket.on('disconnect', () => {
    for (const pid of socket.data.parties) {
      setPresence(pid, uid, -1);
      broadcast(pid);
    }
  });
});

store.load().then((loaded) => {
  db = loaded;
  server.listen(PORT, () => console.log(`Teen Patti table running on http://localhost:${PORT} · storage: ${store.name}`));
}).catch((e) => {
  console.error('Could not load data:', e.message);
  process.exit(1);
});
