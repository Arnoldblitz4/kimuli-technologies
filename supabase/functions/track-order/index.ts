// Public order tracking by order reference + high-entropy private access code.
// Only minimal status information is returned. Never return customer contact details.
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
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && origin !== allowedOrigin) return json({ error: "Origin not allowed." }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const orderNumber = typeof input.order_number === "string" ? input.order_number.trim().toUpperCase() : "";
  const accessCode = typeof input.access_code === "string" ? input.access_code.trim().toLowerCase() : "";
  if (!/^KIM-[A-F0-9]{10}$/.test(orderNumber) || !/^[a-f0-9]{64}$/.test(accessCode)) {
    return json({ error: "Enter a valid order reference and access code." }, 400);
  }
  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accessCode));
  const accessHash = Array.from(new Uint8Array(hashBuffer), b => b.toString(16).padStart(2, "0")).join("");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  let secretKey = "";
  const keysJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keysJson) {
    try { const keys = JSON.parse(keysJson); secretKey = typeof keys.default === "string" ? keys.default : ""; } catch {}
  }
  const key = secretKey || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !key) return json({ error: "Tracking is temporarily unavailable." }, 500);
  try {
    const query = new URL("/rest/v1/customer_orders", supabaseUrl);
    query.searchParams.set("select", "order_number,service_type,status,created_at");
    query.searchParams.set("order_number", "eq." + orderNumber);
    query.searchParams.set("tracking_token_hash", "eq." + accessHash);
    query.searchParams.set("limit", "1");
    const response = await fetch(query, { headers: { apikey: key, Authorization: "Bearer " + key } });
    if (!response.ok) {
      console.error("Tracking lookup failed:", response.status, await response.text());
      return json({ error: "Tracking is temporarily unavailable." }, 500);
    }
    const rows = await response.json();
    if (!rows.length) return json({ error: "We couldn't find a matching order and access code." }, 404);
    const order = rows[0];
    const labels: Record<string, string> = {
      received: "Request received", quoted: "Quotation prepared",
      awaiting_payment: "Awaiting payment", in_development: "In development",
      ready: "Ready for delivery", delivered: "Delivered", cancelled: "Cancelled"
    };
    return json({ success: true, order: {
      order_number: order.order_number,
      service_type: order.service_type,
      status: order.status,
      status_label: labels[order.status] || "Update available",
      created_at: order.created_at
    } });
  } catch (error) {
    console.error("Tracking error:", error);
    return json({ error: "A connection error occurred." }, 500);
  }
});
