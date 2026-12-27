import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://arnoldblitz4.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
};
const escapeHtml = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  if (req.headers.get("origin") && req.headers.get("origin") !== cors["Access-Control-Allow-Origin"]) {
    return reply({ error: "Origin not allowed." }, 403);
  }
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return reply({ error: "Sign in as an administrator." }, 401);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const from = Deno.env.get("RESEND_FROM_EMAIL") || "";
  if (!url || !anon) return reply({ error: "Quote service is not configured." }, 500);
  if (!resendKey || !from) return reply({ error: "Email delivery is not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL in Supabase function secrets before issuing quotes." }, 503);

  const db = createClient(url, anon, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: authError } = await db.auth.getUser();
  if (authError || !userData.user) return reply({ error: "Your admin session is invalid. Sign in again." }, 401);
  const { data: isAdmin, error: adminError } = await db.rpc("is_kimuli_admin");
  if (adminError || !isAdmin) return reply({ error: "Administrator access is required." }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid request." }, 400); }
  const quoteId = typeof body.quote_id === "string" ? body.quote_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(quoteId)) return reply({ error: "A valid quote ID is required." }, 400);

  const { data: quote, error: quoteError } = await db.from("quotes")
    .select("id,order_id,amount,currency,description,status,expires_at")
    .eq("id", quoteId).single();
  if (quoteError || !quote) return reply({ error: "Quotation not found." }, 404);
  if (quote.status !== "draft") return reply({ error: "Only draft quotations can be issued." }, 409);
  const { data: order, error: orderError } = await db.from("customer_orders")
    .select("order_number,customer_name,customer_email,service_type")
    .eq("id", quote.order_id).single();
  if (orderError || !order) return reply({ error: "The linked customer order could not be found." }, 404);

  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(tokenBytes, b => b.toString(16).padStart(2, "0")).join("");
  const tokenHash = await sha256(token);
  const now = new Date();
  const expiresAt = quote.expires_at || new Date(now.getTime() + 7 * 86400000).toISOString();
  const { error: updateError } = await db.from("quotes").update({
    status: "sent", approval_token_hash: tokenHash, issued_at: now.toISOString(), expires_at: expiresAt,
  }).eq("id", quoteId).eq("status", "draft");
  if (updateError) return reply({ error: "Could not issue this quotation: " + updateError.message }, 500);

  const approvalUrl = "https://arnoldblitz4.github.io/kimuli-technologies/quote.html?token=" + token;
  const amount = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(quote.amount));
  const currency = escapeHtml(quote.currency || "USD");
  const description = escapeHtml(quote.description || "As discussed for your project.");
  const customer = escapeHtml(order.customer_name);
  const orderNo = escapeHtml(order.order_number);
  const subject = "Quotation " + order.order_number + " — KIMULI Technologies";
  const html = `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#172b3a;line-height:1.6">
    <div style="background:#071321;color:#fff;padding:24px"><strong style="color:#72dff2;letter-spacing:2px">KIMULI TECHNOLOGIES</strong><h1 style="margin-bottom:0">Your quotation is ready</h1></div>
    <div style="padding:24px"><p>Hello ${customer},</p><p>We have prepared a quotation for order <strong>${orderNo}</strong> (${escapeHtml(order.service_type)}).</p>
    <div style="background:#f1f7fa;padding:18px;border-radius:10px"><p><strong>Quoted amount</strong></p><h2>${currency} ${amount}</h2><p>${description}</p><p>Decision deadline: ${new Date(expiresAt).toLocaleDateString("en-GB", { timeZone: "UTC" })}</p></div>
    <p>Please review and record your decision using the secure link below. The link can be used once.</p>
    <p><a href="${approvalUrl}" style="display:inline-block;background:#087e9c;color:white;padding:13px 20px;border-radius:7px;text-decoration:none;font-weight:bold">Review quotation</a></p>
    <p>If the button does not work, copy this link into your browser:<br><a href="${approvalUrl}">${approvalUrl}</a></p>
    <p>Regards,<br>KIMULI Technologies</p></div></div>`;
  try {
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [order.customer_email], subject, html }),
    });
    if (!sent.ok) {
      const detail = await sent.text();
      await db.from("quotes").update({ status: "draft", approval_token_hash: null, issued_at: null }).eq("id", quoteId).eq("status", "sent");
      console.error("Resend rejected quote email:", detail);
      return reply({ error: "Email provider rejected delivery. Check your Resend sender domain and secrets; the quotation was returned to draft." }, 502);
    }
  } catch (error) {
    await db.from("quotes").update({ status: "draft", approval_token_hash: null, issued_at: null }).eq("id", quoteId).eq("status", "sent");
    console.error("Quote email error:", error);
    return reply({ error: "Could not send the quotation email. The quotation was returned to draft." }, 502);
  }

  await db.from("order_events").insert({
    order_id: quote.order_id, event_type: "quote_issued",
    description: "Quotation " + quoteId + " issued to customer by email.", internal_only: true,
  });
  return reply({ success: true, message: "Quotation emailed to " + order.customer_email + "." });
});
