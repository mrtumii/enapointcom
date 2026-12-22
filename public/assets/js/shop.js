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
    // Naira totals too large for a card are charged in dollars, so they need the dollar provider.
    var pays = state.data.providers || {};
    var open = p.buyable && (c === "NGN" && p.maxNgnQuantity > 0 ? pays.NGN : pays.USD);
    if (open) {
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

  // Paystack's page asks for no delivery details, so naira orders collect them here first.
  function detailsForm(productId, quantity) {
    var p = state.data.products.filter(function (x) { return x.id === productId; })[0];
    var field = function (name, label, attrs) {
      return '<div class="field"><label for="so-' + name + '">' + t(label) + '</label><input id="so-' + name + '" name="' + name + '" required ' + attrs + "></div>";
    };
    var dialog = document.createElement("dialog");
    dialog.className = "shop-dialog";
    dialog.setAttribute("aria-labelledby", "so-title");
    dialog.innerHTML = "<form><h3 id=\"so-title\">" + t("Where should we deliver?") + "</h3>" +
      '<p class="small">' + esc(quantity + " × " + p.name) + " · <b>" + fmt(p.priceNgn * quantity, "NGN") + "</b></p>" +
      field("name", "Full name", 'autocomplete="name" maxlength="120"') +
      '<div class="field-row">' + field("email", "Email for the receipt", 'type="email" autocomplete="email" maxlength="160"') +
      field("phone", "Phone", 'type="tel" autocomplete="tel" maxlength="40"') + "</div>" +
      field("address", "Delivery address", 'autocomplete="street-address" maxlength="300"') +
      field("state", "State", 'autocomplete="address-level1" maxlength="60"') +
      '<p class="tiny">' + t("Naira orders are delivered in Nigeria. Delivery is quoted after you pay. No refunds; faulty items are replaced.") +
      ' <a href="/shop/terms" target="_blank" rel="noopener">' + t("Terms") + "</a></p>" +
      '<p class="msg bad" role="alert" hidden></p>' +
      '<div class="product-actions"><button class="btn ghost" type="button" data-close>' + t("Cancel") + '</button><button class="btn" type="submit">' + t("Continue to payment") + "</button></div></form>";
    document.body.appendChild(dialog);
    dialog.addEventListener("close", function () { dialog.remove(); });
    dialog.querySelector("[data-close]").addEventListener("click", function () { dialog.close(); });
    dialog.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      var body = Object.fromEntries(new FormData(e.target).entries());
      body.product = productId; body.quantity = quantity; body.currency = "NGN";
      checkout(e.target.querySelector('[type="submit"]'), body, function (message) {
        var box = dialog.querySelector('[role="alert"]');
        box.textContent = message; box.hidden = !message;
      });
    });
    dialog.showModal();
  }

  function checkout(button, body, report) {
    var label = button.textContent;
    button.disabled = true;
    button.textContent = t("Opening…");
    report("");
    fetch("/api/shop/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.url) throw new Error(d.error || ""); location.href = d.url; });
    }).catch(function (ex) {
      report(ex.message && ex.name === "Error" ? ex.message : t("We couldn't open the payment page. Please try again."));
      button.disabled = false;
      button.textContent = label;
    });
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
      var id = button.getAttribute("data-buy");
      var quantity = Number(button.closest("article").querySelector("[data-qty]").value);
      var product = state.data.products.filter(function (p) { return p.id === id; })[0];
      if (state.currency === "NGN" && state.data.providers.NGN === "paystack" && quantity <= product.maxNgnQuantity) {
        showError("");
        return detailsForm(id, quantity);
      }
      checkout(button, { product: id, quantity: quantity, currency: state.currency }, showError);
    });
    // Coming back from the payment page with the browser's Back button restores the old page state.
    window.addEventListener("pageshow", function (e) { if (e.persisted) location.reload(); });
  }

  var result = document.querySelector("[data-shop-result]");
  if (result) {
    var help = function (reference) { if (reference && window.ENA) window.ENA.helpForm(result.querySelector(".actions"), reference); };
    var say = function (title, body) { result.querySelector("h1").textContent = title; result.querySelector(".lead").textContent = body; };
    var query = new URLSearchParams(location.search);
    var id = query.get("session_id"), ref = query.get("reference"); // Stripe sends the first, Paystack the second
    if (!id && !ref) { say("No payment to show", "Open this page from the link at the end of checkout."); return; }
    var unknown = function () { say("We couldn't confirm your payment here", "Check your email for a receipt before paying again, or contact us and we'll look it up."); };
    var checkPaystack = function (tries) {
      fetch("/api/payments/verify/" + encodeURIComponent(ref), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
        help(ref);
        if (d.status === "paid") return say("Thank you for your order", fmt(d.order.amountKobo / 100, "NGN") + " paid (order " + ref + "). A receipt is on its way to your email. Our team will contact you with the delivery price and date.");
        if (d.status === "failed") return say("Payment not completed", "Paystack didn't confirm a payment for order " + ref + ". If money left your account, email us that order number and don't pay again.");
        if (tries > 0) { say("Waiting for your bank", "Order " + ref + ". Bank transfers can take a minute or two; this page checks by itself."); return setTimeout(function () { checkPaystack(tries - 1); }, 4000); }
        say("Your payment is still processing", "Order " + ref + ". You don't need to pay again. We'll email your receipt as soon as your bank confirms it.");
      }).catch(function () { if (tries > 0) setTimeout(function () { checkPaystack(tries - 1); }, 4000); else unknown(); });
    };
    if (!id) return checkPaystack(30);
    var check = function (tries) {
      fetch("/api/shop/session/" + encodeURIComponent(id), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
        help(d.reference);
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
