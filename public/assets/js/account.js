// The "Delete your account" page: an email address, a code, and the account is gone.
(() => {
  const form = document.querySelector("[data-delete-account]");
  if (!form) return;
  const button = form.querySelector("[type=submit]"), box = form.querySelector("[data-msg]");
  const step = (name) => form.querySelector(`[data-step="${name}"]`);
  let email = "";
  const say = (text, bad) => { box.textContent = text; box.className = `msg ${bad ? "bad" : ""}`; box.hidden = !text; };
  const send = async (path, body) => {
    const res = await fetch(`/api/account/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 429) throw new Error("Too many tries. Please wait a minute, then try again.");
    if (!res.ok && res.status !== 409) throw new Error(data.error || "Something went wrong. Please try again in a few minutes.");
    return data.error || "";
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = "One moment…";
    say("");
    try {
      if (!email) {
        const typed = form.email.value.trim();
        const note = await send("code", { email: typed, purpose: "delete" });
        email = typed;
        form.email.readOnly = true;
        step("code").hidden = false;
        form.code.focus();
        button.textContent = "Delete my account";
        say(note || `If ${typed} has an account, a code is on its way.`);
      } else {
        await send("delete", { email, code: form.code.value });
        step("email").hidden = step("code").hidden = button.hidden = true;
        say("Your account is deleted and every phone is signed out.");
      }
    } catch (err) {
      button.textContent = label;
      say(err instanceof TypeError ? "We can't reach the server. Check your connection and try again." : err.message, true);
    }
    button.disabled = false;
  });
})();
