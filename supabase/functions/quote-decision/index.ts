// Public quote decision endpoint.
// The customer must possess the high-entropy approval token from the quote email.
// Only the token hash is stored; no customer/order details are returned.
const allowedOrigin = "https://arnoldblitz4.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origin not allowed." }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const token = typeof input.token === "string" ? input.token.trim().toLowerCase() : "";
  const decision = input.decision;
  if (!/^[a-f0-9]{64}$/.test(token) || !["accepted", "declined"].includes(String(decision))) {
    return json({ error: "A valid approval link and decision are required." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  let key = "";
  const keysJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keysJson) {
    try {
      const keys = JSON.parse(keysJson);
      key = typeof keys.default === "string" ? keys.default : "";
    } catch { console.error("Could not parse SUPABASE_SECRET_KEYS."); }
  }
  key ||= Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !key) return json({ error: "Quote service is temporarily unavailable." }, 500);

  const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
  const tokenHash = await sha256(token);
  try {
    const lookup = new URL("/rest/v1/quotes", supabaseUrl);
    lookup.searchParams.set("select", "id,order_id,status,expires_at");
    lookup.searchParams.set("approval_token_hash", "eq." + tokenHash);
    lookup.searchParams.set("limit", "1");
    const found = await fetch(lookup, { headers });
    if (!found.ok) return json({ error: "Quote service is temporarily unavailable." }, 500);
    const rows = await found.json();
    const quote = rows?.[0];
    if (!quote || quote.status !== "sent") {
      return json({ error: "This quote link is invalid or has already been used." }, 404);
    }
    if (quote.expires_at && new Date(quote.expires_at).getTime() <= Date.now()) {
      return json({ error: "This quote has expired. Please contact KIMULI Technologies." }, 410);
    }

    const now = new Date().toISOString();
    const updateUrl = new URL("/rest/v1/quotes", supabaseUrl);
    updateUrl.searchParams.set("id", "eq." + quote.id);
    updateUrl.searchParams.set("status", "eq.sent");
    const update = await fetch(updateUrl, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({
        status: decision,
        ...(decision === "accepted" ? { accepted_at: now } : { declined_at: now }),
        approval_token_hash: null,
      }),
    });
    if (!update.ok) return json({ error: "We couldn't save your decision. Please try again." }, 500);
    const changed = await update.json();
    if (!changed?.length) return json({ error: "This quote has already been processed." }, 409);

    await fetch(new URL("/rest/v1/order_events", supabaseUrl), {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        order_id: quote.order_id,
        event_type: "quote_" + decision,
        description: decision === "accepted" ? "Customer accepted the quotation." : "Customer declined the quotation.",
        internal_only: false,
      }),
    });

    return json({
      success: true,
      decision,
      message: decision === "accepted"
        ? "Thank you. Your quotation has been accepted. KIMULI Technologies will prepare the next step."
        : "Your decision has been recorded. KIMULI Technologies will follow up if needed.",
    });
  } catch (error) {
    console.error("Quote decision error:", error);
    return json({ error: "A connection error occurred. Please try again." }, 500);
  }
});
