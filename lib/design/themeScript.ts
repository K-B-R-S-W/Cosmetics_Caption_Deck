export const THEME_STORAGE_KEY = "captiondeck-theme";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const themePrePaintScript = `(function(){
  var KEY="${THEME_STORAGE_KEY}",root=document.documentElement;
  var mq=window.matchMedia?window.matchMedia("(prefers-color-scheme: light)"):null;
  function read(){try{var v=localStorage.getItem(KEY);return v==="light"||v==="dark"?v:"system";}catch(e){return "system";}}
  function write(v){try{v==="system"?localStorage.removeItem(KEY):localStorage.setItem(KEY,v);}catch(e){}}
  function resolve(p){return p==="system"?(mq&&mq.matches?"light":"dark"):p;}
  function apply(p){root.dataset.theme=resolve(p);root.dataset.themePref=p;}
  apply(read());
  window.CaptionDeckTheme={
    get:read,
    set:function(p){write(p);apply(p);document.dispatchEvent(new CustomEvent("themechange",{detail:p}));}
  };
  if(mq)(mq.addEventListener?mq.addEventListener.bind(mq,"change"):mq.addListener.bind(mq))(function(){if(read()==="system")apply("system");});
})();`;
