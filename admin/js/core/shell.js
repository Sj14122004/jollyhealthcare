function updateNavBadge(rfqs) {
  const n = rfqs.filter((r) => r.status === "New").length;
  const el = $("navNew");
  if (el) {
    el.textContent = n || "";
    el.hidden = !n;
  }
}

async function initShell(onRfqChange) {
  $("logout")?.addEventListener("click", (e) => {
    e.preventDefault();
    Auth.logout();
  });
  const who = $("whoami");
  if (who) who.textContent = await Auth.email();

  let timer;
  DB.watchRfqs((payload) => {
    if (payload.eventType === "INSERT") {
      const r = payload.new;
      toast(
        `<b>New RFQ</b> · ${esc(r.node)}<br>${esc(r.buyer)} — ${fmt(r.qty)} units`,
        "success",
        7000
      );
    }

    clearTimeout(timer);
    timer = setTimeout(() => Loader.silent(() => onRfqChange(payload)).catch(fail), 250);
  });
}
