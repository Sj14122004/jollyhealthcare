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

  function renderBuyers() {
    const q = $("bSearch").value.trim().toLowerCase(),
      st = $("bStatus").value,
      all = state.buyers;
    const list = all.filter(
      (b) =>
        (!st || b.status === st) &&
        (!q || `${b.name} ${b.email} ${b.phone || ""} ${b.company}`.toLowerCase().includes(q))
    );
    const cnt = (s) => all.filter((b) => b.status === s).length;
    $("buyerStats").innerHTML = [
      ["Pending approval", cnt("pending")],
      ["Approved", cnt("approved")],
      ["Rejected", cnt("rejected")],
      [
        "Companies",
        new Set(all.filter((b) => b.status === "approved").map((b) => b.companyId || b.email)).size
      ]
    ]
      .map(
        ([l, v]) =>
          `<div class="stat"><div class="label">${l}</div><div class="value">${v}</div></div>`
      )
      .join("");
    $("resultCount").textContent =
      list.length === all.length
        ? `${all.length} buyer${all.length === 1 ? "" : "s"}`
        : `Showing ${list.length} of ${all.length} buyers`;
    const badgeFor = (s) =>
      `<span class="badge ${{ pending: "amber", approved: "mint", rejected: "grey" }[s] ||
        "blue"}">${esc(s)}</span>`;
    $("buyerRows").innerHTML = list.length
      ? list
          .map(
            (b) => `<tr class="${b.status === "pending" ? "needs" : ""}">
      <td title="${esc(b.createdAt ? dayTime(b.createdAt) : "")}">${b.createdAt ?
        esc(ago(b.createdAt)) : "—"}</td>
      <td><b>${esc(b.name)}</b></td>
      <td><a href="mailto:${esc(b.email)}">${esc(b.email)}</a>${b.phone ? `<div class="small"><a
        href="tel:${esc(b.phone.replace(/[^\d+]/g, ""))}">${esc(b.phone)}</a> · <a
          href="https://wa.me/${esc(b.phone.replace(/\D/g, ""))}" target="_blank"
            rel="noopener">WhatsApp</a></div>` : `<div class="muted small">No phone</div>`}</td>
      <td>${esc(b.company || "—")}</td>
      <td><span class="badge ${b.role === "owner" ? "blue" : b.role === "approver" ? "mint" :
        "grey"}">${esc(b.role)}</span></td>
      <td>${b.team}</td>
      <td>${b.approvalLimit ? fmt(b.approvalLimit) : "—"}</td>
      <td>${badgeFor(b.status)}</td>
      <td class="row-actions">
        ${b.status !== "approved" ? `<button class="btn btn-mint btn-sm"
          data-email="${esc(b.email)}" data-set="approved">Approve</button>` : ""}
        ${b.status === "pending" ? `<button class="btn btn-danger" data-email="${esc(b.email)}"
          data-set="rejected">Reject</button>` : ""}
        ${b.status === "approved" ? `<button class="btn btn-danger" data-email="${esc(b.email)}"
          data-set="rejected">Revoke</button>` : ""}
        <button class="btn btn-danger" data-email="${esc(b.email)}" data-del-buyer
          title="Delete this account – they must register again">Delete</button>
      </td></tr>`
          )
          .join("")
      : `<tr><td colspan="9"
        class="empty">${all.length ? "No buyers match your filters" :
          "No buyers have registered yet"}</td></tr>`;
  }
  async function loadBuyers() {
    state.buyers = await Commerce.buyers();
    renderBuyers();
    setBadge("navBuyers", state.buyers.filter((b) => b.status === "pending").length);
  }
  async function deleteBuyer(btn) {
    const email = btn.dataset.email;
    if (!confirm(`Delete ${email}? Their account is removed and they must register again.` +
      " If they are the only member of their company, its requests are deleted too." +
      " This can't be undone.")) return;
    btn.disabled = true;
    try {
      const r = await Loader.silent(() => Commerce.deleteBuyer(email));
      state.buyers = state.buyers.filter((b) => b.email !== email);
      renderBuyers();
      setBadge("navBuyers", state.buyers.filter((b) => b.status === "pending").length);
      toast(esc(r.message), "success", 4000);
    } catch (err) {
      btn.disabled = false;
      fail(err);
    }
  }

  async function initBuyers() {
    if (!Commerce.configured()) {
      showNotConfigured();
      return;
    }
    const st = new URLSearchParams(location.search).get("status");
    if (st) $("bStatus").value = st;
    await loadBuyers();
    ["bSearch", "bStatus"].forEach((id) => $(id).addEventListener("input", renderBuyers));
    $("refresh").addEventListener("click", () => loadBuyers().catch(fail));
    $("buyerRows").addEventListener("click", async (e) => {
      const del = e.target.closest("button[data-del-buyer]");
      if (del) return deleteBuyer(del);
      const btn = e.target.closest("button[data-set]");
      if (!btn) return;
      const { email, set } = btn.dataset;
      if (set === "rejected" && !confirm(`${email} will not be able to log in. Continue?`)) return;
      btn.disabled = true;
      try {
        const r = await Loader.silent(() => Commerce.setBuyerStatus(email, set));
        state.buyers.find((b) => b.email === email).status = set;
        renderBuyers();
        toast(esc(r.message), "success");
        setBadge("navBuyers", state.buyers.filter((b) => b.status === "pending").length);
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    });
  }

  CommerceUI.initBuyers = initBuyers;
})();
