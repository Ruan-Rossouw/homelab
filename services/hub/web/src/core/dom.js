// HTML helpers. Every string that comes from outside goes through esc().
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const enc = (v) => encodeURIComponent(String(v));

const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute("data-key") || n.id || null : null);
const same = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);

// Update the page in place, so a refresh keeps focus, scroll, typed text and
// drawn charts. Elements marked data-static manage their own children.
export function morph(target, markup) {
  const t = document.createElement("template");
  t.innerHTML = markup;
  children(target, t.content);
}
function children(from, to) {
  let cur = from.firstChild;
  for (let next = to.firstChild; next;) {
    const after = next.nextSibling;
    if (cur && same(cur, next)) { node(cur, next); cur = cur.nextSibling; } else {
      let found = null;
      const k = keyOf(next);
      if (k) for (let n = cur; n; n = n.nextSibling) if (same(n, next)) { found = n; break; }
      if (found) { from.insertBefore(found, cur); node(found, next); } else from.insertBefore(next, cur);
    }
    next = after;
  }
  while (cur) { const n = cur.nextSibling; from.removeChild(cur); cur = n; }
}
function node(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  const was = a.getAttribute("value") ?? "";
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(a.nodeName === "DETAILS" && name === "open")) a.removeAttribute(name);
  if (a.nodeName === "INPUT") {
    // what someone typed or dragged is theirs until the data behind it changes
    const v = b.getAttribute("value") ?? "";
    if (v !== was && a !== document.activeElement && a.value !== v) a.value = v;
    return;
  }
  if (a.hasAttribute("data-static")) return;
  const slider = a.nodeName === "OUTPUT" && a.previousElementSibling;
  if (slider && slider.type === "range") { a.textContent = `${slider.value}%`; return; }
  children(a, b);
}
