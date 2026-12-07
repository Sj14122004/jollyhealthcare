const vault = { plants: [], rfqs: [], revealed: {} };
const MASK = `<span class="masked" aria-label="Hidden">●●●●●●●●</span>`;

function renderPlants() {
  const q = ($("plantSearch")?.value || "").trim().toLowerCase();
  const counts = {};
  vault.rfqs.forEach((r) => (counts[r.node] = (counts[r.node] || 0) + 1));
  const list = vault.plants.filter(
    (p) => !q || `${p.node} ${p.molecule} ${p.form} ${p.cert}`.toLowerCase().includes(q)
  );

  $("plantRows").innerHTML = list.length
    ? list
        .map((p) => {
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
      <td>${counts[p.node] ? `<a
        href="rfqs.html?node=${encodeURIComponent(p.node)}">${counts[p.node]}</a>` : "0"}</td>
      <td class="row-actions">
        <button class="btn btn-ghost" data-reveal="${esc(p.node)}">${s ? "Hide" : "Reveal"}</button>
        <button class="btn btn-danger" data-del="${esc(p.node)}">Delete</button>
      </td>
    </tr>`;
        })
        .join("")
    : `<tr><td colspan="10"
      class="empty">${q ? "No plants match your search" : "No plants added"}</td></tr>`;
}

async function renderRevealLog() {
  const log = await DB.revealLog();
  $("revealRows").innerHTML = log.length
    ? log
        .map(
          (l) => `
    <tr>
      <td title="${esc(dayTime(l.created_at))}">${esc(ago(l.created_at))}</td>
      <td class="node">${esc(l.node)}</td>
      <td>${esc(l.actor)}</td>
      <td>${l.context === "rfq" ? "RFQ details" : "Plant Vault"}</td>
    </tr>`
        )
        .join("")
    : `<tr><td colspan="4" class="empty">No one has viewed confidential details yet</td></tr>`;
}

async function loadPlants() {
  [vault.plants, vault.rfqs] = await Promise.all([DB.plants(), DB.rfqs()]);
  updateNavBadge(vault.rfqs);
  renderPlants();
}

async function initPlants() {
  await Promise.all([loadPlants(), renderRevealLog()]);
  $("plantSearch").addEventListener("input", renderPlants);

  $("plantForm").addEventListener("submit", async (e) => {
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

  $("plantRows").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;

    if (btn.dataset.reveal) {
      const node = btn.dataset.reveal;
      if (vault.revealed[node]) {
        delete vault.revealed[node];
        return renderPlants();
      }
      try {
        vault.revealed[node] = await Loader.silent(() => DB.revealPlant(node, "vault"));
        renderPlants();
        await Loader.silent(renderRevealLog);
      } catch (err) {
        fail(err);
      }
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
      } catch (err) {
        fail(
          err.code === "23503" ? { message: "This plant has RFQs and cannot be deleted." } : err
        );
      }
    }
  });
}
