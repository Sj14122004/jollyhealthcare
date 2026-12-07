const CX = (() => {
  const KIND = {
    rfq: "RFQ",
    sample: "Sample",
    audit: "Audit",
    sourcing: "Sourcing",
    complaint: "Complaint",
    forecast: "Forecast"
  };
  const KIND_CLASS = {
    rfq: "blue",
    sample: "mint",
    audit: "grey",
    sourcing: "amber",
    complaint: "red",
    forecast: "blue"
  };

  const FLOWS = {
    rfq: [
      "Under review",
      "Quoted",
      "Tech transfer",
      "Exhibit batch",
      "Commercial batch",
      "QC release",
      "Dispatched",
      "Delivered",
      "Closed",
      "Rejected"
    ],
    sample: ["Approved", "Dispatched", "Delivered", "Rejected"],
    audit: ["Scheduled", "Completed", "Rejected"],
    sourcing: ["Searching", "Match found", "No match"],
    complaint: ["Investigating", "CAPA in progress", "Closed", "Rejected"],
    forecast: ["Confirmed", "Partially confirmed", "Declined"]
  };
  const ORDER_STAGES = [
    "PO issued",
    "Tech transfer",
    "Exhibit batch",
    "Commercial batch",
    "QC release",
    "Dispatched",
    "Delivered"
  ];
  const milestoneDue = (o, m) => ORDER_STAGES.indexOf(o.status) >= ORDER_STAGES.indexOf(m.trigger);
  const PRODUCTION = [
    "Tech transfer",
    "Exhibit batch",
    "Commercial batch",
    "QC release",
    "Dispatched",
    "Delivered"
  ];
  const FINISHED = [
    "Delivered",
    "Completed",
    "Match found",
    "No match",
    "Closed",
    "Rejected",
    "Declined",
    "Confirmed",
    "Partially confirmed"
  ];
  const BUYER_TURN = ["Quoted", "Awaiting approval"];

  const sClass = (s) =>
    ["Accepted", "PO issued", "Delivered", "Completed", "Match found", "Approved"].includes(s)
      ? "mint"
      : [
            "Quoted",
            "Negotiating",
            "Awaiting approval",
            "Searching",
            "Scheduled",
            "Submitted"
          ].includes(s)
        ? "amber"
        : ["Closed", "Rejected", "Declined", "No match"].includes(s)
          ? "grey"
          : "blue";
  const sBadge = (s) => `<span class="badge ${sClass(s)}">${esc(s)}</span>`;
  const kBadge = (k) =>
    `<span class="badge ${KIND_CLASS[k] || "blue"}">${KIND[k] || esc(k)}</span>`;
  const money = (v, cur) =>
    (cur === "INR" ? "₹" : cur === "EUR" ? "€" : "$") +
    Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const expired = (o) =>
    !!(o.quote && o.quote.validUntil && new Date(o.quote.validUntil + "T23:59:59") < new Date());
  const lastAt = (o) =>
    o.history && o.history.length ? o.history[o.history.length - 1].at : o.created;
  const isHttps = (u) => /^https:\/\//i.test(u || "");
  const plus30 = () => new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const product = (o) =>
    o.kind === "sourcing"
      ? `${esc((o.details || {}).molecule || "—")}<div
        class="muted small">${esc([(o.details || {}).strength, (o.details ||
          {}).form].filter(Boolean).join(" · ") || "Not in catalogue")}</div>`
      : `<span class="node">${esc(o.node)}</span>${
          o.kind === "complaint"
            ? `<div class="muted small">${esc((o.details || {}).severity || "")} ·
              ${esc((o.details || {}).category || "")}</div>`
            : state.plants[o.node]
              ? `<div class="muted small">${esc(state.plants[o.node].molecule)}</div>`
              : ""
        }`;

  function nextStep(o) {
    if (((o.thread || []).slice(-1)[0] || {}).from === "buyer") return "Reply to buyer";
    if (["Artwork received", "Changes requested"].includes(o.artworkStatus))
      return "Send artwork proof";
    if (o.po && (o.po.milestones || []).some((m) => m.status === "pending" && milestoneDue(o, m)))
      return "Raise invoice";
    if (o.kind === "complaint")
      return (
        {
          Submitted: "Start investigation",
          Investigating: "Share root cause / CAPA",
          "CAPA in progress": "Verify CAPA & close"
        }[o.status] || ""
      );
    if (o.kind === "forecast") return o.status === "Submitted" ? "Confirm capacity" : "";
    if (o.kind === "rfq") {
      if (o.status === "Submitted") return "Review & quote";
      if (o.status === "Under review") return "Send a quote";
      if (o.status === "Negotiating") return "Answer counter-offer";
      if (o.status === "Quoted" && expired(o)) return "Quote expired – re-quote";
      if (o.status === "Accepted" && !(o.vault || []).length) return "Release documents";
      if (o.status === "PO issued") return "Start production";
      return "";
    }
    if (o.status === "Submitted")
      return {
        sample: "Approve sample",
        audit: "Schedule audit",
        sourcing: "Search partner plants"
      }[o.kind];
    if (o.kind === "sample" && o.status === "Approved") return "Dispatch sample";
    if (o.kind === "sourcing" && o.status === "Searching") return "Report match";
    return "";
  }

  const state = {
    requests: [],
    buyers: [],
    msgs: [],
    plants: {},
    open: null,
    revealed: null,
    matches: null,
    msgFilter: "open"
  };

  function setBadge(id, n) {
    const el = $(id);
    if (el) {
      el.textContent = n || "";
      el.hidden = !n;
    }
  }
  function showNotConfigured() {
    const box = $("notConfigured");
    if (!box) return;
    box.hidden = false;
    box.innerHTML = `<b>Buyer portal not connected.</b> Set <code>COMMERCE_API</code> in
      <code>admin/.env</code> to the deployed JollyRx Worker URL,
      run <code>npm start</code> again, and add this site's address to <code>ALLOWED_ORIGIN</code>
        in the commerce <code>.env</code>.`;
  }
  async function loadPlants() {
    try {
      (await DB.plants()).forEach((p) => (state.plants[p.node] = p));
    } catch {}
  }

  return {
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
  };
})();

const CommerceUI = { nextStep: CX.nextStep };
