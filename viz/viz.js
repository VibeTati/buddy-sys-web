// BUDDY.SYS MILKDROP mode: Butterchurn (MIT). The parent page does the listening and streams
// raw audio samples in with postMessage, so this frame never needs mic or screen access.
(() => {
  const BC = window.butterchurn && (window.butterchurn.default || window.butterchurn);
  const PR = window.butterchurnPresets && (window.butterchurnPresets.default || window.butterchurnPresets);
  const cv = document.getElementById("c");
  let ctx = null, viz = null, raf = 0, timer = 0, keys = [], idx = 0, on = false;
  const lv = new Uint8Array(1024).fill(128);
  const say = m => { try { parent.postMessage(Object.assign({ from: "bsviz" }, m), "*"); } catch (e) {} };
  function size() {
    const w = Math.max(1, cv.clientWidth), h = Math.max(1, cv.clientHeight), r = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * r); cv.height = Math.round(h * r); if (viz) viz.setRendererSize(cv.width, cv.height);
  }
  function load(i, blend) {
    if (!viz || !keys.length) return; idx = (i + keys.length) % keys.length;
    try { viz.loadPreset(PR.getPresets()[keys[idx]], blend == null ? 2.5 : blend); say({ preset: keys[idx] }); } catch (e) {}
  }
  function start() {
    try {
      if (!BC || !PR) throw new Error("visualizer missing");
      size();
      if (!viz) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        viz = BC.createVisualizer(ctx, cv, { width: cv.width, height: cv.height, pixelRatio: 1 });
        keys = Object.keys(PR.getPresets()).sort(() => Math.random() - 0.5); load(0, 0);
      }
      on = true; clearInterval(timer); timer = setInterval(() => load(idx + 1), 25000);
      const loop = () => { if (!on) return; viz.render({ audioLevels: { timeByteArray: lv, timeByteArrayL: lv, timeByteArrayR: lv } }); raf = requestAnimationFrame(loop); };
      cancelAnimationFrame(raf); loop(); say({ state: "on" });
    } catch (e) { say({ state: "error", e: String((e && e.message) || e) }); }
  }
  function stop() { on = false; cancelAnimationFrame(raf); clearInterval(timer); lv.fill(128); say({ state: "off" }); }
  addEventListener("resize", size);
  addEventListener("message", e => {
    const d = e.data || {}; if (d.to !== "bsviz") return;
    if (d.lv && d.lv.length) { lv.set(d.lv.length >= 1024 ? d.lv.subarray(0, 1024) : d.lv); return; }
    if (d.cmd === "start") start(); else if (d.cmd === "stop") stop(); else if (d.cmd === "next") load(idx + 1);
  });
  say({ state: "ready" });
})();
