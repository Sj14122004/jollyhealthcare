// Small dependency-free charts (single series, so no legend: the panel title names the series)
const Charts = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const tip = () => document.getElementById("chartTip");
  const escape = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function showTip(e, html) {
    const t = tip();
    if (!t) return;
    t.innerHTML = html;
    t.classList.add("show");
    const pad = 14, w = t.offsetWidth, h = t.offsetHeight;
    let x = e.clientX + pad, y = e.clientY - h - pad;
    if (x + w > innerWidth - 8) x = e.clientX - w - pad;
    if (y < 8) y = e.clientY + pad;
    t.style.left = x + "px";
    t.style.top = y + "px";
  }
  const hideTip = () => tip()?.classList.remove("show");

  function niceMax(v) {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }

  // Accessible data table behind every chart
  const srTable = (items, head) =>
    `<table class="sr-only"><thead><tr><th>${escape(head[0])}</th><th>${escape(head[1])}</th></tr></thead><tbody>` +
    items.map(i => `<tr><td>${escape(i.label)}</td><td>${escape(i.display ?? i.value)}</td></tr>`).join("") +
    `</tbody></table>`;

  function el(name, attrs, parent) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent?.appendChild(n);
    return n;
  }

  // Path for a bar with 4px rounded top corners, square at the baseline
  function barPath(x, y, w, h) {
    const r = Math.min(4, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  /* Vertical bars: items = [{ label, value, tip }] */
  function columns(container, items, { valueLabel = "Value" } = {}) {
    container.innerHTML = "";
    if (!items.length || items.every(i => !i.value)) {
      container.innerHTML = `<div class="chart-empty">No data yet</div>` + srTable(items, ["Period", valueLabel]);
      return;
    }
    const W = Math.max(container.clientWidth, 280), H = 220;
    const m = { t: 16, r: 8, b: 28, l: 34 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const max = niceMax(Math.max(...items.map(i => i.value)));
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, role: "img", "aria-label": valueLabel }, container);

    for (let k = 0; k <= 4; k++) {
      const v = (max / 4) * k, y = m.t + ih - (v / max) * ih;
      el("line", { x1: m.l, x2: W - m.r, y1: y, y2: y, class: k ? "grid" : "axis" }, svg);
      el("text", { x: m.l - 8, y: y + 4, class: "tick", "text-anchor": "end" }, svg).textContent = Number.isInteger(v) ? v : v.toFixed(1);
    }

    const band = iw / items.length;
    const bw = Math.min(36, band * 0.6);
    const peak = items.reduce((a, b) => (b.value > a.value ? b : a));
    items.forEach((it, i) => {
      const cx = m.l + band * i + band / 2;
      const h = (it.value / max) * ih;
      const g = el("g", { class: "bar-g" }, svg);
      if (h > 0) el("path", { d: barPath(cx - bw / 2, m.t + ih - h, bw, h), class: "bar" }, g);
      el("text", { x: cx, y: H - 8, class: "tick", "text-anchor": "middle" }, svg).textContent = it.label;
      if (it === peak && it.value > 0) {
        el("text", { x: cx, y: m.t + ih - h - 6, class: "bar-val", "text-anchor": "middle" }, svg).textContent = it.value;
      }
      const hit = el("rect", { x: cx - band / 2, y: m.t, width: band, height: ih, class: "hit" }, g);
      hit.addEventListener("mousemove", e => showTip(e, it.tip));
      hit.addEventListener("mouseleave", hideTip);
    });
    container.insertAdjacentHTML("beforeend", srTable(items, ["Period", valueLabel]));
  }

  /* Horizontal bars (HTML): items = [{ label, value, display, tip }] */
  function rows(container, items, { valueLabel = "Value" } = {}) {
    if (!items.length) {
      container.innerHTML = `<div class="chart-empty">No data yet</div>`;
      return;
    }
    const max = Math.max(...items.map(i => i.value)) || 1;
    container.innerHTML = `<div class="hbars">` + items.map((it, i) => `
      <div class="hbar" data-i="${i}">
        <span class="hbar-label">${escape(it.label)}</span>
        <span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(1, (it.value / max) * 100)}%"></span></span>
        <span class="hbar-val">${escape(it.display ?? it.value)}</span>
      </div>`).join("") + `</div>` + srTable(items, ["Plant", valueLabel]);
    container.querySelectorAll(".hbar").forEach(row => {
      const it = items[row.dataset.i];
      row.addEventListener("mousemove", e => showTip(e, it.tip));
      row.addEventListener("mouseleave", hideTip);
    });
  }

  return { columns, rows };
})();
