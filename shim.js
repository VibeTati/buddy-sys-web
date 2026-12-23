// BUDDY.SYS desktop: stands in for claude.ai's window.claude runtime, backed by Supabase.
// Same API the widget already uses: use("db") / use("user") / use("room").
(() => {
  const C = window.BUDDY_SUPABASE || {};
  const status = { state: "connecting", error: "" };
  const sb = window.supabase.createClient(C.url, C.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "buddysys.auth" } });
  const REMOTE = new Set(["msgs", "dms"]);
  let uid = null, owner = null, presence = null, roomCh = null, roomUp = false;
  const subs = new Map(), cache = new Map(), chans = new Map(), peerCbs = new Set(), bcCbs = new Set(), loaded = new Set();
  const fail = e => { status.state = "off"; status.error = String((e && e.message) || e || "error").slice(0, 80); };
  const snapOf = c => ({ metadata: { fromCache: status.state !== "on" || (REMOTE.has(c) && !loaded.has(c)) }, docs: Object.entries(cache.get(c) || {}).map(([id, v]) => ({ id, data: () => v })) });
  const emit = c => { for (const [cb] of subs.get(c) || []) try { cb(snapOf(c)); } catch (e) { console.error(e); } };

  const ready = (async () => {
    try {
      let { data: { session } } = await sb.auth.getSession();
      if (!session) { const r = await sb.auth.signInAnonymously(); if (r.error) throw r.error; session = r.data.session; }
      uid = session.user.id;
      // remember on this device that it is a PRIME owner, so a slow or unreachable server doesn't drop it to LV.2
      let oc = null; try { oc = JSON.parse(localStorage.getItem("bs_owner_cache") || "null"); } catch (e) {}
      if (window.BUDDY_EDITION !== "friend" && oc && oc.u === uid && oc.o) (window.BUDDY_OWNERS = window.BUDDY_OWNERS || new Set()).add(uid);
      const ow = await sb.from("bs_meta").select("k,v").like("k", "owner%");
      if (!ow.error) {
        window.BUDDY_OWNERS = new Set((ow.data || []).map(r => r.v));
        try { localStorage.setItem("bs_owner_cache", JSON.stringify({ u: uid, o: window.BUDDY_OWNERS.has(uid) })); } catch (e) {}
      }
      await loadDeny();
      if (window.BUDDY_DENIED.has(uid)) status.error = "denied by PRIME";
      setInterval(loadDeny, 60000);
      await checkGate();
      let m = await sb.from("bs_meta").select("v").eq("k", "owner").maybeSingle();
      if (m.error) throw m.error;
      if (!m.data && !window.BUDDY_EDITION) { await sb.from("bs_meta").insert({ k: "owner", v: uid }); m = await sb.from("bs_meta").select("v").eq("k", "owner").maybeSingle(); }
      owner = m.data ? m.data.v : null;
      status.state = "on"; status.error = ""; try { sessionStorage.removeItem("bs_retry"); } catch (x) {}
      cache.set("feed", Object.assign(cache.get("feed") || {}, { owner: { id: owner } }));
      for (const c of subs.keys()) startColl(c);
      joinRoom();
      // keep "online" alive: re-announce every 30s, and rejoin if the room connection dropped
      setInterval(() => { if (roomCh && roomUp && presence) roomCh.track(presence); else if (roomCh && !roomUp) joinRoom(); }, 30000);
    } catch (e) { fail(e); console.warn("supabase:", e); let n = 0; try { n = +sessionStorage.getItem("bs_retry") || 0; sessionStorage.setItem("bs_retry", n + 1); } catch (x) {} setTimeout(() => location.reload(), Math.min(30000 * 2 ** n, 600000)); }
  })();

  // PRIME's deny list (bs_meta rows "deny:<device id>" = name). Needs supabase/deny-delete.sql.
  window.BUDDY_DENIED = window.BUDDY_DENIED || new Map();
  // DEFENDERS = AUTH LV.2 (bs_meta rows "defender:<device id>" = name). Only set server-side (SQL), never by an app:
  // it's a rank shown on the profile, it gives no extra write rights (LV.1 and LV.2 can't change anything shared).
  window.BUDDY_DEFENDERS = window.BUDDY_DEFENDERS || new Map();
  async function loadDeny() {
    const r = await sb.from("bs_meta").select("k,v").like("k", "de%");
    if (r.error) return;
    if (C.live) { // host servers: the host may enter their key, or add a second device, after people have already joined
      const o = await sb.from("bs_meta").select("v").like("k", "owner:%"), was = window.BUDDY_OWNERS || new Set();
      if (!o.error && (o.data.length !== was.size || o.data.some(x => !was.has(x.v)))) { window.BUDDY_OWNERS = new Set(o.data.map(x => x.v)); for (const c of loaded) load(c); if (!roomUp && roomCh) joinRoom(); }
    }
    const rows = r.data || [], pick = p => new Map(rows.filter(x => x.k.startsWith(p)).map(x => [x.k.slice(p.length), String(x.v || "").slice(0, 16)]));
    window.BUDDY_DENIED = pick("deny:"); window.BUDDY_DEFENDERS = pick("defender:");
  }
  // WAITING ROOM: has PRIME let this device in? Only the server can say, because a waiting device can't read anyone's rows.
  // "in" | "wait" | "denied" | "" = not known yet | "old" = server without supabase/waiting-room.sql (the page goes by the chat lock)
  let gate = "";
  async function checkGate() {
    const was = gate;
    try {
      const r = await sb.rpc("bs_let_in");
      if (!r.error) gate = r.data === true ? "in" : window.BUDDY_DENIED.has(uid) ? "denied" : "wait";
      else if (r.error.code === "PGRST202") gate = "old";
    } catch (e) {}
    const out = gate === "wait" || gate === "denied";
    if (out && (was === "in" || was === "old")) { location.reload(); return; } // removed: drop everything already on screen
    if (gate === "in" && (was === "wait" || was === "denied")) { loadDeny(); for (const c of loaded) load(c); joinRoom(); }
    setTimeout(checkGate, out || !gate ? 8000 : 60000);
  }
  const isOwn = () => window.BUDDY_EDITION !== "friend" && !!uid && (owner === uid || (window.BUDDY_OWNERS || new Set()).has(uid));
  const okId = id => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) && id !== uid && !(window.BUDDY_OWNERS || new Set()).has(id);
  // #help room: ask Claude through the "buddy-ai" Supabase Edge Function (it holds the API key and checks who may ask)
  window.BUDDY_AI = async m => {
    await ready; if (!uid) return { e: "net offline" };
    const { data: { session } } = await sb.auth.getSession(); if (!session) return { e: "sign in first" };
    try {
      const r = await fetch(C.url + "/functions/v1/buddy-ai", { method: "POST", headers: { Authorization: "Bearer " + session.access_token, apikey: C.key, "Content-Type": "application/json" }, body: JSON.stringify({ m }), signal: AbortSignal.timeout(120000) });
      if (r.status === 404) return { e: "the AI room isn't switched on yet (deploy buddy-ai in Supabase)" };
      const j = await r.json().catch(() => ({}));
      return j.ok ? { x: String(j.x || "") } : { e: String(j.e || "AI error " + r.status) };
    } catch (e) { return { e: "AI unreachable" }; }
  };
  window.BUDDY_ADMIN = {
    deny: async (id, name) => {
      await ready; if (!isOwn() || !okId(id)) return "not allowed";
      const r = await sb.from("bs_meta").insert({ k: "deny:" + id, v: String(name || "runner").slice(0, 16) });
      if (r.error && r.error.code !== "23505") return /row-level|permission/i.test(r.error.message) ? "server not set up // run deny-delete.sql" : r.error.message;
      window.BUDDY_DENIED.set(id, String(name || "runner").slice(0, 16)); return "";
    },
    undeny: async id => {
      await ready; if (!isOwn() || !okId(id)) return "not allowed";
      const r = await sb.from("bs_meta").delete().eq("k", "deny:" + id).select("k");
      if (r.error) return r.error.message; if (!(r.data || []).length) return "server not set up // run deny-delete.sql";
      window.BUDDY_DENIED.delete(id); return "";
    },
    del: async id => {
      await ready; if (!isOwn() || !okId(id)) return "not allowed";
      const r = await sb.from("bs_docs").delete().eq("id", id).select("coll");
      if (r.error) return r.error.message;
      for (const c of REMOTE) { const o = cache.get(c); if (o && o[id]) { delete o[id]; emit(c); } }
      return (r.data || []).length ? "" : "nothing deleted // already gone, or run deny-delete.sql";
    }
  };

  const wseq = {}, live = new Set(), lastLoad = {}, nudgeT = {};
  // another device just saved: re-read that collection now (debounced) instead of waiting for the safety-net poll
  const nudge = c => { if (!REMOTE.has(c) || !uid || (C.live && live.has(c))) return; clearTimeout(nudgeT[c]); nudgeT[c] = setTimeout(() => load(c), 150); };
  async function load(c) {
    const s0 = wseq[c] || 0; lastLoad[c] = Date.now();
    const { data, error } = await sb.from("bs_docs").select("id,data").eq("coll", c);
    if (error) { fail(error); console.warn("supabase read", c, error); return; }
    if (status.state !== "on") { status.state = "on"; status.error = ""; }
    const o = {}; for (const r of data) o[r.id] = r.data;
    // we wrote our own doc while this read was in flight: keep our newer copy, not the stale one
    if ((wseq[c] || 0) !== s0 && uid && (cache.get(c) || {})[uid]) o[uid] = cache.get(c)[uid];
    cache.set(c, o); loaded.add(c); emit(c);
  }
  function startColl(c) {
    if (!uid || chans.has(c)) return;
    if (c === "feed") { emit(c); return; }
    if (!REMOTE.has(c)) return;
    const ch = sb.channel("bs-" + c, C.live ? { config: { private: true } } : undefined).on("postgres_changes", { event: "*", schema: "public", table: "bs_docs", filter: "coll=eq." + c }, p => {
      const o = cache.get(c) || {}; const r = p.new && p.new.id ? p.new : null;
      if (p.eventType === "DELETE") delete o[(p.old || {}).id]; else if (r) o[r.id] = r.data;
      // host servers: the owner may just have let this device in, which makes more rows readable
      if (C.live && c === "msgs" && r && r.id !== uid && (window.BUDDY_OWNERS || new Set()).has(r.id)) { for (const x of subs.keys()) if (REMOTE.has(x)) { clearTimeout(nudgeT[x]); nudgeT[x] = setTimeout(() => load(x), 400); } if (!roomUp) joinRoom(); }
      cache.set(c, o); emit(c);
    }).subscribe(s => { if (s === "SUBSCRIBED") { live.add(c); status.state = "on"; load(c); } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") live.delete(c); });
    chans.set(c, ch);
    load(c); // don't wait on realtime: read straight away
    // safety net: every 2 min while live updates work, every 15s while they're blocked (saves also nudge over the room)
    setInterval(() => { if (Date.now() - (lastLoad[c] || 0) >= (live.has(c) ? 120000 : 15000) - 500) load(c); }, 15000);
  }
  function joinRoom() {
    if (gate === "wait" || gate === "denied") return; // the server would refuse; checkGate joins once PRIME lets us in
    if (roomCh) { try { sb.removeChannel(roomCh); } catch (e) {} }
    roomUp = false;
    // private channel: the server only lets signed-in devices PRIME hasn't denied join, listen or send (supabase/private-room.sql)
    roomCh = sb.channel("bs-room", { config: { private: true, presence: { key: uid } } });
    // small encrypted messages between devices (e.g. iPhone asks the PC to search); payloads are sealed by the page
    roomCh.on("broadcast", { event: "bs" }, m => { const p = m && m.payload; if (p && typeof p.bsPing === "string") { nudge(p.bsPing); return; } for (const cb of bcCbs) try { cb(p); } catch (e) {} });
    roomCh.on("presence", { event: "sync" }, () => {
      const st = roomCh.presenceState(); const list = Object.keys(st).map(id => ({ id, presence: (st[id] && st[id][0]) || null }));
      for (const cb of peerCbs) try { cb(list); } catch (e) {}
    }).subscribe(s => { if (s === "SUBSCRIBED") { roomUp = true; if (presence) roomCh.track(presence); } else roomUp = false; });
  }

  // feed comes from this app's own main process; weather cities requested in wx/{self} go there too
  if (window.BUDDY_FEED) {
    const put = v => { if (!v) return; cache.set("feed", Object.assign(cache.get("feed") || {}, { live: v })); emit("feed"); };
    BUDDY_FEED.get().then(put); BUDDY_FEED.onUpdate(put);
  }
  const localStore = p => ({
    get: async () => { let v = null; try { v = JSON.parse(localStorage.getItem("bsys.doc." + p) || "null"); } catch (e) {} return { exists: !!v, data: () => v, metadata: { fromCache: false } }; },
    set: async v => { localStorage.setItem("bsys.doc." + p, JSON.stringify(v)); if (p.startsWith("wx/") && window.BUDDY_FEED) BUDDY_FEED.cities(v && v.c); }
  });
  // the Android app shows up to everyone else as "Name (Mobile)" (names are capped at 16 characters)
  const MOBILE = !!window.AndroidNet;
  const tagName = h => { h = String(h || "YOU").replace(/ \(Mobile\)$/, ""); return h.slice(0, 7) + " (Mobile)"; };
  // Disk I/O guard: never rewrite a doc that hasn't changed, and write each doc at most once every 2.1s (the server allows one per 2s)
  // (later changes in that window are folded into one write). Protects the server's disk budget from save loops.
  const lastW = {}, lastT = {}, pendW = {}, pendT = {};
  async function writeDoc(c, id, v) {
    if (MOBILE && c === "msgs" && v && typeof v === "object") v = Object.assign({}, v, { h: tagName(v.h) });
    await ready; if (!uid) throw new Error("offline");
    const key = c + "/" + id, js = JSON.stringify(v);
    if (lastW[key] === js && !pendT[key]) return;
    const wait = (lastT[key] || 0) + 2100 - Date.now();
    if (wait > 0) {
      pendW[key] = v;
      if (!pendT[key]) pendT[key] = setTimeout(() => { pendT[key] = null; const pv = pendW[key]; delete pendW[key]; writeDoc(c, id, pv).catch(e => console.warn("supabase write", e)); }, wait);
      return;
    }
    lastT[key] = Date.now(); lastW[key] = js;
    wseq[c] = (wseq[c] || 0) + 1;
    const { error } = await sb.from("bs_docs").upsert({ coll: c, id, data: v, updated_at: new Date().toISOString() });
    if (error) { lastW[key] = null; throw new Error(error.message); }
    const o = cache.get(c) || {}; o[id] = v; cache.set(c, o); emit(c);
    if (REMOTE.has(c) && roomCh && roomUp) try { roomCh.send({ type: "broadcast", event: "bs", payload: { bsPing: c } }); } catch (e) {}
  }
  const remoteDoc = (c, id) => ({
    set: v => writeDoc(c, id, v),
    get: async () => {
      await ready; const { data, error } = await sb.from("bs_docs").select("data").eq("coll", c).eq("id", id).maybeSingle();
      if (error) { const v = (cache.get(c) || {})[id]; return { exists: v != null, data: () => v, metadata: { fromCache: true } }; }
      return { exists: !!data, data: () => (data ? data.data : null), metadata: { fromCache: false } };
    }
  });
  const db = {
    doc: p => { const [c, id] = p.split("/"); return REMOTE.has(c) && id ? remoteDoc(c, id) : c === "feed" ? { get: async () => { const v = (cache.get("feed") || {})[id]; return { exists: v != null, data: () => v }; }, set: async () => {} } : localStore(p); },
    collection: c => ({
      doc: id => db.doc(c + "/" + id),
      onSnapshot(cb, err) {
        if (!subs.has(c)) subs.set(c, new Set()); const e = [cb, err]; subs.get(c).add(e);
        if (cache.has(c)) setTimeout(() => cb(snapOf(c)), 0); startColl(c);
        return () => subs.get(c).delete(e);
      }
    })
  };
  const user = { id: async () => { await ready; return uid; }, me: async () => { await ready; return { id: uid, name: "" }; }, isOwner: async () => { await ready; return window.BUDDY_EDITION !== "friend" && !!uid && (owner === uid || (window.BUDDY_OWNERS || new Set()).has(uid)); }, canEdit: async () => false, can: async () => null, profiles: async () => ({}) };
  const room = { presence(p) { if (MOBILE && p && typeof p === "object") p = Object.assign({}, p, { h: tagName(p.h) }); presence = p; if (roomCh && roomUp) roomCh.track(p); }, onPeers(cb) { peerCbs.add(cb); },
    send(p) { if (roomCh && roomUp) roomCh.send({ type: "broadcast", event: "bs", payload: p }); return !!(roomCh && roomUp); }, onMsg(cb) { bcCbs.add(cb); } };
  window.claude = { use: async n => (n === "db" ? db : n === "user" ? user : n === "room" ? room : null) };

  window.BUDDY_DESKTOP = {
    get server() { return "supabase"; }, get id() { return uid || "--"; }, status,
    setServer() {},
    get gate() { return gate; },
    get edition() { return window.BUDDY_EDITION === "friend" ? "LITE" : window.BUDDY_EDITION === "host" ? "ALPHA" : "PRIME"; },
    get isOwner() { return window.BUDDY_EDITION !== "friend" && !!uid && (owner === uid || (window.BUDDY_OWNERS || new Set()).has(uid)); },
    get isDefender() { return !!uid && (window.BUDDY_DEFENDERS || new Map()).has(uid); },
    // LITE never offers this; the server checks the key against its stored hash either way
    claimPrime: async key => {
      if (window.BUDDY_EDITION === "friend") return false; await ready; if (!uid) return false;
      const { data, error } = await sb.rpc("claim_prime", { key: String(key || "").trim().toUpperCase() });
      if (error) { console.warn("claim_prime", error); return false; }
      if (data === true) { (window.BUDDY_OWNERS = window.BUDDY_OWNERS || new Set()).add(uid); try { localStorage.setItem("bs_owner_cache", JSON.stringify({ u: uid, o: true })); } catch (e) {} } return data === true;
    },
    ping: async () => { const t = performance.now(); try { const r = await fetch(C.url + "/rest/v1/bs_meta?select=k&limit=1", { headers: { apikey: C.key }, cache: "no-store" }); if (!r.ok && r.status >= 500) return null; return performance.now() - t; } catch (e) { return null; } }
  };
})();
