(() => {
  const form = document.querySelector("#customer-order-form");
  if (!form) return;

  // Publishable key is intended for browser use. Never put a secret/service-role key here.
  const SUPABASE_URL = "https://xljubqxcymevqcblkjzj.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Qbd81fG117ynxNc5gwUB0g_MSz7qypy";
  const feedback = document.querySelector("#order-feedback");
  const submit = form.querySelector('button[type="submit"]');

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    feedback.textContent = "";
    feedback.classList.remove("error");
    if (!form.reportValidity()) return;

    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());
    submit.disabled = true;
    submit.querySelector("span").textContent = "Submitting…";

    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/submit-order`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPABASE_PUBLISHABLE_KEY
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) {
        throw new Error(result.error || "We couldn't submit your request. Please try again.");
      }

      if (typeof result.access_code !== "string" || !/^[a-f0-9]{64}$/i.test(result.access_code)) {
        feedback.textContent = `Request received. Reference: ${result.order_number}. Your tracking code was not returned by the server. Please contact KIMULI Technologies and quote this reference; do not submit the same request again.`;
        feedback.classList.add("error");
      } else {
        feedback.textContent = `Request received. Reference: ${result.order_number}. Private access code: ${result.access_code}. Save both securely; the access code cannot be recovered.`;
      }
      form.reset();
    } catch (error) {
      feedback.textContent = error.message || "A connection error occurred. Please try again.";
      feedback.classList.add("error");
    } finally {
      submit.disabled = false;
      submit.querySelector("span").textContent = "Submit project request";
    }
  });
})();


(() => {
  const form = document.querySelector("#order-tracking-form");
  if (!form) return;
  const feedback = document.querySelector("#tracking-feedback");
  const resultBox = document.querySelector("#tracking-result");
  const button = form.querySelector('button[type="submit"]');
  const url = "https://xljubqxcymevqcblkjzj.supabase.co/functions/v1/track-order";
  const key = "sb_publishable_Qbd81fG117ynxNc5gwUB0g_MSz7qypy";

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    feedback.textContent = "";
    feedback.classList.remove("error");
    resultBox.hidden = true;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form).entries());
    button.disabled = true;
    button.textContent = "Checking…";
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "apikey": key },
        body: JSON.stringify(values)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.error || "We couldn't find that order.");
      const order = data.order;
      const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
        "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
      }[c]));
      resultBox.innerHTML = `
        <div class="tracking-result-head"><span>ORDER ${safe(order.order_number)}</span><strong>${safe(order.status_label)}</strong></div>
        <p><b>Service:</b> ${safe(order.service_type)}</p>
        <p><b>Submitted:</b> ${safe(new Date(order.created_at).toLocaleDateString())}</p>
        <p class="tracking-result-note">For questions about this update, contact <a href="mailto:arnoldkange5@gmail.com">Kimuli Technologies</a>.</p>`;
      resultBox.hidden = false;
    } catch (error) {
      feedback.textContent = error.message || "A connection error occurred.";
      feedback.classList.add("error");
    } finally {
      button.disabled = false;
      button.innerHTML = 'Check order status <span aria-hidden="true">↗</span>';
    }
  });
})();
