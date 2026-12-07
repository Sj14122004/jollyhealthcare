const pipe = {
  rfqs: [],
  view: localStorage.getItem("rfqView") || "board",
  openId: null,
  plant: null
};

function filteredRfqs() {
  const q = $("fSearch").value.trim().toLowerCase();
  const status = $("fStatus").value;
  const node = $("fNode").value;
  const from = $("fFrom").value ? new Date($("fFrom").value + "T00:00:00") : null;
  const to = $("fTo").value ? new Date($("fTo").value + "T23:59:59") : null;
  return pipe.rfqs.filter((r) => {
    if (status && r.status !== status) return false;
    if (node && r.node !== node) return false;
    const t = new Date(r.created_at);
    if (from && t < from) return false;
    if (to && t > to) return false;
    if (
      q &&
      !`${r.buyer} ${r.company || ""} ${r.email} ${r.node} ${r.plants?.molecule || ""}`
        .toLowerCase()
        .includes(q)
    )
      return false;
    return true;
  });
}

function renderRfqs() {
  const list = filteredRfqs();
  const total = pipe.rfqs.length;
  $("resultCount").textContent =
    list.length === total
      ? `${total} RFQ${total === 1 ? "" : "s"}`
      : `Showing ${list.length} of ${total} RFQs`;

  const nodeSel = $("fNode");
  const current = nodeSel.value;
  const nodes = [...new Set(pipe.rfqs.map((r) => r.node))].sort();
  nodeSel.innerHTML =
    `<option value="">All plants</option>` +
    nodes.map((n) => `<option ${n === current ? "selected" : ""}>${esc(n)}</option>`).join("");

  $("board").hidden = pipe.view !== "board";
  $("tableView").hidden = pipe.view !== "table";
  document
    .querySelectorAll(".seg-btn")
    .forEach((b) => b.classList.toggle("active", b.dataset.view === pipe.view));

  if (pipe.view === "board") {
    $("board").innerHTML = RFQ_STATUSES.map((s) => {
      const col = list.filter((r) => r.status === s);
      return `
      <section class="col" data-status="${s}">
        <header class="col-head">
          ${badge(s)}<span class="col-count">${col.length}</span>
          <span class="col-units">${fmt(col.reduce((a, r) => a + r.qty, 0))} units</span>
        </header>
        <div class="col-body">
          ${
            col
              .map(
                (r) => `
            <div class="card" role="button" tabindex="0" draggable="true" data-id="${r.id}">
              <div class="card-top"><span class="node">${esc(r.node)}</span><span
                class="card-age">${esc(ago(r.created_at))}</span></div>
              <div class="card-buyer">${esc(r.buyer)}</div>
              ${r.company ? `<div class="card-company">${esc(r.company)}</div>` : ""}
              <div class="card-meta">${esc(r.plants?.molecule || "")} · <b>${fmt(r.qty)}</b>
                units</div>
            </div>`
              )
              .join("") || `<div class="col-empty">Drop here</div>`
          }
        </div>
      </section>`;
    }).join("");
  } else {
    $("rfqRows").innerHTML = list.length
      ? list
          .map(
            (r) => `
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
            ${RFQ_STATUSES.map((s) => `<option
              ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </td>
        <td>${r.status === "Closed" ? `<button class="btn btn-danger" data-del-rfq="${r.id}"
          title="Delete this closed RFQ">Delete</button>` : ""}</td>
      </tr>`
          )
          .join("")
      : `<tr><td colspan="9"
        class="empty">${total ? "No RFQs match your filters" : "No RFQs yet"}</td></tr>`;
  }
}

async function loadRfqs() {
  pipe.rfqs = await DB.rfqs();
  updateNavBadge(pipe.rfqs);
  renderRfqs();
}

async function deleteRfq(id) {
  const r = pipe.rfqs.find((x) => x.id == id);
  if (!r || r.status !== "Closed") return;
  if (!confirm(`Delete RFQ #${r.id} from ${r.buyer} (${r.node})? This can't be undone.`)) return;
  try {
    await Loader.silent(() => DB.deleteRfq(r.id));
    pipe.rfqs = pipe.rfqs.filter((x) => x.id != r.id);
    if (pipe.openId == r.id) closeDrawer();
    renderRfqs();
    updateNavBadge(pipe.rfqs);
    toast(`RFQ #${r.id} deleted`, "success", 2500);
  } catch (err) {
    fail(err);
  }
}

const BUYER_STATUS = { Contacted: "Under review", Closed: "Closed" };
const BUYER_FLOW = CX.FLOWS.rfq;

async function syncBuyerRequest(r, status) {
  const ref = /\bRef (RFQ-[A-Za-z0-9]+)/.exec(r.message || "");
  if (!ref || !Commerce.configured()) return;
  const link = `<a href="requests.html#${encodeURIComponent(ref[1])}">${esc(ref[1])}</a>`;
  if (status === "Quoted") {
    toast(`Send the price to the buyer from Buyer Requests: ${link}`, "info", 6000);
    return;
  }
  const target = BUYER_STATUS[status];
  if (!target) return;
  const o = (await Commerce.requests()).find((x) => x.id === ref[1]);
  if (!o || o.status === target) return;
  if (target !== "Closed" && BUYER_FLOW.indexOf(o.status) > BUYER_FLOW.indexOf(target)) return;
  await Commerce.updateRequest(o.key, o.id, { status: target, note: "" });
  toast(`Buyer request ${link} is now <b>${esc(target)}</b>`, "success", 3500);
}

async function changeStatus(id, status) {
  const r = pipe.rfqs.find((x) => x.id == id);
  if (!r || r.status === status) return;
  const before = r.status;
  r.status = status;
  renderRfqs();
  try {
    await Loader.silent(() => DB.setRfqStatus(id, status));
    toast(`RFQ #${id} moved to <b>${esc(status)}</b>`, "success", 2500);
    try {
      await Loader.silent(() => syncBuyerRequest(r, status));
    } catch (err) {
      toast(`Buyer request not updated: ${esc(err.message)}`, "error", 5000);
    }
    if (pipe.openId == id) await Loader.silent(renderDrawer);
  } catch (err) {
    r.status = before;
    renderRfqs();
    fail(err);
  }
}

async function openDrawer(id) {
  pipe.openId = id;
  pipe.plant = null;
  history.replaceState(null, "", "#" + id);
  $("drawer").classList.add("open");
  $("drawer").setAttribute("aria-hidden", "false");
  $("drawerBackdrop").hidden = false;
  $("drawerBody").innerHTML = `<div class="drawer-loading">Loading…</div>`;
  try {
    await Loader.silent(renderDrawer);
  } catch (err) {
    fail(err);
  }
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
  if (ev.kind === "status")
    return `<b>${esc(ev.actor)}</b> moved it ${badge(ev.from_status)} → ${badge(ev.to_status)}`;
  return `<b>${esc(ev.actor)}</b> added a note<div class="note">${esc(ev.note)}</div>`;
}

async function renderDrawer() {
  const id = pipe.openId;
  const r = pipe.rfqs.find((x) => x.id == id);
  if (!r) {
    $("drawerBody").innerHTML = `<div class="empty">RFQ #${esc(id)} not found.</div>`;
    return;
  }
  const events = await DB.rfqEvents(r.id);
  if (pipe.openId != id) return;
  const p = r.plants || {};
  const moqOk = p.moq ? r.qty >= p.moq : true;

  $("drawerBody").innerHTML = `
    <div class="drawer-head">
      <div class="drawer-id">RFQ #${r.id} · <span
        title="${esc(dayTime(r.created_at))}">${esc(ago(r.created_at))}</span></div>
      <h2>${esc(r.buyer)}</h2>
      ${r.company ? `<div class="muted">${esc(r.company)}</div>` : ""}
      <a href="mailto:${esc(r.email)}?subject=${encodeURIComponent("Your quote request for " +
        r.node)}">${esc(r.email)}</a>
    </div>

    <div class="drawer-section">
      <label>Status</label>
      <select id="drawerStatus">${RFQ_STATUSES.map((s) => `<option
        ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select>
      ${r.status === "Closed" ? `<button class="btn btn-danger" id="drawerDelete">Delete
        RFQ</button>` : ""}
    </div>

    <div class="drawer-section kv">
      <div><span>Node ID</span><b class="node">${esc(r.node)}</b></div>
      <div><span>Product</span><b>${esc(p.molecule || "—")} · ${esc(p.form || "")}</b></div>
      <div><span>Certification</span><b>${esc(p.cert || "—")}</b></div>
      <div><span>Target quantity</span><b>${fmt(r.qty)} units</b></div>
      <div><span>Plant MOQ</span><b>${p.moq ? fmt(p.moq) : "—"} ${p.moq ? (moqOk ? `<span
        class="badge mint">Meets MOQ</span>` : `<span class="badge amber">Below
          MOQ</span>`) : ""}</b></div>
    </div>

    ${r.message ? `<div class="drawer-section"><label>Buyer message</label><div
      class="message">${esc(r.message)}</div></div>` : ""}

    <div class="drawer-section reveal-box">
      <label>Manufacturing plant</label>
      ${
        pipe.plant
          ? `
        <div class="kv">
          <div><span>Name</span><b class="secret">${esc(pipe.plant.name)}</b></div>
          <div><span>Address</span><b class="secret">${esc(pipe.plant.address)}</b></div>
          <div><span>License</span><b class="secret">${esc(pipe.plant.license)}</b></div>
        </div>`
          : `
        <p class="muted small">The real plant identity is confidential. Revealing it is recorded in
          the access log.</p>
        <button class="btn btn-ghost" id="drawerReveal">Reveal plant identity</button>`
      }
    </div>

    <div class="drawer-section">
      <label>Activity</label>
      <ol class="timeline">
        ${events.map((ev) => `<li class="ev-${ev.kind}"><div>${eventLine(ev)}</div><time
          title="${esc(dayTime(ev.created_at))}">${esc(ago(ev.created_at))}</time></li>`).join("")}
      </ol>
      <form id="noteForm" class="note-form">
        <textarea name="note" rows="3" maxlength="2000"
          placeholder="Add an internal note (call summary, price discussed, next step…)"
            required></textarea>
        <button class="btn btn-mint" type="submit">Add note</button>
      </form>
    </div>`;

  $("drawerStatus").addEventListener("change", (e) => changeStatus(r.id, e.target.value));
  $("drawerDelete")?.addEventListener("click", () => deleteRfq(r.id));
  $("drawerReveal")?.addEventListener("click", async () => {
    try {
      pipe.plant = await Loader.silent(() => DB.revealPlant(r.node, "rfq"));
      await Loader.silent(renderDrawer);
    } catch (err) {
      fail(err);
    }
  });
  $("noteForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const note = e.target.note.value.trim();
    if (!note) return;
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      await Loader.silent(() => DB.addNote(r.id, note));
      await Loader.silent(renderDrawer);
    } catch (err) {
      btn.disabled = false;
      fail(err);
    }
  });
}

function exportCsv() {
  const list = filteredRfqs();
  if (!list.length) return toast("Nothing to export");

  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = [
    "RFQ ID",
    "Created",
    "Node ID",
    "Molecule",
    "Dosage Form",
    "Certification",
    "Buyer",
    "Company",
    "Email",
    "Quantity",
    "MOQ",
    "Status",
    "Message"
  ];
  const rows = list.map((r) => [
    r.id,
    new Date(r.created_at).toISOString(),
    r.node,
    r.plants?.molecule,
    r.plants?.form,
    r.plants?.cert,
    r.buyer,
    r.company,
    r.email,
    r.qty,
    r.plants?.moq,
    r.status,
    r.message
  ]);
  const csv = "﻿" + [head, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `jollyrx-rfqs-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast(`Exported ${list.length} RFQ${list.length === 1 ? "" : "s"}`, "success", 2500);
}

async function initRfqs() {
  $("fStatus").innerHTML += RFQ_STATUSES.map((s) => `<option>${s}</option>`).join("");
  const params = new URLSearchParams(location.search);
  if (params.get("status")) $("fStatus").value = params.get("status");

  await loadRfqs();
  if (params.get("node")) {
    $("fNode").value = params.get("node");
    renderRfqs();
  }

  ["fSearch", "fStatus", "fNode", "fFrom", "fTo"].forEach((id) =>
    $(id).addEventListener("input", renderRfqs)
  );
  document.querySelectorAll(".seg-btn").forEach((b) =>
    b.addEventListener("click", () => {
      pipe.view = b.dataset.view;
      localStorage.setItem("rfqView", pipe.view);
      renderRfqs();
    })
  );
  $("exportCsv").addEventListener("click", exportCsv);

  const board = $("board");
  board.addEventListener("click", (e) => {
    const card = e.target.closest(".card");
    if (card) openDrawer(card.dataset.id);
  });
  board.addEventListener("keydown", (e) => {
    const card = e.target.closest(".card");
    if (card && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openDrawer(card.dataset.id);
    }
  });
  board.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    e.dataTransfer.setData("text/plain", card.dataset.id);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  board.addEventListener("dragend", (e) => {
    e.target.closest(".card")?.classList.remove("dragging");
    board.querySelectorAll(".col.over").forEach((c) => c.classList.remove("over"));
  });
  board.addEventListener("dragover", (e) => {
    const col = e.target.closest(".col");
    if (!col) return;
    e.preventDefault();
    board.querySelectorAll(".col.over").forEach((c) => c !== col && c.classList.remove("over"));
    col.classList.add("over");
  });
  board.addEventListener("drop", (e) => {
    const col = e.target.closest(".col");
    if (!col) return;
    e.preventDefault();
    col.classList.remove("over");
    changeStatus(e.dataTransfer.getData("text/plain"), col.dataset.status);
  });

  $("rfqRows").addEventListener("click", (e) => {
    if (e.target.closest("select")) return;
    const del = e.target.closest("[data-del-rfq]");
    if (del) {
      deleteRfq(del.dataset.delRfq);
      return;
    }
    const tr = e.target.closest("tr[data-id]");
    if (tr) openDrawer(tr.dataset.id);
  });
  $("rfqRows").addEventListener("change", (e) => {
    const id = e.target.dataset.statusId;
    if (id) changeStatus(id, e.target.value);
  });

  $("drawerClose").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", closeDrawer);
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pipe.openId) closeDrawer();
  });

  const hashId = location.hash.slice(1);
  if (/^\d+$/.test(hashId)) openDrawer(hashId);
}

async function refreshRfqs() {
  await loadRfqs();

  if (pipe.openId && !document.querySelector("#noteForm textarea")?.value) await renderDrawer();
}
