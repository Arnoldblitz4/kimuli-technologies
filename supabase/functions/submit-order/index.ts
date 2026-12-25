// Supabase Edge Function: submit-order
// Required server-side secret: SUPABASE_SERVICE_ROLE_KEY
// Never expose the service-role key in website JavaScript.

const allowedOrigin = "https://arnoldblitz4.github.io";

const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");

  if (origin && origin !== allowedOrigin) {
    return json({ error: "Origin not allowed." }, 403);
  }

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  let input: Record<string, unknown>;
  try {
    input = await req.json();
  } catch {
    return json({ error: "Please submit a valid form." }, 400);
  }

  const clean = (value: unknown, max: number) =>
    typeof value === "string" ? value.trim().slice(0, max) : "";

  const customer_name = clean(input.customer_name, 100);
  const customer_email = clean(input.customer_email, 254).toLowerCase();
  const customer_phone = clean(input.customer_phone, 40);
  const country = clean(input.country, 80);
  const location = clean(input.location, 160);
  const service_type = clean(input.service_type, 80);
  const project_description = clean(input.project_description, 3000);
  const delivery_method = clean(input.delivery_method, 30) || "online";

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email);
  const allowedServices = [
    "Website development",
    "Application development",
    "UI/UX design",
    "Website improvements",
    "Other",
  ];

  if (
    customer_name.length < 2 ||
    !emailOk ||
    customer_phone.length < 5 ||
    !country ||
    !allowedServices.includes(service_type) ||
    project_description.length < 15
  ) {
    return json({ error: "Please complete all required fields with valid information." }, 400);
  }

  if (!["online", "in-person"].includes(delivery_method)) {
    return json({ error: "Invalid delivery preference." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  // Supabase injects named secret keys as JSON. Use the default secret key
  // for server-side REST access; retain the legacy fallback during migration.
  let secretKey = "";
  const secretKeysJson = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeysJson) {
    try {
      const secretKeys = JSON.parse(secretKeysJson);
      secretKey = typeof secretKeys.default === "string" ? secretKeys.default : "";
    } catch {
      console.error("Could not parse SUPABASE_SECRET_KEYS.");
    }
  }
  const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || (!secretKey && !legacyServiceKey)) {
    console.error("Missing Supabase server environment variables.");
    return json({ error: "Order service is temporarily unavailable." }, 500);
  }

  const accessBytes = crypto.getRandomValues(new Uint8Array(32));
  const accessCode = Array.from(accessBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const accessHashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accessCode));
  const accessHash = Array.from(new Uint8Array(accessHashBuffer), (b) => b.toString(16).padStart(2, "0")).join("");

  try {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/customer_orders?select=order_number`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": secretKey || legacyServiceKey!,
          ...(secretKey ? {} : { "Authorization": `Bearer ${legacyServiceKey}` }),
          "Prefer": "return=representation",
        },
        body: JSON.stringify({
          customer_name,
          customer_email,
          customer_phone,
          country,
          location: location || null,
          delivery_method,
          service_type,
          project_description,
          tracking_token_hash: accessHash,
        }),
      },
    );

    if (!response.ok) {
      console.error("Order insert failed:", response.status, await response.text());
      return json({ error: "We couldn't save your request. Please try again later." }, 500);
    }

    const rows = await response.json();
    const orderNumber = rows?.[0]?.order_number;

    if (!orderNumber) {
      return json({ error: "Your request could not be confirmed. Please try again." }, 500);
    }

    return json({
      success: true,
      order_number: orderNumber,
      access_code: accessCode,
      message: "Your project request has been received.",
    }, 201);
  } catch (error) {
    console.error("Order submission error:", error);
    return json({ error: "Network error. Please try again later." }, 500);
  }
});
