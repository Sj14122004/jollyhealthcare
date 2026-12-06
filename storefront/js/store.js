const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const fmt = n => Number(n || 0).toLocaleString("en-IN");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = id => document.getElementById(id);
const FORMS = ["Tablets", "Capsules", "Injectables", "Syrups"];
const FORM_ICON = { Tablets: "💊", Capsules: "💊", Injectables: "💉", Syrups: "🧴" };

const state = { plants: [], form: "" };

/* ===== Catalog ===== */
async function loadCatalog() {
  const { data, error } = await sb.from("plants").select("node, molecule, form, cert, moq").order("node");
  if (error) {
    $("catalogCount").textContent = "Could not load the catalog. Please refresh.";
    return;
  }
  state.plants = data;

  $("hPlants").textContent = data.length;
  $("hForms").textContent = new Set(data.map(p => p.form)).size;
  $("hMolecules").textContent = new Set(data.map(p => p.molecule.toLowerCase())).size;

  const forms = FORMS.filter(f => data.some(p => p.form === f));
  const certs = [...new Set(data.map(p => p.cert))].sort();
  $("formChips").innerHTML = [`<button class="chip active" data-form="">All forms</button>`]
    .concat(forms.map(f => `<button class="chip" data-form="${esc(f)}">${esc(f)}</button>`)).join("");
  $("cCert").innerHTML += certs.map(c => `<option>${esc(c)}</option>`).join("");
  $("mForm").innerHTML += forms.map(f => `<option>${esc(f)}</option>`).join("");
  $("mCert").innerHTML += certs.map(c => `<option>${esc(c)}</option>`).join("");
  $("moleculeList").innerHTML = [...new Set(data.map(p => p.molecule))].map(m => `<option value="${esc(m)}">`).join("");

  renderCatalog();
}

function card(p, extra = "") {
  return `
    <article class="card">
      <div class="card-top">
        <span class="node">${esc(p.node)}</span>
        <span class="cert">${esc(p.cert)}</span>
      </div>
      <h3>${esc(p.molecule)}</h3>
      <p class="form">${FORM_ICON[p.form] || "💊"} ${esc(p.form)}</p>
      <div class="moq"><span>Minimum order</span><b>${fmt(p.moq)} units</b></div>
      ${extra}
      <button class="btn btn-mint btn-block" data-rfq="${esc(p.node)}">Request quote</button>
    </article>`;
}

function renderCatalog() {
  const q = $("cSearch").value.trim().toLowerCase();
  const cert = $("cCert").value;
  const sort = $("cSort").value;
  let list = state.plants.filter(p =>
    (!state.form || p.form === state.form) &&
    (!cert || p.cert === cert) &&
    (!q || `${p.node} ${p.molecule}`.toLowerCase().includes(q)));
  if (sort === "moq-asc") list = [...list].sort((a, b) => a.moq - b.moq);
  if (sort === "moq-desc") list = [...list].sort((a, b) => b.moq - a.moq);

  $("catalogCount").textContent = `${list.length} of ${state.plants.length} plants`;
  $("catalogGrid").innerHTML = list.length
    ? list.map(p => card(p)).join("")
    : `<div class="empty">No plants match these filters. <a href="#match">Try the match finder</a>.</div>`;
}

