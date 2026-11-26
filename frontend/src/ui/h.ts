/** 极简 hyperscript，避免为一个小客户端引入框架。 */

type Attr = string | number | boolean | null | undefined | (() => void) | Record<string, string>;

export interface VNode {
  el: HTMLElement;
}

function apply(el: HTMLElement, attrs: Record<string, Attr>): void {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style') {
      if (typeof v === 'object') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
      else el.setAttribute('style', String(v));
    } else if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'dataset') {
      if (typeof v === 'object') for (const [d, val] of Object.entries(v)) el.dataset[d] = val;
    } else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
}

export function h(
  tag: string,
  attrs: Record<string, Attr> = {},
  children: Array<Node | string | boolean | null | undefined | VNode> = [],
): HTMLElement {
  const el = document.createElement(tag);
  apply(el, attrs);
  mount(el, children);
  return el;
}

export function mount(parent: HTMLElement, children: Array<Node | string | boolean | null | undefined | VNode>): void {
  for (const c of children) {
    if (c === null || c === undefined || typeof c === 'boolean') continue;
    if (typeof c === 'string') parent.appendChild(document.createTextNode(c));
    else if ('el' in c) parent.appendChild(c.el);
    else parent.appendChild(c);
  }
}

export function clear(el: HTMLElement): void {
  el.replaceChildren();
}

export function cardEl(src: string, cls = '', alt = ''): HTMLElement {
  const wrap = h('div', { class: `card ${cls}` });
  wrap.appendChild(h('img', { src: `/cards/${src}.jpg`, alt, draggable: 'false' }));
  return wrap;
}

export function backEl(cls = ''): HTMLElement {
  return h('div', { class: `card back ${cls}` });
}
