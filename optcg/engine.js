// OPTCG tournament engine, built from src/ by build.mjs. Pure logic: no site or Scriptable APIs.
var OPTCG = (function () {
"use strict";

const FLOOR = 1 / 3; // MTG/Pokemon-style floor on an opponent's win % for OMW%

const pk = (x, y) => (x < y ? x + "|" + y : y + "|" + x);

function shuffle(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

function playedSet(rounds) {
  const s = new Set();
  for (const rd of rounds) for (const m of rd) s.add(pk(m.a, m.b));
  return s;
}

// rounds: [[{a, b, winner|null}]]. mode: "swiss" (wins, OMW%, H2H, coin),
// "rr" (wins, H2H among tied, OMW%, coin) or "open" (win %, wins, OMW%, H2H, quality of wins, coin).
// Quality of wins = average win % of the opponents you beat (each win counted, 33% floor).
function standings(ids, rounds, coin, mode) {
  const rec = {};
  ids.forEach((id) => (rec[id] = { id, w: 0, l: 0, opps: [], beat: new Set(), beaten: [] }));
  for (const rd of rounds)
    for (const m of rd) {
      if (!m.winner) continue;
      if (m.bye) { rec[m.winner].w++; continue; } // bye = a win, but no opponent for OMW%
      const loser = m.winner === m.a ? m.b : m.a;
      rec[m.winner].w++;
      rec[loser].l++;
      rec[m.winner].opps.push(loser);
      rec[loser].opps.push(m.winner);
      rec[m.winner].beat.add(loser);
      rec[m.winner].beaten.push(loser);
    }
  const mwp = (id) => {
    const r = rec[id], g = r.w + r.l;
    return g ? Math.max(FLOOR, r.w / g) : FLOOR;
  };
  const rows = Object.values(rec);
  rows.forEach((r) => {
    r.omw = r.opps.length ? r.opps.map(mwp).reduce((s, v) => s + v, 0) / r.opps.length : 0;
    r.qow = r.beaten.length ? r.beaten.map(mwp).reduce((s, v) => s + v, 0) / r.beaten.length : 0;
  });
  const byW = {};
  rows.forEach((r) => (byW[r.w] = byW[r.w] || []).push(r));
  Object.values(byW).forEach((g) =>
    g.forEach((r) => (r.h2h = g.length > 1 ? g.filter((o) => o !== r && r.beat.has(o.id)).length : 0))
  );
  const q = (v) => Math.round(v * 1e6);
  const pct = (r) => (r.w + r.l ? r.w / (r.w + r.l) : -1);
  rows.forEach((r) => (r.pct = pct(r)));
  rows.sort(
    (x, y) =>
      (mode === "open" ? q(y.pct) - q(x.pct) : 0) ||
      y.w - x.w ||
      (mode === "rr"
        ? y.h2h - x.h2h || q(y.omw) - q(x.omw)
        : q(y.omw) - q(x.omw) || y.h2h - x.h2h || (mode === "open" ? q(y.qow) - q(x.qow) : 0)) ||
      coin[x.id] - coin[y.id]
  );
  return rows;
}

// Pair top-down, avoiding rematches (backtracking); fall back to allowing them.
function pairUp(list, played) {
  if (!list.length) return [];
  const [first, ...rest] = list;
  for (let i = 0; i < rest.length; i++) {
    if (played.has(pk(first, rest[i]))) continue;
    const r = pairUp(rest.filter((_, j) => j !== i), played);
    if (r) return [[first, rest[i]], ...r];
  }
  return null;
}
function byeSet(rounds) {
  const s = new Set();
  for (const rd of rounds) for (const m of rd) if (m.bye) s.add(m.a);
  return s;
}
// With an odd number of players, the lowest-ranked player who hasn't had a bye gets one.
function pairings(order, played, hadBye) {
  hadBye = hadBye || new Set();
  const list = order.slice();
  let byeMatch = [];
  if (list.length % 2) {
    let k = -1;
    for (let i = list.length - 1; i >= 0; i--) if (!hadBye.has(list[i])) { k = i; break; }
    if (k < 0) k = list.length - 1;
    const [p] = list.splice(k, 1);
    byeMatch = [{ a: p, b: null, winner: p, bye: true }];
  }
  let p = pairUp(list, played);
  if (!p) {
    p = [];
    for (let i = 0; i + 1 < list.length; i += 2) p.push([list[i], list[i + 1]]);
  }
  return p.map(([a, b]) => ({ a, b, winner: null })).concat(byeMatch);
}

// ---- Byes in the 8-slot bracket: ids "bye1".."bye3" fill empty seeds ----
const isBye = (id) => typeof id === "string" && id.startsWith("bye");
function withByes(realSeeds) {
  const s = realSeeds.slice(0, 8); // top 8 make the bracket
  for (let i = 1; s.length < 8; i++) s.push("bye" + i);
  return s;
}

// First-round games use seed slots [1v8, 4v5, 3v6, 2v7] (0-based below).
const R1_SLOTS = [[0, 7], [3, 4], [2, 5], [1, 6]];

// Brackets saved before the 3v6 / 2v7 order swap: move their results to the new game ids.
function migrateLayout(o) {
  if (!o || o.layout === 2) return o;
  const r = o.results || {};
  for (const [x, y] of [["Q3", "Q4"], ["W3", "W4"]]) {
    const t = r[x];
    if (r[y] !== undefined) r[x] = r[y];
    else delete r[x];
    if (t !== undefined) r[y] = t;
    else delete r[y];
  }
  o.layout = 2;
  return o;
}
// Randomize: shuffle only the players. Byes stay in the bottom seed slots, so seed 1
// (then 2, then 3…) always gets the bye, whoever lands there.
function randomSlots(realIds) {
  return withByes(shuffle(realIds));
}

// Seeding rounds that were actually played (at least one real game reported); byes alone don't count.
const playedRounds = (rounds) => rounds.filter((rd) => rd.some((m) => m.winner && !m.bye));

// Circle method. Returns n-1 rounds for even n.
function roundRobin(ids) {
  const arr = ids.slice();
  if (arr.length % 2) arr.push(null);
  const m = arr.length, rounds = [];
  for (let r = 0; r < m - 1; r++) {
    const rd = [];
    for (let i = 0; i < m / 2; i++) {
      const a = arr[i], b = arr[m - 1 - i];
      if (a && b) rd.push({ a, b, winner: null });
    }
    rounds.push(rd);
    arr.splice(1, 0, arr.pop());
  }
  return rounds;
}

// ---- Brackets ----
const S = (n) => ({ t: "seed", n });
const W = (m) => ({ t: "w", m });
const L = (m) => ({ t: "l", m });

function buildBracket(format, extraLife) {
  const M = (id, sec, round, rt, name, a, b) => ({ id, sec, round, rt, name, a, b });
  if (format === "single")
    return [
      M("Q1", "Bracket", 1, "Quarterfinals", "Quarterfinal 1", S(1), S(8)),
      M("Q2", "Bracket", 1, "Quarterfinals", "Quarterfinal 2", S(4), S(5)),
      M("Q3", "Bracket", 1, "Quarterfinals", "Quarterfinal 3", S(3), S(6)),
      M("Q4", "Bracket", 1, "Quarterfinals", "Quarterfinal 4", S(2), S(7)),
      M("S1", "Bracket", 2, "Semifinals", "Semifinal 1", W("Q1"), W("Q2")),
      M("S2", "Bracket", 2, "Semifinals", "Semifinal 2", W("Q3"), W("Q4")),
      M("F", "Bracket", 3, "Final", "Final", W("S1"), W("S2")),
    ];
  return [
    M("W1", "Winners", 1, "Round 1", "Winners R1 · Match 1", S(1), S(8)),
    M("W2", "Winners", 1, "Round 1", "Winners R1 · Match 2", S(4), S(5)),
    M("W3", "Winners", 1, "Round 1", "Winners R1 · Match 3", S(3), S(6)),
    M("W4", "Winners", 1, "Round 1", "Winners R1 · Match 4", S(2), S(7)),
    M("W5", "Winners", 2, "Semifinals", "Winners Semifinal 1", W("W1"), W("W2")),
    M("W6", "Winners", 2, "Semifinals", "Winners Semifinal 2", W("W3"), W("W4")),
    M("W7", "Winners", 3, "Winners Final", "Winners Final", W("W5"), W("W6")),
    M("L1", "Losers", 1, "Round 1", "Losers R1 · Match 1", L("W1"), L("W2")),
    M("L2", "Losers", 1, "Round 1", "Losers R1 · Match 2", L("W3"), L("W4")),
    M("L3", "Losers", 2, "Round 2", "Losers R2 · Match 1", W("L1"), L("W6")),
    M("L4", "Losers", 2, "Round 2", "Losers R2 · Match 2", W("L2"), L("W5")),
    M("L5", "Losers", 3, "Round 3", "Losers R3", W("L3"), W("L4")),
    M("L6", "Losers", 4, "Losers Final", "Losers Final", W("L5"), L("W7")),
    M("GF1", "Grand Final", 1, "Grand Final", "Grand Final", W("W7"), W("L6")),
  ].concat(extraLife ? [M("GF2", "Grand Final", 2, "Reset", "Grand Final (reset)", W("W7"), W("L6"))] : []);
}

function makeResolver(matches, seeds, results) {
  const byId = {};
  matches.forEach((m) => (byId[m.id] = m));
  const slot = (s) => {
    if (s.t === "seed") return seeds[s.n - 1] || null;
    const w = results[s.m];
    if (!w) return null;
    if (s.t === "w") return w;
    const m = byId[s.m], pa = slot(m.a), pb = slot(m.b);
    return w === pa ? pb : pa;
  };
  // Double-elim extra life: the reset match only exists if the losers-bracket player won GF1.
  const active = (m) => m.id !== "GF2" || (!!results.GF1 && results.GF1 === slot(byId.GF1.b));
  return { byId, slot, active, players: (m) => [slot(m.a), slot(m.b)] };
}

function slotDesc(s, byId) {
  if (s.t === "seed") return "Seed " + s.n;
  return (s.t === "w" ? "Winner of " : "Loser of ") + byId[s.m].name;
}

// Set (or clear with winner=null) a result, then drop anything that no longer holds.
function setResult(matches, seeds, results, id, winner) {
  if (winner) results[id] = winner;
  else delete results[id];
  const R = makeResolver(matches, seeds, results);
  for (const m of matches) {
    const w = results[m.id];
    if (w && (!R.players(m).includes(w) || !R.active(m))) delete results[m.id];
  }
  autoResolve(matches, seeds, results);
}

// Any game involving a bye is won automatically by the other player.
function autoResolve(matches, seeds, results) {
  const R = makeResolver(matches, seeds, results);
  for (let changed = true; changed; ) {
    changed = false;
    for (const m of matches) {
      if (results[m.id] || !R.active(m)) continue;
      const [a, b] = R.players(m);
      if (!a || !b || !(isBye(a) || isBye(b))) continue;
      results[m.id] = isBye(a) && !isBye(b) ? b : a;
      changed = true;
    }
  }
}

function championOf(format, matches, seeds, results) {
  const R = makeResolver(matches, seeds, results);
  if (format === "single") return results.F || null;
  const gf1 = results.GF1;
  if (!gf1) return null;
  if (!R.byId.GF2) return gf1; // no extra life (best-of-three grand final)
  if (gf1 === R.slot(R.byId.GF1.a)) return gf1; // winners-bracket player won outright
  return results.GF2 || null;
}

// ---- Bracket picture (HTML) ----
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// d: { title, matches, seeds, results, format, name(id), avatarHTML(id), champion }
function bracketHTML(d) {
  const R = makeResolver(d.matches, d.seeds, d.results);
  const seedNo = (id) => d.seeds.indexOf(id) + 1;
  const player = (id, slot, m) => {
    if (!id)
      return `<div class="p tbd"><span class="av ph">?</span><span class="nm">${esc(slotDesc(slot, R.byId))}</span></div>`;
    const res = d.results[m.id];
    const cls = res ? (res === id ? "win" : "lose") : "";
    const dk = d.deck ? d.deck(id) : null;
    const sc = res && d.scores && d.scores[m.id];
    const games = sc ? `<span class="gs">${res === id ? sc.split("-")[0] : sc.split("-")[1]}</span>` : "";
    return `<div class="p ${cls}">${d.avatarHTML(id)}<span class="nm"><small>${seedNo(id)}</small> ${esc(d.name(id))}${dk ? `<span class="dk">${esc(dk)}</span>` : ""}</span>${games}</div>`;
  };
  const secs = [];
  d.matches.filter((m) => R.active(m) && (!d.onlyPlayed || d.results[m.id])).forEach((m) => {
    let s = secs.find((x) => x.name === m.sec);
    if (!s) secs.push((s = { name: m.sec, cols: [] }));
    let c = s.cols.find((x) => x.round === m.round);
    if (!c) s.cols.push((c = { round: m.round, rt: m.rt, ms: [] }));
    c.ms.push(m);
  });
  const body = secs
    .map((s) => {
      const cols = s.cols
        .map((c) => {
          const cards = c.ms
            .map((m) => {
              const [pa, pb] = R.players(m);
              return `<div class="m">${player(pa, m.a, m)}${player(pb, m.b, m)}</div>`;
            })
            .join("");
          return `<div class="col"><div class="rt">${esc(c.rt)}</div><div class="cards">${cards}</div></div>`;
        })
        .join("");
      const head = secs.length > 1 ? `<h2>${esc(s.name)}</h2>` : "";
      return `<section>${head}<div class="cols">${cols}</div></section>`;
    })
    .join("");
  const champ = d.champion
    ? `<div class="champ">🏆 ${d.avatarHTML(d.champion)} <b>${esc(d.name(d.champion))}</b>${d.deck && d.deck(d.champion) ? `<span style="opacity:.65;font-size:14px">· ${esc(d.deck(d.champion))}</span>` : ""}</div>`
    : "";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bd:#c7c7cc;--bg:#fff;--fg:#111;--win:#d8f5df;--card:#f7f7f9}
@media (prefers-color-scheme:dark){:root{--bd:#48484a;--bg:#000;--fg:#f2f2f7;--win:#1d4a2b;--card:#1c1c1e}}
body{font-family:-apple-system,system-ui,sans-serif;background:var(--bg);color:var(--fg);margin:0;padding:14px}
h1{font-size:20px;margin:0 0 8px}h2{font-size:15px;margin:18px 0 6px;opacity:.7;text-transform:uppercase;letter-spacing:.06em}
.cols{display:flex;gap:16px;overflow-x:auto;padding-bottom:6px}
.col{display:flex;flex-direction:column;min-width:160px}
.rt{font-size:12px;opacity:.6;margin-bottom:4px}
.cards{display:flex;flex-direction:column;justify-content:space-around;flex:1;gap:8px}
.m{border:1px solid var(--bd);border-radius:10px;overflow:hidden;background:var(--card)}
.p{display:flex;align-items:center;gap:6px;padding:6px 8px;font-size:14px}
.p+.p{border-top:1px solid var(--bd)}
.p.win{background:var(--win);font-weight:700}.p.lose{opacity:.45}.p.tbd{opacity:.5;font-style:italic}
.nm small{opacity:.55;margin-right:2px}.dk{display:block;font-size:11px;font-weight:400;opacity:.6}.gs{margin-left:auto;font-weight:800;font-variant-numeric:tabular-nums;padding-left:6px}
.av{width:24px;height:24px;border-radius:22%;object-fit:cover;flex:none;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:700}
.av.ph{background:#8e8e93}
.champ{display:flex;align-items:center;gap:8px;font-size:18px;padding:10px 12px;border:2px solid #f5b800;border-radius:12px;margin:8px 0}
</style></head><body><h1>${esc(d.title)}</h1>${champ}${body}</body></html>`;
}


// ===== Tournament operations (shared by the site and the Scriptable app) =====
// A tournament is one plain object, stored as the `data` column of a server row:
// {
//   v: 1, name, date (ISO start), format: "single"|"double", bo: "bo1"|"bo3",
//   seedingType: "none"|"random"|"swiss"|"roundrobin"|"open",
//   players: [{ id, name, deck }]            entrants, with the deck played this time
//   phase: "qual" | "bracket" | "done",
//   qual: { type, total, coin, rounds: [[{ a, b, winner, bye? }]], queue } | null,
//   seeds: [8 ids incl. "byeN"] | null, results: { matchId: winnerId }, scores: { matchId: "2-1" },
//   champion: id | null, endedEarly: bool, undo: [{ label, at, snap }]
// }
// Every operation changes the object in place. Call checkpoint(t, label) first to make it undoable.

const UNDO_MAX = 25;
const QUAL_LABEL = { none: "None", random: "Random matches", swiss: "Swiss", roundrobin: "Round-robin", open: "Open play" };

const boOf = (o) => o.bo || "bo1";
const isBo3 = (o) => boOf(o) === "bo3";
// The extra life (grand-final reset) is only for double elimination played best of three.
// Brackets saved before the Bo setting existed (no bo) keep the reset they were played with.
const extraOf = (o) => o.format === "double" && (o.bo === undefined || o.bo === "bo3");
const fmtLabel = (o) =>
  (o.format === "single" ? "Single elimination" : "Double elimination") +
  (o.bo === undefined ? "" : isBo3(o) ? " · Bo3" + (o.format === "double" ? " · extra-life grand final" : "") : " · Bo1");
const bracketOf = (t) => buildBracket(t.format, extraOf(t));
const qmode = (t) => (t.qual.type === "roundrobin" ? "rr" : t.qual.type === "open" ? "open" : "swiss");
const pids = (t) => t.players.map((p) => p.id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const playerOf = (t, id) => t.players.find((p) => p.id === id) || null;
const nameOf = (t, id) => (isBye(id) || id == null ? "BYE" : (playerOf(t, id) || {}).name || "?");

// ---- Undo ----
function checkpoint(t, label) {
  const snap = clone(t);
  delete snap.undo;
  t.undo = (t.undo || []).concat([{ label, at: new Date().toISOString(), snap }]).slice(-UNDO_MAX);
}
const undoLabel = (t) => (t.undo && t.undo.length ? t.undo[t.undo.length - 1].label : null);
function undo(t) {
  if (!t.undo || !t.undo.length) return null;
  const last = t.undo.pop();
  const keep = t.undo;
  Object.keys(t).forEach((k) => delete t[k]);
  Object.assign(t, last.snap, { undo: keep });
  return last.label;
}

// ---- Starting ----
// players: [{ id, name, deck }]; seedingType "none" goes straight to the bracket.
function create({ players, format = "single", bo = "bo1", seedingType = "swiss", name = null, date = null }) {
  if (!players || players.length < 2) throw new Error("A tournament needs at least 2 players.");
  if (seedingType === "none" && players.length > 8) throw new Error("More than 8 players need a seeding stage to cut to the Top 8.");
  const t = {
    v: 1, name, date: date || new Date().toISOString(), format, bo, seedingType,
    players: players.map((p) => ({ id: p.id, name: p.name, deck: p.deck || null })),
    phase: "qual", qual: null, seeds: null, results: {}, scores: {}, champion: null, endedEarly: false, undo: [],
  };
  const ids = pids(t);
  if (seedingType === "none") {
    beginBracket(t, shuffle(ids.slice()));
    return t;
  }
  const coin = {};
  ids.forEach((id) => (coin[id] = Math.random()));
  const queue = seedingType === "roundrobin" ? roundRobin(shuffle(ids.slice())) : [];
  t.qual = { type: seedingType, total: seedingType === "roundrobin" ? queue.length : null, coin, rounds: [], queue };
  if (seedingType === "open") {
    t.qual.total = 0;
    t.qual.rounds = [[]];
  } else nextRound(t);
  return t;
}

// ---- Seeding stage ----
const fixedRounds = (t) => (t.qual && t.qual.type === "roundrobin" ? t.qual.total : null);
const roundLabel = (t) => `Round ${t.qual.rounds.length}` + (fixedRounds(t) ? ` of ${fixedRounds(t)}` : "");
const currentRound = (t) => t.qual.rounds[t.qual.rounds.length - 1];
const roundDone = (t) => currentRound(t).every((m) => m.winner);
// Whether "next round" can be offered (round-robin stops at its last round).
const canAddRound = (t) =>
  t.phase === "qual" && t.qual.type !== "open" && roundDone(t) && !(fixedRounds(t) && t.qual.rounds.length >= fixedRounds(t));

function nextRound(t) {
  const q = t.qual, ids = pids(t);
  if (q.type === "roundrobin") {
    if (!q.queue.length) throw new Error("Every round of the round-robin has been played.");
    q.rounds.push(q.queue.shift());
  } else if (q.type === "random") q.rounds.push(pairings(shuffle(ids.slice()), playedSet(q.rounds), byeSet(q.rounds)));
  else {
    const order = standings(ids, q.rounds, q.coin, "swiss").map((r) => r.id);
    q.rounds.push(pairings(order, playedSet(q.rounds), byeSet(q.rounds)));
  }
}
// Report (or clear with null) a seeding game: round index, game index.
function setQualWinner(t, ri, gi, winner) {
  const m = t.qual.rounds[ri][gi];
  if (!m || m.bye) throw new Error("That game can't be reported.");
  if (winner !== null && winner !== m.a && winner !== m.b) throw new Error("The winner must be one of the two players.");
  m.winner = winner;
}
// Open play: games are added as they happen, all in one list.
function addOpenGame(t, a, b, winner = null) {
  if (a === b) throw new Error("Pick two different players.");
  t.qual.rounds[0].push({ a, b, winner });
}
function deleteOpenGame(t, gi) {
  t.qual.rounds[0].splice(gi, 1);
}
function qualStandings(t) {
  if (!t.qual) return null;
  const rounds = t.phase === "qual" ? t.qual.rounds : playedRounds(t.qual.rounds);
  return standings(pids(t), rounds, t.qual.coin, qmode(t));
}
function unreportedCount(t) {
  return t.qual ? t.qual.rounds.reduce((n, rd) => n + rd.filter((m) => !m.winner && !m.bye).length, 0) : 0;
}

// ---- Bracket ----
function beginBracket(t, realSeeds) {
  t.bo = boOf(t);
  t.seeds = withByes(realSeeds);
  t.results = {};
  t.scores = {};
  t.champion = null;
  autoResolve(bracketOf(t), t.seeds, t.results);
  t.phase = "bracket";
}
// End seeding (any seeding type): the current top 8 make the bracket. Unplayed rounds are dropped.
function cut(t) {
  if (t.phase !== "qual") throw new Error("The tournament isn't in seeding.");
  t.qual.rounds = playedRounds(t.qual.rounds);
  if (t.qual.type === "open" && !t.qual.rounds.length) t.qual.rounds = [];
  beginBracket(t, standings(pids(t), t.qual.rounds, t.qual.coin, qmode(t)).map((r) => r.id).slice(0, 8));
}
// Replace first-round matchups. Seeds earned in seeding are replaced too.
function setSeeds(t, seeds) {
  t.seeds = seeds.slice();
  t.results = {};
  t.scores = {};
  t.champion = null;
  autoResolve(bracketOf(t), t.seeds, t.results);
}
const randomizeSeeds = (t) => setSeeds(t, randomSlots(t.seeds.filter((id) => !isBye(id))));

// How many later results a change would clear (ask before clearing any).
function resultsLost(t, matchId, winner) {
  const trial = Object.assign({}, t.results);
  setResult(bracketOf(t), t.seeds, trial, matchId, winner);
  return Object.keys(t.results).length - Object.keys(trial).length - (winner ? 0 : 1);
}
// Report a bracket game. score: "2-0" | "2-1" for Bo3 (winner's view), else null.
function reportBracket(t, matchId, winner, score = null) {
  const matches = bracketOf(t);
  const m = matches.find((x) => x.id === matchId);
  if (!m) throw new Error("Unknown game.");
  const R = makeResolver(matches, t.seeds, t.results);
  const [a, b] = R.players(m);
  if (!a || !b) throw new Error("Both players aren't known yet.");
  if (winner !== null && winner !== a && winner !== b) throw new Error("The winner must be one of the two players.");
  if (isBo3(t) && winner && !["2-0", "2-1"].includes(score)) throw new Error("A best-of-three result needs a 2-0 or 2-1 score.");
  if (!isBo3(t)) score = null;
  const trial = Object.assign({}, t.results);
  setResult(matches, t.seeds, trial, matchId, winner);
  const sc = {};
  for (const k in t.scores || {}) if (trial[k] && k !== matchId) sc[k] = t.scores[k];
  if (winner && score) sc[matchId] = score;
  t.results = trial;
  t.scores = sc;
  t.champion = championOf(t.format, matches, t.seeds, t.results) || null;
  t.phase = t.champion ? "done" : "bracket";
}

// ---- Ending ----
// End at any time. champion: an id, or null for no winner. Keeps only what was played.
function end(t, champion = null) {
  if (t.qual) t.qual.rounds = playedRounds(t.qual.rounds);
  if (t.phase === "qual") {
    t.seeds = null;
    t.results = {};
    t.scores = {};
  }
  t.champion = champion;
  t.endedEarly = true;
  t.phase = "done";
}
const isFinished = (t) => t.phase === "done";

function setDeck(t, id, deck) {
  const p = playerOf(t, id);
  if (!p) throw new Error("That player isn't in this tournament.");
  p.deck = deck || null;
}

// ---- Views (plain data for any screen) ----
function bracketView(t) {
  if (!t.seeds || !t.seeds.length) return [];
  const matches = bracketOf(t);
  const R = makeResolver(matches, t.seeds, t.results);
  const seedOf = (id) => (id && !isBye(id) ? t.seeds.indexOf(id) + 1 : null);
  return matches
    .filter((m) => R.active(m))
    .map((m) => {
      const [a, b] = R.players(m);
      return {
        id: m.id, sec: m.sec, round: m.round, rt: m.rt, name: m.name,
        a: a || null, b: b || null, aSeed: seedOf(a), bSeed: seedOf(b),
        aDesc: a ? null : slotDesc(m.a, R.byId), bDesc: b ? null : slotDesc(m.b, R.byId),
        winner: t.results[m.id] || null,
        score: (t.results[m.id] && t.scores && t.scores[m.id]) || null,
        ready: !!(a && b && !isBye(a) && !isBye(b)),
      };
    })
    .filter((m) => !t.endedEarly || m.winner);
}
// Games waiting for a result, in play order.
function nextGames(t) {
  if (t.phase === "qual") return currentRound(t).filter((m) => !m.winner && !m.bye).map((m) => ({ a: m.a, b: m.b, name: roundLabel(t) }));
  if (t.phase === "bracket") return bracketView(t).filter((m) => m.ready && !m.winner).map((m) => ({ a: m.a, b: m.b, name: m.name, id: m.id }));
  return [];
}
function statusText(t) {
  if (t.phase === "done") return t.endedEarly ? "Ended early" : "Finished";
  if (t.phase === "qual") {
    if (t.qual.type === "open") {
      const n = t.qual.rounds[0].filter((m) => m.winner).length;
      return `Open play · ${n} game${n === 1 ? "" : "s"} reported`;
    }
    return `Seeding · ${roundLabel(t)}`;
  }
  return "Top 8 bracket";
}
// Every reported game, newest first, for player records.
function gamesOf(t) {
  const out = [];
  ((t.qual && t.qual.rounds) || []).forEach((rd, i) =>
    rd.forEach((m) => {
      if (m.bye || !m.b || !m.winner) return;
      out.push({ a: m.a, b: m.b, winner: m.winner, stage: t.seedingType === "open" ? "Open play" : `Seeding R${i + 1}` });
    })
  );
  if (t.seeds && t.seeds.length) {
    const matches = bracketOf(t);
    const R = makeResolver(matches, t.seeds, t.results);
    matches.forEach((m) => {
      const [a, b] = R.players(m), w = t.results[m.id];
      if (!R.active(m) || !w || !a || !b || isBye(a) || isBye(b)) return;
      out.push({ a, b, winner: w, stage: m.name, score: (t.scores && t.scores[m.id]) || null });
    });
  }
  return out.reverse();
}
// Records across tournaments: one per player, split by deck (same player, other deck = separate record).
// list: [{ id, data, live? }] newest first.
function records(list) {
  const people = {}, recs = {};
  for (const row of list) {
    const t = row.data, P = {};
    t.players.forEach((p) => (P[p.id] = p));
    const rec = (id) => {
      const p = P[id] || {}, deck = p.deck || "";
      const key = id + "|" + deck;
      if (!people[id]) people[id] = { id, name: p.name || "?", w: 0, l: 0, titles: 0, decks: [] };
      if (!recs[key]) people[id].decks.push((recs[key] = { deck, w: 0, l: 0, titles: 0, events: [], games: [] }));
      return recs[key];
    };
    for (const g of gamesOf(t))
      for (const id of [g.a, g.b]) {
        const opp = id === g.a ? g.b : g.a, r = rec(id), win = g.winner === id;
        r[win ? "w" : "l"]++;
        people[id][win ? "w" : "l"]++;
        if (!r.events.includes(row.id)) r.events.push(row.id);
        const sc = g.score ? (win ? g.score : g.score.split("-").reverse().join("-")) : "";
        r.games.push({ win, opp: (P[opp] && P[opp].name) || "?", oppDeck: (P[opp] && P[opp].deck) || null, stage: g.stage + (sc ? " · " + sc : ""), tournament: row.id, date: t.date, live: !!row.live });
      }
    if (t.champion && !row.live) {
      rec(t.champion).titles++;
      people[t.champion].titles++;
    }
  }
  const arr = Object.values(people);
  arr.forEach((p) => p.decks.sort((a, b) => b.w + b.l - (a.w + a.l)));
  arr.sort((a, b) => b.w - a.w || a.l - b.l || a.name.localeCompare(b.name));
  return arr;
}

// ---- Bringing over tournaments from the phone app ----
// A past tournament from history.json.
function fromHistory(h) {
  const t = {
    v: 1, name: null, date: h.date, format: h.format, seedingType: h.seedingType || "none",
    players: h.players.map((p) => ({ id: p.id, name: p.name, deck: p.leader || null })),
    phase: "done", qual: null, seeds: h.seeds && h.seeds.length ? h.seeds.slice() : null,
    results: Object.assign({}, h.results || {}), scores: Object.assign({}, h.scores || {}),
    champion: h.champion || null, endedEarly: !!h.endedEarly, undo: [],
  };
  if (h.bo !== undefined) t.bo = h.bo;
  if (h.rounds) t.qual = { type: t.seedingType, total: null, coin: coinFrom(h), rounds: clone(h.rounds), queue: [] };
  if (t.seeds && h.layout !== 2) migrateLayout(t);
  return t;
}
// Saved standings give the final order; rebuild coin values that reproduce it.
function coinFrom(h) {
  const coin = {};
  const order = h.standings ? h.standings.map((s) => s.id) : h.players.map((p) => p.id);
  order.forEach((id, i) => (coin[id] = (i + 1) / (order.length + 1))); // lower coin ranks higher
  return coin;
}
// The running tournament from the phone's state.json. players: the phone's roster.
function fromPhoneState(s) {
  if (!s || s.phase === "setup") return null;
  const ids = s.entrants || s.players.filter((p) => p.active !== false).map((p) => p.id);
  const t = {
    v: 1, name: null, date: s.liveStarted || new Date().toISOString(), format: s.format,
    seedingType: s.qual ? s.qual.type : "none",
    players: ids.map((id) => {
      const p = s.players.find((x) => x.id === id) || {};
      return { id, name: p.name || "?", deck: (s.decks && s.decks[id]) || p.leader || null };
    }),
    phase: s.phase, qual: s.qual ? clone(s.qual) : null, seeds: s.seeds ? s.seeds.slice() : null,
    results: Object.assign({}, s.results || {}), scores: Object.assign({}, s.scores || {}),
    champion: null, endedEarly: false, undo: [],
  };
  if (s.bo !== undefined) t.bo = s.bo;
  if (t.phase === "bracket") {
    t.champion = championOf(t.format, bracketOf(t), t.seeds, t.results) || null;
    if (t.champion) t.phase = "done";
  }
  return t;
}

return { FLOOR, pk, shuffle, playedSet, standings, pairUp, byeSet, pairings, isBye, withByes, R1_SLOTS, migrateLayout, randomSlots, playedRounds, roundRobin, S, W, L, buildBracket, makeResolver, slotDesc, setResult, autoResolve, championOf, esc, bracketHTML, UNDO_MAX, QUAL_LABEL, boOf, isBo3, extraOf, fmtLabel, bracketOf, qmode, pids, clone, playerOf, nameOf, checkpoint, undoLabel, undo, create, fixedRounds, roundLabel, currentRound, roundDone, canAddRound, nextRound, setQualWinner, addOpenGame, deleteOpenGame, qualStandings, unreportedCount, beginBracket, cut, setSeeds, randomizeSeeds, resultsLost, reportBracket, end, isFinished, setDeck, bracketView, nextGames, statusText, gamesOf, records, fromHistory, coinFrom, fromPhoneState };
})();
if (typeof module !== "undefined" && module.exports) module.exports = OPTCG;
