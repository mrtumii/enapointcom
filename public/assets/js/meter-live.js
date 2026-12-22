/* Live meter lookup on /meter: reads GET /api/meters/:number/live. */
(function () {
  var host = document.querySelector("[data-live]");
  if (!host) return;
  var form = host.querySelector("[data-live-form]");
  var out = host.querySelector("[data-live-out]");
  var t = window.ENA_T || function (s) { var a = arguments; return String(s).replace(/\{(\d)\}/g, function (_, i) { return a[+i + 1]; }); };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n, digits) {
    return typeof n === "number" ? n.toLocaleString(window.ENA_LOCALE || "en-NG", { maximumFractionDigits: digits }) : "—";
  }
  function row(k, v) {
    return '<div class="spec-row"><span class="k">' + esc(k) + '</span><span class="v">' + v + "</span></div>";
  }
  function ago(iso) {
    var at = new Date(iso).getTime(); // not "t": that is the translator
    if (!isFinite(at)) return "—";
    var m = Math.round((Date.now() - at) / 60000);
    if (m < 1) return t("just now");
    if (m < 60) return t("{0} min ago", m);
    var h = Math.round(m / 60);
    return h < 48 ? t("{0} h ago", h) : t("{0} days ago", Math.round(h / 24));
  }

  function render(live) {
    var remaining = live.remainingKwh;
    // The bar is relative to a 200 kWh reference so typical balances read at a glance.
    var pct = typeof remaining === "number" ? Math.max(2, Math.min(100, (remaining / 200) * 100)) : 0;
    out.innerHTML =
      '<div class="readout"><b>' + fmt(remaining, 1) + "</b><span>" + t("kWh on the meter") + "</span></div>" +
      '<div class="bar" style="margin-top:12px"><i></i></div>' +
      '<div style="margin:14px 0 0">' +
      row(t("Status"), live.online ? t("Online") : t("Offline")) +
      row(t("Last report"), esc(ago(live.updatedAt))) +
      row(t("Load now"), fmt(live.powerKw, 2) + " kW") +
      row(t("Energy used"), fmt(live.energyKwh, 1) + " kWh") +
      "</div>" +
      '<p class="note">' + (live.online ? t("Reported by the meter over the Acrel network") : t("This meter is offline. This is the last reading it sent")) + "</p>";
    out.querySelector(".bar > i").style.width = pct + "%";
  }

  function message(text) {
    out.innerHTML = '<div class="readout"><b>&mdash;</b><span>' + t("kWh on the meter") + '</span></div><p class="note">' + esc(text) + "</p>";
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var meter = form.querySelector('[name="meter"]').value.replace(/[\s-]/g, "");
    if (!/^[A-Za-z0-9_.]{4,64}$/.test(meter)) return message(t("Check the meter number and try again."));
    message(t("Reading the meter…"));
    fetch("/api/meters/" + encodeURIComponent(meter) + "/live", { headers: { accept: "application/json" }, credentials: "same-origin" })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) { return { ok: res.ok, body: body }; });
      })
      .then(function (r) {
        if (r.ok && r.body.live) return render(r.body.live);
        message(r.body.error || t("Couldn't read that meter right now."));
      })
      .catch(function () { message(t("Couldn't reach the meter service. Try again shortly.")); });
  });

  // Prefill from the top-up form so one number serves both.
  var topup = document.getElementById("tu-meter");
  if (topup) topup.addEventListener("change", function () {
    var f = form.querySelector('[name="meter"]');
    if (!f.value) f.value = topup.value;
  });
})();
