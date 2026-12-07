(() => {
  const {
    KIND,
    KIND_CLASS,
    FLOWS,
    ORDER_STAGES,
    milestoneDue,
    PRODUCTION,
    FINISHED,
    BUYER_TURN,
    sClass,
    sBadge,
    kBadge,
    money,
    expired,
    lastAt,
    isHttps,
    plus30,
    product,
    nextStep,
    state,
    setBadge,
    showNotConfigured,
    loadPlants
  } = CX;

  function filtered() {
    const q = $("fSearch").value.trim().toLowerCase(),
      kind = $("fKind").value,
      status = $("fStatus").value,
      onlyAction = $("fAction").checked;
    return state.requests.filter((o) => {
      if (kind && o.kind !== kind) return false;
      if (status && o.status !== status) return false;
      if (onlyAction && !nextStep(o)) return false;
      if (
        q &&
        !`${o.id} ${o.buyer_name} ${o.createdBy} ${o.company} ${o.node}
          ${(state.plants[o.node] || {}).molecule || ""} ${(o.details || {}).molecule || ""}`
          .toLowerCase()
          .includes(q)
      )
        return false;
      return true;
    });
  }

  function renderRequests() {
    const all = state.requests,
      list = filtered();
    const open = all.filter((o) => !FINISHED.includes(o.status));
    $("reqStats").innerHTML = [
      ["Open requests", open.length, ""],
      ["Needs action", all.filter(nextStep).length, "Your move"],
      [
        "Quotes with buyers",
        all.filter((o) => BUYER_TURN.includes(o.status)).length,
        "Waiting for the buyer"
      ],
      [
        "In production",
        all.filter((o) => PRODUCTION.slice(0, 4).includes(o.status) || o.status === "PO issued")
          .length,
        "PO issued → QC release"
      ],
      ["Below-MOQ asks", open.filter((o) => o.belowMoq).length, "Need plant approval"]
    ]
      .map(
        ([l, v, h]) =>
          `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div>${h ? `<div
            class="hint">${h}</div>` : ""}</div>`
      )
      .join("");

    const sel = $("fStatus"),
      cur = sel.value;
    const statuses = [...new Set(all.map((o) => o.status))].sort();
    sel.innerHTML =
      `<option value="">All statuses</option>` +
      statuses.map((s) => `<option ${s === cur ? "selected" : ""}>${esc(s)}</option>`).join("");

    $("resultCount").textContent =
      list.length === all.length
        ? `${all.length} request${all.length === 1 ? "" : "s"}`
        : `Showing ${list.length} of ${all.length} requests`;
    $("reqRows").innerHTML = list.length
      ? list
          .map((o) => {
            const step = nextStep(o);
            return `<tr class="clickable${step ? " needs" : ""}" data-id="${esc(o.id)}">
        <td class="node">${esc(o.id)}</td>
        <td>${kBadge(o.kind)}</td>
        <td>${esc(o.buyer_name || o.createdBy)}<div
          class="muted small">${esc(o.company || o.createdBy || "")}</div></td>
        <td>${product(o)}</td>
        <td>${o.qty ? fmt(o.qty) : "—"}${o.belowMoq ? ` <span class="badge amber"
          title="Buyer asked for a below-MOQ exception">Below MOQ</span>` : ""}</td>
        <td>${o.quote ? `${money(o.quote.price, o.quote.currency)}<div
          class="muted small">v${o.quote.version || 1}${expired(o) ? " · expired" : ""}</div>` :
            "—"}</td>
        <td>${sBadge(o.status)}</td>
        <td>${step ? `<b class="next">${esc(step)}</b>${(o.thread || []).length ? ` <span
          class="muted small" title="Messages">💬${o.thread.length}</span>` : ""}` : `<span
            class="muted small">${BUYER_TURN.includes(o.status) ? "Buyer's turn" :
              "—"}</span>`}</td>
        <td title="${esc(dayTime(lastAt(o)))}">${esc(ago(lastAt(o)))}</td>
        <td><button class="btn btn-danger" data-del-req="${esc(o.id)}"
          title="Delete this request">Delete</button></td>
      </tr>`;
          })
          .join("")
      : `<tr><td colspan="10"
        class="empty">${all.length ? "No requests match your filters" :
          "No buyer requests yet"}</td></tr>`;
  }

  async function loadRequests() {
    state.requests = await Commerce.requests();
    renderRequests();
    setBadge("navAction", state.requests.filter(nextStep).length);
  }

  async function deleteReq(id) {
    const o = state.requests.find((x) => x.id === id);
    if (!o) return;
    const who = o.buyer_name || o.createdBy;
    if (!confirm(`Delete request ${o.id} from ${who}? The buyer will no longer see it.` +
      " This can't be undone.")) return;
    try {
      const r = await Loader.silent(() => Commerce.deleteRequest(o.key, o.id));
      state.requests = state.requests.filter((x) => x !== o);
      if (state.open === o.id) closeReq();
      renderRequests();
      setBadge("navAction", state.requests.filter(nextStep).length);
      toast(esc(r.message), "success", 2500);
    } catch (err) {
      fail(err);
    }
  }

  function openReq(id) {
    state.open = id;
    state.revealed = null;
    state.matches = null;
    history.replaceState(
      null,
      "",
      location.pathname + location.search + "#" + encodeURIComponent(id)
    );
    $("drawer").classList.add("open");
    $("drawer").setAttribute("aria-hidden", "false");
    $("drawerBackdrop").hidden = false;
    renderReq();
  }
  function closeReq() {
    state.open = null;
    history.replaceState(null, "", location.pathname + location.search);
    $("drawer").classList.remove("open");
    $("drawer").setAttribute("aria-hidden", "true");
    $("drawerBackdrop").hidden = true;
  }

  function quoteSection(o) {
    if (o.kind !== "rfq") return "";
    const q = o.quote,
      old = (o.quotes || []).slice().reverse(),
      counters = o.counters || [];
    return `
      ${
        counters.length
          ? `<div class="drawer-section"><label>Counter-offers from the buyer</label>
        <ul class="plain">${counters
          .slice()
          .reverse()
          .map(
            (c, i) => `<li class="${i === 0 && o.status === "Negotiating" ? "hl" : ""}">
          <b>${money(c.price, q ? q.currency : "USD")}/unit</b>${c.leadTime ? ` ·
            ${esc(c.leadTime)}` : ""}${c.message ? `<div
              class="muted small">“${esc(c.message)}”</div>` : ""}
          <div class="muted small">${esc(c.by || "")} · ${esc(ago(c.at))}</div></li>`
          )
          .join("")}</ul></div>`
          : ""
      }
      ${
        q
          ? `<div class="drawer-section"><label>Current quote · v${q.version || 1}
            ${expired(o) ? '<span class="badge grey">Expired</span>' : ""}</label>
        <div class="kv">
          <div><span>Unit price</span><b>${money(q.price, q.currency)}</b></div>
          <div><span>Value</span><b>${money((q.price * o.qty).toFixed(2), q.currency)}</b></div>
          <div><span>Incoterm · lead time</span><b>${esc(q.incoterm || "—")} ·
            ${esc(q.leadTime || "—")}</b></div>
          <div><span>Valid until</span><b>${q.validUntil ? esc(day(q.validUntil)) : "—"}</b></div>
        </div>
        ${
          old.length
            ? `<details class="small"><summary>Earlier versions (${old.length})</summary><ul
              class="plain">${old
                .map(
                  (v) =>
                    `<li>v${v.version || 1}: ${money(v.price, v.currency)}/unit ·
                      ${esc(v.leadTime || "")}</li>`
                )
                .join("")}</ul></details>`
            : ""
        }</div>`
          : ""
      }
      ${o.approval ? `<div class="drawer-section"><label>Buyer's internal approval</label><p
        class="small">${esc(o.approval.requestedBy)} asked their approver to accept
          ${money(Number(o.approval.value).toFixed(2), q ? q.currency : "USD")}.</p></div>` : ""}
      ${
        o.po
          ? `<div class="drawer-section"><label>Purchase order</label><div class="kv">
          <div><span>PO number</span><b>${esc(o.po.number)}</b></div>
          <div><span>Value</span><b>${money(Number(o.po.value).toFixed(2), o.po.currency)}</b></div>
          <div><span>Payment terms</span><b>${esc(o.po.terms)}</b></div>
          <div><span>Ship to</span><b>${esc(o.po.address)}</b></div>
          ${o.po.billing ? `<div><span>Bill to</span><b>${esc(o.po.billing)}</b></div>` : ""}
          <div><span>Raised</span><b>${esc(o.po.by || "")} · ${esc(day(o.po.at))}</b></div></div>
            </div>`
          : ""
      }
      ${
        (o.batches || []).length
          ? `<div class="drawer-section"><label>Batches</label><table class="mini"><thead><tr>
            <th>Batch</th><th>Stage</th><th>Qty</th><th>CoA</th></tr></thead><tbody>${o.batches
              .map(
                (b) =>
                  `<tr><td>${esc(b.no)}</td><td>${esc(b.stage)}</td><td>${fmt(b.qty)}</td>
                    <td>${isHttps(b.coa) ? `<a href="${esc(b.coa)}" target="_blank"
                      rel="noopener">Open</a>` : "—"}</td></tr>`
              )
              .join("")}</tbody></table></div>`
          : ""
      }
      ${
        (o.vault || []).length
          ? `<div class="drawer-section"><label>Document vault (visible to the buyer)</label><ul
            class="plain">${o.vault
              .map(
                (d) =>
                  `<li>📄 ${isHttps(d.url) ? `<a href="${esc(d.url)}" target="_blank"
                    rel="noopener">${esc(d.name)}</a>` : esc(d.name)}${d.expiry ? ` <span
                      class="muted small">· valid until ${esc(day(d.expiry))}</span>` : ""}</li>`
              )
              .join("")}</ul></div>`
          : ""
      }`;
  }

  function paymentsSection(o) {
    const ms = (o.po && o.po.milestones) || [];
    if (!ms.length) return "";
    const cur = o.po.currency;
    return `<div class="drawer-section"><label>Payment milestones</label><table class="mini"><thead>
      <tr><th>Milestone</th><th>Amount</th><th>Due at</th><th>Status</th><th></th></tr></thead>
        <tbody>${ms
      .map((m, i) => {
        const due = milestoneDue(o, m);
        const action =
          m.status === "paid"
            ? `<span class="muted small">${esc(ago(m.paidAt))}</span>`
            : m.status === "invoiced"
              ? `<button class="btn btn-mint btn-sm" data-ms="${i}" data-ms-status="paid"
                type="button">Mark paid</button>`
              : due
                ? `<button class="btn btn-ghost btn-sm" data-ms="${i}" data-ms-status="invoiced"
                  type="button">Raise invoice</button>`
                : `<span class="muted small">not yet due</span>`;
        return `<tr><td>${esc(m.label)} <span class="muted small">${m.pct}%</span></td>
          <td>${money(m.amount.toFixed(2), cur)}</td><td>${esc(m.trigger)}</td>
        <td><span class="badge ${m.status === "paid" ? "mint" : m.status === "invoiced" ? "amber" :
          due ? "red" : "grey"}">${m.status === "pending" && due ? "due" : esc(m.status)}</span>
          ${isHttps(m.invoiceUrl) ? ` <a href="${esc(m.invoiceUrl)}" target="_blank"
            rel="noopener">invoice</a>` : ""}</td><td>${action}</td></tr>`;
      })
      .join("")}</tbody></table></div>`;
  }

  function artworkSection(o) {
    const list = o.artwork || [];
    if (!list.length) return "";
    const what = (a) =>
      ({
        artwork: `Buyer artwork v${a.version}`,
        proof: `Print proof v${a.version}`,
        approval: "Buyer approved the proof",
        changes: "Buyer asked for changes"
      })[a.type];
    return `<div class="drawer-section"><label>Packaging artwork · <span
      class="badge ${o.artworkStatus === "Approved" ? "mint" : "amber"}">${esc(o.artworkStatus ||
        "")}</span></label>
      <ul class="plain">${list
        .map(
          (
            a
          ) => `<li class="${a.type === "changes" ? "hl" : ""}"><b>${what(a)}</b> <span
            class="muted small">${esc(a.by || "")} · ${esc(ago(a.at))}</span>
        ${isHttps(a.url) ? ` · <a href="${esc(a.url)}" target="_blank"
          rel="noopener">open</a>` : ""}${a.note ? `<div
            class="small">${esc(a.note)}</div>` : ""}</li>`
        )
        .join("")}</ul>
      ${
        ["Artwork received", "Changes requested"].includes(o.artworkStatus)
          ? `<form id="proofForm" class="note-form" style="margin-top:10px">
        <input name="url" type="url" required placeholder="https:// link to the print proof">
        <input name="note" maxlength="500" placeholder="Note for the buyer (optional)">
        <button class="btn btn-mint" type="submit">Send proof to buyer</button></form>`
          : ""
      }</div>`;
  }

  function threadSection(o) {
    const t = o.thread || [];
    return `<div class="drawer-section"><label>Messages with the buyer</label>
      ${
        t.length
          ? `<ul class="chat">${t.map((m) => `<li class="${m.from}"><div
            class="bubble">${esc(m.text)}</div><span
              class="muted small">${esc(m.from === "admin" ? m.by || "JollyRx team" : m.name)} ·
                ${esc(ago(m.at))}</span></li>`).join("")}</ul>`
          : `<p class="muted small">No messages yet.</p>`
      }
      <form id="replyForm" class="note-form"><textarea name="text" rows="2"
        maxlength="1000" required
        placeholder="Reply to the buyer (they see it on Track and get an email)"></textarea>
        <button class="btn btn-primary" type="submit">Send reply</button></form></div>`;
  }

  function updateForm(o) {
    const flow = FLOWS[o.kind] || [];
    const suggest =
      {
        Submitted: o.kind === "rfq" ? "Under review" : flow[0],
        "Under review": "Quoted",
        Negotiating: "Quoted",
        "PO issued": "Tech transfer",
        Accepted: "Tech transfer"
      }[o.status] ||
      (flow.includes(o.status)
        ? flow[Math.min(flow.indexOf(o.status) + 1, flow.length - 1)]
        : flow[0]);
    const lastCounter = (o.counters || []).slice(-1)[0];
    const price = o.quote ? o.quote.price : "";
    return `<form id="updForm" class="upd-form">
      <label>New status</label>
      <select name="status">${flow.map((s) => `<option
        ${s === suggest ? "selected" : ""}>${s}</option>`).join("")}</select>
      ${
        o.kind === "rfq"
          ? `
      <fieldset class="fs" data-show="Quoted"><legend>Quote ${o.quote ? `(sending creates
        v${(o.quote.version || 1) + 1})` : ""}</legend>
        ${
          lastCounter && o.status === "Negotiating"
            ? `<p class="small muted">Buyer asked
              ${money(lastCounter.price, o.quote ? o.quote.currency : "USD")}; current
                ${money(price, o.quote ? o.quote.currency : "USD")}.
          <button type="button" class="link" id="meetHalf">Meet halfway</button></p>`
            : ""
        }
        <div class="two"><div><label>Unit price</label><input name="price" type="number"
          step="0.0001" min="0" value="${esc(price)}"></div>
          <div><label>Currency</label><select
            name="currency">${["USD", "INR", "EUR"].map((c) => `<option
              ${o.quote && o.quote.currency === c ? "selected" :
                ""}>${c}</option>`).join("")}</select></div></div>
        <div class="two"><div><label>Lead time</label><input name="lead_time" maxlength="60"
          value="${esc(o.quote ? o.quote.leadTime : "")}" placeholder="e.g. 6 weeks"></div>
          <div><label>Valid until</label><input name="valid_until" type="date" value="${plus30()}">
            </div></div>
        <label>Incoterm</label><select
          name="incoterm">${["FOB", "CIF", "EXW", "DAP"].map((c) => `<option
            ${o.quote && o.quote.incoterm === c ? "selected" :
              ""}>${c}</option>`).join("")}</select>
        ${o.qty ? `<p class="small muted" id="quoteValue"></p>` : ""}
      </fieldset>
      <fieldset class="fs" data-show="${PRODUCTION.join("|")}"><legend>Production batch
        (optional)</legend>
        <div class="two"><div><label>Batch number</label><input name="batch_no" maxlength="40">
          </div><div><label>Batch quantity</label><input name="batch_qty" type="number" min="0">
            </div></div>
        <label>CoA link (https://…)</label><input name="coa_url" type="url" pattern="https://.*"
          placeholder="https://">
      </fieldset>
      <label>Document vault – one per line: <i>Name | https://link | YYYY-MM-DD</i></label>
      <textarea name="vault" rows="3"
        placeholder="GMP certificate | https://… | 2027-09-30">${esc((o.vault || []).map((d) =>
          [d.name, d.url, d.expiry].filter(Boolean).join(" | ")).join("\n"))}</textarea>`
          : ""
      }
      <label>Note to the buyer (shown on their Track page and in the email)</label>
      <textarea name="note" rows="2" maxlength="500"></textarea>
      <button class="btn btn-mint" type="submit">Update &amp; email buyer</button>
    </form>`;
  }

  function renderReq() {
    const o = state.requests.find((x) => x.id === state.open);
    if (!o) {
      $("drawerBody").innerHTML = `<div class="empty">Request ${esc(state.open)} not found.</div>`;
      return;
    }
    const d = o.details || {},
      p = state.plants[o.node] || {};
    const LABEL = {
      purpose: "Purpose",
      address: "Delivery address",
      type: "Audit type",
      preferredDate: "Preferred date",
      org: "Auditing organisation",
      notes: "Notes",
      molecule: "Molecule",
      strength: "Strength",
      form: "Dosage form",
      volume: "Annual volume",
      market: "Target market",
      rfq_id: "Related order",
      batch_no: "Batch",
      category: "Problem",
      severity: "Severity",
      description: "Description"
    };
    const step = nextStep(o);
    $("drawerBody").innerHTML = `
      <div class="drawer-head">
        <div class="drawer-id">${kBadge(o.kind)} ${esc(o.id)} · <span
          title="${esc(dayTime(o.created))}">${esc(ago(o.created))}</span></div>
        <h2>${esc(o.buyer_name || o.createdBy)}</h2>
        ${o.company ? `<div class="muted">${esc(o.company)}</div>` : ""}
        <a href="mailto:${esc(o.createdBy)}?subject=${encodeURIComponent("Your JollyRx request " +
          o.id)}">${esc(o.createdBy)}</a>
        <div><button class="btn btn-danger" id="reqDelete"
          type="button">Delete request</button></div>
      </div>
      <div class="drawer-section status-line">${sBadge(o.status)} ${step ? `<span class="next">Next:
        ${esc(step)}</span>` : BUYER_TURN.includes(o.status) ? `<span class="muted small">Waiting
          for the buyer</span>` : ""}</div>
      ${o.belowMoq ? `<div class="drawer-section warn-box">⚠ Below-MOQ quantity – the buyer asked
        for an exception. Check with the plant and price any surcharge.</div>` : ""}
      <div class="drawer-section kv">
        ${o.node ? `<div><span>Node ID</span><b class="node">${esc(o.node)}</b></div>` : ""}
        ${p.molecule ? `<div><span>Product</span><b>${esc(p.molecule)} · ${esc(p.form || "")}</b>
          </div>` : ""}
        ${o.qty ? `<div><span>Quantity</span><b>${fmt(o.qty)}${p.moq ? ` <span
          class="muted small">(MOQ ${fmt(p.moq)})</span>` : ""}</b></div>` : ""}
        ${
          o.kind === "rfq"
            ? `<div><span>Target market</span><b>${esc(o.market || "—")}</b></div>
          <div><span>Required by</span><b>${o.deliveryBy ? esc(day(o.deliveryBy)) : "—"}</b></div>
          <div><span>Documents asked</span><b>${esc((o.docs || []).join(", ") || "—")}</b></div>`
            : ""
        }
        ${Object.entries(d)
          .filter(([k, v]) => v && k !== "months")
          .map(
            ([k, v]) =>
              `<div><span>${esc(LABEL[k] || k)}</span><b>${
                k === "rfq_id"
                  ? `<a href="#${encodeURIComponent(v)}" data-open="${esc(v)}">${esc(v)}</a>`
                  : k === "severity" && v === "Critical"
                    ? `<span class="badge red">Critical</span>`
                    : esc(k === "preferredDate" ? day(v) : v)
              }</b></div>`
          )
          .join("")}
      </div>
      ${
        Array.isArray(d.months)
          ? `<div class="drawer-section"><label>Forecast (${fmt(o.qty)} total)</label><table
            class="mini"><thead><tr><th>Month</th><th>Quantity</th><th>vs MOQ</th></tr></thead>
              <tbody>${d.months
              .map(
                (m) =>
                  `<tr><td>${esc(new Date(m.month + "-01T12:00:00").toLocaleDateString("en-IN", {
                    month: "short", year: "numeric" }))}</td><td>${fmt(m.qty)}</td><td>${p.moq &&
                      m.qty ? (m.qty >= p.moq ? '<span class="badge mint">≥ MOQ</span>' :
                        '<span class="badge amber">Below MOQ</span>') : "—"}</td></tr>`
              )
              .join("")}</tbody></table>
        <p class="small muted">Say what capacity you can reserve in the note when you confirm.</p>
          </div>`
          : ""
      }
      ${o.notes ? `<div class="drawer-section"><label>Buyer notes</label><div
        class="message">${esc(o.notes)}</div></div>` : ""}
      ${quoteSection(o)}
      ${paymentsSection(o)}
      ${artworkSection(o)}
      ${threadSection(o)}
      ${
        o.node
          ? `<div class="drawer-section reveal-box"><label>Manufacturing plant</label>
        ${
          state.revealed
            ? `<div class="kv"><div><span>Name</span><b
              class="secret">${esc(state.revealed.name)}</b></div>
          <div><span>Address</span><b class="secret">${esc(state.revealed.address)}</b></div>
          <div><span>License</span><b class="secret">${esc(state.revealed.license)}</b></div></div>`
            : `<p class="muted small">Confidential. Revealing it is recorded in the Plant Vault
              access log.</p><button class="btn btn-ghost" id="reqReveal" type="button">Reveal plant
                identity</button>`
        }</div>`
          : ""
      }
      ${
        o.kind === "sourcing"
          ? `<div class="drawer-section"><label>Matching plants in the vault</label>
        ${
          state.matches
            ? state.matches.length
              ? `<ul class="plain">${state.matches
                  .map(
                    (m) => `<li><b class="node">${esc(m.node)}</b> ${esc(m.molecule)}
                      · ${esc(m.form)} · ${esc(m.cert)}
            <span class="badge ${m.score >= 50 ? "mint" : "grey"}">score ${m.score}</span><div
              class="muted small">${esc((m.reasons || []).join(", "))}</div></li>`
                  )
                  .join("")}</ul>`
              : `<p class="small muted">No plant in the vault makes ${esc(d.molecule)} yet.</p>`
            : `<button class="btn btn-ghost" id="reqMatch" type="button">Find matching
              plants</button>`
        }</div>`
          : ""
      }
      ${FLOWS[o.kind] && !["Closed", "Rejected", "Declined"].includes(o.status) ? `<div
        class="drawer-section panel-in"><label>Update request</label>${updateForm(o)}</div>` : ""}
      <div class="drawer-section"><label>History (visible to the buyer)</label>
        <ol class="timeline">${o.history
          .map(
            (
              h
            ) => `<li class="${h.status === "Submitted" ? "ev-created" : "ev-status"}"><div>
              <b>${esc(h.status)}</b>${h.by ? ` <span class="muted small">by
                ${esc(h.by)}</span>` : ""}${h.note ? `<div
                  class="muted small">${esc(h.note)}</div>` : ""}</div>
          <time title="${esc(dayTime(h.at))}">${esc(ago(h.at))}</time></li>`
          )
          .join("")}</ol></div>
      <div class="drawer-section"><label>Internal notes (admins only)</label>
        <ol class="timeline">${(o.adminNotes || []).map((n) => `<li class="ev-note"><div>
          <b>${esc(n.by)}</b><div class="note">${esc(n.note)}</div></div>
            <time>${esc(ago(n.at))}</time></li>`).join("") || ""}</ol>
        <form id="reqNote" class="note-form"><textarea name="note" rows="2" maxlength="2000"
          required placeholder="Plant feedback, price discussed, next step…"></textarea><button
            class="btn btn-mint" type="submit">Add note</button></form>
      </div>`;
    wireReq(o);
  }

  function wireReq(o) {
    const form = $("updForm");
    if (form) {
      const sync = () => {
        const st = form.elements.status.value;
        form
          .querySelectorAll(".fs")
          .forEach((fs) => (fs.hidden = !fs.dataset.show.split("|").includes(st)));
        if (form.elements.price) form.elements.price.required = st === "Quoted";
        const qv = $("quoteValue");
        if (qv && form.elements.price)
          qv.textContent = form.elements.price.value
            ? `Quote value:
              ${money((form.elements.price.value * o.qty).toFixed(2),
                form.elements.currency.value)}`
            : "";
      };
      form.addEventListener("input", sync);
      sync();
      $("meetHalf")?.addEventListener("click", () => {
        const c = o.counters[o.counters.length - 1].price;
        form.elements.price.value = +((Number(o.quote.price) + Number(c)) / 2).toFixed(4);
        sync();
      });
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = form.elements,
          fields = { status: f.status.value, note: f.note.value.trim() };
        if (o.kind === "rfq") {
          fields.vault = f.vault.value;
          if (fields.status === "Quoted")
            Object.assign(fields, {
              price: Number(f.price.value),
              currency: f.currency.value,
              lead_time: f.lead_time.value.trim(),
              valid_until: f.valid_until.value,
              incoterm: f.incoterm.value
            });
          if (PRODUCTION.includes(fields.status) && f.batch_no.value.trim())
            Object.assign(fields, {
              batch_no: f.batch_no.value.trim(),
              batch_qty: Number(f.batch_qty.value) || 0,
              coa_url: f.coa_url.value.trim()
            });
        }
        const btn = form.querySelector("button[type=submit]");
        btn.disabled = true;
        try {
          const r = await Loader.silent(() => Commerce.updateRequest(o.key, o.id, fields));
          Object.assign(o, r.order);
          toast(esc(r.message), "success");
          if (o.kind === "rfq")
            try {
              const synced = await Loader.silent(() => DB.syncRfqFromRequest(o.id, o.status));
              if (synced)
                toast(
                  `RFQ inquiry <a href="rfqs.html#${synced.id}">#${synced.id}</a> is now
                    <b>${esc(synced.status)}</b>`,
                  "success",
                  3500
                );
            } catch (err) {
              toast(`RFQ inquiry not updated: ${esc(err.message)}`, "error", 5000);
            }
          renderRequests();
          renderReq();
          setBadge("navAction", state.requests.filter(nextStep).length);
        } catch (err) {
          btn.disabled = false;
          fail(err);
        }
      });
    }
    $("reqDelete")?.addEventListener("click", () => deleteReq(o.id));
    $("reqReveal")?.addEventListener("click", async () => {
      try {
        state.revealed = await Loader.silent(() => DB.revealPlant(o.node, "rfq"));
        renderReq();
      } catch (err) {
        fail(
          err.code === "P0002"
            ? { message: `${o.node} is not in the Plant Vault yet. Add it under Plant Vault.` }
            : err
        );
      }
    });
    $("reqMatch")?.addEventListener("click", async () => {
      try {
        state.matches = await Loader.silent(() => DB.matchPlants((o.details || {}).molecule, null));
        renderReq();
      } catch (err) {
        fail(err);
      }
    });
    const applyResult = (r) => {
      Object.assign(o, r.order);
      toast(esc(r.message), "success");
      renderRequests();
      renderReq();
      setBadge("navAction", state.requests.filter(nextStep).length);
    };
    $("replyForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        applyResult(
          await Loader.silent(() =>
            Commerce.sendMessage(o.key, o.id, e.target.elements.text.value.trim())
          )
        );
      } catch (err) {
        fail(err);
      }
    });
    $("proofForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      try {
        applyResult(
          await Loader.silent(() =>
            Commerce.sendProof(o.key, o.id, f.url.value.trim(), f.note.value.trim())
          )
        );
      } catch (err) {
        fail(err);
      }
    });
    $("drawerBody")
      .querySelectorAll("button[data-ms]")
      .forEach((b) =>
        b.addEventListener("click", async () => {
          let url = "";
          if (b.dataset.msStatus === "invoiced") {
            url = prompt(
              "Invoice link (https://…) – leave empty if you email the invoice separately",
              ""
            );
            if (url === null) return;
          }
          try {
            applyResult(
              await Loader.silent(() =>
                Commerce.setMilestone(
                  o.key,
                  o.id,
                  Number(b.dataset.ms),
                  b.dataset.msStatus,
                  url.trim()
                )
              )
            );
          } catch (err) {
            fail(err);
          }
        })
      );
    $("drawerBody")
      .querySelectorAll("a[data-open]")
      .forEach((a) =>
        a.addEventListener("click", (e) => {
          e.preventDefault();
          openReq(a.dataset.open);
        })
      );
    $("reqNote").addEventListener("submit", async (e) => {
      e.preventDefault();
      const note = e.target.elements.note.value.trim();
      if (!note) return;
      try {
        const r = await Loader.silent(() => Commerce.addRequestNote(o.key, o.id, note));
        Object.assign(o, r.order);
        renderReq();
      } catch (err) {
        fail(err);
      }
    });
  }

  function exportCsv() {
    const list = filtered();
    if (!list.length) return toast("Nothing to export");
    const cell = (v) => {
      let s = String(v ?? "");
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const head = [
      "ID",
      "Type",
      "Created",
      "Status",
      "Next step",
      "Buyer",
      "Email",
      "Company",
      "Node",
      "Molecule",
      "Quantity",
      "Below MOQ",
      "Quote price",
      "Currency",
      "Quote version",
      "Valid until",
      "PO number",
      "PO value",
      "Payment terms",
      "Market"
    ];
    const rows = list.map((o) => [
      o.id,
      KIND[o.kind],
      o.created,
      o.status,
      nextStep(o),
      o.buyer_name,
      o.createdBy,
      o.company,
      o.node,
      o.kind === "sourcing" ? (o.details || {}).molecule : (state.plants[o.node] || {}).molecule,
      o.qty || "",
      o.belowMoq ? "yes" : "",
      o.quote ? o.quote.price : "",
      o.quote ? o.quote.currency : "",
      o.quote ? o.quote.version : "",
      o.quote ? o.quote.validUntil : "",
      o.po ? o.po.number : "",
      o.po ? o.po.value : "",
      o.po ? o.po.terms : "",
      o.market || (o.details || {}).market || ""
    ]);
    const csv = "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `jollyrx-buyer-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast(`Exported ${list.length} request${list.length === 1 ? "" : "s"}`, "success", 2500);
  }

  async function initRequests() {
    if (!Commerce.configured()) {
      showNotConfigured();
      return;
    }
    const params = new URLSearchParams(location.search);
    if (params.get("action")) $("fAction").checked = true;
    await Promise.all([loadPlants(), loadRequests()]);
    if (params.get("status")) {
      $("fStatus").value = params.get("status");
      renderRequests();
    }
    ["fSearch", "fKind", "fStatus", "fAction"].forEach((id) =>
      $(id).addEventListener("input", renderRequests)
    );
    $("exportCsv").addEventListener("click", exportCsv);
    $("refresh").addEventListener("click", () =>
      loadRequests()
        .then(() => state.open && renderReq())
        .catch(fail)
    );
    $("reqRows").addEventListener("click", (e) => {
      const del = e.target.closest("[data-del-req]");
      if (del) return deleteReq(del.dataset.delReq);
      const tr = e.target.closest("tr[data-id]");
      if (tr) openReq(tr.dataset.id);
    });
    $("drawerClose").addEventListener("click", closeReq);
    $("drawerBackdrop").addEventListener("click", closeReq);
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.open) closeReq();
    });
    const hashId = decodeURIComponent(location.hash.slice(1));
    if (hashId) openReq(hashId);

    setInterval(() => {
      if (
        document.activeElement &&
        document.activeElement.closest &&
        document.activeElement.closest("#drawer")
      )
        return;
      Loader.silent(loadRequests)
        .then(() => state.open && renderReq())
        .catch(() => {});
    }, 60000);
  }

  CommerceUI.initRequests = initRequests;
})();
