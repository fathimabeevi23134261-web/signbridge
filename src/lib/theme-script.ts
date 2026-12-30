/** Runs in <head> before first paint, so a saved dark theme never flashes light. */
export const THEME_SCRIPT = `(()=>{let t="system";try{t=localStorage.getItem("signbridge.theme")||t}catch{}const d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"})()`;
