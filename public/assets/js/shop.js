// Catalogue cards with "Add to basket" / "Buy now" and the basket on
// /products#catalogue and /shop, and the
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

  var state = { data: null, currency: "USD", cart: [] };

  // The basket lives in this browser only: [{ id, qty }]. Prices are looked up from
  // the catalogue each time, and the server prices the order again at checkout.
  var CART = "ena_cart";
  function loadCart() {
    try { var c = JSON.parse(localStorage.getItem(CART) || "[]"); return Array.isArray(c) ? c : []; } catch (e) { return []; }
  }
  function saveCart() { try { localStorage.setItem(CART, JSON.stringify(state.cart)); } catch (e) { /* private mode */ } }
  function byId(id) { return state.data.products.filter(function (p) { return p.id === id; })[0]; }
  function cleanCart() {
    var max = state.data.maxQuantity, seen = {};
    state.cart = state.cart.filter(function (l) {
      var p = l && byId(l.id);
      if (!p || !p.buyable || seen[l.id]) return false;
      seen[l.id] = true;
      l.qty = Math.max(1, Math.min(max, parseInt(l.qty, 10) || 1));
      return true;
    }).slice(0, state.data.maxCartLines || 15);
  }
  function addToCart(id, qty) {
    var max = state.data.maxQuantity, line = state.cart.filter(function (l) { return l.id === id; })[0];
    if (line) line.qty = Math.min(max, line.qty + qty); else state.cart.push({ id: id, qty: Math.min(max, qty) });
    cleanCart(); saveCart();
  }
  function cartTotal(c) {
    return state.cart.reduce(function (n, l) { var p = byId(l.id); return n + (p ? priceOf(p, c) * l.qty : 0); }, 0);
  }
  function cartCount() { return state.cart.reduce(function (n, l) { return n + l.qty; }, 0); }

  function priceOf(p, c) { return c === "NGN" ? p.priceNgn : p.priceUsd; }

  function card(p) {
    var c = state.currency, max = state.data.maxQuantity, options = "";
    for (var i = 1; i <= max; i++) options += "<option>" + i + "</option>";
    var priced = typeof p.priceNgn === "number";
    var action;
    if (p.buyable) {
      action = '<label class="qty">' + t("Qty") + ' <select data-qty aria-label="' + esc(t("Quantity of {0}", p.name)) + '">' + options + "</select></label>" +
        '<span class="shop-buttons"><button class="btn" type="button" data-add="' + esc(p.id) + '" aria-label="' + esc(t("Add {0} to basket", p.name)) + '">' + t("Add to basket") + "</button>" +
        '<button class="btn ghost" type="button" data-buy="' + esc(p.id) + '" aria-label="' + esc(t("Buy {0}", p.name)) + '">' + t("Buy now") + "</button></span>";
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
      '<img src="' + esc(p.imageUrl || "/assets/img/shop/" + p.image + ".webp") + '" alt="" width="800" height="600" loading="lazy" data-fallback="/assets/img/shop/' + esc(p.image) + '.webp">' +
      '<span class="tag">' + esc(t(p.category)) + "</span>" +
      '<h3 style="margin-top:10px">' + esc(p.name) + '</h3><p class="small product-summary">' + esc(p.description) + "</p>" +
      '<div class="between"><b class="product-price">' + (priced ? fmt(priceOf(p, c), c) : t("On request")) + '</b><span class="small">' + esc(priced ? t(p.unit) : t("Custom quote")) + "</span></div>" +
      (priced ? '<p class="tiny">' + t("VAT included · delivery quoted separately") + "</p>" : "") +
      (p.westAfricaOnly ? '<p class="small product-summary">' + t("Delivery within West Africa only") + "</p>" : "") +
      note +
      '<div class="product-actions">' + action + "</div></article>";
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

  function basket() {
    if (!state.data.checkout || !state.cart.length) return "";
    var c = state.currency, max = state.data.maxQuantity;
    var total = cartTotal(c);
    var usd = c === "NGN" && cartTotal("NGN") * 100 > state.data.maxNgnMinor;
    var rows = state.cart.map(function (l) {
      var p = byId(l.id), opts = "";
      for (var i = 1; i <= max; i++) opts += "<option" + (i === l.qty ? " selected" : "") + ">" + i + "</option>";
      return '<li class="basket-line"><span class="basket-name">' + esc(p.name) + '</span>' +
        '<select data-line-qty="' + esc(p.id) + '" aria-label="' + esc(t("Quantity of {0}", p.name)) + '">' + opts + "</select>" +
        '<b class="basket-amount">' + fmt(priceOf(p, c) * l.qty, c) + "</b>" +
        '<button class="basket-remove" type="button" data-remove="' + esc(p.id) + '" aria-label="' + esc(t("Remove {0}", p.name)) + '">×</button></li>';
    }).join("");
    return '<aside class="card basket" id="basket" aria-label="' + esc(t("Basket")) + '">' +
      '<div class="between"><h3>' + t("Basket") + ' <span class="small">(' + t("{0} items", cartCount()) + ")</span></h3>" +
      '<button class="basket-clear small" type="button" data-clear>' + t("Empty basket") + "</button></div>" +
      '<ul class="basket-lines">' + rows + "</ul>" +
      '<div class="between basket-total"><span>' + t("Total, VAT included") + "</span><b>" + fmt(total, c) + "</b></div>" +
      (usd ? '<p class="tiny">' + t("Naira totals above ₦9,999,999 are charged in US dollars ({0}).", fmt(cartTotal("USD"), "USD")) + "</p>" : "") +
      '<p class="tiny">' + t("Delivery is quoted per order and paid separately.") + "</p>" +
      '<button class="btn basket-pay" type="button" data-checkout>' + t("Checkout") + "</button></aside>";
  }

  function render() {
    var d = state.data;
    host.innerHTML =
      (d.checkout ? "" : '<p class="msg" role="status">' + esc(t(d.checkoutMessage)) + "</p>") +
      (d.testMode ? '<p class="msg">' + t("Test mode: no real payments are taken.") + "</p>" : "") +
      toggle() +
      '<div class="shop-layout' + (d.checkout && state.cart.length ? " has-basket" : "") + '"><div class="grid g3">' + d.products.map(card).join("") + "</div>" + basket() + "</div>" + policy();
    host.querySelectorAll("img[data-fallback]").forEach(function (img) {
      img.addEventListener("error", function () { var f = img.getAttribute("data-fallback"); if (img.getAttribute("src") !== f) img.setAttribute("src", f); }, { once: true });
    });
  }

  function pay(items, button) {
    var label = button.textContent;
    button.disabled = true;
    button.textContent = t("Opening…");
    showError("");
    fetch("/api/shop/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ items: items, currency: state.currency }),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.url) throw new Error(d.error || ""); location.href = d.url; });
    }).catch(function (ex) {
      showError(ex.message && ex.name === "Error" ? ex.message : t("We couldn't open the payment page. Please try again."));
      button.disabled = false;
      button.textContent = label;
    });
  }

  if (host) {
    fetch("/api/shop", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (d) {
      state.data = d;
      var s = saved();
      state.currency = s === "NGN" || s === "USD" ? s : d.defaultCurrency;
      state.cart = loadCart();
      cleanCart();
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
      var add = e.target.closest("[data-add]");
      if (add) {
        var qty = Number(add.closest("article").querySelector("[data-qty]").value) || 1;
        addToCart(add.getAttribute("data-add"), qty);
        render();
        var again = host.querySelector('[data-add="' + add.getAttribute("data-add") + '"]');
        if (again) { again.textContent = t("Added ✓"); again.focus(); setTimeout(function () { again.textContent = t("Add to basket"); }, 1600); }
        return;
      }
      var remove = e.target.closest("[data-remove]");
      if (remove) {
        var id = remove.getAttribute("data-remove");
        state.cart = state.cart.filter(function (l) { return l.id !== id; });
        saveCart(); render();
        return;
      }
      if (e.target.closest("[data-clear]")) { state.cart = []; saveCart(); render(); return; }
      var checkout = e.target.closest("[data-checkout]");
      if (checkout && !checkout.disabled) {
        pay(state.cart.map(function (l) { return { product: l.id, quantity: l.qty }; }), checkout);
        return;
      }
      var button = e.target.closest("[data-buy]");
      if (!button || button.disabled) return;
      pay([{ product: button.getAttribute("data-buy"), quantity: Number(button.closest("article").querySelector("[data-qty]").value) }], button);
    });
    host.addEventListener("change", function (e) {
      var sel = e.target.closest("[data-line-qty]");
      if (!sel) return;
      var id = sel.getAttribute("data-line-qty");
      state.cart.forEach(function (l) { if (l.id === id) l.qty = Number(sel.value) || 1; });
      cleanCart(); saveCart(); render();
      var back = host.querySelector('[data-line-qty="' + id + '"]');
      if (back) back.focus();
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
          try { localStorage.removeItem("ena_cart"); } catch (e) { /* private mode */ }
          var what = (d.items && d.items.length ? d.items : [{ name: d.product, quantity: d.quantity }])
            .map(function (i) { return i.quantity + " × " + i.name; }).join(", ");
          return say("Thank you for your order", what + ", " + fmt(d.totalMinor / 100, d.currency) + " paid" +
            (d.reference ? " (order " + d.reference + ")" : "") + ". A receipt is on its way to your email. Our team will contact you with the delivery price and date.");
        }
        if (d.complete) return say("Your payment is processing", "Your bank hasn't confirmed it yet. We'll email you once it clears.");
        say("Payment not completed", "This checkout hasn't been paid.");
      }).catch(function () { if (tries > 0) setTimeout(function () { check(tries - 1); }, 2500); else unknown(); });
    };
    check(3);
  }
})();