/* ===== Match finder ===== */
async function findMatches(e) {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector("button");
  btn.disabled = true;
  btn.textContent = "Searching…";
  const qty = f.qty.value ? Number(f.qty.value) : null;
  const { data, error } = await sb.rpc("match_plants", {
    p_molecule: f.molecule.value.trim() || null,
    p_qty: qty,
    p_form: f.form.value || null,
    p_cert: f.cert.value || null
  });
  btn.disabled = false;
  btn.textContent = "Find matches";

  const box = $("matchResults");
  if (error) { box.innerHTML = `<div class="empty">Something went wrong. Please try again.</div>`; return; }
  if (!data.length) {
    box.innerHTML = `<div class="empty">No plant makes <b>${esc(f.molecule.value)}</b> yet. <a href="#catalog">Browse the full catalog</a>.</div>`;
    return;
  }
  const best = data[0].score;
  const maxScore = 50 + (f.form.value ? 20 : 0) + (f.cert.value ? 20 : 0) + (qty ? 10 : 0);
  box.innerHTML = `<p class="match-count">${data.length} plant${data.length === 1 ? "" : "s"} found, best fit first</p><div class="grid">` +
    data.map((p, i) => {
      const pct = Math.max(5, Math.min(100, Math.round((p.score / maxScore) * 100)));
      const extra = `
        <div class="fit">
          <div class="fit-head"><span>${i === 0 && p.score === best ? "Best fit" : "Fit"}</span><b>${pct}%</b></div>
          <div class="fit-bar"><span style="width:${pct}%"></span></div>
          <div class="reasons">${(p.reasons || []).map(r => `<span class="reason ${r === "Below MOQ" ? "warn" : ""}">${r === "Below MOQ" ? "⚠" : "✓"} ${esc(r)}</span>`).join("")}</div>
        </div>`;
      return card(p, extra).replace('class="card"', `class="card${i === 0 ? " best" : ""}"`);
    }).join("") + `</div>`;
  box.querySelectorAll("[data-rfq]").forEach(b => (b.dataset.qty = qty || ""));
  box.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ===== RFQ modal ===== */
let widgetId = null;
let token = null;

function renderCaptcha() {
  const btn = $("rfqSubmit");
  token = null;
  btn.disabled = true;
  if (!window.turnstile) { setTimeout(renderCaptcha, 300); return; }
  if (widgetId !== null) { turnstile.reset(widgetId); return; }
  widgetId = turnstile.render("#rfqCaptcha", {
    sitekey: TURNSTILE_SITE_KEY,
    theme: "light",
    callback: t => { token = t; btn.disabled = false; },
    "expired-callback": () => { token = null; btn.disabled = true; },
    "error-callback": () => { token = null; btn.disabled = true; }
  });
}

function openRfq(node, qty) {
  const p = state.plants.find(x => x.node === node);
  if (!p) return;
  const f = $("rfqForm");
  f.node.value = p.node;
  f.qty.min = p.moq;
  if (qty) f.qty.value = qty;
  else if (!f.qty.value) f.qty.value = p.moq;
  $("rfqTitle").textContent = p.node;
  $("rfqProduct").innerHTML = `<b>${esc(p.molecule)}</b> · ${esc(p.form)} · ${esc(p.cert)} · MOQ ${fmt(p.moq)} units`;
  $("rfqError").textContent = "";
  $("rfqFormView").hidden = false;
  $("rfqDoneView").hidden = true;
  $("rfqModal").hidden = false;
  document.body.classList.add("no-scroll");
  checkQty();
  renderCaptcha();
  setTimeout(() => f.buyer.focus(), 50);
}

function closeRfq() {
  $("rfqModal").hidden = true;
  document.body.classList.remove("no-scroll");
}

function checkQty() {
  const f = $("rfqForm");
  const p = state.plants.find(x => x.node === f.node.value);
  const qty = Number(f.qty.value);
  const hint = $("qtyHint");
  if (!p) return true;
  if (!qty) { hint.textContent = `Minimum order is ${fmt(p.moq)} units`; hint.className = "hint"; return false; }
  if (qty < p.moq) { hint.textContent = `Below this plant's minimum of ${fmt(p.moq)} units`; hint.className = "hint warn"; return false; }
  hint.textContent = `✓ Meets the minimum order of ${fmt(p.moq)} units`;
  hint.className = "hint ok";
  return true;
}

async function submitRfq(e) {
  e.preventDefault();
  const f = e.target;
  const err = $("rfqError");
  err.textContent = "";

  if (!f.buyer.value.trim()) { err.textContent = "Please enter your name."; return f.buyer.focus(); }
  if (!f.email.checkValidity() || !f.email.value) { err.textContent = "Please enter a valid email."; return f.email.focus(); }
  if (!checkQty()) { err.textContent = "Please enter a quantity at or above the minimum order."; return f.qty.focus(); }
  if (!token) { err.textContent = "Please complete the security check."; return; }

  const btn = $("rfqSubmit");
  btn.disabled = true;
  btn.textContent = "Sending…";
  try {
    const { data, error } = await sb.functions.invoke("submit-rfq", {
      body: {
        node: f.node.value,
        buyer: f.buyer.value,
        company: f.company.value,
        email: f.email.value,
        qty: Number(f.qty.value),
        message: f.message.value,
        token
      }
    });
    if (error) {
      let msg = "Could not send your request. Please try again.";
      try { msg = (await error.context.json()).error || msg; } catch {}
      throw new Error(msg);
    }
    $("rfqDoneText").innerHTML = `Your request <b>#${esc(data.id)}</b> for <b>${esc(f.node.value)}</b> (${fmt(f.qty.value)} units) is with our team. We'll reply to <b>${esc(f.email.value)}</b> within one business day.`;
    $("rfqFormView").hidden = true;
    $("rfqDoneView").hidden = false;
    f.message.value = "";
  } catch (ex) {
    err.textContent = ex.message;
    renderCaptcha();
  } finally {
    btn.textContent = "Send request";
  }
}

/* ===== Wire up ===== */
document.addEventListener("click", e => {
  const rfq = e.target.closest("[data-rfq]");
  if (rfq) return openRfq(rfq.dataset.rfq, rfq.dataset.qty);
  if (e.target.closest("[data-close]")) return closeRfq();
  const chip = e.target.closest(".chip");
  if (chip) {
    state.form = chip.dataset.form;
    document.querySelectorAll(".chip").forEach(c => c.classList.toggle("active", c === chip));
    renderCatalog();
  }
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("rfqModal").hidden) closeRfq(); });
["cSearch", "cCert", "cSort"].forEach(id => $(id).addEventListener("input", renderCatalog));
$("matchForm").addEventListener("submit", findMatches);
$("rfqForm").addEventListener("submit", submitRfq);
$("rfqForm").qty.addEventListener("input", checkQty);

loadCatalog();
