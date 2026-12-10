/** h('div', { class: 'x', onclick }, ...children) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith('--')) el.style.setProperty(p, val);
        else el.style[p] = val;
      }
    }
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const svg = (body, vb = '0 0 24 24') => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', vb);
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = body;
  return s;
};

export const ICON = {
  sun: () => svg('<circle cx="12" cy="12" r="4.5" fill="#fdbf57"/><g stroke="#fdbf57" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></g>'),
  moon: () => svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" fill="#e9e1d1"/>'),
  flag: () => svg('<path d="M6 21V4" stroke="#fdbf57" stroke-width="2" stroke-linecap="round"/><path d="M7 4.5h11l-2.5 3.5 2.5 3.5H7z" fill="#fdbf57"/>'),
  people: () => svg('<circle cx="9" cy="8" r="3.2" fill="#fdbf57"/><path d="M3 19c0-3.5 2.7-5.5 6-5.5s6 2 6 5.5z" fill="#fdbf57"/><circle cx="16.5" cy="9" r="2.6" fill="#fdbf57" opacity=".7"/><path d="M16 14c3 0 5 1.7 5 4.6h-4.3c0-1.8-.3-3.3-.7-4.6z" fill="#fdbf57" opacity=".7"/>'),
  stamp: () => svg('<circle cx="12" cy="12" r="9" fill="none" stroke="#fdbf57" stroke-width="2"/><circle cx="12" cy="12" r="6" fill="none" stroke="#fdbf57" stroke-width="1.2"/><path d="M8.5 12.5l2.2 2.2 4.8-5" fill="none" stroke="#fdbf57" stroke-width="2" stroke-linecap="round"/>'),
  tree: () => svg('<circle cx="12" cy="9" r="6" fill="currentColor"/><rect x="11" y="13" width="2" height="8" fill="currentColor"/>'),
  road: () => svg('<path d="M9 3L5 21M15 3l4 18" stroke="currentColor" stroke-width="2" fill="none"/><path d="M12 5v3M12 11v3M12 17v3" stroke="currentColor" stroke-width="2"/>'),
  water: () => svg('<path d="M3 9c3-2 6 2 9 0s6 2 9 0M3 15c3-2 6 2 9 0s6 2 9 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
};

export function formatTime(hours) {
  const h24 = Math.floor(hours) % 24, m = Math.floor((hours % 1) * 60);
  const ap = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}

/** replaceChildren that skips null/false (the DOM version would print "null"). */
export function put(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
