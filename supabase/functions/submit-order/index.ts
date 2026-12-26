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

    // Email is best-effort: a mail-provider outage must not undo a saved order.
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    const fromEmail = Deno.env.get("RESEND_FROM_EMAIL");
    const notificationEmail = Deno.env.get("ORDER_NOTIFICATION_EMAIL") || "arnoldkange5@gmail.com";
    let emailNotifications = "not_configured";

    if (resendApiKey && fromEmail) {
      const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
      }[c]!));
      const safeName = escapeHtml(customer_name);
      const safeDescription = escapeHtml(project_description).replace(/\n/g, "<br>");
      const safeService = escapeHtml(service_type);
      const safePhone = escapeHtml(customer_phone);
      const safeCountry = escapeHtml(country);
      const safeLocation = escapeHtml(location || "Not provided");

      const sendEmail = async (to: string, subject: string, html: string, textBody: string) => {
        const mailResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ from: fromEmail, to: [to], subject, html, text: textBody }),
        });
        if (!mailResponse.ok) {
          console.error("Order email delivery failed:", mailResponse.status, await mailResponse.text());
          return false;
        }
        return true;
      };

      const adminHtml = `
        <h2>New KIMULI project request</h2>
        <p><strong>Reference:</strong> ${orderNumber}</p>
        <p><strong>Customer:</strong> ${safeName}</p>
        <p><strong>Email:</strong> ${escapeHtml(customer_email)}</p>
        <p><strong>Phone:</strong> ${safePhone}</p>
        <p><strong>Country:</strong> ${safeCountry}</p>
        <p><strong>Location:</strong> ${safeLocation}</p>
        <p><strong>Service:</strong> ${safeService}</p>
        <p><strong>Delivery:</strong> ${escapeHtml(delivery_method)}</p>
        <p><strong>Project description:</strong><br>${safeDescription}</p>`;
      const customerHtml = `
        <h2>We received your project request</h2>
        <p>Hello ${safeName},</p>
        <p>Thank you for contacting KIMULI Technologies. Your request has been received.</p>
        <p><strong>Order reference:</strong> ${orderNumber}</p>
        <p><strong>Private tracking code:</strong> ${accessCode}</p>
        <p>Keep both details private. Use them on our website's Track order section to check progress.</p>
        <p>We will review your requirements and contact you about the next steps. No payment is due just because you submitted this request.</p>
        <p>KIMULI Technologies</p>`;

      try {
        const results = await Promise.all([
          sendEmail(
            notificationEmail,
            `New project request ${orderNumber}`,
            adminHtml,
            `New request ${orderNumber}\nCustomer: ${customer_name}\nEmail: ${customer_email}\nPhone: ${customer_phone}\nCountry: ${country}\nLocation: ${location}\nService: ${service_type}\nDescription: ${project_description}`,
          ),
          sendEmail(
            customer_email,
            `KIMULI received your request — ${orderNumber}`,
            customerHtml,
            `Hello ${customer_name}, your request was received. Reference: ${orderNumber}. Private tracking code: ${accessCode}. Keep both private. KIMULI Technologies.`,
          ),
        ]);
        emailNotifications = results.every(Boolean) ? "sent" : "partial_or_failed";
      } catch (emailError) {
        console.error("Order notification error:", emailError);
        emailNotifications = "failed";
      }
    } else {
      console.warn("Order email notifications are not configured; add RESEND_API_KEY and RESEND_FROM_EMAIL.");
    }

    return json({
      success: true,
      order_number: orderNumber,
      access_code: accessCode,
      email_notifications: emailNotifications,
      message: "Your project request has been received.",
    }, 201);
  } catch (error) {
    console.error("Order submission error:", error);
    return json({ error: "Network error. Please try again later." }, 500);
  }
});
