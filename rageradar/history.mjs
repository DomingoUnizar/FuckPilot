// Long-term dedupe memory, kept on the data branch as history.json. Independent of the working records
// (db.json), which are pruned: a post seen once is never sent to the model again, and a story published once is
// never published again from a repost, however long ago.
//   seen  every post key ever fetched → day first seen        (pruned after SEEN_DAYS)
//   fp    every post that passed the pre-filter → fingerprint, status and event it belongs to
// Statuses: c candidate (waiting/backlog) · r rejected · i incident (published/pool/gone) · d duplicate of `e`.
import fs from 'node:fs';
import path from 'node:path';
import { relation, sameEvent } from './fingerprint.mjs';

const SEEN_DAYS = 400;
const FP_MAX = 150000;
const ANCHOR_FANOUT = 60; // anchors shared by more posts than this are too common to identify an event
export const dayOf = (ms) => Math.floor(ms / 86400000);

// compact row: [status, day, sim, links, self, anchors, lang, words, event, agents, summarySim, itemId, sim1]
const pack = (f) => [f.status, f.day, f.sim, f.links, f.self, f.anchors, f.lang, f.words, f.event || null, f.agents || [], f.summarySim || '', f.id || null, f.sim1 || ''];
const unpack = (key, r) => ({ key, status: r[0], day: r[1], sim: r[2], links: r[3], self: r[4], anchors: r[5], lang: r[6], words: r[7], event: r[8], agents: r[9], summarySim: r[10], id: r[11], sim1: r[12] || '' });

export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export function openHistory(file) {
  let data = { v: 1, seen: {}, fp: {} };
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const fp = new Map(Object.entries(data.fp || {}).map(([k, r]) => [k, unpack(k, r)]));
  const seen = new Map(Object.entries(data.seen || {}));
  const bySelf = new Map();
  const byLink = new Map();
  const byBand = new Map();
  const byAnchor = new Map();
  const push = (map, k, v) => { const l = map.get(k); if (l) { if (l.length < ANCHOR_FANOUT * 2) l.push(v); } else map.set(k, [v]); };
  const index = (f) => {
    bySelf.set(f.self, f.key);
    for (const l of f.links) push(byLink, l, f.key);
    if (f.sim) for (let b = 0; b < 4; b++) push(byBand, `${b}:${f.sim.slice(b * 4, b * 4 + 4)}`, f.key);
    if (f.sim1) for (let b = 0; b < 4; b++) push(byBand, `w${b}:${f.sim1.slice(b * 4, b * 4 + 4)}`, f.key);
    for (const a of f.anchors) push(byAnchor, a, f.key);
  };
  fp.forEach(index);

  /** The entry an event resolves to (follows duplicate links). */
  const root = (f) => { let x = f; for (let i = 0; i < 5 && x?.status === 'd' && x.event && fp.get(x.event); i++) x = fp.get(x.event); return x; };

  return {
    get size() { return { seen: seen.size, fp: fp.size }; },
    hasSeen: (key) => seen.has(key),
    markSeen: (key, day) => { if (!seen.has(key)) seen.set(key, day); },
    get: (key) => fp.get(key),

    /** Known post this fingerprint repeats, with the kind of repeat, or null. */
    match(f, agents = []) {
      if (fp.has(f.key)) return { entry: root(fp.get(f.key)), kind: 'same-post' };
      const cand = new Set();
      if (bySelf.has(f.self)) cand.add(bySelf.get(f.self));
      for (const l of [...f.links]) {
        if (bySelf.has(l)) cand.add(bySelf.get(l));
        for (const k of byLink.get(l) || []) cand.add(k);
      }
      if (f.sim) for (let b = 0; b < 4; b++) for (const k of byBand.get(`${b}:${f.sim.slice(b * 4, b * 4 + 4)}`) || []) cand.add(k);
      if (f.sim1) for (let b = 0; b < 4; b++) for (const k of byBand.get(`w${b}:${f.sim1.slice(b * 4, b * 4 + 4)}`) || []) cand.add(k);
      for (const a of f.anchors) { const l = byAnchor.get(a) || []; if (l.length <= ANCHOR_FANOUT) for (const k of l) cand.add(k); }
      let best = null;
      const rank = { 'cross-post': 2, 'cross-language': 1 };
      for (const k of cand) {
        const other = fp.get(k);
        if (!other) continue;
        const kind = relation(f, other, { agentsA: agents, agentsB: other.agents });
        if (kind && (!best || rank[kind] > rank[best.kind])) best = { entry: root(other), kind };
      }
      return best;
    },

    put(f, { status, day, agents = [], event = null, id = null }) {
      const entry = { ...f, status, day, agents, event, id, summarySim: f.summarySim || '' };
      fp.set(f.key, entry);
      index(entry);
      return entry;
    },
    update(key, patch) { const f = fp.get(key); if (f) Object.assign(f, patch); return f; },

    /** After analysis: an earlier incident that is the same event (merge) or a similar one (related). */
    matchEvent(f) {
      let related = null;
      for (const other of fp.values()) {
        if (other.key === f.key || other.status !== 'i' || !other.summarySim) continue;
        const r = sameEvent({ agent: f.agents[0], summarySim: f.summarySim, anchors: f.anchors }, { agent: other.agents[0], summarySim: other.summarySim, anchors: other.anchors });
        if (r === 'same') return { entry: other, kind: 'same-event' };
        if (r === 'related' && !related) related = { entry: other, kind: 'related' };
      }
      return related;
    },

    save(file, today) {
      for (const [k, d] of seen) if (today - d > SEEN_DAYS) seen.delete(k);
      let rows = [...fp.values()];
      if (rows.length > FP_MAX) rows = rows.sort((a, b) => b.day - a.day).slice(0, FP_MAX);
      writeAtomic(file, JSON.stringify({ v: 1, seen: Object.fromEntries(seen), fp: Object.fromEntries(rows.map((f) => [f.key, pack(f)])) }));
    },
  };
}
