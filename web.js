// BUDDY.SYS web app (iPhone / any browser): same window.BUDDY_FEED / BUDDY_SEARCH the PC app gets from Electron.
// Weather comes straight from open-meteo; search, markets and threat of the day go through the buddy-net function.
(() => {
  const nfetch = (u, o) => fetch(u, { signal: o && o.signal });
  const { runFeed } = ((module, fetch) => { // Node port of buddy-widget/feed/update_feed.py
const UA = { "User-Agent": "Mozilla/5.0" };
async function get(url, t = 25000) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(t) }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    catch (e) { if (i === 2) throw e; await new Promise(s => setTimeout(s, 1500 * (i + 1))); }
  }
}
const SYMS = [["^GSPC","S&P 500"],["^DJI","Dow Jones"],["^IXIC","Nasdaq"],["^N225","Nikkei 225"],["^FTSE","FTSE 100"],["^GSPTSE","TSX"],["BTC-USD","Bitcoin"],["ETH-USD","Ethereum"],["AAPL","Apple"],["NVDA","Nvidia"],["MSFT","Microsoft"],["TSLA","Tesla"],["GOOGL","Alphabet"],["AMZN","Amazon"],["7203.T","Toyota"],["6758.T","Sony"]];
const CITIES = ["Tokyo","Toronto","New York","Los Angeles","Chicago","Vancouver","Montreal","London","Paris","Berlin","Seoul","Sydney","Mexico City","Sao Paulo","Osaka","Singapore","Dubai","Mumbai"];
async function runFeed(extra = []) {
  const out = { updated: Date.now(), markets: [], weather: [], threat: null, errors: [] };
  for (const [s, n] of []) {
    try {
      const m = (await get("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(s) + "?range=1d&interval=1d")).chart.result[0].meta;
      const p = m.regularMarketPrice, prev = m.chartPreviousClose || m.previousClose;
      let ch = m.regularMarketChangePercent; if (ch == null && p && prev) ch = (p - prev) / prev * 100;
      out.markets.push({ s, n, p: Math.round(p * 100) / 100, c: Math.round((ch || 0) * 100) / 100, cur: m.currency || "", at: (m.regularMarketTime || 0) * 1000 });
    } catch (e) { out.errors.push("market " + s + ": " + e.message); }
  }
  try {
    throw new Error("app only"); const kev = (await get("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", 60000)).vulnerabilities;
    let x = kev[0]; for (const v of kev) if (v.dateAdded >= x.dateAdded) x = v;
    const week = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    out.threat = { cve: x.cveID, vendor: x.vendorProject, product: x.product, name: x.vulnerabilityName, desc: String(x.shortDescription).slice(0, 400), added: x.dateAdded, due: x.dueDate || "", ransom: x.knownRansomwareCampaignUse || "Unknown", action: String(x.requiredAction || "").slice(0, 240), url: "https://nvd.nist.gov/vuln/detail/" + x.cveID, week: kev.filter(v => v.dateAdded >= week).length };
  } catch (e) { out.errors.push("threat: " + e.message); }
  const seen = new Set(), cities = [];
  for (const c of [...CITIES, ...extra.map(c => String(c).slice(0, 60))]) { const k = c.trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); cities.push(c.trim()); } }
  for (const q of cities.slice(0, 45)) {
    try {
      const g = (await get("https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + encodeURIComponent(q))).results;
      if (!g || !g.length) { out.weather.push({ q: q.toLowerCase(), missing: true }); continue; }
      const w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${g[0].latitude}&longitude=${g[0].longitude}&current=temperature_2m,weather_code,is_day,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`);
      out.weather.push({ q: q.toLowerCase(), name: g[0].name, cc: g[0].country_code || "", t: w.current.temperature_2m, code: w.current.weather_code, day: w.current.is_day ?? 1, wind: w.current.wind_speed_10m, hi: w.daily.temperature_2m_max[0], lo: w.daily.temperature_2m_min[0], la: g[0].latitude, ln: g[0].longitude });
    } catch (e) { out.errors.push("weather " + q + ": " + e.message); }
  }
  return out;
}
module.exports = { runFeed };

    return module.exports; })({ exports: {} }, nfetch);
  let feed = null, extra = [], busy = false, timer = null; const cbs = new Set();
  async function refresh() {
    clearTimeout(timer); if (busy) { timer = setTimeout(refresh, 60000); return; } busy = true;
    try { const [f, x] = await Promise.all([runFeed(extra), net({ a: "feed" })]);
      if (x && x.ok && x.f) { f.markets = Array.isArray(x.f.markets) ? x.f.markets : []; f.threat = x.f.threat || null; }
      feed = f; for (const cb of cbs) try { cb(feed); } catch (e) {} } catch (e) { console.warn("feed", e); }
    busy = false; timer = setTimeout(refresh, 3 * 3600 * 1000);
  }
  window.BUDDY_FEED = {
    get: async () => feed, onUpdate: cb => cbs.add(cb),
    cities: list => { const n = (Array.isArray(list) ? list : []).filter(x => typeof x === "string").map(x => x.slice(0, 60)).slice(0, 20);
      if (JSON.stringify(n) === JSON.stringify(extra)) return; extra = n; clearTimeout(timer); timer = setTimeout(refresh, 5000); }
  };
  // search, page reader, markets + threat come from the "buddy-net" Supabase Edge Function (browsers can't reach those sites)
  const C = window.BUDDY_SUPABASE || {};
  async function net(body) {
    let tok = ""; try { tok = JSON.parse(localStorage.getItem("buddysys.auth") || "{}").access_token || ""; } catch (e) {}
    if (!tok) return { ok: false, e: "not signed in to the net yet" };
    try {
      const r = await fetch(C.url + "/functions/v1/buddy-net", { method: "POST", headers: { Authorization: "Bearer " + tok, apikey: C.key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 404) return { ok: false, e: "the buddy-net server function isn't set up yet" };
      const j = await r.json().catch(() => null); return j && typeof j === "object" ? j : { ok: false, e: "server HTTP " + r.status };
    } catch (e) { return { ok: false, e: "can't reach the net" }; }
  }
  // iPhone: full web search opens Google in the phone's browser panel (sites won't load inside the app);
  // copy a page's link there, come back, tap 📋 PASTE LINK and the page is shown here BBS-style.
  const G = /^https:\/\/www\.google\.com\/search\?/;
  window.BUDDY_SEARCH = {
    q: async q => { q = String(q || "");
      // first choice: Tati's PRIME PC searches for us (sealed both ways, nothing kept on the PC)
      let pc = null; try { pc = window.BUDDY_PCSEARCH ? await window.BUDDY_PCSEARCH(q) : null; } catch (e) {}
      if (pc && Array.isArray(pc.r) && pc.r.length) return { ok: true, r: pc.r };
      const why = { nopc: "PRIME PC is offline (open the newest BUDDY.SYS PRIME on your PC to search through it)",
        locked: "PRIME hasn't let this device in yet (MENU › SETTINGS › chat lock on the PC)", timeout: "PRIME PC didn't answer in time",
        net: "not connected to the net yet" }[pc && pc.why] || "";
      const r = await net({ a: "search", q });
      const g = { title: "▶ FULL WEB SEARCH // " + q.slice(0, 80), url: "https://www.google.com/search?q=" + encodeURIComponent(q), host: "google.com",
        snip: (why ? "// " + why + ". " : "") + "opens Google in your browser panel. copy any page's link there, come back and tap 📋 PASTE LINK to read it here" };
      return r && r.ok ? { ok: true, r: [g, ...(r.r || [])] } : { ok: true, r: [g] }; },
    read: u => net({ a: "read", u: String(u || "") })
  };
  addEventListener("load", () => {
    const R = window.BUDDY_WEBCRAWL_READ;
    if (R) window.BUDDY_WEBCRAWL_READ = (u, t, h) => G.test(String(u)) ? void window.open(u, "_blank", "noopener") : R(u, t, h);
    const f = document.getElementById("wcF"); if (!f || document.getElementById("wcPaste")) return;
    const b = document.createElement("button"); b.type = "button"; b.id = "wcPaste"; b.textContent = "📋 PASTE LINK"; b.title = "Read a page you copied from the browser panel";
    b.onclick = async () => {
      let u = ""; try { u = (await navigator.clipboard.readText()).trim(); } catch (e) {}
      if (!/^https?:\/\/\S+$/.test(u)) u = String(prompt("paste a link to read it here") || "").trim();
      if (!/^https?:\/\/\S+$/.test(u) || !window.BUDDY_WEBCRAWL_READ) return;
      let h = ""; try { h = new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return; }
      window.BUDDY_WEBCRAWL_READ(u, "", h);
    };
    f.appendChild(b);
  });

  // ---- Spotify "now playing" (Authorization Code + PKCE: no secret in the page; token stays on this device) ----
  const SP_ID = String(window.BUDDY_SPOTIFY_ID || ""), SPK = "bsys-spotify";
  const redirect = () => location.origin + location.pathname;
  const spGet = () => { try { return JSON.parse(localStorage.getItem(SPK) || "null"); } catch (e) { return null; } };
  const spSet = v => v ? localStorage.setItem(SPK, JSON.stringify(v)) : localStorage.removeItem(SPK);
  const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function token(body) {
    const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: SP_ID, ...body }) });
    const j = await r.json(); if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || "token " + r.status);
    const old = spGet() || {}; spSet({ a: j.access_token, r: j.refresh_token || old.r, x: Date.now() + (j.expires_in - 60) * 1000 }); }
  (async () => { // back from Spotify's sign-in page
    const q = new URLSearchParams(location.search), code = q.get("code"), stt = q.get("state"), pend = JSON.parse(sessionStorage.getItem(SPK + "-p") || localStorage.getItem(SPK + "-p") || "null");
    if (!q.has("code") && !q.has("error")) return;
    history.replaceState(null, "", redirect()); localStorage.removeItem(SPK + "-p"); sessionStorage.removeItem(SPK + "-p");
    if (code && pend && pend.s === stt) { try { await token({ grant_type: "authorization_code", code, redirect_uri: redirect(), code_verifier: pend.v }); } catch (e) { console.warn("spotify", e); } }
  })();
  window.BUDDY_SPOTIFY = {
    linked: () => !!(spGet() || {}).r,
    unlink: () => spSet(null),
    link: async () => {
      if (!SP_ID) throw new Error("not set up yet (needs the Spotify app id)");
      const v = b64u(crypto.getRandomValues(new Uint8Array(48))), s = b64u(crypto.getRandomValues(new Uint8Array(16)));
      const ch = b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
      const p = JSON.stringify({ v, s }); localStorage.setItem(SPK + "-p", p); sessionStorage.setItem(SPK + "-p", p);
      location.href = "https://accounts.spotify.com/authorize?" + new URLSearchParams({ client_id: SP_ID, response_type: "code", redirect_uri: redirect(),
        scope: "user-read-currently-playing", code_challenge_method: "S256", code_challenge: ch, state: s });
    }
  };
  window.BUDDY_TUNES = { now: async () => {
    let t = spGet(); if (!t || !t.r || !SP_ID) return "";
    if (Date.now() > t.x) { try { await token({ grant_type: "refresh_token", refresh_token: t.r }); t = spGet(); } catch (e) { if (/invalid_grant/.test(e.message)) spSet(null); return ""; } }
    const r = await fetch("https://api.spotify.com/v1/me/player/currently-playing", { headers: { Authorization: "Bearer " + t.a } });
    if (r.status === 204 || !r.ok) return "";
    const j = await r.json(); const it = j && j.item; if (!it || !j.is_playing) return "";
    const by = (it.artists || it.show && [it.show] || []).map(a => a.name).filter(Boolean).join(", ");
    return (by ? by + " - " : "") + (it.name || "");
  } };
  setTimeout(refresh, 1500);
  if ("serviceWorker" in navigator && location.protocol === "https:") addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
})();
