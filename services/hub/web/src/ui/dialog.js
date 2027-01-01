// Native dialogs (focus is trapped and returned by the browser) and the toast.
import { esc } from "../core/dom.js";

export function sheet(markup, { onClick } = {}) {
  const from = document.activeElement;
  const d = document.createElement("dialog");
  d.innerHTML = markup;
  document.body.append(d);
  d.addEventListener("close", () => { d.remove(); if (from?.isConnected) from.focus({ preventScroll: true }); });
  d.addEventListener("click", (e) => {
    if (e.target === d || e.target.closest("[data-close]") || e.target.closest("a[href]")) d.close();
    else onClick?.(e, d);
  });
  if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  return d;
}
export const closeDialogs = () => document.querySelectorAll("dialog").forEach((d) => (d.close ? d.close() : d.remove()));
let answered = 0;
document.addEventListener("click", (e) => { if (e.detail > 1 && Date.now() - answered < 500) { e.preventDefault(); e.stopPropagation(); } }, true);
export function confirmBox(title, message, ok, onOk, destructive = false) {
  const d = sheet(`<h2 id="dlg-title">${esc(title)}</h2><p>${esc(message)}</p><div class="tools end"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn ${destructive ? "danger" : "primary"}" data-ok>${esc(ok)}</button></div>`, {
    onClick: (e) => { if (e.target.closest("[data-ok]")) { answered = Date.now(); d.close(); onOk(); } },
  });
  d.setAttribute("aria-labelledby", "dlg-title");
}
let timer = 0;
export function toast(text, isError = false) {
  const t = document.getElementById("toast");
  clearTimeout(timer);
  t.textContent = text;
  t.className = `toast show${isError ? " error" : ""}`;
  timer = setTimeout(() => { t.className = "toast"; t.textContent = ""; }, isError ? 6000 : 3000);
}
