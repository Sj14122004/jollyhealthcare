const fmt = n => Number(n || 0).toLocaleString("en-IN");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const day = ts => new Date(ts).toLocaleDateString("en-IN");
const dayTime = ts => new Date(ts).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
const fail = err => toast("Error: " + (err.message || err), "error");
const $ = id => document.getElementById(id);

function ago(ts) {
  const s = Math.max(1, Math.round((Date.now() - new Date(ts)) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return m + "m ago";
  const h = Math.round(m / 60); if (h < 24) return h + "h ago";
  const d = Math.round(h / 24); if (d < 30) return d + "d ago";
  return day(ts);
}

const statusClass = s => ({ New: "mint", Contacted: "blue", Quoted: "amber", Closed: "grey" }[s] || "blue");
const badge = s => `<span class="badge ${statusClass(s)}">${esc(s)}</span>`;

/* ===== Toasts ===== */
function toast(html, type = "info", ms = 5000) {
  const box = $("toasts");
  if (!box) return alert(html.replace(/<[^>]+>/g, ""));
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.innerHTML = html;
  box.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, ms);
}

/* ===== Shared shell: logout, who am I, New badge, realtime ===== */
function updateNavBadge(rfqs) {
  const n = rfqs.filter(r => r.status === "New").length;
  const el = $("navNew");
  if (el) { el.textContent = n || ""; el.hidden = !n; }
}

async function initShell(onRfqChange) {
  $("logout")?.addEventListener("click", e => { e.preventDefault(); Auth.logout(); });
  const who = $("whoami");
  if (who) who.textContent = await Auth.email();

  let timer;
  DB.watchRfqs(payload => {
    if (payload.eventType === "INSERT") {
      const r = payload.new;
      toast(`<b>New RFQ</b> · ${esc(r.node)}<br>${esc(r.buyer)} — ${fmt(r.qty)} units`, "success", 7000);
    }
    // Several changes can arrive together: refresh once
    clearTimeout(timer);
    timer = setTimeout(() => Loader.silent(() => onRfqChange(payload)).catch(fail), 250);
  });
}

/* ===== Login ===== */
// Text captcha drawn on a canvas. Checked in the browser only.
const Captcha = {
  code: "",
  chars: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", // no look-alikes (0/O, 1/I)
  rand: (a, b) => a + Math.random() * (b - a),
  draw(canvas) {
    const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height, r = this.rand;
    this.code = Array.from({ length: 5 }, () => this.chars[Math.floor(Math.random() * this.chars.length)]).join("");
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#f2f6fb"; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(27,42,61,${r(.1, .3)})`; ctx.fillRect(r(0, w), r(0, h), 2, 2); }
    [...this.code].forEach((ch, i) => {
      ctx.save();
      ctx.translate(18 + i * 28, h / 2 + r(-4, 6));
      ctx.rotate(r(-.35, .35));
      ctx.font = `bold ${Math.round(r(24, 30))}px Georgia, serif`;
      ctx.fillStyle = `hsl(${Math.round(r(200, 260))},55%,${Math.round(r(25, 40))}%)`;
      ctx.textBaseline = "middle";
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(62,184,138,${r(.4, .7)})`; ctx.lineWidth = r(1, 2);
      ctx.beginPath(); ctx.moveTo(0, r(0, h));
      ctx.bezierCurveTo(r(0, w), r(0, h), r(0, w), r(0, h), w, r(0, h)); ctx.stroke();
    }
  },
  check(value) { return value.trim().toUpperCase() === this.code; }
};

function initLogin() {
  const form = $("loginForm");
  const msg = $("loginMsg");
  const img = $("captchaImg");
  const newCode = () => { Captcha.draw(img); form.captcha.value = ""; };
  newCode();
  $("captchaRefresh").addEventListener("click", () => { newCode(); form.captcha.focus(); });
  form.addEventListener("submit", async e => {
    e.preventDefault();
    msg.textContent = "";
    if (!Captcha.check(form.captcha.value)) {
      msg.textContent = "The captcha code doesn't match. Try the new one.";
      newCode(); form.captcha.focus();
      return;
    }
    Loader.start("Signing in…");
    try {
      await Auth.login(form.email.value.trim(), form.password.value);
      // Keep the loading screen up until the dashboard has loaded
      Loader.text("Opening dashboard…");
      location.replace("index.html");
    } catch (err) {
      Loader.stop();
      msg.textContent = err.message;
      newCode();
    }
  });
}

/* ===== Dashboard ===== */
function startOfWeek(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Monday
  return x;
}

async function renderDashboard() {
  const [plants, rfqs] = await Promise.all([DB.plants(), DB.rfqs()]);
  updateNavBadge(rfqs);

  const quoted = rfqs.filter(r => r.status === "Quoted" || r.status === "Closed").length;
  $("statPlants").textContent = plants.length;
  $("statRfqs").textContent = rfqs.length;
  $("statNew").textContent = rfqs.filter(r => r.status === "New").length;
  $("statQty").textContent = fmt(rfqs.reduce((s, r) => s + r.qty, 0));
  $("statRate").textContent = rfqs.length ? Math.round((quoted / rfqs.length) * 100) + "%" : "0%";

  // RFQs per week, last 8 weeks
  const thisWeek = startOfWeek(new Date());
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const start = new Date(thisWeek);
    start.setDate(start.getDate() - 7 * (7 - i));
    return { start, count: 0, units: 0 };
  });
  for (const r of rfqs) {
    const w = weeks.find(w => w.start.getTime() === startOfWeek(r.created_at).getTime());
    if (w) { w.count++; w.units += r.qty; }
  }
  Charts.columns($("chartWeekly"), weeks.map(w => {
    const label = w.start.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    return {
      label,
      value: w.count,
      tip: `<div class="tip-title">Week of ${esc(label)}</div><b>${w.count}</b> RFQ${w.count === 1 ? "" : "s"} · ${fmt(w.units)} units`
    };
  }), { valueLabel: "RFQs" });

  // Units by plant, top 6
  const byNode = {};
  for (const r of rfqs) {
    const n = (byNode[r.node] ||= { node: r.node, units: 0, count: 0, molecule: r.plants?.molecule });
    n.units += r.qty; n.count++;
  }
  const top = Object.values(byNode).sort((a, b) => b.units - a.units).slice(0, 6);
  Charts.rows($("chartPlants"), top.map(n => ({
    label: n.node,
    value: n.units,
    display: fmt(n.units),
    tip: `<div class="tip-title">${esc(n.node)}</div>${esc(n.molecule || "")}<br><b>${fmt(n.units)}</b> units · ${n.count} RFQ${n.count === 1 ? "" : "s"}`
  })), { valueLabel: "Units requested" });

  // Pipeline
  $("pipeline").innerHTML = RFQ_STATUSES.map(s => {
    const list = rfqs.filter(r => r.status === s);
    return `<a class="stage ${statusClass(s)}" href="rfqs.html?status=${encodeURIComponent(s)}">
      <div class="stage-name">${badge(s)}</div>
      <div class="stage-count">${list.length}</div>
      <div class="stage-units">${fmt(list.reduce((a, r) => a + r.qty, 0))} units</div>
    </a>`;
  }).join("");

  const latest = rfqs.slice(0, 5);
  $("latestRfqs").innerHTML = latest.length ? latest.map(r => `
    <tr class="clickable" data-href="rfqs.html#${r.id}">
      <td>${day(r.created_at)}</td>
      <td class="node">${esc(r.node)}</td>
      <td>${esc(r.buyer)}</td>
      <td>${fmt(r.qty)}</td>
      <td>${badge(r.status)}</td>
    </tr>`).join("") : `<tr><td colspan="5" class="empty">No RFQs yet</td></tr>`;
}

function initDashboard() {
  $("latestRfqs").addEventListener("click", e => {
    const tr = e.target.closest("tr[data-href]");
    if (tr) location.href = tr.dataset.href;
  });
  let resize;
  addEventListener("resize", () => { clearTimeout(resize); resize = setTimeout(() => Loader.silent(renderDashboard).catch(fail), 200); });
  return renderDashboard();
}

/* ===== Plant Vault ===== */
const vault = { plants: [], rfqs: [], revealed: {} };
const MASK = `<span class="masked" aria-label="Hidden">●●●●●●●●</span>`;

function renderPlants() {
  const q = ($("plantSearch")?.value || "").trim().toLowerCase();
  const counts = {};
  vault.rfqs.forEach(r => (counts[r.node] = (counts[r.node] || 0) + 1));
  const list = vault.plants.filter(p => !q || `${p.node} ${p.molecule} ${p.form} ${p.cert}`.toLowerCase().includes(q));

  $("plantRows").innerHTML = list.length ? list.map(p => {
    const s = vault.revealed[p.node];
    return `
    <tr>
      <td class="node">${esc(p.node)}</td>
      <td class="secret">${s ? esc(s.name) : MASK}</td>
      <td class="secret">${s ? esc(s.address) : MASK}</td>
      <td class="secret">${s ? esc(s.license) : MASK}</td>
      <td>${esc(p.molecule)}</td>
      <td>${esc(p.form)}</td>
      <td><span class="badge mint">${esc(p.cert)}</span></td>
      <td>${fmt(p.moq)}</td>
      <td>${counts[p.node] ? `<a href="rfqs.html?node=${encodeURIComponent(p.node)}">${counts[p.node]}</a>` : "0"}</td>
      <td class="row-actions">
        <button class="btn btn-ghost" data-reveal="${esc(p.node)}">${s ? "Hide" : "Reveal"}</button>
        <button class="btn btn-danger" data-del="${esc(p.node)}">Delete</button>
      </td>
    </tr>`;
  }).join("") : `<tr><td colspan="10" class="empty">${q ? "No plants match your search" : "No plants added"}</td></tr>`;
}

async function renderRevealLog() {
  const log = await DB.revealLog();
  $("revealRows").innerHTML = log.length ? log.map(l => `
    <tr>
      <td title="${esc(dayTime(l.created_at))}">${esc(ago(l.created_at))}</td>
      <td class="node">${esc(l.node)}</td>
      <td>${esc(l.actor)}</td>
      <td>${l.context === "rfq" ? "RFQ details" : "Plant Vault"}</td>
    </tr>`).join("") : `<tr><td colspan="4" class="empty">No one has viewed confidential details yet</td></tr>`;
}

async function loadPlants() {
  [vault.plants, vault.rfqs] = await Promise.all([DB.plants(), DB.rfqs()]);
  updateNavBadge(vault.rfqs);
  renderPlants();
}

async function initPlants() {
  await Promise.all([loadPlants(), renderRevealLog()]);
  $("plantSearch").addEventListener("input", renderPlants);

  $("plantForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target;
    try {
      await DB.addPlant({
        node: f.node.value.trim().toUpperCase(),
        name: f.name.value.trim(),
        address: f.address.value.trim(),
        license: f.license.value.trim(),
        molecule: f.molecule.value.trim(),
        form: f.form.value,
        cert: f.cert.value,
        moq: Number(f.moq.value)
      });
      toast(`Plant <b>${esc(f.node.value.trim().toUpperCase())}</b> saved`, "success");
      f.reset();
      await loadPlants();
    } catch (err) {
      fail(err.code === "23505" ? { message: "That Node ID already exists." } : err);
    }
  });

  $("plantRows").addEventListener("click", async e => {
    const btn = e.target.closest("button");
    if (!btn) return;

    if (btn.dataset.reveal) {
      const node = btn.dataset.reveal;
      if (vault.revealed[node]) { delete vault.revealed[node]; return renderPlants(); }
      try {
        vault.revealed[node] = await Loader.silent(() => DB.revealPlant(node, "vault"));
        renderPlants();
        await Loader.silent(renderRevealLog);
      } catch (err) { fail(err); }
      return;
    }

    if (btn.dataset.del) {
      const node = btn.dataset.del;
      if (!confirm(`Delete ${node}?`)) return;
      try {
        await DB.deletePlant(node);
        delete vault.revealed[node];
        toast(`Plant <b>${esc(node)}</b> deleted`);
        await loadPlants();
      } catch (err) { fail(err.code === "23503" ? { message: "This plant has RFQs and cannot be deleted." } : err); }
    }
  });
}

/* ===== RFQ Inquiries ===== */
const pipe = { rfqs: [], view: localStorage.getItem("rfqView") || "board", openId: null, plant: null };

function filteredRfqs() {
  const q = $("fSearch").value.trim().toLowerCase();
  const status = $("fStatus").value;
  const node = $("fNode").value;
  const from = $("fFrom").value ? new Date($("fFrom").value + "T00:00:00") : null;
  const to = $("fTo").value ? new Date($("fTo").value + "T23:59:59") : null;
  return pipe.rfqs.filter(r => {
    if (status && r.status !== status) return false;
    if (node && r.node !== node) return false;
    const t = new Date(r.created_at);
    if (from && t < from) return false;
    if (to && t > to) return false;
    if (q && !`${r.buyer} ${r.company || ""} ${r.email} ${r.node} ${r.plants?.molecule || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderRfqs() {
  const list = filteredRfqs();
  const total = pipe.rfqs.length;
  $("resultCount").textContent = list.length === total ? `${total} RFQ${total === 1 ? "" : "s"}` : `Showing ${list.length} of ${total} RFQs`;

  // Keep the node filter in sync with the data
  const nodeSel = $("fNode");
  const current = nodeSel.value;
  const nodes = [...new Set(pipe.rfqs.map(r => r.node))].sort();
  nodeSel.innerHTML = `<option value="">All plants</option>` + nodes.map(n => `<option ${n === current ? "selected" : ""}>${esc(n)}</option>`).join("");

  $("board").hidden = pipe.view !== "board";
  $("tableView").hidden = pipe.view !== "table";
  document.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("active", b.dataset.view === pipe.view));

  if (pipe.view === "board") {
    $("board").innerHTML = RFQ_STATUSES.map(s => {
      const col = list.filter(r => r.status === s);
      return `
      <section class="col" data-status="${s}">
        <header class="col-head">
          ${badge(s)}<span class="col-count">${col.length}</span>
          <span class="col-units">${fmt(col.reduce((a, r) => a + r.qty, 0))} units</span>
        </header>
        <div class="col-body">
          ${col.map(r => `
            <div class="card" role="button" tabindex="0" draggable="true" data-id="${r.id}">
              <div class="card-top"><span class="node">${esc(r.node)}</span><span class="card-age">${esc(ago(r.created_at))}</span></div>
              <div class="card-buyer">${esc(r.buyer)}</div>
              ${r.company ? `<div class="card-company">${esc(r.company)}</div>` : ""}
              <div class="card-meta">${esc(r.plants?.molecule || "")} · <b>${fmt(r.qty)}</b> units</div>
            </div>`).join("") || `<div class="col-empty">Drop here</div>`}
        </div>
      </section>`;
    }).join("");
  } else {
    $("rfqRows").innerHTML = list.length ? list.map(r => `
      <tr class="clickable" data-id="${r.id}">
        <td>${day(r.created_at)}</td>
        <td class="node">${esc(r.node)}</td>
        <td>${esc(r.plants?.molecule || "—")}</td>
        <td>${esc(r.buyer)}</td>
        <td>${esc(r.company || "—")}</td>
        <td>${esc(r.email)}</td>
        <td>${fmt(r.qty)}</td>
        <td>
          <select data-status-id="${r.id}">
            ${RFQ_STATUSES.map(s => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </td>
        <td>${r.status === "Closed" ? `<button class="btn btn-danger" data-del-rfq="${r.id}" title="Delete this closed RFQ">Delete</button>` : ""}</td>
      </tr>`).join("") : `<tr><td colspan="9" class="empty">${total ? "No RFQs match your filters" : "No RFQs yet"}</td></tr>`;
  }
}

async function loadRfqs() {
  pipe.rfqs = await DB.rfqs();
  updateNavBadge(pipe.rfqs);
  renderRfqs();
}

async function deleteRfq(id) {
  const r = pipe.rfqs.find(x => x.id == id);
  if (!r || r.status !== "Closed") return;
  if (!confirm(`Delete RFQ #${r.id} from ${r.buyer} (${r.node})? This can't be undone.`)) return;
  try {
    await Loader.silent(() => DB.deleteRfq(r.id));
    pipe.rfqs = pipe.rfqs.filter(x => x.id != r.id);
    if (pipe.openId == r.id) closeDrawer();
    renderRfqs();
    updateNavBadge(pipe.rfqs);
    toast(`RFQ #${r.id} deleted`, "success", 2500);
  } catch (err) { fail(err); }
}

async function changeStatus(id, status) {
  const r = pipe.rfqs.find(x => x.id == id);
  if (!r || r.status === status) return;
  const before = r.status;
  r.status = status; // optimistic
  renderRfqs();
  try {
    await Loader.silent(() => DB.setRfqStatus(id, status));
    toast(`RFQ #${id} moved to <b>${esc(status)}</b>`, "success", 2500);
    if (pipe.openId == id) await Loader.silent(renderDrawer);
  } catch (err) {
    r.status = before;
    renderRfqs();
    fail(err);
  }
}

/* ----- Detail drawer ----- */
async function openDrawer(id) {
  pipe.openId = id;
  pipe.plant = null;
  history.replaceState(null, "", "#" + id);
  $("drawer").classList.add("open");
  $("drawer").setAttribute("aria-hidden", "false");
  $("drawerBackdrop").hidden = false;
  $("drawerBody").innerHTML = `<div class="drawer-loading">Loading…</div>`;
  try { await Loader.silent(renderDrawer); } catch (err) { fail(err); }
}

function closeDrawer() {
  pipe.openId = null;
  history.replaceState(null, "", location.pathname + location.search);
  $("drawer").classList.remove("open");
  $("drawer").setAttribute("aria-hidden", "true");
  $("drawerBackdrop").hidden = true;
}

function eventLine(ev) {
  if (ev.kind === "created") return `<b>RFQ received</b> from the storefront`;
  if (ev.kind === "status") return `<b>${esc(ev.actor)}</b> moved it ${badge(ev.from_status)} → ${badge(ev.to_status)}`;
  return `<b>${esc(ev.actor)}</b> added a note<div class="note">${esc(ev.note)}</div>`;
}

async function renderDrawer() {
  const id = pipe.openId;
  const r = pipe.rfqs.find(x => x.id == id);
  if (!r) { $("drawerBody").innerHTML = `<div class="empty">RFQ #${esc(id)} not found.</div>`; return; }
  const events = await DB.rfqEvents(r.id);
  if (pipe.openId != id) return;
  const p = r.plants || {};
  const moqOk = p.moq ? r.qty >= p.moq : true;

  $("drawerBody").innerHTML = `
    <div class="drawer-head">
      <div class="drawer-id">RFQ #${r.id} · <span title="${esc(dayTime(r.created_at))}">${esc(ago(r.created_at))}</span></div>
      <h2>${esc(r.buyer)}</h2>
      ${r.company ? `<div class="muted">${esc(r.company)}</div>` : ""}
      <a href="mailto:${esc(r.email)}?subject=${encodeURIComponent("Your quote request for " + r.node)}">${esc(r.email)}</a>
    </div>

    <div class="drawer-section">
      <label>Status</label>
      <select id="drawerStatus">${RFQ_STATUSES.map(s => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select>
      ${r.status === "Closed" ? `<button class="btn btn-danger" id="drawerDelete">Delete RFQ</button>` : ""}
    </div>

    <div class="drawer-section kv">
      <div><span>Node ID</span><b class="node">${esc(r.node)}</b></div>
      <div><span>Product</span><b>${esc(p.molecule || "—")} · ${esc(p.form || "")}</b></div>
      <div><span>Certification</span><b>${esc(p.cert || "—")}</b></div>
      <div><span>Target quantity</span><b>${fmt(r.qty)} units</b></div>
      <div><span>Plant MOQ</span><b>${p.moq ? fmt(p.moq) : "—"} ${p.moq ? (moqOk ? `<span class="badge mint">Meets MOQ</span>` : `<span class="badge amber">Below MOQ</span>`) : ""}</b></div>
    </div>

    ${r.message ? `<div class="drawer-section"><label>Buyer message</label><div class="message">${esc(r.message)}</div></div>` : ""}

    <div class="drawer-section reveal-box">
      <label>Manufacturing plant</label>
      ${pipe.plant ? `
        <div class="kv">
          <div><span>Name</span><b class="secret">${esc(pipe.plant.name)}</b></div>
          <div><span>Address</span><b class="secret">${esc(pipe.plant.address)}</b></div>
          <div><span>License</span><b class="secret">${esc(pipe.plant.license)}</b></div>
        </div>` : `
        <p class="muted small">The real plant identity is confidential. Revealing it is recorded in the access log.</p>
        <button class="btn btn-ghost" id="drawerReveal">Reveal plant identity</button>`}
    </div>

    <div class="drawer-section">
      <label>Activity</label>
      <ol class="timeline">
        ${events.map(ev => `<li class="ev-${ev.kind}"><div>${eventLine(ev)}</div><time title="${esc(dayTime(ev.created_at))}">${esc(ago(ev.created_at))}</time></li>`).join("")}
      </ol>
      <form id="noteForm" class="note-form">
        <textarea name="note" rows="3" maxlength="2000" placeholder="Add an internal note (call summary, price discussed, next step…)" required></textarea>
        <button class="btn btn-mint" type="submit">Add note</button>
      </form>
    </div>`;

  $("drawerStatus").addEventListener("change", e => changeStatus(r.id, e.target.value));
  $("drawerDelete")?.addEventListener("click", () => deleteRfq(r.id));
  $("drawerReveal")?.addEventListener("click", async () => {
    try { pipe.plant = await Loader.silent(() => DB.revealPlant(r.node, "rfq")); await Loader.silent(renderDrawer); }
    catch (err) { fail(err); }
  });
  $("noteForm").addEventListener("submit", async e => {
    e.preventDefault();
    const note = e.target.note.value.trim();
    if (!note) return;
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try { await Loader.silent(() => DB.addNote(r.id, note)); await Loader.silent(renderDrawer); }
    catch (err) { btn.disabled = false; fail(err); }
  });
}

/* ----- CSV export (exports what the filters currently show) ----- */
function exportCsv() {
  const list = filteredRfqs();
  if (!list.length) return toast("Nothing to export");
  // Prefix cells that a spreadsheet would treat as a formula
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = ["RFQ ID", "Created", "Node ID", "Molecule", "Dosage Form", "Certification", "Buyer", "Company", "Email", "Quantity", "MOQ", "Status", "Message"];
  const rows = list.map(r => [
    r.id, new Date(r.created_at).toISOString(), r.node, r.plants?.molecule, r.plants?.form, r.plants?.cert,
    r.buyer, r.company, r.email, r.qty, r.plants?.moq, r.status, r.message
  ]);
  const csv = "﻿" + [head, ...rows].map(row => row.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `jollyrx-rfqs-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`Exported ${list.length} RFQ${list.length === 1 ? "" : "s"}`, "success", 2500);
}

async function initRfqs() {
  $("fStatus").innerHTML += RFQ_STATUSES.map(s => `<option>${s}</option>`).join("");
  const params = new URLSearchParams(location.search);
  if (params.get("status")) $("fStatus").value = params.get("status");

  await loadRfqs();
  if (params.get("node")) { $("fNode").value = params.get("node"); renderRfqs(); }

  ["fSearch", "fStatus", "fNode", "fFrom", "fTo"].forEach(id => $(id).addEventListener("input", renderRfqs));
  document.querySelectorAll(".seg-btn").forEach(b => b.addEventListener("click", () => {
    pipe.view = b.dataset.view;
    localStorage.setItem("rfqView", pipe.view);
    renderRfqs();
  }));
  $("exportCsv").addEventListener("click", exportCsv);

  // Board: open on click, drag to change status
  const board = $("board");
  board.addEventListener("click", e => {
    const card = e.target.closest(".card");
    if (card) openDrawer(card.dataset.id);
  });
  board.addEventListener("keydown", e => {
    const card = e.target.closest(".card");
    if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openDrawer(card.dataset.id); }
  });
  board.addEventListener("dragstart", e => {
    const card = e.target.closest(".card");
    if (!card) return;
    e.dataTransfer.setData("text/plain", card.dataset.id);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  board.addEventListener("dragend", e => {
    e.target.closest(".card")?.classList.remove("dragging");
    board.querySelectorAll(".col.over").forEach(c => c.classList.remove("over"));
  });
  board.addEventListener("dragover", e => {
    const col = e.target.closest(".col");
    if (!col) return;
    e.preventDefault();
    board.querySelectorAll(".col.over").forEach(c => c !== col && c.classList.remove("over"));
    col.classList.add("over");
  });
  board.addEventListener("drop", e => {
    const col = e.target.closest(".col");
    if (!col) return;
    e.preventDefault();
    col.classList.remove("over");
    changeStatus(e.dataTransfer.getData("text/plain"), col.dataset.status);
  });

  // Table: open on row click, change status inline
  $("rfqRows").addEventListener("click", e => {
    if (e.target.closest("select")) return;
    const del = e.target.closest("[data-del-rfq]");
    if (del) { deleteRfq(del.dataset.delRfq); return; }
    const tr = e.target.closest("tr[data-id]");
    if (tr) openDrawer(tr.dataset.id);
  });
  $("rfqRows").addEventListener("change", e => {
    const id = e.target.dataset.statusId;
    if (id) changeStatus(id, e.target.value);
  });

  $("drawerClose").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);
  addEventListener("keydown", e => { if (e.key === "Escape" && pipe.openId) closeDrawer(); });

  const hashId = location.hash.slice(1);
  if (/^\d+$/.test(hashId)) openDrawer(hashId);
}

async function refreshRfqs() {
  await loadRfqs();
  // Don't wipe a note the admin is typing
  if (pipe.openId && !document.querySelector("#noteForm textarea")?.value) await renderDrawer();
}

/* ===== Router ===== */
(async () => {
  const page = document.body.dataset.page;
  if (page === "login") return initLogin();
  // One loading screen for the whole first load, so it doesn't blink between requests
  Loader.start("Loading…");
  if (!(await Auth.guard())) return; // keeps the loader up while going to login
  try {
    // Storefront RFQ badge for pages that don't load the storefront RFQs themselves
    const storefrontBadge = async () => updateNavBadge(await DB.rfqs());
    if (page === "dashboard") { await initDashboard(); await initShell(renderDashboard); await CommerceUI.dashboard(); }
    if (page === "plants") { await initPlants(); await initShell(loadPlants); }
    if (page === "rfqs") { await initRfqs(); await initShell(refreshRfqs); }
    if (page === "requests") { await initShell(storefrontBadge); await CommerceUI.initRequests(); }
    if (page === "buyers") { await initShell(storefrontBadge); await CommerceUI.initBuyers(); }
    if (page === "messages") { await initShell(storefrontBadge); await CommerceUI.initMessages(); }
    if (["requests", "buyers", "messages"].includes(page)) Loader.silent(storefrontBadge).catch(() => {});
    if (!["dashboard"].includes(page)) CommerceUI.badges();
    setInterval(() => CommerceUI.badges(), 120000);
  } catch (err) { fail(err); }
  finally { Loader.stop(); }
})();
