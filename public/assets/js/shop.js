// Catalogue cards with "Buy now" on /products#catalogue and /shop, and the
// payment check on /shop/thank-you. Prices and the charged amount always come from
// the server; this file only displays them.
(function () {
  "use strict";
  var t = window.ENA_T || function (s) { var a = arguments; return String(s).replace(/\{(\d)\}/g, function (_, i) { return a[+i + 1]; }); };
  var lang = window.ENA_LANG || "en";
  var prefix = lang !== "en" ? "/" + lang : "";
  var esc = function (v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var fmt = function (amount, currency) {
    return currency === "NGN"
      ? "₦" + Number(amount).toLocaleString("en-NG", { maximumFractionDigits: 0 })
      : "$" + Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
  };
  var STORE = "ena_currency";
  var saved = function () { try { return localStorage.getItem(STORE); } catch (e) { return null; } };
  var remember = function (c) { try { localStorage.setItem(STORE, c); } catch (e) { /* private mode */ } };

  var host = document.querySelector("[data-shop]");
  var error = document.querySelector("[data-shop-error]");
  function showError(message) {
    if (!error) { if (message) alert(message); return; }
    error.textContent = message; error.hidden = !message;
    if (message) error.scrollIntoView({ block: "center" });
  }

  var state = { data: null, currency: "USD" };

  function priceOf(p, c) { return c === "NGN" ? p.priceNgn : p.priceUsd; }

  function card(p) {
    var c = state.currency, max = state.data.maxQuantity, options = "";
    for (var i = 1; i <= max; i++) options += "<option>" + i + "</option>";
    var priced = typeof p.priceNgn === "number";
    var action;
    if (p.buyable) {
      action = '<label class="qty">' + t("Qty") + ' <select data-qty aria-label="' + esc(t("Quantity of {0}", p.name)) + '">' + options + "</select></label>" +
        '<button class="btn" type="button" data-buy="' + esc(p.id) + '" aria-label="' + esc(t("Buy {0}", p.name)) + '">' + t("Buy now") + "</button>";
    } else if (priced) {
      action = '<span class="tiny">' + t("Online payment coming soon") + '</span><a class="btn ghost" href="' + prefix + "/contact?topic=sales&product=" + encodeURIComponent(p.name) + '">' + t("Request a quote") + "</a>";
    } else {
      action = "<span></span>" + '<a class="btn ghost" href="' + prefix + "/contact?topic=sales&product=" + encodeURIComponent(p.name) + '" aria-label="' + esc(t("Get a quote for {0}", p.name)) + '">' + t("Get a quote") + "</a>";
    }
    var note = "";
    if (priced && c === "NGN" && p.maxNgnQuantity < max) {
      note = '<p class="tiny" data-usd-note="' + p.maxNgnQuantity + '">' + (p.maxNgnQuantity < 1
        ? t("Charged in US dollars at checkout ({0}).", fmt(p.priceUsd, "USD"))
        : t("Orders above {0} units are charged in US dollars.", p.maxNgnQuantity)) + "</p>";
    }
    return '<article class="card product-card shop-card">' +
      '<img src="/assets/img/shop/' + esc(p.image) + '.webp" alt="" width="800" height="600" loading="lazy">' +
      '<span class="tag">' + esc(t(p.category)) + "</span>" +
      '<h3 style="margin-top:10px">' + esc(p.name) + '</h3><p class="small product-summary">' + esc(p.description) + "</p>" +
      '<div class="between"><b class="product-price">' + (priced ? fmt(priceOf(p, c), c) : t("On request")) + '</b><span class="small">' + esc(priced ? t(p.unit) : t("Custom quote")) + "</span></div>" +
      (priced ? '<p class="tiny">' + t("VAT included · delivery quoted separately") + "</p>" : "") +
      (p.westAfricaOnly ? '<p class="small product-summary">' + t("Delivery within West Africa only") + "</p>" : "") +
      note +
      '<div class="product-actions">' + action + "</div></article>";
  }

  // Prepaid meter units come before the hardware, once this site can sell them.
  function unitsCard() {
    var topups = state.data.topups || {};
    if (!topups.provider || topups.provider === "none") return "";
    return '<article class="card product-card units-card"><div>' +
      '<span class="tag">' + t("Prepaid metering") + "</span>" +
      "<h3>" + t("Power units for your ENA meter") + '</h3><p class="small">' + t("Top up a registered ENA prepaid meter online, from {0}.", fmt(topups.amounts[0], "NGN")) + "</p></div>" +
      '<a class="btn" href="' + prefix + '/meter#topup">' + t("Buy units") + "</a></article>";
  }

  function toggle() {
    return '<div class="flex" role="group" aria-label="' + esc(t("Currency")) + '" style="gap:8px;margin-bottom:18px;align-items:center">' +
      '<span class="small">' + t("Show prices in") + "</span>" +
      ["NGN", "USD"].map(function (c) {
        return '<button class="chip" type="button" data-currency="' + c + '" aria-pressed="' + (state.currency === c) + '">' + (c === "NGN" ? "₦ NGN" : "$ USD") + "</button>";
      }).join("") + "</div>";
  }

  function policy() {
    return '<div class="card" style="margin-top:24px"><h3>' + t("Sales policy") + '</h3><ul class="small" style="margin:10px 0 0;padding-inline-start:18px">' +
      state.data.policy.map(function (line) { return "<li>" + esc(t(line)) + "</li>"; }).join("") +
      '</ul><p class="small" style="margin-top:10px"><a href="/shop/terms">' + t("Full delivery and returns terms") + "</a></p></div>";
  }

  function render() {
    var d = state.data;
    host.innerHTML =
      (d.checkout ? "" : '<p class="msg" role="status">' + esc(t(d.checkoutMessage)) + "</p>") +
      (d.testMode ? '<p class="msg">' + t("Test mode: no real payments are taken.") + "</p>" : "") +
      unitsCard() + toggle() +
      '<div class="grid g3">' + d.products.map(card).join("") + "</div>" + policy();
  }

  if (host) {
    fetch("/api/shop", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
      state.data = d;
      var s = saved();
      state.currency = s === "NGN" || s === "USD" ? s : d.defaultCurrency;
      render();
    }).catch(function () {
      host.innerHTML = '<p>' + t("The catalogue couldn't load.") + ' <a href="' + prefix + '/contact?topic=sales">' + t("Contact sales") + "</a></p>";
    });

    host.addEventListener("click", function (e) {
      var cur = e.target.closest("[data-currency]");
      if (cur) {
        state.currency = cur.getAttribute("data-currency");
        remember(state.currency);
        render();
        return;
      }
      var button = e.target.closest("[data-buy]");
      if (!button || button.disabled) return;
      var label = button.textContent;
      button.disabled = true;
      button.textContent = t("Opening…");
      showError("");
      fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          product: button.getAttribute("data-buy"),
          quantity: Number(button.closest("article").querySelector("[data-qty]").value),
          currency: state.currency,
        }),
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.url) throw new Error(d.error || ""); location.href = d.url; });
      }).catch(function (ex) {
        showError(ex.message && ex.name === "Error" ? ex.message : t("We couldn't open the payment page. Please try again."));
        button.disabled = false;
        button.textContent = label;
      });
    });
    // Coming back from Stripe with the browser's Back button restores the old page state.
    window.addEventListener("pageshow", function (e) { if (e.persisted) location.reload(); });
  }

  var result = document.querySelector("[data-shop-result]");
  if (result) {
    var say = function (title, body) { result.querySelector("h1").textContent = title; result.querySelector(".lead").textContent = body; };
    var id = new URLSearchParams(location.search).get("session_id");
    if (!id) { say("No payment to show", "Open this page from the link at the end of checkout."); return; }
    var unknown = function () { say("We couldn't confirm your payment here", "Check your email for a receipt before paying again, or contact us and we'll look it up."); };
    var check = function (tries) {
      fetch("/api/shop/session/" + encodeURIComponent(id), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
        if (d.paid) {
          return say("Thank you for your order", d.quantity + " × " + d.product + ", " + fmt(d.totalMinor / 100, d.currency) + " paid" +
            (d.reference ? " (order " + d.reference + ")" : "") + ". A receipt is on its way to your email. Our team will contact you with the delivery price and date.");
        }
        if (d.complete) return say("Your payment is processing", "Your bank hasn't confirmed it yet. We'll email you once it clears.");
        say("Payment not completed", "This checkout hasn't been paid.");
      }).catch(function () { if (tries > 0) setTimeout(function () { check(tries - 1); }, 2500); else unknown(); });
    };
    check(3);
  }
})();
