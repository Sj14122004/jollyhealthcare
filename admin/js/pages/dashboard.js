function startOfWeek(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

async function renderDashboard() {
  const [plants, rfqs] = await Promise.all([DB.plants(), DB.rfqs()]);
  updateNavBadge(rfqs);

  const quoted = rfqs.filter((r) => r.status === "Quoted" || r.status === "Closed").length;
  $("statPlants").textContent = plants.length;
  $("statRfqs").textContent = rfqs.length;
  $("statNew").textContent = rfqs.filter((r) => r.status === "New").length;
  $("statQty").textContent = fmt(rfqs.reduce((s, r) => s + r.qty, 0));
  $("statRate").textContent = rfqs.length ? Math.round((quoted / rfqs.length) * 100) + "%" : "0%";

  const thisWeek = startOfWeek(new Date());
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const start = new Date(thisWeek);
    start.setDate(start.getDate() - 7 * (7 - i));
    return { start, count: 0, units: 0 };
  });
  for (const r of rfqs) {
    const w = weeks.find((w) => w.start.getTime() === startOfWeek(r.created_at).getTime());
    if (w) {
      w.count++;
      w.units += r.qty;
    }
  }
  Charts.columns(
    $("chartWeekly"),
    weeks.map((w) => {
      const label = w.start.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
      return {
        label,
        value: w.count,
        tip: `<div class="tip-title">Week of ${esc(label)}</div><b>${w.count}</b>
          RFQ${w.count === 1 ? "" : "s"} · ${fmt(w.units)} units`
      };
    }),
    { valueLabel: "RFQs" }
  );

  const byNode = {};
  for (const r of rfqs) {
    const n = (byNode[r.node] ||= {
      node: r.node,
      units: 0,
      count: 0,
      molecule: r.plants?.molecule
    });
    n.units += r.qty;
    n.count++;
  }
  const top = Object.values(byNode)
    .sort((a, b) => b.units - a.units)
    .slice(0, 6);
  Charts.rows(
    $("chartPlants"),
    top.map((n) => ({
      label: n.node,
      value: n.units,
      display: fmt(n.units),
      tip: `<div class="tip-title">${esc(n.node)}</div>${esc(n.molecule ||
        "")}<br><b>${fmt(n.units)}</b> units · ${n.count} RFQ${n.count === 1 ? "" : "s"}`
    })),
    { valueLabel: "Units requested" }
  );

  $("pipeline").innerHTML = RFQ_STATUSES.map((s) => {
    const list = rfqs.filter((r) => r.status === s);
    return `<a class="stage ${statusClass(s)}" href="rfqs.html?status=${encodeURIComponent(s)}">
      <div class="stage-name">${badge(s)}</div>
      <div class="stage-count">${list.length}</div>
      <div class="stage-units">${fmt(list.reduce((a, r) => a + r.qty, 0))} units</div>
    </a>`;
  }).join("");

  const latest = rfqs.slice(0, 5);
  $("latestRfqs").innerHTML = latest.length
    ? latest
        .map(
          (r) => `
    <tr class="clickable" data-href="rfqs.html#${r.id}">
      <td>${day(r.created_at)}</td>
      <td class="node">${esc(r.node)}</td>
      <td>${esc(r.buyer)}</td>
      <td>${fmt(r.qty)}</td>
      <td>${badge(r.status)}</td>
    </tr>`
        )
        .join("")
    : `<tr><td colspan="5" class="empty">No RFQs yet</td></tr>`;
}

function initDashboard() {
  $("latestRfqs").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-href]");
    if (tr) location.href = tr.dataset.href;
  });
  let resize;
  addEventListener("resize", () => {
    clearTimeout(resize);
    resize = setTimeout(() => Loader.silent(renderDashboard).catch(fail), 200);
  });
  return renderDashboard();
}
