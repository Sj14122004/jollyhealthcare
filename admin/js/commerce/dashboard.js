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

  async function badges() {
    if (!Commerce.configured()) return;
    try {
      const [reqs, buyers, msgs] = await Loader.silent(() =>
        Promise.all([Commerce.requests(), Commerce.buyers(), Commerce.messages()])
      );
      setBadge("navAction", reqs.filter(nextStep).length);
      setBadge("navBuyers", buyers.filter((b) => b.status === "pending").length);
      setBadge("navMsgs", msgs.filter((m) => !m.done).length);
      return { reqs, buyers, msgs };
    } catch {}
  }

  async function dashboard() {
    if (!Commerce.configured()) {
      showNotConfigured();
      $("cStats").hidden = true;
      return;
    }
    const data = await badges();
    if (!data) {
      $("cStats").innerHTML =
        `<div class="stat"><div class="label">Buyer portal</div><div
          class="value small">Unreachable</div></div>`;
      return;
    }
    const { reqs, buyers, msgs } = data;
    const action = reqs.filter(nextStep);
    const pos = reqs.filter((o) => o.po);
    const poValue = {};
    pos.forEach(
      (o) => (poValue[o.po.currency] = (poValue[o.po.currency] || 0) + Number(o.po.value || 0))
    );
    const stat = (label, value, hint, href) =>
      `<a class="stat stat-link" href="${href}"><div class="label">${label}</div><div
        class="value">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ""}</a>`;
    $("cStats").innerHTML =
      stat(
        "Needs your action",
        action.length,
        "Quotes, counters, documents, production",
        "requests.html?action=1"
      ) +
      stat(
        "Pending buyers",
        buyers.filter((b) => b.status === "pending").length,
        "Waiting for approval",
        "buyers.html?status=pending"
      ) +
      stat(
        "Open messages",
        msgs.filter((m) => !m.done).length,
        "From logged-in buyers",
        "messages.html"
      ) +
      stat(
        "Quotes with buyers",
        reqs.filter((o) => BUYER_TURN.includes(o.status) && !expired(o)).length,
        "Waiting for accept / approval",
        "requests.html?status=Quoted"
      ) +
      stat(
        "Purchase orders",
        pos.length,
        Object.entries(poValue)
          .map(([c, v]) => money(v.toFixed(2), c))
          .join(" + ") || "None yet",
        "requests.html?status=PO+issued"
      );

    const thisWeek = startOfWeek(new Date());
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const s = new Date(thisWeek);
      s.setDate(s.getDate() - 7 * (7 - i));
      return { start: s, count: 0, kinds: {} };
    });
    reqs.forEach((o) => {
      const w = weeks.find((w) => w.start.getTime() === startOfWeek(o.created).getTime());
      if (w) {
        w.count++;
        w.kinds[o.kind] = (w.kinds[o.kind] || 0) + 1;
      }
    });
    Charts.columns(
      $("chartReqWeekly"),
      weeks.map((w) => {
        const label = w.start.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
        return {
          label,
          value: w.count,
          tip:
            `<div class="tip-title">Week of ${esc(label)}</div><b>${w.count}</b>
              request${w.count === 1 ? "" : "s"}` +
            (w.count
              ? "<br>" +
                Object.entries(w.kinds)
                  .map(([k, n]) => `${KIND[k]}: ${n}`)
                  .join(" · ")
              : "")
        };
      }),
      { valueLabel: "Requests" }
    );

    const demand = {};
    reqs
      .filter((o) => o.kind === "sourcing")
      .forEach((o) => {
        const m = String((o.details || {}).molecule || "").trim();
        if (!m) return;
        const k = m.toLowerCase();
        (demand[k] ||= { label: m, value: 0, buyers: new Set() }).value++;
        demand[k].buyers.add(o.company || o.createdBy);
      });
    Charts.rows(
      $("chartSourcing"),
      Object.values(demand)
        .sort((a, b) => b.value - a.value)
        .slice(0, 6)
        .map((d) => ({
          label: d.label,
          value: d.value,
          display: d.value + (d.value === 1 ? " request" : " requests"),
          tip: `<div class="tip-title">${esc(d.label)}</div>${d.buyers.size}
            buyer${d.buyers.size === 1 ? "" : "s"} asked`
        })),
      { valueLabel: "Requests" }
    );

    const fMonths = Array.from({ length: 6 }, (_, i) => {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1 + i);
      return {
        key: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"),
        label: d.toLocaleDateString("en-IN", { month: "short" }),
        value: 0,
        by: {}
      };
    });
    reqs
      .filter((o) => o.kind === "forecast" && o.status !== "Declined")
      .forEach((o) =>
        ((o.details || {}).months || []).forEach((m) => {
          const slot = fMonths.find((x) => x.key === m.month);
          if (slot) {
            slot.value += m.qty;
            slot.by[o.node] = (slot.by[o.node] || 0) + m.qty;
          }
        })
      );
    Charts.columns(
      $("chartForecast"),
      fMonths.map((m) => ({
        label: m.label,
        value: m.value,
        tip:
          `<div class="tip-title">${esc(m.label)}</div><b>${fmt(m.value)}</b> units` +
          Object.entries(m.by)
            .map(([n, q]) => `<br>${esc(n)}: ${fmt(q)}`)
            .join("")
      })),
      { valueLabel: "Units" }
    );

    $("actionRows").innerHTML = action.length
      ? action
          .slice(0, 8)
          .map(
            (o) => `
      <tr class="clickable" data-href="requests.html#${encodeURIComponent(o.id)}">
        <td class="node">${esc(o.id)}</td><td>${kBadge(o.kind)}</td>
        <td>${esc(o.buyer_name || o.createdBy)}${o.company ? `<div
          class="muted small">${esc(o.company)}</div>` : ""}</td>
        <td>${sBadge(o.status)}</td><td><b>${esc(nextStep(o))}</b></td>
          <td>${esc(ago(lastAt(o)))}</td>
      </tr>`
          )
          .join("")
      : `<tr><td colspan="6" class="empty">Nothing waiting – all caught up</td></tr>`;
    $("actionRows").onclick = (e) => {
      const tr = e.target.closest("tr[data-href]");
      if (tr) location.href = tr.dataset.href;
    };
  }

  CommerceUI.badges = badges;
  CommerceUI.dashboard = dashboard;
})();
