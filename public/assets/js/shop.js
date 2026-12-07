// /shop: product cards and "Buy now". /shop/thank-you: confirms the payment with the server.
(function () {
  "use strict";
  var esc = function (v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var usd = function (n) { return "$" + Number(n).toLocaleString("en-US"); };

  var host = document.querySelector("[data-shop]");
  var error = document.querySelector("[data-shop-error]");
  function showError(message) { error.textContent = message; error.hidden = !message; if (message) error.scrollIntoView({ block: "center" }); }

  function card(p, max) {
    var options = "";
    for (var i = 1; i <= max; i++) options += "<option>" + i + "</option>";
    var action = p.buyable
      ? '<label class="qty">Qty <select data-qty aria-label="Quantity of ' + esc(p.name) + '">' + options + '</select></label>' +
        '<button class="btn" type="button" data-buy="' + esc(p.id) + '" aria-label="Buy ' + esc(p.name) + '">Buy now</button>'
      : '<span></span><a class="btn ghost" href="/contact?product=' + encodeURIComponent(p.name) + '" aria-label="Request a quote for ' + esc(p.name) + '">Request a quote</a>';
    return '<article class="card product-card shop-card">' +
      '<img src="/assets/img/shop/' + esc(p.image) + '.webp" alt="" width="800" height="600" loading="lazy">' +
      "<h3>" + esc(p.name) + '</h3><p class="small product-summary">' + esc(p.description) + "</p>" +
      '<b class="product-price">' + (p.priceUsd ? usd(p.priceUsd) : "Price on request") + "</b>" +
      (p.westAfricaOnly ? '<p class="small product-summary">Delivery within West Africa only</p>' : "") +
      '<div class="product-actions">' + action + "</div></article>";
  }

  if (host) {
    fetch("/api/shop", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
      document.querySelector("[data-shop-test]").hidden = !d.testMode;
      host.innerHTML = '<div class="grid g3">' + d.products.map(function (p) { return card(p, d.maxQuantity); }).join("") + "</div>";
    }).catch(function () {
      host.innerHTML = '<p>The shop couldn\'t load. <a href="/contact?topic=sales">Contact sales</a> for prices.</p>';
    });

    host.addEventListener("click", function (e) {
      var button = e.target.closest("[data-buy]");
      if (!button || button.disabled) return;
      button.disabled = true;
      button.textContent = "Opening…";
      showError("");
      fetch("/api/shop/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ product: button.getAttribute("data-buy"), quantity: Number(button.closest("article").querySelector("[data-qty]").value) }),
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.url) throw new Error(d.error || ""); location.href = d.url; });
      }).catch(function (ex) {
        showError(ex.message && ex.name === "Error" ? ex.message : "We couldn't open the payment page. Please try again.");
        button.disabled = false;
        button.textContent = "Buy now";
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
        if (d.paid) return say("Thank you for your order", d.quantity + " × " + d.product + ", " + (d.totalCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) + " paid. The ENA team will contact you to arrange collection or delivery.");
        if (d.complete) return say("Your payment is processing", "Your bank hasn't confirmed it yet. We'll contact you once it clears.");
        say("Payment not completed", "This checkout hasn't been paid.");
      }).catch(function () { if (tries > 0) setTimeout(function () { check(tries - 1); }, 2500); else unknown(); });
    };
    check(3);
  }
})();
