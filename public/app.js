'use strict';

/* ================================================================== */
/* State & helpers                                                    */
/* ================================================================== */
const S = {
  token: lsGet('tp_token'),
  me: null,
  parties: [],
  socket: null,
  pid: null,
  view: null,
  joinError: null,
  lastHandNo: null,
  lastMySeen: false,
  lastReveal: false,
  wasMyTurn: false,
};

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }

const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString();
const sign = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
const routePid = () => (location.pathname.match(/^\/p\/([A-Za-z0-9]+)/) || [])[1] || null;
const inviteLink = (pid) => `${location.origin}/p/${pid}`;

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 7) return `${d}d ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  exit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 17l-5-5 5-5M5 12h11"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15 17l5-5-5-5M20 12H9"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
  bot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><circle cx="9.5" cy="13" r="1" fill="currentColor"/><circle cx="14.5" cy="13" r="1" fill="currentColor"/></svg>',
  bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>',
  sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  muted: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>',
  arrow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
};

function hue(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function initials(name) { return esc(String(name || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()); }
function avatar(u, size = 36, online) {
  const inner = u?.avatar ? `<img src="${esc(u.avatar)}" alt="">` : initials(u?.name);
  const a = `<div class="avatar" style="--s:${size}px;--h:${hue(u?.id || u?.name)}">${inner}</div>`;
  if (online === undefined) return a;
  return `<div class="avatar-wrap">${a}<span class="presence ${online ? 'on' : ''}" title="${online ? 'Online' : 'Offline'}"></span></div>`;
}

function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(S.token ? { Authorization: 'Bearer ' + S.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.token && path !== '/login') { signOutLocal(); throw new Error('Session expired — please sign in again'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); Sound.play('coin'); toast('Link copied'); }
  catch { window.prompt('Copy this link', text); }
}

/* ================================================================== */
/* Boot & routing                                                     */
/* ================================================================== */
async function boot() {
  if (!S.token) return renderAuth();
  app.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const d = await api('/me');
    S.me = d.user; S.parties = d.parties;
  } catch { return renderAuth(); }
  connectSocket();
  const pid = routePid();
  pid ? openParty(pid) : renderHome();
}

window.addEventListener('popstate', () => {
  if (!S.me) return renderAuth();
  const pid = routePid();
  if (pid) openParty(pid, false); else exitParty(false);
});

document.addEventListener('click', (e) => {
  const menu = $('.menu');
  if (menu && !e.target.closest('.menu-anchor')) menu.remove();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); $('.menu')?.remove(); } });

// Subtle click for every button / toggle (game actions add their own sounds on top).
document.addEventListener('click', (e) => {
  const el = e.target.closest('button, .level, .switch-row, .learnbar, .table-row');
  if (el && !el.disabled && el.dataset.act !== 'mute') Sound.play('click');
});

function toggleMute(btn) {
  Sound.setMuted(!Sound.muted);
  btn.innerHTML = Sound.muted ? ICONS.muted : ICONS.sound;
  btn.classList.toggle('on', !Sound.muted);
  btn.title = btn.ariaLabel = `${Sound.muted ? 'Unmute' : 'Mute'} sounds`;
  btn.setAttribute('aria-pressed', Sound.muted);
  if (!Sound.muted) Sound.play('coin');
  toast(Sound.muted ? 'Sounds off' : 'Sounds on');
}

// Play sounds for whatever changed since the last state update.
function stateSounds(v) {
  const h = v.hand;
  const opp = v.party.members.find((m) => m.id !== v.me);
  const snap = {
    pid: v.party.id, no: h?.no ?? null, count: h?.logCount ?? 0, status: h?.status ?? null,
    myTurn: h?.status === 'playing' && h.turn === v.me, members: v.party.members.length,
  };
  const prev = S.snd;
  S.snd = snap;
  if (!prev || prev.pid !== snap.pid) return; // first load of a table: stay quiet
  if (snap.members > prev.members) Sound.play('join');
  if (!h) return;
  let delay = 0;
  if (snap.no !== prev.no) {
    Sound.play('deal');
    delay = 0.75;
  } else if (snap.count > prev.count) {
    const fresh = h.log.slice(-(snap.count - prev.count));
    for (const e of fresh) {
      const name = { see: 'flip', chaal: 'chaal', raise: 'raise', show: 'show', pack: 'pack' }[e.t];
      if (name) { Sound.play(name, delay); delay += 0.25; }
    }
  }
  if (snap.status === 'done' && prev.status === 'playing' && snap.no === prev.no) {
    const w = h.result.winner;
    Sound.play(w == null ? 'split' : w === v.me ? 'win' : 'lose', delay + (h.result.reason === 'pack' ? 0.15 : 0.45));
  } else if (snap.myTurn && !prev.myTurn) {
    Sound.play('turn', delay + 0.2);
  }
}

/* ================================================================== */
/* Auth                                                               */
/* ================================================================== */
function renderAuth(mode = 'login') {
  const invited = !!routePid();
  document.title = 'Teen Patti · Private Table';
  app.innerHTML = `
  <main class="auth">
    <div class="auth-card">
      <div class="auth-mark"><div class="fan"><i></i><i></i><i>♥&#xFE0E;</i></div></div>
      <h1>Teen Patti</h1>
      <p class="sub">A private table for two.</p>
      ${invited ? `<div class="invite-note">${ICONS.link.replace('<svg', '<svg width="18" height="18"')}<span>You've been invited to a table. Sign in or create an account to take your seat.</span></div>` : ''}
      <div class="tabs">
        <button data-mode="login" class="${mode === 'login' ? 'on' : ''}">Sign in</button>
        <button data-mode="signup" class="${mode === 'signup' ? 'on' : ''}">Create account</button>
      </div>
      <form id="auth-form" autocomplete="on">
        <label class="field"><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        ${mode === 'signup' ? '<label class="field"><span>Display name</span><input name="name" maxlength="24" placeholder="How your friend sees you"></label>' : ''}
        <label class="field"><span>Password</span><input name="password" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required></label>
        <div class="form-error" id="auth-err"></div>
        <button class="btn primary block" type="submit">${mode === 'signup' ? 'Create account' : 'Sign in'}</button>
      </form>
    </div>
  </main>`;
  app.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => renderAuth(b.dataset.mode));
  $('#auth-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const d = await api(mode === 'signup' ? '/signup' : '/login', { method: 'POST', body: f });
      S.token = d.token; lsSet('tp_token', d.token);
      boot();
    } catch (err) {
      $('#auth-err').textContent = err.message;
      btn.disabled = false;
    }
  };
  $('#auth-form input').focus();
}

async function logout() {
  try { await api('/logout', { method: 'POST' }); } catch {}
  signOutLocal();
  history.pushState(null, '', '/');
  renderAuth();
  toast('Signed out');
}

function signOutLocal() {
  S.token = null; lsSet('tp_token', null);
  S.me = null; S.parties = []; S.pid = null; S.view = null;
  if (S.socket) { S.socket.disconnect(); S.socket = null; }
}

/* ================================================================== */
/* Socket                                                             */
/* ================================================================== */
function connectSocket() {
  if (S.socket) return;
  const s = io({ auth: { token: S.token } });
  S.socket = s;
  s.on('connect', () => { setConn(true); if (S.pid) joinRoom(); });
  s.on('disconnect', () => setConn(false));
  s.on('connect_error', (e) => {
    if (e.message === 'unauthorized') { signOutLocal(); renderAuth(); }
    else setConn(false);
  });
  s.on('state', (v) => {
    if (v.party.id !== S.pid) return;
    S.view = v;
    stateSounds(v);
    renderParty();
  });
}

function setConn(ok) {
  let el = $('.conn');
  if (ok || !S.me) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.className = 'conn'; el.textContent = 'Reconnecting…'; document.body.appendChild(el); }
}

function joinRoom() {
  S.socket.emit('join', S.pid, (r) => {
    if (r?.error) { S.joinError = r.error; renderParty(); }
  });
}

function act(type) {
  if (!S.socket?.connected) return toast('Not connected', true);
  S.socket.emit('act', { pid: S.pid, type }, (r) => { if (r?.error) { Sound.play('error'); toast(r.error, true); } });
}

/* ================================================================== */
/* Shared chrome                                                      */
/* ================================================================== */
function topbar({ title, subtitle, back } = {}) {
  return `
  <header class="topbar">
    ${back ? `<button class="icon-btn" data-act="exit" title="Back to tables" aria-label="Back">${ICONS.back}</button>` : ''}
    <div class="title">
      ${title ? `<div class="brand">${title}</div>${subtitle ? `<small>${subtitle}</small>` : ''}` : `<div class="brand">Teen Patti <span class="suit">♠&#xFE0E;</span></div>`}
    </div>
    <button class="icon-btn ${Sound.muted ? '' : 'on'}" data-act="mute" title="${Sound.muted ? 'Unmute' : 'Mute'} sounds" aria-label="${Sound.muted ? 'Unmute' : 'Mute'} sounds" aria-pressed="${Sound.muted}">${Sound.muted ? ICONS.muted : ICONS.sound}</button>
    <button class="icon-btn" data-act="refresh" title="Refresh" aria-label="Refresh">${ICONS.refresh}</button>
    <div class="menu-anchor">
      <button class="me-btn" data-act="menu" aria-label="Account menu">${avatar(S.me, 34)}</button>
    </div>
  </header>`;
}

function bindChrome() {
  app.querySelectorAll('[data-act]').forEach((el) => {
    const a = el.dataset.act;
    if (a === 'exit') el.onclick = () => exitParty();
    if (a === 'refresh') el.onclick = () => refresh(el);
    if (a === 'mute') el.onclick = () => toggleMute(el);
    if (a === 'menu') el.onclick = (e) => { e.stopPropagation(); toggleMenu(el.parentElement); };
  });
}

function toggleMenu(anchor) {
  const existing = $('.menu', anchor);
  if (existing) return existing.remove();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = `
    <div class="who"><b>${esc(S.me.name)}</b><span>@${esc(S.me.username)}</span></div>
    <button data-m="profile">${ICONS.user} Edit profile</button>
    <button data-m="refresh">${ICONS.refresh} Refresh</button>
    ${S.pid ? `${S.view?.party.bot ? '' : `<button data-m="invite">${ICONS.link} Copy table link</button>`}<button data-m="exit">${ICONS.exit} Exit table</button>` : ''}
    <button data-m="logout" class="danger">${ICONS.logout} Log out</button>`;
  m.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    m.remove();
    ({ profile: openProfile, refresh: () => refresh($('[data-act=refresh]')), invite: () => copyText(inviteLink(S.pid)), exit: () => exitParty(), logout })[b.dataset.m]?.();
  };
  anchor.appendChild(m);
}

async function refresh(btn) {
  if (btn) { btn.classList.remove('spin'); void btn.offsetWidth; btn.classList.add('spin'); }
  try {
    const d = await api('/me');
    S.me = d.user; S.parties = d.parties;
  } catch (e) { return toast(e.message, true); }
  if (!S.socket?.connected) S.socket?.connect();
  if (S.pid) { S.joinError = null; joinRoom(); } else renderHome();
}

/* ================================================================== */
/* Home                                                               */
/* ================================================================== */
function renderHome() {
  document.title = 'Teen Patti · Private Table';
  const rows = S.parties.map((p) => {
    const o = p.opponent;
    const chips = p.me?.chips || 0;
    return `
    <button class="table-row" data-pid="${p.id}">
      ${o ? avatar(o, 44) : `<div class="avatar" style="--s:44px;--h:40">?</div>`}
      <div class="info">
        <b>${o ? `You vs ${esc(o.name)}` : 'Waiting for your friend'}${p.bot ? ` <span class="lvl lvl-${p.bot}">${LEVELS[p.bot].label}</span>` : ''}</b>
        <span>${p.bot ? 'Practice · ' : ''}${p.played} game${p.played === 1 ? '' : 's'} · ${o ? `${p.me.wins}–${o.wins}` : 'share the link to invite'} · ${timeAgo(p.lastAt)}</span>
      </div>
      <div class="score"><b class="${sign(chips)}">${fmt(chips)}</b><span>chips</span></div>
      <span class="muted">${ICONS.arrow}</span>
    </button>`;
  }).join('');

  app.innerHTML = `
  ${topbar()}
  <main class="wrap narrow">
    <div class="home-head">
      <div><h1>Your tables</h1><p>Hello, ${esc(S.me.name)}. Each table is private to you and one friend.</p></div>
      <div class="head-btns">
        <button class="btn" id="play-bot">${ICONS.bot.replace('<svg', '<svg width="17" height="17"')} Play vs bot</button>
        <button class="btn primary" id="new-table">${ICONS.plus.replace('<svg', '<svg width="16" height="16"')} New table</button>
      </div>
    </div>
    ${rows ? `<div class="tables">${rows}</div>` : `
      <div class="empty">
        <h3>No tables yet</h3>
        <p>Create a table and send the link to a friend, or practise against a bot. Every hand you play is kept here.</p>
      </div>`}
  </main>`;
  bindChrome();
  $('#new-table').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const { id } = await api('/parties', { method: 'POST' });
      openParty(id);
    } catch (err) { toast(err.message, true); e.currentTarget.disabled = false; }
  };
  app.querySelectorAll('[data-pid]').forEach((b) => b.onclick = () => openParty(b.dataset.pid));
  $('#play-bot').onclick = openBotPicker;
}

const LEVELS = {
  easy: { label: 'Easy', name: 'Rookie', text: 'Plays by gut. Calls too much, bluffs by accident, rarely folds.' },
  medium: { label: 'Medium', name: 'Ace', text: 'Weighs hand strength against the price, with a little unpredictability.' },
  hard: { label: 'Hard', name: 'Maestro', text: 'Reads your betting, picks its moment to look, and sometimes bluffs or slow-plays.' },
};

function openBotPicker() {
  let level = 'medium';
  let learning = true;
  const root = $('#modal-root');
  root.innerHTML = `
  <div class="modal-bg">
    <div class="modal">
      <h2>Play vs bot</h2>
      <div class="levels">
        ${Object.entries(LEVELS).map(([k, l]) => `
          <button type="button" class="level ${k === level ? 'on' : ''}" data-level="${k}">
            <span class="lvl lvl-${k}">${l.label}</span>
            <b>${l.name}</b>
            <span class="muted">${l.text}</span>
          </button>`).join('')}
      </div>
      <label class="switch-row">
        <span><b>Learning mode</b><small>Explains each bot move and suggests yours, with reasons.</small></span>
        <input type="checkbox" id="learn" checked><i class="switch"></i>
      </label>
      <p class="fine">Bots only know their own cards and your public bets, never your cards.</p>
      <div class="modal-actions">
        <button type="button" class="btn ghost" id="bp-cancel">Cancel</button>
        <button type="button" class="btn primary" id="bp-go">Start playing</button>
      </div>
    </div>
  </div>`;
  root.querySelectorAll('.level').forEach((b) => b.onclick = () => {
    level = b.dataset.level;
    root.querySelectorAll('.level').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#learn').onchange = (e) => { learning = e.target.checked; };
  $('.modal-bg').onclick = (e) => { if (e.target.classList.contains('modal-bg')) closeModal(); };
  $('#bp-cancel').onclick = closeModal;
  $('#bp-go').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const { id } = await api('/parties', { method: 'POST', body: { bot: level, learning } });
      closeModal();
      openParty(id);
    } catch (err) { toast(err.message, true); e.currentTarget.disabled = false; }
  };
}

function setLearning(on) {
  S.socket?.emit('settings', { pid: S.pid, learning: on }, (r) => { if (r?.error) toast(r.error, true); });
}

/* ================================================================== */
/* Party                                                              */
/* ================================================================== */
async function openParty(pid, push = true) {
  if (S.pid && S.pid !== pid) S.socket?.emit('leave', S.pid);
  if (push && location.pathname !== `/p/${pid}`) history.pushState(null, '', `/p/${pid}`);
  S.pid = pid; S.view = null; S.joinError = null; S.lastHandNo = null; S.snd = null;
  app.innerHTML = `${topbar({ title: 'Table', back: true })}<div class="loading">Taking your seat…</div>`;
  bindChrome();
  try {
    await api(`/parties/${pid}/join`, { method: 'POST' });
  } catch (e) {
    S.joinError = e.message;
    return renderParty();
  }
  connectSocket();
  if (S.socket.connected) joinRoom();
}

async function exitParty(push = true) {
  if (S.pid) S.socket?.emit('leave', S.pid);
  S.pid = null; S.view = null; S.joinError = null;
  if (push) history.pushState(null, '', '/');
  try { const d = await api('/me'); S.me = d.user; S.parties = d.parties; } catch {}
  renderHome();
}

const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const VS = '︎';

function cardHTML(c, i) {
  if (c === 'ghost') return `<div class="card ghost" style="--i:${i}"></div>`;
  if (!c) return `<div class="card back" style="--i:${i}"></div>`;
  const r = RANK[c.r] || c.r, s = SUIT[c.s] + VS;
  return `<div class="card ${c.s === 'h' || c.s === 'd' ? 'red' : ''}" style="--i:${i}">
    <span class="c-tl">${r}<small>${s}</small></span><span class="c-mid">${s}</span><span class="c-br">${r}<small>${s}</small></span></div>`;
}
const miniCards = (cards) => cards.map((c) => `<span class="${c.s === 'h' || c.s === 'd' ? 'r' : ''}">${RANK[c.r] || c.r}${SUIT[c.s]}${VS}</span>`).join(' ');

function renderParty() {
  if (S.joinError) {
    document.title = 'Teen Patti · Private Table';
    app.innerHTML = `${topbar({ title: 'Table', back: true })}
      <main class="wrap narrow"><div class="empty" style="margin-top:24px">
        <h3>Can't open this table</h3><p>${esc(S.joinError)}</p>
        <p style="margin-top:18px"><button class="btn" data-act="exit">Back to your tables</button></p>
      </div></main>`;
    return bindChrome();
  }
  const v = S.view;
  if (!v) return;
  const { party: p, hand: h, rules } = v;
  const me = p.members.find((m) => m.id === v.me);
  const opp = p.members.find((m) => m.id !== v.me);
  S.me = { ...S.me, name: me.name, avatar: me.avatar };
  const nameOf = (id) => (id === v.me ? 'You' : opp?.name || 'Friend');

  const myTurn = h?.status === 'playing' && h.turn === v.me;
  document.title = (myTurn ? '● Your turn · ' : '') + 'Teen Patti';
  if (myTurn && !S.wasMyTurn) navigator.vibrate?.(25);
  S.wasMyTurn = myTurn;

  // Animation flags
  const newHand = h && h.no !== S.lastHandNo && h.status === 'playing' && S.lastHandNo !== null;
  const firstRender = S.lastHandNo === null;
  const mySeenNow = !!h?.myCards;
  const flipMine = h && mySeenNow && !S.lastMySeen && !firstRender && !newHand;
  const revealNow = !!h?.oppCards;
  const flipOpp = revealNow && !S.lastReveal && !firstRender;
  S.lastHandNo = h ? h.no : 0; S.lastMySeen = mySeenNow; S.lastReveal = revealNow;

  const isBot = !!p.bot;
  const subtitle = opp ? `${isBot ? `${LEVELS[p.bot].label} bot · ` : `You vs ${esc(opp.name)} · `}${p.played} game${p.played === 1 ? '' : 's'}` : 'Waiting for your friend';
  const learn = isBot && p.learning;

  app.innerHTML = `
  ${topbar({ title: opp ? `vs ${esc(opp.name)}` : 'New table', subtitle, back: true })}
  <main class="wrap">
    <div class="party">
      <section>
        ${scoreboard(me, opp, p)}
        ${isBot ? learnBar(p) : ''}
        <div class="felt">${opp ? tableHTML(v, me, opp, { newHand, flipMine, flipOpp, nameOf }) : inviteHTML(p)}</div>
        ${learn ? coachHTML(v, opp, nameOf) : ''}
        ${h?.status === 'playing' && !(learn && lastBotNote(h, opp)) ? `<div class="log">${logLine(h.log[h.log.length - 1], nameOf, h)}</div>` : ''}
        ${opp ? actionsHTML(v, rules) : ''}
      </section>
      <aside class="side">
        ${learn && h?.status === 'done' && h.review ? reviewHTML(h, v.me, opp, nameOf) : ''}
        ${historyHTML(p, v.me, nameOf, rules)}
        ${rulesHTML(rules)}
      </aside>
    </div>
  </main>`;
  bindChrome();
  app.querySelectorAll('[data-a]').forEach((b) => b.onclick = () => act(b.dataset.a));
  $('#learn-toggle')?.addEventListener('change', (e) => setLearning(e.target.checked));
  if (learn && h?.coach) $(`[data-a="${h.coach.type}"]`)?.classList.add('suggest');
  $('#copy-link')?.addEventListener('click', () => copyText(inviteLink(p.id)));
  $('#share-link')?.addEventListener('click', () => navigator.share({ title: 'Teen Patti', text: 'Join my Teen Patti table', url: inviteLink(p.id) }).catch(() => {}));
}

function scoreboard(me, opp, p) {
  const block = (u, right) => u ? `
    <div class="sb-player ${right ? 'right' : ''}">
      ${avatar(u, 38, u.online)}
      <div class="meta"><b>${u.id === S.view.me ? 'You' : esc(u.name)}</b><span>${u.wins} win${u.wins === 1 ? '' : 's'}</span></div>
      <div class="sb-chips ${sign(u.chips)}" style="margin-${right ? 'right' : 'left'}:auto">${fmt(u.chips)}</div>
    </div>` : `<div class="sb-player right"><div class="avatar" style="--s:38px">?</div><div class="meta"><b>Empty seat</b><span>Invite a friend</span></div></div>`;
  return `<div class="scoreboard">${block(me)}<div class="sb-mid"><b>${p.played}</b><span>Games</span></div>${block(opp, true)}</div>`;
}

function inviteHTML(p) {
  const link = inviteLink(p.id);
  return `
  <div class="invite">
    <div class="cards">${[0, 1, 2].map((i) => cardHTML(null, i)).join('')}</div>
    <h2>Invite your friend</h2>
    <p>Send this link. The first person to open it takes the other seat — after that, the table is locked to just the two of you.</p>
    <div class="link-box"><code>${esc(link)}</code><button class="btn primary" id="copy-link">Copy</button></div>
    ${navigator.share ? '<button class="btn ghost" id="share-link">Share…</button>' : ''}
  </div>`;
}

function seatTag(h, uid) {
  if (!h) return 'Ready';
  if (h.status === 'done') {
    const r = h.result;
    if (r.reason === 'pack' && r.winner !== uid) return 'Packed';
    return r.winner === uid ? '<em>Winner</em>' : r.winner == null ? 'Split' : 'Lost';
  }
  const parts = [h.seen[uid] ? 'Seen' : 'Blind', `in ${h.put[uid]}`];
  if (h.dealer === uid) parts.push('Dealer');
  if (h.turn === uid) parts.unshift('<em>Turn</em>');
  return parts.join(' · ');
}

function tableHTML(v, me, opp, { newHand, flipMine, flipOpp, nameOf }) {
  const h = v.hand;
  const oppPacked = h?.status === 'done' && h.result.reason === 'pack' && h.result.winner === me.id;
  const mePacked = h?.status === 'done' && h.result.reason === 'pack' && h.result.winner === opp.id;
  const oppCards = !h ? ['ghost', 'ghost', 'ghost'] : h.oppCards || [null, null, null];
  const myCards = !h ? ['ghost', 'ghost', 'ghost'] : h.myCards || [null, null, null];

  let center;
  if (!h) {
    center = `<div class="pot-label">Table ready</div><div class="result-title">Shall we?</div><div class="result-sub">Boot is ${v.rules.boot} chips each. Deal to begin.</div>`;
  } else if (h.status === 'done') {
    const r = h.result;
    const title = r.winner == null ? 'Split pot' : r.winner === v.me ? 'You win' : `${esc(opp.name)} wins`;
    let sub;
    if (r.reason === 'pack') sub = `${r.winner === v.me ? esc(opp.name) : 'You'} packed`;
    else {
      const a = r.ranks[r.winner || v.me], b = r.ranks[r.winner ? (r.winner === v.me ? opp.id : v.me) : opp.id];
      const names = v.rules.handNames;
      sub = (r.reason === 'limit' ? 'Pot limit reached · ' : 'Show · ') + (r.winner == null ? `Both ${names[a]}` : `${names[a]} beats ${names[b]}`);
    }
    const net = r.net[v.me];
    center = `<div class="result-title">${title}</div><div class="result-sub">${sub}</div><div class="chip-pill">Pot ${h.pot} · <span class="${sign(net)}">${fmt(net)}</span></div>`;
  } else {
    const myTurn = h.turn === v.me;
    center = `<div class="pot-label">Pot</div><div class="pot">${h.pot.toLocaleString()}</div>
      <div class="pot-meta">Stake ${h.stake} · Hand #${h.no}</div>
      <div class="status-line">${myTurn ? '<span style="color:var(--gold-2)">Your move</span>' : `Waiting for ${esc(opp.name)}…`}</div>`;
  }

  const cls = (packed, flip) => ['cards', newHand ? 'deal' : '', flip ? 'flip' : '', packed ? 'packed' : ''].join(' ');
  return `
    <div class="seat ${h?.turn === opp.id ? 'turn' : ''}">
      <div class="seat-info">${avatar(opp, 34, opp.online)}<div><div class="nm">${esc(opp.name)}</div><div class="tag">${seatTag(h, opp.id)}</div></div></div>
      <div class="${cls(oppPacked, flipOpp)}" style="--d:0ms">${oppCards.map(cardHTML).join('')}</div>
      <div class="rank-label">${h?.oppRank ? esc(h.oppRank) : ''}</div>
    </div>
    <div class="center">${center}</div>
    <div class="seat ${h?.turn === me.id ? 'turn' : ''}">
      <div class="rank-label">${h?.myRank ? esc(h.myRank) : ''}</div>
      <div class="${cls(mePacked, flipMine)}" style="--d:45ms">${myCards.map(cardHTML).join('')}</div>
      <div class="seat-info">${avatar(me, 34, true)}<div><div class="nm">You</div><div class="tag">${seatTag(h, me.id)}</div></div></div>
    </div>`;
}

function actionsHTML(v, rules) {
  const h = v.hand;
  if (!h || h.status === 'done') {
    return `<div class="actions"><button class="btn primary wide" data-a="deal">${h ? 'Deal next hand' : 'Deal cards'}</button></div>`;
  }
  const me = v.me;
  const myTurn = h.turn === me;
  const seen = h.seen[me];
  const call = seen ? h.stake * 2 : h.stake;
  const canRaise = h.stake * 2 <= rules.maxStake;
  const raise = seen ? h.stake * 4 : h.stake * 2;
  const d = myTurn ? '' : 'disabled';
  return `
  <div class="actions">
    <button class="btn danger" data-a="pack">Pack<span class="amt">fold</span></button>
    ${seen ? '' : '<button class="btn" data-a="see">See<span class="amt">cards</span></button>'}
    <button class="btn" data-a="show" ${d}>Show<span class="amt">${call}</span></button>
    <button class="btn" data-a="raise" ${myTurn && canRaise ? '' : 'disabled'}>Raise<span class="amt">${canRaise ? raise : 'max'}</span></button>
    <button class="btn primary" data-a="chaal" ${d}>${seen ? 'Chaal' : 'Blind'}<span class="amt">${call}</span></button>
  </div>`;
}

function logLine(e, nameOf) {
  if (!e) return '';
  const n = esc(nameOf(e.u));
  switch (e.t) {
    case 'boot': return `New hand · boot ${e.amt} each`;
    case 'see': return `${n} ${e.u === S.view.me ? 'saw your' : 'saw their'} cards`;
    case 'chaal': return `${n} played ${e.amt}`;
    case 'raise': return `${n} raised · paid ${e.amt}`;
    case 'show': return `${n} asked for a show`;
    case 'pack': return `${n} packed`;
    default: return '';
  }
}

function historyHTML(p, meId, nameOf, rules) {
  const items = [...p.history].reverse().map((g) => {
    const net = g.net[meId];
    const title = g.winner == null ? 'Split pot' : g.winner === meId ? 'You won' : `${esc(nameOf(g.winner))} won`;
    let detail;
    if (g.reason === 'pack') detail = `${esc(nameOf(Object.keys(g.net).find((id) => id !== g.winner)))} packed`;
    else {
      const oppId = Object.keys(g.net).find((id) => id !== meId);
      detail = `<span class="mini">${miniCards(g.cards[meId])}</span> vs <span class="mini">${miniCards(g.cards[oppId])}</span>`;
    }
    return `<li class="h-row">
      <div class="h-no">#${g.no}</div>
      <div class="h-main"><b>${title}</b><span>${detail}</span><span>${g.reason === 'pack' ? 'Pack' : g.reason === 'limit' ? 'Pot limit' : 'Show'} · pot ${g.pot} · ${timeAgo(g.at)}</span></div>
      <div class="h-net ${sign(net)}">${fmt(net)}</div>
    </li>`;
  }).join('');
  return `
  <div class="panel">
    <div class="panel-head"><h3>History</h3><span>${p.played} played</span></div>
    ${items ? `<ul class="history">${items}</ul>` : '<div class="h-empty">Hands you play will appear here.</div>'}
  </div>`;
}

function rulesHTML(rules) {
  return `
  <details class="panel">
    <summary class="panel-head"><h3>How to play</h3><span class="chev">${ICONS.chev}</span></summary>
    <div class="rules">
      <p>Both players put in a <b>boot of ${rules.boot}</b>. You start <b>blind</b>; tap <b>See</b> to look at your cards.</p>
      <p>Blind players bet the stake; seen players bet <b>double</b>. <b>Raise</b> doubles the stake. <b>Show</b> pays the bet and compares hands. <b>Pack</b> folds.</p>
      <p>When the pot reaches ${rules.potLimit}, cards are shown automatically.</p>
    </div>
    ${rankingsHTML()}
  </details>`;
}

// Hand rankings, best to worst, with example hands (strongest examples first, weakest last).
const RANKINGS = [
  ['Trail', 'Three cards of the same rank', [['Ah As Ac', 'Kh Kd Kc'], '2d 2h 2s']],
  ['Pure sequence', 'Three in a row, all the same suit', [['Ad Kd Qd', 'Ad 2d 3d', 'Kd Qd Jd'], '4d 3d 2d']],
  ['Sequence', 'Three in a row, mixed suits', [['As Kh Qd', 'Ah 2c 3s', 'Ks Qd Jc'], '4c 3s 2c']],
  ['Color', 'Three of the same suit, not in a row', [['Ad Kd Jd', 'Ac Kc 10c'], '5d 3d 2d']],
  ['Pair', 'Two cards of the same rank', [['Ac Ad Ks', 'As Ac Qs'], '2h 2s 3s']],
  ['High card', 'None of the above; highest card wins', [['As Ks Jc', 'Ad Kh 10c'], '5h 3d 2s']],
];

function rankHand(code) {
  return `<span class="mini-hand">${code.split(' ').map((c) => {
    const r = c.slice(0, -1), su = c.slice(-1);
    return `<span class="mc ${su === 'h' || su === 'd' ? 'red' : ''}"><b>${r}</b><i>${SUIT[su]}${VS}</i></span>`;
  }).join('')}</span>`;
}

function rankingsHTML() {
  return `
  <div class="rankings">
    <p class="rk-intro">Highest hand wins. Ranking from high to low:</p>
    ${RANKINGS.map(([name, desc, [best, worst]], i) => `
      <div class="rk">
        <div class="rk-head"><span class="rk-no">${i + 1}</span><b>${name}</b><span>${desc}</span></div>
        <div class="rk-row">${best.map(rankHand).join('')}<span class="rk-dots"></span>${rankHand(worst)}</div>
      </div>`).join('')}
    <p class="rk-note">Within the same type, higher cards win (A is high). A‑K‑Q is the top run and A‑2‑3 is second. Identical hands split the pot.</p>
  </div>`;
}

/* ================================================================== */
/* Learning mode                                                      */
/* ================================================================== */
function learnBar(p) {
  return `
  <label class="learnbar">
    <span class="lb-icon">${ICONS.bulb}</span>
    <span><b>Learning mode</b><small>${p.learning ? 'Coach tips and bot reasoning are on' : 'Turn on to see why the bot plays and what you should do'}</small></span>
    <input type="checkbox" id="learn-toggle" ${p.learning ? 'checked' : ''}><i class="switch"></i>
  </label>`;
}

// The bot's most recent move this hand, if it came after the human's last move.
function lastBotNote(h, opp) {
  for (let i = h.log.length - 1; i >= 0; i--) {
    const e = h.log[i];
    if (!e.u) return null;
    if (e.u === opp.id) return e.pub ? e : null;
    if (e.t !== 'see') return null;
  }
  return null;
}

const ACT_TEXT = { see: 'Looked at cards', chaal: 'Chaal', raise: 'Raised', show: 'Show', pack: 'Packed' };
const actText = (e) => `${ACT_TEXT[e.t] || e.t}${e.amt ? ` · ${e.amt}` : ''}`;

function coachHTML(v, opp) {
  const h = v.hand;
  if (!h || h.status !== 'playing') return '';
  const note = lastBotNote(h, opp);
  const botBox = note ? `
    <div class="coach bot-why">
      <div class="coach-head">${avatar(opp, 22)}<span><b>${esc(opp.name)}</b> · ${esc(actText(note))}</span></div>
      <p>${esc(note.pub)}</p>
    </div>` : '';
  let mine = '';
  if (h.coach) {
    const c = h.coach;
    mine = `
    <div class="coach">
      <div class="coach-head"><span class="coach-badge">${ICONS.bulb}</span><span>Coach suggests <b>${esc(c.label)}${c.amount ? ` · ${c.amount}` : ''}</b></span></div>
      <ul>${c.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
    </div>`;
  } else if (h.turn === opp.id) {
    mine = `<div class="coach quiet"><span class="dots"><i></i><i></i><i></i></span> ${esc(opp.name)} is thinking…</div>`;
  }
  return `<div class="coach-wrap">${botBox}${mine}</div>`;
}

function reviewHTML(h, meId, opp, nameOf) {
  const rows = h.review.map((e) => {
    const isMe = e.u === meId;
    let body = '';
    if (isMe && e.adv) {
      const agreed = e.adv.type === e.t;
      body = `<span class="match ${agreed ? 'ok' : ''}">${agreed ? 'Matches the coach' : `Coach suggested: ${esc(e.adv.label)}`}</span>`;
    } else if (!isMe && e.full) body = `<p>${esc(e.full)}</p>`;
    return `<li class="rv ${isMe ? 'me' : ''}"><div class="rv-head"><b>${isMe ? 'You' : esc(opp.name)}</b> <span>${esc(actText(e))}</span></div>${body}</li>`;
  }).join('');
  return `
  <div class="panel">
    <div class="panel-head"><h3>Hand review</h3><span>#${h.no}</span></div>
    <ol class="review">${rows}</ol>
  </div>`;
}

/* ================================================================== */
/* Profile                                                            */
/* ================================================================== */
function closeModal() { $('#modal-root').innerHTML = ''; }

function openProfile() {
  let pending = S.me.avatar; // data URL or null
  const root = $('#modal-root');
  root.innerHTML = `
  <div class="modal-bg">
    <form class="modal" id="profile-form">
      <h2>Your profile</h2>
      <div class="profile-pic">
        <div id="pp-preview">${avatar({ ...S.me, avatar: pending }, 76)}</div>
        <div class="btns">
          <label class="btn">Change photo<input type="file" accept="image/*" id="pp-file" hidden></label>
          <button type="button" class="btn ghost" id="pp-remove">Remove</button>
        </div>
      </div>
      <label class="field"><span>Display name</span><input name="name" maxlength="24" value="${esc(S.me.name)}" required></label>
      <label class="field"><span>Username</span><input value="@${esc(S.me.username)}" disabled></label>
      <div class="form-error" id="pp-err"></div>
      <div class="modal-actions">
        <button type="button" class="btn ghost" id="pp-cancel">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </div>
    </form>
  </div>`;
  const preview = () => { $('#pp-preview').innerHTML = avatar({ ...S.me, avatar: pending }, 76); };
  $('.modal-bg').onclick = (e) => { if (e.target.classList.contains('modal-bg')) closeModal(); };
  $('#pp-cancel').onclick = closeModal;
  $('#pp-remove').onclick = () => { pending = null; preview(); };
  $('#pp-file').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { pending = await resizeImage(file); preview(); }
    catch { $('#pp-err').textContent = 'Could not read that image'; }
  };
  $('#profile-form').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const d = await api('/me', { method: 'PATCH', body: { name: e.target.name.value, avatar: pending } });
      S.me = d.user;
      closeModal();
      toast('Profile updated');
      if (!S.pid) renderHome();
    } catch (err) { $('#pp-err').textContent = err.message; btn.disabled = false; }
  };
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 256, c = document.createElement('canvas');
      c.width = c.height = size;
      const m = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

boot();
