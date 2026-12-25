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

      feedback.textContent = `Request received. Your reference is ${result.order_number}. Keep it for follow-up.`;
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
