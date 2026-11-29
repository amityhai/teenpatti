'use strict';
// Persistence backends. The server keeps everything in memory and calls flush(db)
// after changes; each backend writes only what changed since the last flush.
//
//  - Supabase (when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set): one row per
//    user / session / party in tables tp_users, tp_sessions, tp_parties (see supabase/schema.sql).
//  - Local JSON file otherwise (DATA_DIR/db.json).
const fs = require('fs');
const path = require('path');

const KINDS = { users: 'tp_users', sessions: 'tp_sessions', parties: 'tp_parties' };
const empty = () => ({ users: {}, sessions: {}, parties: {} });

function fileStore(dir) {
  const file = path.join(dir, 'db.json');
  return {
    name: `file (${file})`,
    async load() {
      fs.mkdirSync(dir, { recursive: true });
      try { return { ...empty(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return empty(); }
    },
    async flush(db) {
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, file);
    },
  };
}

function supabaseStore(url, key) {
  const base = url.replace(/\/+$/, '') + '/rest/v1/';
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; // legacy JWT service_role key
  const written = { users: new Map(), sessions: new Map(), parties: new Map() };

  async function req(pathname, opts = {}) {
    const res = await fetch(base + pathname, { ...opts, headers: { ...headers, ...opts.headers } });
    if (!res.ok) throw new Error(`Supabase ${opts.method || 'GET'} ${pathname.split('?')[0]}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : res.json().catch(() => null);
  }

  return {
    name: `supabase (${url})`,
    async load() {
      const db = empty();
      for (const [kind, table] of Object.entries(KINDS)) {
        for (let offset = 0; ; offset += 1000) {
          const rows = await req(`${table}?select=id,data&order=id&limit=1000&offset=${offset}`);
          for (const r of rows) {
            db[kind][r.id] = r.data;
            written[kind].set(r.id, JSON.stringify(r.data));
          }
          if (rows.length < 1000) break;
        }
      }
      return db;
    },
    async flush(db) {
      for (const [kind, table] of Object.entries(KINDS)) {
        const seen = written[kind];
        const upserts = [];
        for (const [id, rec] of Object.entries(db[kind])) {
          const json = JSON.stringify(rec);
          if (seen.get(id) !== json) upserts.push({ id, data: rec, json });
        }
        const removed = [...seen.keys()].filter((id) => !(id in db[kind]));
        for (let i = 0; i < upserts.length; i += 200) {
          const chunk = upserts.slice(i, i + 200);
          await req(`${table}?on_conflict=id`, {
            method: 'POST',
            headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
            body: JSON.stringify(chunk.map(({ id, data }) => ({ id, data, updated_at: new Date().toISOString() }))),
          });
          for (const u of chunk) seen.set(u.id, u.json);
        }
        for (let i = 0; i < removed.length; i += 100) {
          const chunk = removed.slice(i, i + 100);
          await req(`${table}?id=in.(${chunk.map(encodeURIComponent).join(',')})`, { method: 'DELETE' });
          for (const id of chunk) seen.delete(id);
        }
      }
    },
  };
}

function createStore() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) return supabaseStore(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  return fileStore(process.env.DATA_DIR || path.join(__dirname, 'data'));
}

module.exports = { createStore };
