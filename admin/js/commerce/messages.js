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

  function renderMessages() {
    const f = state.msgFilter,
      all = state.msgs;
    const list = all.filter((m) => f === "all" || (f === "done" ? m.done : !m.done));
    document
      .querySelectorAll(".seg-btn[data-filter]")
      .forEach((b) => b.classList.toggle("active", b.dataset.filter === f));
    $("resultCount").textContent = `${list.length} message${list.length === 1 ? "" : "s"}`;
    $("msgList").innerHTML = list.length
      ? list
          .map(
            (m) => `
      <article class="panel msg${m.done ? " done" : ""}">
        <div class="msg-head">
          <div><h3>${esc(m.subject)}</h3>
            <div class="muted small">${esc(m.name)} · <a
              href="mailto:${esc(m.email)}?subject=${encodeURIComponent("Re: " +
                m.subject)}">${esc(m.email)}</a>${m.company ? " · " + esc(m.company) : ""}</div>
                  </div>
          <time class="muted small" title="${esc(dayTime(m.at))}">${esc(ago(m.at))}</time>
        </div>
        ${m.rfq_id ? `<p class="small">Related request: <a
          href="requests.html#${encodeURIComponent(m.rfq_id)}">${esc(m.rfq_id)}</a></p>` : ""}
        <div class="message">${esc(m.message)}</div>
        <div class="msg-actions">
          <a class="btn btn-primary"
            href="mailto:${esc(m.email)}?subject=${encodeURIComponent("Re: " + m.subject)}">Reply by
              email</a>
          <button class="btn btn-ghost" data-id="${esc(m.id)}"
            data-done="${m.done ? "0" : "1"}">${m.done ? "Reopen" : "Mark done"}</button>
          ${m.done && m.doneBy ? `<span class="muted small">Done by ${esc(m.doneBy)}</span>` : ""}
        </div>
      </article>`
          )
          .join("")
      : `<div class="panel empty">${f === "open" ? "No open messages – inbox zero" :
        "No messages"}</div>`;
  }
  async function loadMessages() {
    state.msgs = await Commerce.messages();
    renderMessages();
    setBadge("navMsgs", state.msgs.filter((m) => !m.done).length);
  }
  async function initMessages() {
    if (!Commerce.configured()) {
      showNotConfigured();
      return;
    }
    await loadMessages();
    document.querySelectorAll(".seg-btn[data-filter]").forEach((b) =>
      b.addEventListener("click", () => {
        state.msgFilter = b.dataset.filter;
        renderMessages();
      })
    );
    $("refresh").addEventListener("click", () => loadMessages().catch(fail));
    $("msgList").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-id]");
      if (!btn) return;
      btn.disabled = true;
      try {
        const done = btn.dataset.done === "1";
        await Loader.silent(() => Commerce.setMessageDone(btn.dataset.id, done));
        const m = state.msgs.find((x) => x.id === btn.dataset.id);
        m.done = done;
        m.doneBy = done ? await Auth.email() : "";
        renderMessages();
        setBadge("navMsgs", state.msgs.filter((x) => !x.done).length);
      } catch (err) {
        btn.disabled = false;
        fail(err);
      }
    });
  }

  CommerceUI.initMessages = initMessages;
})();
