// 文件名、便签、城市名都是外来文字：只走 textContent，不拼 HTML
export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v == null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e) e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat().filter((x) => x != null)); return e;
}
export const call = (n, a) => window.dfg.call(n, a);
const P = { clear: '<circle cx="12" cy="12" r="5" fill="#f0b04f"/>', partly: '<circle cx="9" cy="9" r="4.5" fill="#f0b04f"/>C', cloudy: 'C', fog: '<path d="M4 9h16M6 13h12M4 17h16" stroke="#c9d2cd" stroke-width="1.8" stroke-linecap="round"/>', drizzle: 'C<path d="M10 20l-.6 1.6M15 20l-.6 1.6" stroke="#7cc4e8" stroke-width="1.6" stroke-linecap="round"/>', rain: 'C<path d="M8 19.6l-1 2.8M12.5 19.6l-1 2.8M17 19.6l-1 2.8" stroke="#7cc4e8" stroke-width="1.7" stroke-linecap="round"/>', snow: 'C<g fill="#fff"><circle cx="8" cy="21" r="1.2"/><circle cx="12.5" cy="22" r="1.2"/><circle cx="17" cy="21" r="1.2"/></g>', storm: 'C<path d="M13 16l-3 4h3l-2 3.6" stroke="#f0b04f" stroke-width="1.7" fill="none" stroke-linejoin="round"/>', unknown: '<path d="M6 12h12" stroke="#c9d2cd" stroke-width="2"/>' };
const CLOUD = '<path d="M7.5 18.5a4 4 0 0 1-.3-8 5.2 5.2 0 0 1 10-1 4.5 4.5 0 0 1-.4 9z" fill="#c9d2cd"/>';
export function wxIcon(kind, label) { const s = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">${(P[kind] || P.unknown).replace('C', CLOUD)}</svg>`, 'image/svg+xml').documentElement; s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); return document.importNode(s, true); }
