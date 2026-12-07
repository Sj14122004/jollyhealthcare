const fmt = (n) => Number(n || 0).toLocaleString("en-IN");
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const day = (ts) => new Date(ts).toLocaleDateString("en-IN");
const dayTime = (ts) =>
  new Date(ts).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const fail = (err) => toast("Error: " + (err.message || err), "error");
const $ = (id) => document.getElementById(id);

function ago(ts) {
  const s = Math.max(1, Math.round((Date.now() - new Date(ts)) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.round(m / 60);
  if (h < 24) return h + "h ago";
  const d = Math.round(h / 24);
  if (d < 30) return d + "d ago";
  return day(ts);
}

const statusClass = (s) =>
  ({ New: "mint", Contacted: "blue", Quoted: "amber", Closed: "grey" })[s] || "blue";
const badge = (s) => `<span class="badge ${statusClass(s)}">${esc(s)}</span>`;

function toast(html, type = "info", ms = 5000) {
  const box = $("toasts");
  if (!box) return alert(html.replace(/<[^>]+>/g, ""));
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.innerHTML = html;
  box.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => {
    t.classList.remove("show");
    setTimeout(() => t.remove(), 300);
  }, ms);
}
