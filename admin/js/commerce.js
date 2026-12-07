/* Buyer portal admin: Buyer Requests, Buyers, Messages and the dashboard panel.
   Data comes from the JollyRx commerce Worker (COMMERCE_API) through Commerce.* in db.js.
   Uses the shared helpers from app.js (esc, fmt, ago, day, dayTime, toast, fail, $) at call time. */
const CommerceUI = (() => {
  const KIND = { rfq: "RFQ", sample: "Sample", audit: "Audit", sourcing: "Sourcing", complaint: "Complaint", forecast: "Forecast" };
  const KIND_CLASS = { rfq: "blue", sample: "mint", audit: "grey", sourcing: "amber", complaint: "red", forecast: "blue" };
  // Statuses the admin may set, per request type (the Worker enforces the same lists)
  const FLOWS = {
    rfq: ["Under review", "Quoted", "Tech transfer", "Exhibit batch", "Commercial batch", "QC release", "Dispatched", "Delivered", "Closed", "Rejected"],
    sample: ["Approved", "Dispatched", "Delivered", "Rejected"],
    audit: ["Scheduled", "Completed", "Rejected"],
    sourcing: ["Searching", "Match found", "No match"],
    complaint: ["Investigating", "CAPA in progress", "Closed", "Rejected"],
    forecast: ["Confirmed", "Partially confirmed", "Declined"]
  };
  const ORDER_STAGES = ["PO issued", "Tech transfer", "Exhibit batch", "Commercial batch", "QC release", "Dispatched", "Delivered"];
  const milestoneDue = (o, m) => ORDER_STAGES.indexOf(o.status) >= ORDER_STAGES.indexOf(m.trigger);
  const PRODUCTION = ["Tech transfer", "Exhibit batch", "Commercial batch", "QC release", "Dispatched", "Delivered"];
  const FINISHED = ["Delivered", "Completed", "Match found", "No match", "Closed", "Rejected", "Declined", "Confirmed", "Partially confirmed"];
  const BUYER_TURN = ["Quoted", "Awaiting approval"];

  const sClass = s => ["Accepted", "PO issued", "Delivered", "Completed", "Match found", "Approved"].includes(s) ? "mint"
    : ["Quoted", "Negotiating", "Awaiting approval", "Searching", "Scheduled", "Submitted"].includes(s) ? "amber"
    : ["Closed", "Rejected", "Declined", "No match"].includes(s) ? "grey" : "blue";
  const sBadge = s => `<span class="badge ${sClass(s)}">${esc(s)}</span>`;
  const kBadge = k => `<span class="badge ${KIND_CLASS[k] || "blue"}">${KIND[k] || esc(k)}</span>`;
  const money = (v, cur) => (cur === "INR" ? "₹" : cur === "EUR" ? "€" : "$") + Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const expired = o => !!(o.quote && o.quote.validUntil && new Date(o.quote.validUntil + "T23:59:59") < new Date());
  const lastAt = o => (o.history && o.history.length ? o.history[o.history.length - 1].at : o.created);
  const isHttps = u => /^https:\/\//i.test(u || "");
  const plus30 = () => new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const product = o => o.kind === "sourcing"
    ? `${esc((o.details || {}).molecule || "—")}<div class="muted small">${esc([(o.details || {}).strength, (o.details || {}).form].filter(Boolean).join(" · ") || "Not in catalogue")}</div>`
    : `<span class="node">${esc(o.node)}</span>${o.kind === "complaint" ? `<div class="muted small">${esc((o.details || {}).severity || "")} · ${esc((o.details || {}).category || "")}</div>`
       : state.plants[o.node] ? `<div class="muted small">${esc(state.plants[o.node].molecule)}</div>` : ""}`;

  // What the admin should do next ("" when it is the buyer's turn or the request is finished)
  function nextStep(o) {
    if (((o.thread || []).slice(-1)[0] || {}).from === "buyer") return "Reply to buyer";
    if (["Artwork received", "Changes requested"].includes(o.artworkStatus)) return "Send artwork proof";
    if (o.po && (o.po.milestones || []).some(m => m.status === "pending" && milestoneDue(o, m))) return "Raise invoice";
    if (o.kind === "complaint") return { Submitted: "Start investigation", Investigating: "Share root cause / CAPA", "CAPA in progress": "Verify CAPA & close" }[o.status] || "";
    if (o.kind === "forecast") return o.status === "Submitted" ? "Confirm capacity" : "";
    if (o.kind === "rfq") {
      if (o.status === "Submitted") return "Review & quote";
      if (o.status === "Under review") return "Send a quote";
      if (o.status === "Negotiating") return "Answer counter-offer";
      if (o.status === "Quoted" && expired(o)) return "Quote expired – re-quote";
      if (o.status === "Accepted" && !(o.vault || []).length) return "Release documents";
      if (o.status === "PO issued") return "Start production";
      return "";
    }
    if (o.status === "Submitted") return { sample: "Approve sample", audit: "Schedule audit", sourcing: "Search partner plants" }[o.kind];
    if (o.kind === "sample" && o.status === "Approved") return "Dispatch sample";
    if (o.kind === "sourcing" && o.status === "Searching") return "Report match";
    return "";
  }

  const state = { requests: [], buyers: [], msgs: [], plants: {}, open: null, revealed: null, matches: null, msgFilter: "open" };

  function setBadge(id, n) { const el = $(id); if (el) { el.textContent = n || ""; el.hidden = !n; } }
  function showNotConfigured() {
    const box = $("notConfigured");
    if (!box) return;
    box.hidden = false;
    box.innerHTML = `<b>Buyer portal not connected.</b> Set <code>COMMERCE_API</code> in <code>admin/.env</code> to the deployed JollyRx Worker URL,
      run <code>npm start</code> again, and add this site's address to <code>ALLOWED_ORIGIN</code> in the commerce <code>.env</code>.`;
  }
  async function loadPlants() {
    try { (await DB.plants()).forEach(p => (state.plants[p.node] = p)); } catch { /* names are optional */ }
  }

  /* ===== Sidebar badges (every page) ===== */
  async function badges() {
    if (!Commerce.configured()) return;
    try {
      const [reqs, buyers, msgs] = await Loader.silent(() => Promise.all([Commerce.requests(), Commerce.buyers(), Commerce.messages()]));
      setBadge("navAction", reqs.filter(nextStep).length);
      setBadge("navBuyers", buyers.filter(b => b.status === "pending").length);
      setBadge("navMsgs", msgs.filter(m => !m.done).length);
      return { reqs, buyers, msgs };
    } catch { /* badges are best effort */ }
  }

  /* ===== Dashboard panel ===== */
  async function dashboard() {
    if (!Commerce.configured()) { showNotConfigured(); $("cStats").hidden = true; return; }
    const data = await badges();
    if (!data) { $("cStats").innerHTML = `<div class="stat"><div class="label">Buyer portal</div><div class="value small">Unreachable</div></div>`; return; }
    const { reqs, buyers, msgs } = data;
    const action = reqs.filter(nextStep);
    const pos = reqs.filter(o => o.po);
    const poValue = {};
    pos.forEach(o => (poValue[o.po.currency] = (poValue[o.po.currency] || 0) + Number(o.po.value || 0)));
    const stat = (label, value, hint, href) => `<a class="stat stat-link" href="${href}"><div class="label">${label}</div><div class="value">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ""}</a>`;
    $("cStats").innerHTML =
      stat("Needs your action", action.length, "Quotes, counters, documents, production", "requests.html?action=1") +
      stat("Pending buyers", buyers.filter(b => b.status === "pending").length, "Waiting for approval", "buyers.html?status=pending") +
      stat("Open messages", msgs.filter(m => !m.done).length, "From logged-in buyers", "messages.html") +
      stat("Quotes with buyers", reqs.filter(o => BUYER_TURN.includes(o.status) && !expired(o)).length, "Waiting for accept / approval", "requests.html?status=Quoted") +
      stat("Purchase orders", pos.length, Object.entries(poValue).map(([c, v]) => money(v.toFixed(2), c)).join(" + ") || "None yet", "requests.html?status=PO+issued");

    // Requests per week, last 8 weeks
    const thisWeek = startOfWeek(new Date());
    const weeks = Array.from({ length: 8 }, (_, i) => { const s = new Date(thisWeek); s.setDate(s.getDate() - 7 * (7 - i)); return { start: s, count: 0, kinds: {} }; });
    reqs.forEach(o => {
      const w = weeks.find(w => w.start.getTime() === startOfWeek(o.created).getTime());
      if (w) { w.count++; w.kinds[o.kind] = (w.kinds[o.kind] || 0) + 1; }
    });
    Charts.columns($("chartReqWeekly"), weeks.map(w => {
      const label = w.start.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      return { label, value: w.count, tip: `<div class="tip-title">Week of ${esc(label)}</div><b>${w.count}</b> request${w.count === 1 ? "" : "s"}` +
        (w.count ? "<br>" + Object.entries(w.kinds).map(([k, n]) => `${KIND[k]}: ${n}`).join(" · ") : "") };
    }), { valueLabel: "Requests" });

    // Sourcing demand by molecule
    const demand = {};
    reqs.filter(o => o.kind === "sourcing").forEach(o => {
      const m = String((o.details || {}).molecule || "").trim();
      if (!m) return;
      const k = m.toLowerCase();
      (demand[k] ||= { label: m, value: 0, buyers: new Set() }).value++;
      demand[k].buyers.add(o.company || o.createdBy);
    });
    Charts.rows($("chartSourcing"), Object.values(demand).sort((a, b) => b.value - a.value).slice(0, 6).map(d => ({
      label: d.label, value: d.value, display: d.value + (d.value === 1 ? " request" : " requests"),
      tip: `<div class="tip-title">${esc(d.label)}</div>${d.buyers.size} buyer${d.buyers.size === 1 ? "" : "s"} asked`
    })), { valueLabel: "Requests" });

    const fMonths = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1 + i);
      return { key: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), label: d.toLocaleDateString("en-IN", { month: "short" }), value: 0, by: {} }; });
    reqs.filter(o => o.kind === "forecast" && o.status !== "Declined").forEach(o => ((o.details || {}).months || []).forEach(m => {
      const slot = fMonths.find(x => x.key === m.month);
      if (slot) { slot.value += m.qty; slot.by[o.node] = (slot.by[o.node] || 0) + m.qty; }
    }));
    Charts.columns($("chartForecast"), fMonths.map(m => ({ label: m.label, value: m.value,
      tip: `<div class="tip-title">${esc(m.label)}</div><b>${fmt(m.value)}</b> units` + Object.entries(m.by).map(([n, q]) => `<br>${esc(n)}: ${fmt(q)}`).join("") })), { valueLabel: "Units" });

    $("actionRows").innerHTML = action.length ? action.slice(0, 8).map(o => `
      <tr class="clickable" data-href="requests.html#${encodeURIComponent(o.id)}">
        <td class="node">${esc(o.id)}</td><td>${kBadge(o.kind)}</td>
        <td>${esc(o.buyer_name || o.createdBy)}${o.company ? `<div class="muted small">${esc(o.company)}</div>` : ""}</td>
        <td>${sBadge(o.status)}</td><td><b>${esc(nextStep(o))}</b></td><td>${esc(ago(lastAt(o)))}</td>
      </tr>`).join("") : `<tr><td colspan="6" class="empty">Nothing waiting – all caught up</td></tr>`;
    $("actionRows").onclick = e => { const tr = e.target.closest("tr[data-href]"); if (tr) location.href = tr.dataset.href; };
  }

  /* ===== Buyer Requests ===== */
  function filtered() {
    const q = $("fSearch").value.trim().toLowerCase(), kind = $("fKind").value, status = $("fStatus").value, onlyAction = $("fAction").checked;
    return state.requests.filter(o => {
      if (kind && o.kind !== kind) return false;
      if (status && o.status !== status) return false;
      if (onlyAction && !nextStep(o)) return false;
      if (q && !`${o.id} ${o.buyer_name} ${o.createdBy} ${o.company} ${o.node} ${(state.plants[o.node] || {}).molecule || ""} ${(o.details || {}).molecule || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderRequests() {
    const all = state.requests, list = filtered();
    const open = all.filter(o => !FINISHED.includes(o.status));
    $("reqStats").innerHTML = [
      ["Open requests", open.length, ""],
      ["Needs action", all.filter(nextStep).length, "Your move"],
      ["Quotes with buyers", all.filter(o => BUYER_TURN.includes(o.status)).length, "Waiting for the buyer"],
      ["In production", all.filter(o => PRODUCTION.slice(0, 4).includes(o.status) || o.status === "PO issued").length, "PO issued → QC release"],
      ["Below-MOQ asks", open.filter(o => o.belowMoq).length, "Need plant approval"]
    ].map(([l, v, h]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div>${h ? `<div class="hint">${h}</div>` : ""}</div>`).join("");

    const sel = $("fStatus"), cur = sel.value;
    const statuses = [...new Set(all.map(o => o.status))].sort();
    sel.innerHTML = `<option value="">All statuses</option>` + statuses.map(s => `<option ${s === cur ? "selected" : ""}>${esc(s)}</option>`).join("");

    $("resultCount").textContent = list.length === all.length ? `${all.length} request${all.length === 1 ? "" : "s"}` : `Showing ${list.length} of ${all.length} requests`;
    $("reqRows").innerHTML = list.length ? list.map(o => {
      const step = nextStep(o);
      return `<tr class="clickable${step ? " needs" : ""}" data-id="${esc(o.id)}">
        <td class="node">${esc(o.id)}</td>
        <td>${kBadge(o.kind)}</td>
        <td>${esc(o.buyer_name || o.createdBy)}<div class="muted small">${esc(o.company || o.createdBy || "")}</div></td>
        <td>${product(o)}</td>
        <td>${o.qty ? fmt(o.qty) : "—"}${o.belowMoq ? ` <span class="badge amber" title="Buyer asked for a below-MOQ exception">Below MOQ</span>` : ""}</td>
        <td>${o.quote ? `${money(o.quote.price, o.quote.currency)}<div class="muted small">v${o.quote.version || 1}${expired(o) ? " · expired" : ""}</div>` : "—"}</td>
        <td>${sBadge(o.status)}</td>
        <td>${step ? `<b class="next">${esc(step)}</b>${(o.thread || []).length ? ` <span class="muted small" title="Messages">💬${o.thread.length}</span>` : ""}` : `<span class="muted small">${BUYER_TURN.includes(o.status) ? "Buyer's turn" : "—"}</span>`}</td>
        <td title="${esc(dayTime(lastAt(o)))}">${esc(ago(lastAt(o)))}</td>
      </tr>`;
    }).join("") : `<tr><td colspan="9" class="empty">${all.length ? "No requests match your filters" : "No buyer requests yet"}</td></tr>`;
  }

  async function loadRequests() {
    state.requests = await Commerce.requests();
    renderRequests();
    setBadge("navAction", state.requests.filter(nextStep).length);
  }

  /* ----- Drawer ----- */
  function openReq(id) {
    state.open = id; state.revealed = null; state.matches = null;
    history.replaceState(null, "", location.pathname + location.search + "#" + encodeURIComponent(id));
    $("drawer").classList.add("open"); $("drawer").setAttribute("aria-hidden", "false"); $("drawerBackdrop").hidden = false;
    renderReq();
  }
  function closeReq() {
    state.open = null;
    history.replaceState(null, "", location.pathname + location.search);
    $("drawer").classList.remove("open"); $("drawer").setAttribute("aria-hidden", "true"); $("drawerBackdrop").hidden = true;
  }

  function quoteSection(o) {
    if (o.kind !== "rfq") return "";
    const q = o.quote, old = (o.quotes || []).slice().reverse(), counters = o.counters || [];
    return `
      ${counters.length ? `<div class="drawer-section"><label>Counter-offers from the buyer</label>
        <ul class="plain">${counters.slice().reverse().map((c, i) => `<li class="${i === 0 && o.status === "Negotiating" ? "hl" : ""}">
          <b>${money(c.price, q ? q.currency : "USD")}/unit</b>${c.leadTime ? ` · ${esc(c.leadTime)}` : ""}${c.message ? `<div class="muted small">“${esc(c.message)}”</div>` : ""}
          <div class="muted small">${esc(c.by || "")} · ${esc(ago(c.at))}</div></li>`).join("")}</ul></div>` : ""}
      ${q ? `<div class="drawer-section"><label>Current quote · v${q.version || 1} ${expired(o) ? '<span class="badge grey">Expired</span>' : ""}</label>
        <div class="kv">
          <div><span>Unit price</span><b>${money(q.price, q.currency)}</b></div>
          <div><span>Value</span><b>${money((q.price * o.qty).toFixed(2), q.currency)}</b></div>
          <div><span>Incoterm · lead time</span><b>${esc(q.incoterm || "—")} · ${esc(q.leadTime || "—")}</b></div>
          <div><span>Valid until</span><b>${q.validUntil ? esc(day(q.validUntil)) : "—"}</b></div>
        </div>
        ${old.length ? `<details class="small"><summary>Earlier versions (${old.length})</summary><ul class="plain">${old.map(v =>
          `<li>v${v.version || 1}: ${money(v.price, v.currency)}/unit · ${esc(v.leadTime || "")}</li>`).join("")}</ul></details>` : ""}</div>` : ""}
      ${o.approval ? `<div class="drawer-section"><label>Buyer's internal approval</label><p class="small">${esc(o.approval.requestedBy)} asked their approver to accept ${money(Number(o.approval.value).toFixed(2), q ? q.currency : "USD")}.</p></div>` : ""}
      ${o.po ? `<div class="drawer-section"><label>Purchase order</label><div class="kv">
          <div><span>PO number</span><b>${esc(o.po.number)}</b></div>
          <div><span>Value</span><b>${money(Number(o.po.value).toFixed(2), o.po.currency)}</b></div>
          <div><span>Payment terms</span><b>${esc(o.po.terms)}</b></div>
          <div><span>Ship to</span><b>${esc(o.po.address)}</b></div>
          ${o.po.billing ? `<div><span>Bill to</span><b>${esc(o.po.billing)}</b></div>` : ""}
          <div><span>Raised</span><b>${esc(o.po.by || "")} · ${esc(day(o.po.at))}</b></div></div></div>` : ""}
      ${(o.batches || []).length ? `<div class="drawer-section"><label>Batches</label><table class="mini"><thead><tr><th>Batch</th><th>Stage</th><th>Qty</th><th>CoA</th></tr></thead><tbody>${o.batches.map(b =>
          `<tr><td>${esc(b.no)}</td><td>${esc(b.stage)}</td><td>${fmt(b.qty)}</td><td>${isHttps(b.coa) ? `<a href="${esc(b.coa)}" target="_blank" rel="noopener">Open</a>` : "—"}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${(o.vault || []).length ? `<div class="drawer-section"><label>Document vault (visible to the buyer)</label><ul class="plain">${o.vault.map(d =>
          `<li>📄 ${isHttps(d.url) ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.name)}</a>` : esc(d.name)}${d.expiry ? ` <span class="muted small">· valid until ${esc(day(d.expiry))}</span>` : ""}</li>`).join("")}</ul></div>` : ""}`;
  }

  function paymentsSection(o) {
    const ms = (o.po && o.po.milestones) || [];
    if (!ms.length) return "";
    const cur = o.po.currency;
    return `<div class="drawer-section"><label>Payment milestones</label><table class="mini"><thead><tr><th>Milestone</th><th>Amount</th><th>Due at</th><th>Status</th><th></th></tr></thead><tbody>${ms.map((m, i) => {
      const due = milestoneDue(o, m);
      const action = m.status === "paid" ? `<span class="muted small">${esc(ago(m.paidAt))}</span>`
        : m.status === "invoiced" ? `<button class="btn btn-mint btn-sm" data-ms="${i}" data-ms-status="paid" type="button">Mark paid</button>`
        : due ? `<button class="btn btn-ghost btn-sm" data-ms="${i}" data-ms-status="invoiced" type="button">Raise invoice</button>` : `<span class="muted small">not yet due</span>`;
      return `<tr><td>${esc(m.label)} <span class="muted small">${m.pct}%</span></td><td>${money(m.amount.toFixed(2), cur)}</td><td>${esc(m.trigger)}</td>
        <td><span class="badge ${m.status === "paid" ? "mint" : m.status === "invoiced" ? "amber" : due ? "red" : "grey"}">${m.status === "pending" && due ? "due" : esc(m.status)}</span>
          ${isHttps(m.invoiceUrl) ? ` <a href="${esc(m.invoiceUrl)}" target="_blank" rel="noopener">invoice</a>` : ""}</td><td>${action}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }

  function artworkSection(o) {
    const list = o.artwork || [];
    if (!list.length) return "";
    const what = a => ({ artwork: `Buyer artwork v${a.version}`, proof: `Print proof v${a.version}`, approval: "Buyer approved the proof", changes: "Buyer asked for changes" }[a.type]);
    return `<div class="drawer-section"><label>Packaging artwork · <span class="badge ${o.artworkStatus === "Approved" ? "mint" : "amber"}">${esc(o.artworkStatus || "")}</span></label>
      <ul class="plain">${list.map(a => `<li class="${a.type === "changes" ? "hl" : ""}"><b>${what(a)}</b> <span class="muted small">${esc(a.by || "")} · ${esc(ago(a.at))}</span>
        ${isHttps(a.url) ? ` · <a href="${esc(a.url)}" target="_blank" rel="noopener">open</a>` : ""}${a.note ? `<div class="small">${esc(a.note)}</div>` : ""}</li>`).join("")}</ul>
      ${["Artwork received", "Changes requested"].includes(o.artworkStatus) ? `<form id="proofForm" class="note-form" style="margin-top:10px">
        <input name="url" type="url" required placeholder="https:// link to the print proof">
        <input name="note" maxlength="500" placeholder="Note for the buyer (optional)">
        <button class="btn btn-mint" type="submit">Send proof to buyer</button></form>` : ""}</div>`;
  }

  function threadSection(o) {
    const t = o.thread || [];
    return `<div class="drawer-section"><label>Messages with the buyer</label>
      ${t.length ? `<ul class="chat">${t.map(m => `<li class="${m.from}"><div class="bubble">${esc(m.text)}</div><span class="muted small">${esc(m.from === "admin" ? (m.by || "JollyRx team") : m.name)} · ${esc(ago(m.at))}</span></li>`).join("")}</ul>`
        : `<p class="muted small">No messages yet.</p>`}
      <form id="replyForm" class="note-form"><textarea name="text" rows="2" maxlength="1000" required placeholder="Reply to the buyer (they see it on Track and get an email)"></textarea>
        <button class="btn btn-primary" type="submit">Send reply</button></form></div>`;
  }

  function updateForm(o) {
    const flow = FLOWS[o.kind] || [];
    const suggest = { Submitted: o.kind === "rfq" ? "Under review" : flow[0], "Under review": "Quoted", Negotiating: "Quoted", "PO issued": "Tech transfer",
                      Accepted: "Tech transfer" }[o.status] || (flow.includes(o.status) ? flow[Math.min(flow.indexOf(o.status) + 1, flow.length - 1)] : flow[0]);
    const lastCounter = (o.counters || []).slice(-1)[0];
    const price = o.quote ? o.quote.price : "";
    return `<form id="updForm" class="upd-form">
      <label>New status</label>
      <select name="status">${flow.map(s => `<option ${s === suggest ? "selected" : ""}>${s}</option>`).join("")}</select>
      ${o.kind === "rfq" ? `
      <fieldset class="fs" data-show="Quoted"><legend>Quote ${o.quote ? `(sending creates v${(o.quote.version || 1) + 1})` : ""}</legend>
        ${lastCounter && o.status === "Negotiating" ? `<p class="small muted">Buyer asked ${money(lastCounter.price, o.quote ? o.quote.currency : "USD")}; current ${money(price, o.quote ? o.quote.currency : "USD")}.
          <button type="button" class="link" id="meetHalf">Meet halfway</button></p>` : ""}
        <div class="two"><div><label>Unit price</label><input name="price" type="number" step="0.0001" min="0" value="${esc(price)}"></div>
          <div><label>Currency</label><select name="currency">${["USD", "INR", "EUR"].map(c => `<option ${o.quote && o.quote.currency === c ? "selected" : ""}>${c}</option>`).join("")}</select></div></div>
        <div class="two"><div><label>Lead time</label><input name="lead_time" maxlength="60" value="${esc(o.quote ? o.quote.leadTime : "")}" placeholder="e.g. 6 weeks"></div>
          <div><label>Valid until</label><input name="valid_until" type="date" value="${plus30()}"></div></div>
        <label>Incoterm</label><select name="incoterm">${["FOB", "CIF", "EXW", "DAP"].map(c => `<option ${o.quote && o.quote.incoterm === c ? "selected" : ""}>${c}</option>`).join("")}</select>
        ${o.qty ? `<p class="small muted" id="quoteValue"></p>` : ""}
      </fieldset>
      <fieldset class="fs" data-show="${PRODUCTION.join("|")}"><legend>Production batch (optional)</legend>
        <div class="two"><div><label>Batch number</label><input name="batch_no" maxlength="40"></div><div><label>Batch quantity</label><input name="batch_qty" type="number" min="0"></div></div>
        <label>CoA link (https://…)</label><input name="coa_url" type="url" pattern="https://.*" placeholder="https://">
      </fieldset>
      <label>Document vault – one per line: <i>Name | https://link | YYYY-MM-DD</i></label>
      <textarea name="vault" rows="3" placeholder="GMP certificate | https://… | 2027-09-30">${esc((o.vault || []).map(d => [d.name, d.url, d.expiry].filter(Boolean).join(" | ")).join("\n"))}</textarea>` : ""}
      <label>Note to the buyer (shown on their Track page and in the email)</label>
      <textarea name="note" rows="2" maxlength="500"></textarea>
      <button class="btn btn-mint" type="submit">Update &amp; email buyer</button>
    </form>`;
  }

  function renderReq() {
    const o = state.requests.find(x => x.id === state.open);
    if (!o) { $("drawerBody").innerHTML = `<div class="empty">Request ${esc(state.open)} not found.</div>`; return; }
    const d = o.details || {}, p = state.plants[o.node] || {};
    const LABEL = { purpose: "Purpose", address: "Delivery address", type: "Audit type", preferredDate: "Preferred date", org: "Auditing organisation",
                    notes: "Notes", molecule: "Molecule", strength: "Strength", form: "Dosage form", volume: "Annual volume", market: "Target market",
                    rfq_id: "Related order", batch_no: "Batch", category: "Problem", severity: "Severity", description: "Description" };
    const step = nextStep(o);
    $("drawerBody").innerHTML = `
      <div class="drawer-head">
        <div class="drawer-id">${kBadge(o.kind)} ${esc(o.id)} · <span title="${esc(dayTime(o.created))}">${esc(ago(o.created))}</span></div>
        <h2>${esc(o.buyer_name || o.createdBy)}</h2>
        ${o.company ? `<div class="muted">${esc(o.company)}</div>` : ""}
        <a href="mailto:${esc(o.createdBy)}?subject=${encodeURIComponent("Your JollyRx request " + o.id)}">${esc(o.createdBy)}</a>
      </div>
      <div class="drawer-section status-line">${sBadge(o.status)} ${step ? `<span class="next">Next: ${esc(step)}</span>` : BUYER_TURN.includes(o.status) ? `<span class="muted small">Waiting for the buyer</span>` : ""}</div>
      ${o.belowMoq ? `<div class="drawer-section warn-box">⚠ Below-MOQ quantity – the buyer asked for an exception. Check with the plant and price any surcharge.</div>` : ""}
      <div class="drawer-section kv">
        ${o.node ? `<div><span>Node ID</span><b class="node">${esc(o.node)}</b></div>` : ""}
        ${p.molecule ? `<div><span>Product</span><b>${esc(p.molecule)} · ${esc(p.form || "")}</b></div>` : ""}
        ${o.qty ? `<div><span>Quantity</span><b>${fmt(o.qty)}${p.moq ? ` <span class="muted small">(MOQ ${fmt(p.moq)})</span>` : ""}</b></div>` : ""}
        ${o.kind === "rfq" ? `<div><span>Target market</span><b>${esc(o.market || "—")}</b></div>
          <div><span>Required by</span><b>${o.deliveryBy ? esc(day(o.deliveryBy)) : "—"}</b></div>
          <div><span>Documents asked</span><b>${esc((o.docs || []).join(", ") || "—")}</b></div>` : ""}
        ${Object.entries(d).filter(([k, v]) => v && k !== "months").map(([k, v]) => `<div><span>${esc(LABEL[k] || k)}</span><b>${
          k === "rfq_id" ? `<a href="#${encodeURIComponent(v)}" data-open="${esc(v)}">${esc(v)}</a>` : k === "severity" && v === "Critical" ? `<span class="badge red">Critical</span>` : esc(k === "preferredDate" ? day(v) : v)}</b></div>`).join("")}
      </div>
      ${Array.isArray(d.months) ? `<div class="drawer-section"><label>Forecast (${fmt(o.qty)} total)</label><table class="mini"><thead><tr><th>Month</th><th>Quantity</th><th>vs MOQ</th></tr></thead><tbody>${d.months.map(m =>
        `<tr><td>${esc(new Date(m.month + "-01T12:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" }))}</td><td>${fmt(m.qty)}</td><td>${p.moq && m.qty ? (m.qty >= p.moq ? '<span class="badge mint">≥ MOQ</span>' : '<span class="badge amber">Below MOQ</span>') : "—"}</td></tr>`).join("")}</tbody></table>
        <p class="small muted">Say what capacity you can reserve in the note when you confirm.</p></div>` : ""}
      ${o.notes ? `<div class="drawer-section"><label>Buyer notes</label><div class="message">${esc(o.notes)}</div></div>` : ""}
      ${quoteSection(o)}
      ${paymentsSection(o)}
      ${artworkSection(o)}
      ${threadSection(o)}
      ${o.node ? `<div class="drawer-section reveal-box"><label>Manufacturing plant</label>
        ${state.revealed ? `<div class="kv"><div><span>Name</span><b class="secret">${esc(state.revealed.name)}</b></div>
          <div><span>Address</span><b class="secret">${esc(state.revealed.address)}</b></div>
          <div><span>License</span><b class="secret">${esc(state.revealed.license)}</b></div></div>`
          : `<p class="muted small">Confidential. Revealing it is recorded in the Plant Vault access log.</p><button class="btn btn-ghost" id="reqReveal" type="button">Reveal plant identity</button>`}</div>` : ""}
      ${o.kind === "sourcing" ? `<div class="drawer-section"><label>Matching plants in the vault</label>
        ${state.matches ? (state.matches.length ? `<ul class="plain">${state.matches.map(m => `<li><b class="node">${esc(m.node)}</b> ${esc(m.molecule)} · ${esc(m.form)} · ${esc(m.cert)}
            <span class="badge ${m.score >= 50 ? "mint" : "grey"}">score ${m.score}</span><div class="muted small">${esc((m.reasons || []).join(", "))}</div></li>`).join("")}</ul>`
          : `<p class="small muted">No plant in the vault makes ${esc(d.molecule)} yet.</p>`)
          : `<button class="btn btn-ghost" id="reqMatch" type="button">Find matching plants</button>`}</div>` : ""}
      ${FLOWS[o.kind] && !["Closed", "Rejected", "Declined"].includes(o.status) ? `<div class="drawer-section panel-in"><label>Update request</label>${updateForm(o)}</div>` : ""}
      <div class="drawer-section"><label>History (visible to the buyer)</label>
        <ol class="timeline">${o.history.map(h => `<li class="${h.status === "Submitted" ? "ev-created" : "ev-status"}"><div><b>${esc(h.status)}</b>${h.by ? ` <span class="muted small">by ${esc(h.by)}</span>` : ""}${h.note ? `<div class="muted small">${esc(h.note)}</div>` : ""}</div>
          <time title="${esc(dayTime(h.at))}">${esc(ago(h.at))}</time></li>`).join("")}</ol></div>
      <div class="drawer-section"><label>Internal notes (admins only)</label>
        <ol class="timeline">${(o.adminNotes || []).map(n => `<li class="ev-note"><div><b>${esc(n.by)}</b><div class="note">${esc(n.note)}</div></div><time>${esc(ago(n.at))}</time></li>`).join("") || ""}</ol>
        <form id="reqNote" class="note-form"><textarea name="note" rows="2" maxlength="2000" required placeholder="Plant feedback, price discussed, next step…"></textarea><button class="btn btn-mint" type="submit">Add note</button></form>
      </div>`;
    wireReq(o);
  }

  function wireReq(o) {
    const form = $("updForm");
    if (form) {
      const sync = () => {
        const st = form.elements.status.value;
        form.querySelectorAll(".fs").forEach(fs => (fs.hidden = !fs.dataset.show.split("|").includes(st)));
        if (form.elements.price) form.elements.price.required = st === "Quoted";
        const qv = $("quoteValue");
        if (qv && form.elements.price) qv.textContent = form.elements.price.value ? `Quote value: ${money((form.elements.price.value * o.qty).toFixed(2), form.elements.currency.value)}` : "";
      };
      form.addEventListener("input", sync); sync();
      $("meetHalf")?.addEventListener("click", () => {
        const c = o.counters[o.counters.length - 1].price;
        form.elements.price.value = +((Number(o.quote.price) + Number(c)) / 2).toFixed(4); sync();
      });
      form.addEventListener("submit", async e => {
        e.preventDefault();
        const f = form.elements, fields = { status: f.status.value, note: f.note.value.trim() };
        if (o.kind === "rfq") {
          fields.vault = f.vault.value;
          if (fields.status === "Quoted") Object.assign(fields, { price: Number(f.price.value), currency: f.currency.value, lead_time: f.lead_time.value.trim(), valid_until: f.valid_until.value, incoterm: f.incoterm.value });
          if (PRODUCTION.includes(fields.status) && f.batch_no.value.trim()) Object.assign(fields, { batch_no: f.batch_no.value.trim(), batch_qty: Number(f.batch_qty.value) || 0, coa_url: f.coa_url.value.trim() });
        }
        const btn = form.querySelector("button[type=submit]"); btn.disabled = true;
        try {
          const r = await Loader.silent(() => Commerce.updateRequest(o.key, o.id, fields));
          Object.assign(o, r.order);
          toast(esc(r.message), "success");
          renderRequests(); renderReq();
          setBadge("navAction", state.requests.filter(nextStep).length);
        } catch (err) { btn.disabled = false; fail(err); }
      });
    }
    $("reqReveal")?.addEventListener("click", async () => {
      try { state.revealed = await Loader.silent(() => DB.revealPlant(o.node, "rfq")); renderReq(); }
      catch (err) { fail(err.code === "P0002" ? { message: `${o.node} is not in the Plant Vault yet. Add it under Plant Vault.` } : err); }
    });
    $("reqMatch")?.addEventListener("click", async () => {
      try { state.matches = await Loader.silent(() => DB.matchPlants((o.details || {}).molecule, null)); renderReq(); }
      catch (err) { fail(err); }
    });
    const applyResult = r => { Object.assign(o, r.order); toast(esc(r.message), "success"); renderRequests(); renderReq();
      setBadge("navAction", state.requests.filter(nextStep).length); };
    $("replyForm").addEventListener("submit", async e => {
      e.preventDefault();
      try { applyResult(await Loader.silent(() => Commerce.sendMessage(o.key, o.id, e.target.elements.text.value.trim()))); } catch (err) { fail(err); }
    });
    $("proofForm")?.addEventListener("submit", async e => {
      e.preventDefault();
      const f = e.target.elements;
      try { applyResult(await Loader.silent(() => Commerce.sendProof(o.key, o.id, f.url.value.trim(), f.note.value.trim()))); } catch (err) { fail(err); }
    });
    $("drawerBody").querySelectorAll("button[data-ms]").forEach(b => b.addEventListener("click", async () => {
      let url = "";
      if (b.dataset.msStatus === "invoiced") {
        url = prompt("Invoice link (https://…) – leave empty if you email the invoice separately", "");
        if (url === null) return;
      }
      try { applyResult(await Loader.silent(() => Commerce.setMilestone(o.key, o.id, Number(b.dataset.ms), b.dataset.msStatus, url.trim()))); } catch (err) { fail(err); }
    }));
    $("drawerBody").querySelectorAll("a[data-open]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); openReq(a.dataset.open); }));
    $("reqNote").addEventListener("submit", async e => {
      e.preventDefault();
      const note = e.target.elements.note.value.trim();
      if (!note) return;
      try { const r = await Loader.silent(() => Commerce.addRequestNote(o.key, o.id, note)); Object.assign(o, r.order); renderReq(); }
      catch (err) { fail(err); }
    });
  }

  function exportCsv() {
    const list = filtered();
    if (!list.length) return toast("Nothing to export");
    const cell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const head = ["ID", "Type", "Created", "Status", "Next step", "Buyer", "Email", "Company", "Node", "Molecule", "Quantity", "Below MOQ",
                  "Quote price", "Currency", "Quote version", "Valid until", "PO number", "PO value", "Payment terms", "Market"];
    const rows = list.map(o => [o.id, KIND[o.kind], o.created, o.status, nextStep(o), o.buyer_name, o.createdBy, o.company, o.node,
      o.kind === "sourcing" ? (o.details || {}).molecule : (state.plants[o.node] || {}).molecule, o.qty || "", o.belowMoq ? "yes" : "",
      o.quote ? o.quote.price : "", o.quote ? o.quote.currency : "", o.quote ? o.quote.version : "", o.quote ? o.quote.validUntil : "",
      o.po ? o.po.number : "", o.po ? o.po.value : "", o.po ? o.po.terms : "", o.market || (o.details || {}).market || ""]);
    const csv = "﻿" + [head, ...rows].map(r => r.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `jollyrx-buyer-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
    toast(`Exported ${list.length} request${list.length === 1 ? "" : "s"}`, "success", 2500);
  }

  async function initRequests() {
    if (!Commerce.configured()) { showNotConfigured(); return; }
    const params = new URLSearchParams(location.search);
    if (params.get("action")) $("fAction").checked = true;
    await Promise.all([loadPlants(), loadRequests()]);
    if (params.get("status")) { $("fStatus").value = params.get("status"); renderRequests(); }
    ["fSearch", "fKind", "fStatus", "fAction"].forEach(id => $(id).addEventListener("input", renderRequests));
    $("exportCsv").addEventListener("click", exportCsv);
    $("refresh").addEventListener("click", () => loadRequests().then(() => state.open && renderReq()).catch(fail));
    $("reqRows").addEventListener("click", e => { const tr = e.target.closest("tr[data-id]"); if (tr) openReq(tr.dataset.id); });
    $("drawerClose").addEventListener("click", closeReq);
    $("drawerBackdrop").addEventListener("click", closeReq);
    addEventListener("keydown", e => { if (e.key === "Escape" && state.open) closeReq(); });
    const hashId = decodeURIComponent(location.hash.slice(1));
    if (hashId) openReq(hashId);
    // No realtime feed from the Worker: refresh quietly every minute unless the admin is typing in the drawer
    setInterval(() => {
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest("#drawer")) return;
      Loader.silent(loadRequests).then(() => state.open && renderReq()).catch(() => {});
    }, 60000);
  }

  /* ===== Buyers ===== */
  function renderBuyers() {
    const q = $("bSearch").value.trim().toLowerCase(), st = $("bStatus").value, all = state.buyers;
    const list = all.filter(b => (!st || b.status === st) && (!q || `${b.name} ${b.email} ${b.phone || ""} ${b.company}`.toLowerCase().includes(q)));
    const cnt = s => all.filter(b => b.status === s).length;
    $("buyerStats").innerHTML = [["Pending approval", cnt("pending")], ["Approved", cnt("approved")], ["Rejected", cnt("rejected")],
      ["Companies", new Set(all.filter(b => b.status === "approved").map(b => b.companyId || b.email)).size]]
      .map(([l, v]) => `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`).join("");
    $("resultCount").textContent = list.length === all.length ? `${all.length} buyer${all.length === 1 ? "" : "s"}` : `Showing ${list.length} of ${all.length} buyers`;
    const badgeFor = s => `<span class="badge ${{ pending: "amber", approved: "mint", rejected: "grey" }[s] || "blue"}">${esc(s)}</span>`;
    $("buyerRows").innerHTML = list.length ? list.map(b => `<tr class="${b.status === "pending" ? "needs" : ""}">
      <td title="${esc(b.createdAt ? dayTime(b.createdAt) : "")}">${b.createdAt ? esc(ago(b.createdAt)) : "—"}</td>
      <td><b>${esc(b.name)}</b></td>
      <td><a href="mailto:${esc(b.email)}">${esc(b.email)}</a>${b.phone ? `<div class="small"><a href="tel:${esc(b.phone.replace(/[^\d+]/g, ""))}">${esc(b.phone)}</a> · <a href="https://wa.me/${esc(b.phone.replace(/\D/g, ""))}" target="_blank" rel="noopener">WhatsApp</a></div>` : `<div class="muted small">No phone</div>`}</td>
      <td>${esc(b.company || "—")}</td>
      <td><span class="badge ${b.role === "owner" ? "blue" : b.role === "approver" ? "mint" : "grey"}">${esc(b.role)}</span></td>
      <td>${b.team}</td>
      <td>${b.approvalLimit ? fmt(b.approvalLimit) : "—"}</td>
      <td>${badgeFor(b.status)}</td>
      <td class="row-actions">
        ${b.status !== "approved" ? `<button class="btn btn-mint btn-sm" data-email="${esc(b.email)}" data-set="approved">Approve</button>` : ""}
        ${b.status === "pending" ? `<button class="btn btn-danger" data-email="${esc(b.email)}" data-set="rejected">Reject</button>` : ""}
        ${b.status === "approved" ? `<button class="btn btn-danger" data-email="${esc(b.email)}" data-set="rejected">Revoke</button>` : ""}
      </td></tr>`).join("") : `<tr><td colspan="9" class="empty">${all.length ? "No buyers match your filters" : "No buyers have registered yet"}</td></tr>`;
  }
  async function loadBuyers() {
    state.buyers = await Commerce.buyers();
    renderBuyers();
    setBadge("navBuyers", state.buyers.filter(b => b.status === "pending").length);
  }
  async function initBuyers() {
    if (!Commerce.configured()) { showNotConfigured(); return; }
    const st = new URLSearchParams(location.search).get("status");
    if (st) $("bStatus").value = st;
    await loadBuyers();
    ["bSearch", "bStatus"].forEach(id => $(id).addEventListener("input", renderBuyers));
    $("refresh").addEventListener("click", () => loadBuyers().catch(fail));
    $("buyerRows").addEventListener("click", async e => {
      const btn = e.target.closest("button[data-set]");
      if (!btn) return;
      const { email, set } = btn.dataset;
      if (set === "rejected" && !confirm(`${email} will not be able to log in. Continue?`)) return;
      btn.disabled = true;
      try {
        const r = await Loader.silent(() => Commerce.setBuyerStatus(email, set));
        state.buyers.find(b => b.email === email).status = set;
        renderBuyers(); toast(esc(r.message), "success");
        setBadge("navBuyers", state.buyers.filter(b => b.status === "pending").length);
      } catch (err) { btn.disabled = false; fail(err); }
    });
  }

  /* ===== Messages ===== */
  function renderMessages() {
    const f = state.msgFilter, all = state.msgs;
    const list = all.filter(m => f === "all" || (f === "done" ? m.done : !m.done));
    document.querySelectorAll(".seg-btn[data-filter]").forEach(b => b.classList.toggle("active", b.dataset.filter === f));
    $("resultCount").textContent = `${list.length} message${list.length === 1 ? "" : "s"}`;
    $("msgList").innerHTML = list.length ? list.map(m => `
      <article class="panel msg${m.done ? " done" : ""}">
        <div class="msg-head">
          <div><h3>${esc(m.subject)}</h3>
            <div class="muted small">${esc(m.name)} · <a href="mailto:${esc(m.email)}?subject=${encodeURIComponent("Re: " + m.subject)}">${esc(m.email)}</a>${m.company ? " · " + esc(m.company) : ""}</div></div>
          <time class="muted small" title="${esc(dayTime(m.at))}">${esc(ago(m.at))}</time>
        </div>
        ${m.rfq_id ? `<p class="small">Related request: <a href="requests.html#${encodeURIComponent(m.rfq_id)}">${esc(m.rfq_id)}</a></p>` : ""}
        <div class="message">${esc(m.message)}</div>
        <div class="msg-actions">
          <a class="btn btn-primary" href="mailto:${esc(m.email)}?subject=${encodeURIComponent("Re: " + m.subject)}">Reply by email</a>
          <button class="btn btn-ghost" data-id="${esc(m.id)}" data-done="${m.done ? "0" : "1"}">${m.done ? "Reopen" : "Mark done"}</button>
          ${m.done && m.doneBy ? `<span class="muted small">Done by ${esc(m.doneBy)}</span>` : ""}
        </div>
      </article>`).join("") : `<div class="panel empty">${f === "open" ? "No open messages – inbox zero" : "No messages"}</div>`;
  }
  async function loadMessages() {
    state.msgs = await Commerce.messages();
    renderMessages();
    setBadge("navMsgs", state.msgs.filter(m => !m.done).length);
  }
  async function initMessages() {
    if (!Commerce.configured()) { showNotConfigured(); return; }
    await loadMessages();
    document.querySelectorAll(".seg-btn[data-filter]").forEach(b => b.addEventListener("click", () => { state.msgFilter = b.dataset.filter; renderMessages(); }));
    $("refresh").addEventListener("click", () => loadMessages().catch(fail));
    $("msgList").addEventListener("click", async e => {
      const btn = e.target.closest("button[data-id]");
      if (!btn) return;
      btn.disabled = true;
      try {
        const done = btn.dataset.done === "1";
        await Loader.silent(() => Commerce.setMessageDone(btn.dataset.id, done));
        const m = state.msgs.find(x => x.id === btn.dataset.id);
        m.done = done; m.doneBy = done ? await Auth.email() : "";
        renderMessages();
        setBadge("navMsgs", state.msgs.filter(x => !x.done).length);
      } catch (err) { btn.disabled = false; fail(err); }
    });
  }

  return { badges, dashboard, initRequests, initBuyers, initMessages, nextStep };
})();
