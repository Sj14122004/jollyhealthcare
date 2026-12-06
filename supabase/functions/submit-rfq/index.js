import { createClient } from "jsr:@supabase/supabase-js@2";

const LIMIT_PER_EMAIL = 3; // per hour
const LIMIT_PER_IP = 5;    // per hour

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const esc = s =>
  s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }

  const node = clean(body.node, 20).toUpperCase();
  const buyer = clean(body.buyer, 120);
  const company = clean(body.company, 120) || null;
  const email = clean(body.email, 200).toLowerCase();
  const message = clean(body.message, 1000) || null;
  const qty = Number(body.qty);
  const token = clean(body.token, 4096);

  // ---- 1. Validate fields
  if (!/^NODE-[A-Z]{2}-[0-9]{2}$/.test(node)) return json({ error: "Unknown product." }, 400);
  if (!buyer) return json({ error: "Please enter your name." }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Please enter a valid email." }, 400);
  if (!Number.isInteger(qty) || qty <= 0 || qty > 1_000_000_000) return json({ error: "Please enter a valid quantity." }, 400);
  if (!token) return json({ error: "Please complete the security check." }, 400);

  // ---- 2. Verify Turnstile
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return json({ error: "Server is not configured (Turnstile)." }, 500);
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const ts = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (!ts.success) return json({ error: "Security check failed. Please try again." }, 403);

  const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });

  // ---- 3. MOQ check
  const { data: plant } = await db.from("plants").select("node, moq, molecule, form").eq("node", node).maybeSingle();
  if (!plant) return json({ error: "Unknown product." }, 400);
  if (qty < plant.moq) {
    return json({ error: `Minimum order for ${node} is ${plant.moq.toLocaleString("en-IN")} units.` }, 400);
  }

  // ---- 4. Rate limits
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const ipHash = ip ? await sha256(ip + secret) : null;
  const { count: byEmail } = await db.from("rfqs").select("id", { count: "exact", head: true })
    .eq("email", email).gte("created_at", since);
  if ((byEmail ?? 0) >= LIMIT_PER_EMAIL) {
    return json({ error: "Too many requests from this email. Please try again in an hour." }, 429);
  }
  if (ipHash) {
    const { count: byIp } = await db.from("rfqs").select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash).gte("created_at", since);
    if ((byIp ?? 0) >= LIMIT_PER_IP) {
      return json({ error: "Too many requests. Please try again in an hour." }, 429);
    }
  }

  // ---- 5. Insert
  const { data: rfq, error } = await db.from("rfqs")
    .insert({ node, buyer, company, email, qty, message, ip_hash: ipHash })
    .select("id, created_at").single();
  if (error) {
    console.error("insert failed", error);
    return json({ error: "Could not save your request. Please try again." }, 500);
  }

  // ---- 6. Email alert (best effort: never fails the request)
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const alertTo = Deno.env.get("ALERT_EMAIL");
  if (resendKey && alertTo) {
    const html = `
      <h2>New RFQ #${rfq.id} for ${esc(node)}</h2>
      <p><b>${esc(plant.molecule)}</b> · ${esc(plant.form)}</p>
      <table cellpadding="6">
        <tr><td>Buyer</td><td>${esc(buyer)}${company ? " (" + esc(company) + ")" : ""}</td></tr>
        <tr><td>Email</td><td>${esc(email)}</td></tr>
        <tr><td>Quantity</td><td>${qty.toLocaleString("en-IN")} units</td></tr>
        ${message ? `<tr><td>Message</td><td>${esc(message)}</td></tr>` : ""}
      </table>`;
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("ALERT_FROM") ?? "JollyRx <onboarding@resend.dev>",
        to: alertTo.split(",").map(s => s.trim()),
        reply_to: email,
        subject: `New RFQ: ${node} · ${qty.toLocaleString("en-IN")} units`,
        html,
      }),
    }).then(r => { if (!r.ok) return r.text().then(t => console.error("resend", r.status, t)); })
      .catch(e => console.error("resend", e));
  }

  return json({ ok: true, id: rfq.id });
});
