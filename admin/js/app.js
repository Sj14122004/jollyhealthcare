(async () => {
  const page = document.body.dataset.page;
  if (page === "login") return initLogin();

  Loader.start("Loading…");
  if (!(await Auth.guard())) return;
  try {
    const storefrontBadge = async () => updateNavBadge(await DB.rfqs());
    if (page === "dashboard") {
      await initDashboard();
      await initShell(renderDashboard);
      await CommerceUI.dashboard();
    }
    if (page === "plants") {
      await initPlants();
      await initShell(loadPlants);
    }
    if (page === "rfqs") {
      await initRfqs();
      await initShell(refreshRfqs);
    }
    if (page === "requests") {
      await initShell(storefrontBadge);
      await CommerceUI.initRequests();
    }
    if (page === "buyers") {
      await initShell(storefrontBadge);
      await CommerceUI.initBuyers();
    }
    if (page === "messages") {
      await initShell(storefrontBadge);
      await CommerceUI.initMessages();
    }
    if (["requests", "buyers", "messages"].includes(page))
      Loader.silent(storefrontBadge).catch(() => {});
    if (!["dashboard"].includes(page)) CommerceUI.badges();
    setInterval(() => CommerceUI.badges(), 120000);
  } catch (err) {
    fail(err);
  } finally {
    Loader.stop();
  }
})();
