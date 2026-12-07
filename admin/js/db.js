const Loader = {
  count: 0,
  quiet: 0,
  el() {
    let el = document.getElementById("pageLoader");
    if (!el) {
      el = document.createElement("div");
      el.id = "pageLoader";
      el.className = "page-loader";
      el.innerHTML = `<div class="logo">JOLLY<span>RX</span></div><div class="loader-ring"></div><p
        id="loaderText">Loading…</p>`;
      document.body.appendChild(el);
    }
    return el;
  },
  start(text = "Loading…") {
    this.count++;
    this.el().querySelector("#loaderText").textContent = text;
    this.el().classList.add("show");
  },
  text(text) {
    this.el().querySelector("#loaderText").textContent = text;
  },
  stop() {
    this.count = Math.max(0, this.count - 1);
    if (this.count === 0) this.el().classList.remove("show");
  },

  async silent(fn) {
    this.quiet++;
    try {
      return await fn();
    } finally {
      this.quiet--;
    }
  }
};

const trackedFetch = async (...args) => {
  if (Loader.quiet) return fetch(...args);
  Loader.start(Loader.count ? Loader.el().querySelector("#loaderText").textContent : "Loading…");
  try {
    return await fetch(...args);
  } finally {
    Loader.stop();
  }
};

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: trackedFetch } });

const RFQ_STATUSES = ["New", "Contacted", "Quoted", "Closed"];
const RFQ_FROM_REQUEST = {
  "Under review": "Contacted",
  Quoted: "Quoted",
  Closed: "Closed",
  Rejected: "Closed",
  Declined: "Closed"
};
const RFQ_COLUMNS =
  "id, node, buyer, company, email, qty, message, status, created_at, updated_at, " +
  "plants(molecule, form, cert, moq)";

const DB = {
  async plants() {
    const { data, error } = await sb
      .from("plants")
      .select("node, molecule, form, cert, moq, created_at")
      .order("node");
    if (error) throw error;
    return data;
  },
  async addPlant(plant) {
    const { error } = await sb.from("plants").insert(plant);
    if (error) throw error;
  },
  async deletePlant(node) {
    const { error } = await sb.from("plants").delete().eq("node", node);
    if (error) throw error;
  },

  async revealPlant(node, context = "vault") {
    const { data, error } = await sb.rpc("reveal_plant", { p_node: node, p_context: context });
    if (error) throw error;
    return data[0];
  },
  async revealLog(limit = 15) {
    const { data, error } = await sb
      .from("reveal_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data;
  },

  async rfqs() {
    const { data, error } = await sb
      .from("rfqs")
      .select(RFQ_COLUMNS)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data;
  },
  async setRfqStatus(id, status) {
    const { error } = await sb.from("rfqs").update({ status }).eq("id", id);
    if (error) throw error;
  },
  async syncRfqFromRequest(ref, requestStatus) {
    const target = RFQ_FROM_REQUEST[requestStatus];
    if (!target) return null;
    const { data, error } = await sb
      .from("rfqs")
      .select("id, status")
      .like("message", `%Ref ${ref}`)
      .limit(1);
    if (error) throw error;
    const r = data[0];
    if (!r || RFQ_STATUSES.indexOf(r.status) >= RFQ_STATUSES.indexOf(target)) return null;
    await DB.setRfqStatus(r.id, target);
    return { id: r.id, status: target };
  },
  async deleteRfq(id) {
    const { data, error } = await sb
      .from("rfqs")
      .delete()
      .eq("id", id)
      .eq("status", "Closed")
      .select("id");
    if (error) throw error;
    if (!data.length) throw new Error("Only closed RFQs can be deleted.");
  },
  async rfqEvents(rfqId) {
    const { data, error } = await sb
      .from("rfq_events")
      .select("*")
      .eq("rfq_id", rfqId)
      .order("created_at");
    if (error) throw error;
    return data;
  },
  async addNote(rfqId, note) {
    const { error } = await sb.from("rfq_events").insert({ rfq_id: rfqId, kind: "note", note });
    if (error) throw error;
  },

  watchRfqs(onChange) {
    return sb
      .channel("admin-rfqs")
      .on("postgres_changes", { event: "*", schema: "public", table: "rfqs" }, onChange)
      .subscribe((status) => {
        const dot = document.getElementById("liveDot");
        if (dot) dot.classList.toggle("on", status === "SUBSCRIBED");
      });
  }
};

const Auth = {
  async login(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const { data: ok } = await sb.rpc("is_admin");
    if (!ok) {
      await sb.auth.signOut();
      throw new Error("This account is not an admin.");
    }
  },
  async logout() {
    await sb.auth.signOut();
    location.href = "login.html";
  },

  async guard() {
    const {
      data: { session }
    } = await sb.auth.getSession();
    if (!session) {
      location.href = "login.html";
      return false;
    }
    return true;
  },
  async email() {
    const {
      data: { session }
    } = await sb.auth.getSession();
    return session?.user?.email || "";
  }
};

DB.matchPlants = async (molecule, qty) => {
  const { data, error } = await sb.rpc("match_plants", {
    p_molecule: molecule || null,
    p_qty: qty || null,
    p_form: null,
    p_cert: null
  });
  if (error) throw error;
  return data;
};

const Commerce = {
  configured: () => typeof COMMERCE_API === "string" && COMMERCE_API.trim() !== "",
  async call(path, body = {}) {
    const {
      data: { session }
    } = await sb.auth.getSession();
    if (!session) {
      location.href = "login.html";
      throw new Error("Please sign in again.");
    }
    const res = await trackedFetch(COMMERCE_API.trim().replace(/\/$/, "") + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + session.access_token
      },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Commerce API error (${res.status})`);
    return data;
  },
  buyers: () => Commerce.call("/admin/buyers").then((d) => d.buyers),
  setBuyerStatus: (email, status) => Commerce.call("/admin/buyers/status", { email, status }),
  deleteBuyer: (email) => Commerce.call("/admin/buyers/delete", { email }),
  deleteRequest: (key, id) => Commerce.call("/admin/requests/delete", { key, id }),
  requests: () => Commerce.call("/admin/requests").then((d) => d.requests),
  updateRequest: (key, id, fields) =>
    Commerce.call("/admin/requests/update", { key, id, ...fields }).then((d) => d),
  addRequestNote: (key, id, note) => Commerce.call("/admin/requests/note", { key, id, note }),
  messages: () => Commerce.call("/admin/messages").then((d) => d.messages),
  sendMessage: (key, id, text) => Commerce.call("/admin/requests/message", { key, id, text }),
  sendProof: (key, id, url, note) => Commerce.call("/admin/requests/proof", { key, id, url, note }),
  setMilestone: (key, id, index, status, invoice_url) =>
    Commerce.call("/admin/requests/milestone", { key, id, index, status, invoice_url }),
  setMessageDone: (id, done) => Commerce.call("/admin/messages/done", { id, done })
};
