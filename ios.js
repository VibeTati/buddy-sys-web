// BUDDY.SYS web app, iPhone extras (web build only; the PC and Android apps never load this file).
// iPhone Safari has no Fullscreen API for pages, so "fullscreen" there means installing to the Home Screen:
// opened from the icon, BUDDY.SYS runs with no Safari bars. This shows a one-time neon hint for that.
(() => {
  const ua = navigator.userAgent;
  const ios = /iP(hone|od|ad)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches;
  document.documentElement.classList.toggle("bs-pwa", installed);
  document.documentElement.classList.toggle("bs-ios", ios);
  if (!ios || installed) return;
  const K = "bs_a2hs", $ = id => document.getElementById(id);
  const close = () => { const h = $("a2hs"); if (h) h.remove(); try { localStorage.setItem(K, "1"); } catch (e) {} };
  function show(force) {
    let seen = ""; try { seen = localStorage.getItem(K) || ""; } catch (e) {}
    if ((seen && !force) || $("a2hs")) return;
    const h = document.createElement("div"); h.id = "a2hs"; h.setAttribute("role", "dialog"); h.setAttribute("aria-label", "Install BUDDY.SYS");
    const t = document.createElement("b"); t.textContent = "📲 GO FULLSCREEN";
    const p = document.createElement("p");
    p.textContent = "Safari can't hide its bars for websites. Install BUDDY.SYS instead: tap ⬆ Share (or ··· then Share), then Add to Home Screen. Open it from the new icon and it runs fullscreen.";
    const ok = document.createElement("button"); ok.type = "button"; ok.textContent = "GOT IT"; ok.onclick = close;
    h.append(t, p, ok); document.body.appendChild(h);
  }
  // first visit: wait until the login screen is gone, then show the hint once
  const lg = () => $("login"), loginUp = () => { const l = lg(); return !!(l && !l.hidden); };
  const tryFirst = () => { if (!loginUp()) { setTimeout(() => show(false), 2500); return true; } return false; };
  addEventListener("load", () => {
    if (tryFirst()) return; const l = lg(); if (!l) return;
    const mo = new MutationObserver(() => { if (tryFirst()) mo.disconnect(); }); mo.observe(l, { attributes: true, attributeFilter: ["hidden"] });
  });
  // turning fullscreen ON in Settings (or ⛶) can't really go fullscreen in Safari: explain how, every time
  document.addEventListener("click", e => { if (e.target.closest && e.target.closest("#sFull,#fsB") && document.body.classList.contains("full")) show(true); });
})();
