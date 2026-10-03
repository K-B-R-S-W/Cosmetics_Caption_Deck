/* CaptionDeck theme toggle: System / Light / Dark.
   Preference is stored per browser. The resolved theme is written to <html data-theme="light|dark"> for tokens.css. */
(function () {
  var KEY = "captiondeck-theme", root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  function read() { try { var v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "system"; } catch (e) { return "system"; } }
  function write(v) { try { v === "system" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v); } catch (e) {} }
  function resolve(p) { return p === "system" ? (mq && mq.matches ? "light" : "dark") : p; }
  function apply(p) { root.dataset.theme = resolve(p); root.dataset.themePref = p; }
  apply(read());                                  // run in <head> before first paint to avoid a flash
  window.CaptionDeckTheme = {
    get: read,
    set: function (p) { write(p); apply(p); document.dispatchEvent(new CustomEvent("themechange", { detail: p })); }
  };
  if (mq) (mq.addEventListener ? mq.addEventListener.bind(mq, "change") : mq.addListener.bind(mq))(function () { if (read() === "system") apply("system"); });
})();
