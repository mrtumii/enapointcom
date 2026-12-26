/* Enapoint — shared front-end behaviour.
   Plain ES modules-free script: every page includes it and calls what it needs. */

(function () {
  "use strict";

  // Translates script-written text on French and Arabic pages (see i18n.js).
  var t = window.ENA_T || function (s) { var a = arguments; return String(s).replace(/\{(\d)\}/g, function (_, i) { return a[+i + 1]; }); };
  var LOCALE = window.ENA_LOCALE || "en-NG";

  /* ------------------------------------------------------------------- theme */

  var STORAGE_KEY = "ena-theme";

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    var icon = theme === "night" ? "☾" : "☀";
    document.querySelectorAll("[data-theme-toggle]").forEach(function (el) {
      el.textContent = icon;
      el.setAttribute("aria-label", theme === "night" ? t("Switch to day theme") : t("Switch to night theme"));
    });
  }

  function initTheme() {
    var stored = null;
    try { stored = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(stored || (prefersDark ? "night" : "day"));

    document.querySelectorAll("[data-theme-toggle]").forEach(function (el) {
      el.addEventListener("click", function () {
        var next = document.documentElement.getAttribute("data-theme") === "night" ? "day" : "night";
        try { localStorage.setItem(STORAGE_KEY, next); } catch (e) {}
        applyTheme(next);
      });
    });
  }

  /* ------------------------------------------------------------ mobile menu */

  function initNav() {
    var header = document.querySelector(".site-header");
    var toggle = document.querySelector("[data-nav-toggle]");
    if (!header || !toggle) return;
    function set(open) {
      header.classList.toggle("nav-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? t("Close menu") : t("Open menu"));
    }
    toggle.addEventListener("click", function () { set(!header.classList.contains("nav-open")); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") set(false); });
    header.querySelectorAll(".site-nav a").forEach(function (a) { a.addEventListener("click", function () { set(false); }); });
  }

  /* --------------------------------------------------------------------- api */

  // Visitors never see raw server or network failures; 4xx messages are written
  // for people and are shown as they are.
  var FRIENDLY_ERROR = t("We couldn't complete that just now. Please try again in a moment, or email info@enapoint.com.");

  async function api(path, options) {
    options = options || {};
    var init = { method: options.method || "GET", credentials: "same-origin", headers: {} };
    if (options.body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    if (options.raw) { init.body = options.raw; delete init.headers["content-type"]; }
    var res;
    try {
      res = await fetch(path, init);
    } catch (e) {
      var offline = new Error(t("You appear to be offline. Check your connection and try again."));
      offline.status = 0;
      throw offline;
    }
    var data = null;
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok) {
      var readable = res.status < 500 && data && data.error;
      var err = new Error(readable ? data.error : FRIENDLY_ERROR);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  /* ------------------------------------------------------------- formatting */

  function naira(kobo) {
    if (kobo === null || kobo === undefined) return "—";
    var value = kobo / 100;
    return "₦" + value.toLocaleString(LOCALE, { maximumFractionDigits: value % 1 ? 2 : 0 });
  }

  function kwh(milli) {
    return ((milli || 0) / 1000).toFixed(1) + " kWh";
  }

  function when(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d)) return "—";
    return d.toLocaleString(LOCALE, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /**
   * Posts a form to Netlify Forms, which emails each submission to the inbox set
   * for that form (enquiries → info@, registrations → signup@). Resolves true/false,
   * never throws, so it can run alongside the database write.
   */
  function sendToInbox(form, extra) {
    if (!form || !form.getAttribute("name")) return Promise.resolve(false);
    var data = new FormData(form);
    Object.keys(extra || {}).forEach(function (k) { data.set(k, extra[k]); });
    return fetch("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(data).toString(),
    })
      .then(function (res) { return res.ok; })
      .catch(function () { return false; });
  }

  // Anti-bot signals for the API: the honeypot's value and how long the page was
  // open. People leave the honeypot empty and take more than a couple of seconds.
  var PAGE_OPENED = Date.now();

  function jsonFromForm(form) {
    var body = {};
    new FormData(form).forEach(function (value, key) {
      if (key === "form-name" || key === "subject") return;
      if (key === "bot-field") { body._hp = value; return; }
      var field = form.querySelector('[name="' + key + '"]');
      body[key] = field && field.dataset.number !== undefined ? Number(value) : value;
    });
    body._t = Date.now() - PAGE_OPENED;
    return body;
  }

  function setMessage(el, text, kind) {
    if (!el) return;
    el.textContent = text;
    el.className = "msg " + (kind || "");
    el.hidden = !text;
  }

  /* ------------------------------------------------------- live status panel */

  function initStatus() {
    var host = document.querySelector("[data-status-panel]");
    if (!host) return;
    api("/api/status")
      .then(function (data) {
        var head = host.querySelector("[data-status-headline]");
        if (head) head.textContent = data.headline;
        var list = host.querySelector("[data-status-list]");
        if (!list) return;
        list.innerHTML = data.checks
          .map(function (c) {
            var cls = c.state === "operational" ? "ok" : "warn";
            return (
              '<div class="spec-row"><span class="k">' + escapeHtml(c.name) + "</span>" +
              '<span class="v"><span class="tag ' + cls + '">' + escapeHtml(c.state) + "</span> " +
              '<span class="small">' + escapeHtml(c.detail) + "</span></span></div>"
            );
          })
          .join("");
      })
      .catch(function () {
        var head = host.querySelector("[data-status-headline]");
        if (head) head.textContent = t("Status unavailable");
      });
  }

  /* ---------------------------------------------------------- product lists */

  function productCard(p) {
    var price = p.priceKobo ? naira(p.priceKobo) : t("On application");
    var specs = (p.specs || []).slice(0, 3).map(function (s) {
      return '<div class="spec-row"><span class="k">' + escapeHtml(s.k) + '</span><span class="v">' + escapeHtml(s.v) + "</span></div>";
    }).join("");
    return (
      '<article class="card product-card">' +
      '<div class="between"><span class="tag">' + escapeHtml(p.category) + "</span>" +
      (p.status !== "available" ? '<span class="tag warn">' + escapeHtml(p.status) + "</span>" : "") +
      "</div>" +
      "<h3 style=\"margin-top:14px\">" + escapeHtml(p.name) + "</h3>" +
      '<p class="small product-summary">' + escapeHtml(p.tagline) + "</p>" +
      '<div style="margin:14px 0">' + specs + "</div>" +
      '<div class="between"><b class="product-price">' + price + '</b><span class="small">' + escapeHtml(p.priceNote) + "</span></div>" +
      '<div class="product-actions"><span class="tiny">' + t("Sales support included") + '</span><a class="cta" href="' + (window.ENA_LANG && window.ENA_LANG !== "en" ? "/" + window.ENA_LANG : "") + '/contact?product=' + encodeURIComponent(p.name) + '">' + t("Request a quote") + '</a></div>' +
      "</article>"
    );
  }

  function initProducts() {
    var host = document.querySelector("[data-products]");
    if (!host) return;
    var category = host.getAttribute("data-products");
    var contactHref = (window.ENA_LANG && window.ENA_LANG !== "en" ? "/" + window.ENA_LANG : "") + "/contact";
    api("/api/products" + (category ? "?category=" + encodeURIComponent(category) : ""))
      .then(function (data) {
        if (!data.products.length) { host.innerHTML = '<p class="small">' + t("No products published yet.") + '</p>'; return; }
        host.innerHTML = data.products.map(productCard).join("");
      })
      .catch(function () {
        host.innerHTML = '<div class="card"><h3>' + t("Pricing on request") + '</h3><p class="small">' + t("Our sales team will send current pricing and availability.") + '</p><a class="cta" href="' + contactHref + '?topic=sales">' + t("Request a quote") + '</a></div>';
      });
  }

  function initSalesEnquiry() {
    var form = document.querySelector('[data-api-form="/api/contact"]');
    if (!form) return;
    var params = new URLSearchParams(window.location.search);
    var product = params.get("product");
    var wanted = params.get("topic");
    var topicSelect = form.querySelector('[name="topic"]');
    if (wanted && topicSelect && topicSelect.querySelector('option[value="' + wanted.replace(/[^a-z-]/g, "") + '"]')) {
      topicSelect.value = wanted;
    }
    if (!product) return;
    var topic = topicSelect;
    var message = form.querySelector('[name="message"]');
    if (topic) topic.value = "sales";
    if (message && !message.value) message.value = t("I would like pricing and availability for {0}.", product);
    var heading = form.closest("div").querySelector("h2");
    if (heading) heading.textContent = t("Request a quote for {0}", product);
  }

  function initUpdates() {
    var host = document.querySelector("[data-updates]");
    if (!host) return;
    var slug = host.getAttribute("data-updates");
    var limit = Number(host.getAttribute("data-updates-limit")) || 8;
    api("/api/updates" + (slug ? "?product=" + encodeURIComponent(slug) : "?limit=" + limit))
      .then(function (data) {
        if (!data.updates.length) { host.innerHTML = '<p class="small">' + t("No updates yet.") + '</p>'; return; }
        host.innerHTML = data.updates
          .slice(0, limit)
          .map(function (u, i) {
            return (
              '<article class="update' + (i === 0 ? " first" : "") + '">' +
              '<p class="update-meta"><span class="tag' + (i === 0 ? " hot" : "") + '">' + (i === 0 ? t("Latest") : escapeHtml(u.kind)) + "</span>" +
              "<span>" + when(u.publishedAt) + (u.productName ? " · " + escapeHtml(u.productName) : "") + "</span></p>" +
              "<h3>" + escapeHtml(u.title) + "</h3>" +
              "<p>" + escapeHtml(u.body) + "</p></article>"
            );
          })
          .join("");
      })
      .catch(function () { host.innerHTML = '<p class="small">' + t("Updates are unavailable right now.") + '</p>'; });
  }

  /* --------------------------------------------------- "Buy units" on the home page */

  // The hero leads with prepaid units, but only once this site can sell them.
  function initUnitsCta() {
    var cta = document.querySelector("[data-units-cta]");
    onSale().then(function (d) {
      if (d && (d.discos || d.bills)) return leadWithBills(d);
      if (!cta) return;
      var via = d && d.topups && d.topups.provider;
      if (!via || via === "none") return;
      cta.hidden = false;
      cta.nextElementSibling.classList.replace("light", "glass");
    }).catch(function () {});
  }

  // What the server sells now. Asked once per page; null when it can't be read.
  var shopAnswer = null;
  function onSale() {
    shopAnswer = shopAnswer || fetch("/api/shop", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return shopAnswer;
  }

  // Once electricity or bills can be paid for, they lead the menu and the home page.
  function leadWithBills(d) {
    document.querySelectorAll("[data-buy-link]").forEach(function (a) {
      a.href = "/bills";
      a.textContent = d.discos ? t("Buy electricity") : t("Pay bills");
    });
    var tiles = document.querySelector("[data-sell]");
    if (!tiles) return;
    var kinds = (d.discos ? ["electricity"] : []).concat(d.bills ? d.bills.kinds.map(function (k) { return k.kind; }) : []);
    tiles.querySelectorAll("[data-sell-kind]").forEach(function (li) { li.hidden = kinds.indexOf(li.getAttribute("data-sell-kind")) < 0; });
    tiles.hidden = false;
    tiles.closest(".panel").classList.add("selling");
  }

  /* ------------------------------------------------------------ top-up form */

  // Meters and orders remembered on this device only. Nothing here is sent anywhere.
  var PHONEBOOK = "ena-meters";
  var ORDERS = "ena-orders";
  function recall(key) {
    try { var v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function keep(key, list) {
    try { if (list.length) localStorage.setItem(key, JSON.stringify(list)); else localStorage.removeItem(key); } catch (e) {}
  }

  function initTopup() {
    var form = document.querySelector("[data-topup]");
    if (!form) return;
    var pick = function (s) { return form.querySelector(s); };
    var msg = pick("[data-msg]");
    var quoteBox = pick("[data-quote]");
    var amountInput = pick('[name="amount"]');
    var meterField = pick('[name="meterNumber"]');
    var discoField = pick('[name="disco"]');
    var typeField = pick('[name="type"]');
    var phoneField = pick('[name="phone"]');
    var fields = pick("[data-topup-fields]");
    var review = pick("[data-review]");
    var submit = pick('[type="submit"]');
    var off = pick("[data-topup-off]");
    var other = pick("#tu-other");
    var saved = pick("[data-saved]");
    var chips = form.querySelectorAll("[data-amount-chip]");
    var discos = null;
    var enaOff = "";
    var anyAmount = false;

    function setAmount(value, typed) {
      amountInput.value = value;
      chips.forEach(function (c) { c.classList.toggle("on", !typed && c.getAttribute("data-amount-chip") === String(value)); });
      if (!typed && other) other.value = "";
      refreshQuote();
    }
    chips.forEach(function (chip) {
      chip.addEventListener("click", function () { setAmount(chip.getAttribute("data-amount-chip")); });
    });
    other.addEventListener("input", function () { setAmount(other.value.replace(/\D/g, ""), true); });

    function specs(rows) {
      return rows.map(function (r) {
        return '<div class="spec-row"><span class="k">' + escapeHtml(r[0]) + '</span><span class="v">' + escapeHtml(r[1]) + "</span></div>";
      }).join("");
    }

    var timer = null;
    function refreshQuote() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var amount = Number(amountInput.value);
        if (!amount || amount < 100) { quoteBox.textContent = ""; return; }
        if (discoField.value) {
          var band = discos.fees.filter(function (b) { return amount <= b.upToNaira; })[0];
          if (!band) { quoteBox.textContent = ""; return; } // above the most we sell: the review step says so
          quoteBox.innerHTML = specs([[t("Service charge"), naira(band.feeKobo)], [t("You pay"), naira(amount * 100 + band.feeKobo)]]);
          return;
        }
        api("/api/payments/quote", { method: "POST", body: { amountNaira: amount, meterNumber: meterField.value } })
          .then(function (q) {
            if (discoField.value) return;
            quoteBox.innerHTML = specs([[t("Units"), kwh(q.unitsKwhMilli)], [t("Service charge"), naira(q.serviceChargeKobo)], [t("Tariff"), naira(q.tariffKoboPerKwh) + "/kWh"]]);
          })
          .catch(function () {});
      }, 260);
    }

    // ENA meters and Disco meters can be on or off separately.
    function supplierChanged() {
      var disco = Boolean(discoField.value);
      pick("[data-meter-type]").hidden = !disco;
      phoneField.required = disco;
      pick("[data-other-amount]").hidden = !(disco || anyAmount);
      if (!disco && !anyAmount && other.value) setAmount("5000");
      off.hidden = disco || !off.textContent;
      submit.disabled = !disco && Boolean(enaOff);
      refreshQuote();
    }
    discoField.addEventListener("change", supplierChanged);

    onSale().then(function (d) {
      if (!d) return;
      var via = d.topups && d.topups.provider;
      anyAmount = via === "paystack" || via === "simulation";
      if (via === "none") {
        enaOff = off.textContent = t("Online top-ups aren't switched on yet. Please try again later or email info@enapoint.com.");
        off.className = "msg bad";
      } else if (via === "simulation") {
        off.textContent = t("Card payment isn't switched on for this preview. Your order is saved and staff settle it by hand.");
      }
      if (d.discos) {
        discos = d.discos;
        discos.list.forEach(function (c) { discoField.add(new Option(c.name, c.id)); });
        pick("[data-supplier]").hidden = false;
        if (enaOff) discoField.value = discos.list[0].id;
      }
      supplierChanged();
      showSaved();
    }).catch(function () {});

    /* Buy again */
    function showSaved() {
      var meters = recall(PHONEBOOK).filter(function (m) { return !m.disco || discos; });
      var orders = recall(ORDERS);
      saved.hidden = !meters.length && !orders.length;
      saved.innerHTML =
        (meters.length ? '<p class="saved-title">' + t("Buy again") + '</p><div class="flex">' + meters.map(function (m, i) {
          return '<button class="chip" type="button" data-use="' + i + '">' + escapeHtml((m.holder ? m.holder + " · " : "") + "…" + m.meterNumber.slice(-4)) + "</button>";
        }).join("") + "</div>" : "") +
        (orders.length ? '<details><summary>' + t("Your orders on this phone") + "</summary><ul>" + orders.map(function (o) {
          return '<li><a href="/pay/return.html?reference=' + encodeURIComponent(o.reference) + '">' + escapeHtml(naira(o.totalKobo) + " · …" + o.meterNumber.slice(-4) + " · " + when(o.at)) + "</a></li>";
        }).join("") + "</ul></details>" : "") +
        '<button class="text-link saved-clear" type="button" data-forget>' + t("Forget everything on this phone") + "</button>";
      saved.querySelectorAll("[data-use]").forEach(function (b) {
        b.addEventListener("click", function () {
          var m = meters[Number(b.getAttribute("data-use"))];
          meterField.value = m.meterNumber;
          pick('[name="email"]').value = m.email;
          phoneField.value = m.phone;
          discoField.value = m.disco || "";
          typeField.value = m.type || "prepaid";
          pick("[data-remember]").checked = true;
          supplierChanged();
        });
      });
      saved.querySelector("[data-forget]").addEventListener("click", function () {
        keep(PHONEBOOK, []);
        keep(ORDERS, []);
        showSaved();
      });
    }

    function remember(order, check, result) {
      if (!pick("[data-remember]").checked) return;
      var meter = { meterNumber: check.meterNumber, holder: check.holder, email: order.email, phone: order.phone, disco: order.disco || "", type: order.type };
      keep(PHONEBOOK, [meter].concat(recall(PHONEBOOK).filter(function (m) { return m.meterNumber !== meter.meterNumber; })).slice(0, 5));
      keep(ORDERS, [{ reference: result.reference, meterNumber: check.meterNumber, totalKobo: check.totalKobo, at: new Date().toISOString() }].concat(recall(ORDERS)).slice(0, 10));
    }

    function edit() {
      review.hidden = true;
      fields.hidden = false;
      setMessage(msg, "", "");
    }

    /* Step 2: whose meter it is and what it costs, before any payment page opens. */
    function showReview(order, check) {
      var disco = Boolean(order.disco);
      review.innerHTML =
        "<h3>" + t("Is this the right meter?") + "</h3>" +
        specs([
          [t("Name on the meter"), check.holder || t("Not on record")],
          [t("Meter number"), check.meterNumber],
          [t("Supplied by"), check.supplier],
        ].concat(check.unitsKwhMilli ? [[t("Units"), kwh(check.unitsKwhMilli)]] : [], [
          [t("Service charge"), naira(check.serviceChargeKobo)],
          [t("Receipt goes to"), order.email],
          [t("You pay"), naira(check.totalKobo)],
        ])) +
        '<p class="note">' + (disco
          ? (order.type === "postpaid" ? t("Your payment goes to your electricity company.") : t("Your 20-digit token shows on the next page and goes to your email. It works only on this meter."))
          : t("You'll see here when your units reach the meter.")) + "</p>" +
        '<button class="btn" type="button" data-pay style="width:100%">' + t("Pay {0}", naira(check.totalKobo)) + "</button>" +
        '<button class="btn ghost" type="button" data-change style="width:100%;margin-top:10px">' + t("Change something") + "</button>";
      fields.hidden = true;
      review.hidden = false;
      setMessage(msg, "", "");
      review.focus({ preventScroll: true });
      form.scrollIntoView({ block: "start" });
      review.querySelector("[data-change]").addEventListener("click", edit);
      var pay = review.querySelector("[data-pay]");
      pay.addEventListener("click", function () {
        pay.disabled = true;
        setMessage(msg, t("Creating the transaction…"), "");
        api(disco ? "/api/disco/initialize" : "/api/payments/initialize", { method: "POST", body: Object.assign({ purpose: "meter-topup" }, order, disco ? { totalKobo: check.totalKobo } : {}) })
          .then(function (result) {
            remember(order, check, result);
            setMessage(msg, t("Redirecting to checkout…"), "good");
            window.location.href = result.authorizationUrl;
          })
          .catch(function (err) {
            pay.disabled = false;
            setMessage(msg, err.message, "bad");
          });
      });
    }

    // Back from the payment page with the browser's Back button: the form must work again.
    window.addEventListener("pageshow", function (e) { if (e.persisted) { edit(); showSaved(); } });

    amountInput.addEventListener("input", refreshQuote);
    meterField.addEventListener("input", refreshQuote);
    showSaved();
    refreshQuote();

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (fields.hidden) return;
      var data = Object.fromEntries(new FormData(form).entries());
      var order = { email: data.email, phone: data.phone, meterNumber: data.meterNumber, amountNaira: Number(data.amount) };
      if (data.disco) { order.disco = data.disco; order.type = data.type; }
      submit.disabled = true;
      setMessage(msg, t("Checking the meter…"), "");
      api("/api/meters/check", { method: "POST", body: order })
        .then(function (check) { showReview(order, check); })
        .catch(function (err) { setMessage(msg, err.message, "bad"); })
        .then(function () { submit.disabled = false; });
    });
  }

  /* ------------------------------------------------------- generic API form */

  function initApiForms() {
    document.querySelectorAll("[data-api-form]").forEach(function (form) {
      var endpoint = form.getAttribute("data-api-form");
      var msg = form.querySelector("[data-msg]");
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (!form.reportValidity()) return;
        var button = form.querySelector('[type="submit"]');
        button.disabled = true;
        setMessage(msg, t("Sending…"), "");
        // The database keeps the record; the inbox copy is what the team reads. A
        // message counts as delivered when either one accepts it.
        var saved = api(endpoint, { method: "POST", body: jsonFromForm(form) });
        var mailed = sendToInbox(form);
        Promise.allSettled([saved, mailed]).then(function (r) {
          var dbOk = r[0].status === "fulfilled";
          var mailOk = r[1].status === "fulfilled" && r[1].value === true;
          var clientError = !dbOk && r[0].reason && r[0].reason.status >= 400 && r[0].reason.status < 500;
          if (clientError) {
            setMessage(msg, r[0].reason.message, "bad");
          } else if (dbOk || mailOk) {
            setMessage(msg, (dbOk && r[0].value.reply) || t("Thank you — your message has been sent. We reply within one working day."), "good");
            form.reset();
          } else {
            setMessage(msg, r[0].reason ? r[0].reason.message : FRIENDLY_ERROR, "bad");
          }
          button.disabled = false;
        });
      });
    });
  }

  /* ----------------------------------------------------- grid load estimator */

  function initGridEstimator() {
    var host = document.querySelector("[data-grid-estimator]");
    if (!host) return;
    var load = host.querySelector('[name="peakLoadKw"]');
    var out = host.querySelector("[data-estimate]");
    function render() {
      var kw = Number(load.value);
      var pv = Math.round(kw * 1.45);
      var storage = Math.round(kw * 3.2);
      var meterCount = Math.max(1, Math.round(kw / 1.8));
      var months = kw < 150 ? "8–12 weeks" : kw < 800 ? "4–6 months" : "7–10 months";
      host.querySelector("[data-load-label]").textContent = kw.toLocaleString(LOCALE) + " kW";
      out.innerHTML =
        '<div class="spec-row"><span class="k">' + t("PV array") + '</span><span class="v">' + pv.toLocaleString(LOCALE) + " kWp</span></div>" +
        '<div class="spec-row"><span class="k">' + t("Storage") + '</span><span class="v">' + storage.toLocaleString(LOCALE) + " kWh</span></div>" +
        '<div class="spec-row"><span class="k">' + t("Prepaid meters") + '</span><span class="v">' + meterCount.toLocaleString(LOCALE) + "</span></div>" +
        '<div class="spec-row"><span class="k">' + t("Build window") + '</span><span class="v">' + t(months) + "</span></div>";
      var hidden = host.querySelector('[name="storageKwh"]');
      if (hidden) hidden.value = storage;
      var meters = host.querySelector('[name="meterCount"]');
      if (meters) meters.value = meterCount;
      var window_ = host.querySelector('[name="buildWindow"]');
      if (window_) window_.value = months;
      // The slider and the request form share the peakLoadKw name, so mirror
      // the slider value onto the hidden field the form actually submits.
      host.querySelectorAll('input[type="hidden"][name="peakLoadKw"]').forEach(function (f) { f.value = kw; });
    }
    load.addEventListener("input", render);
    host.querySelectorAll("[data-chip-group] .chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        var group = chip.closest("[data-chip-group]");
        group.querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
        chip.setAttribute("aria-pressed", "true");
        var target = host.querySelector('[name="' + group.getAttribute("data-chip-group") + '"]');
        if (target) target.value = chip.getAttribute("data-value");
      });
    });
    render();
  }

  /* ------------------------------------------------------ meter registration */

  function initRegister() {
    var form = document.querySelector("[data-register-form]");
    if (!form) return;
    var msg = form.querySelector("[data-msg]");
    var done = document.querySelector("[data-register-done]");

    function invalid(field, text) {
      field.setAttribute("aria-invalid", "true");
      field.focus();
      setMessage(msg, text, "bad");
      return false;
    }

    function check() {
      form.querySelectorAll("[aria-invalid]").forEach(function (f) { f.removeAttribute("aria-invalid"); });
      var fields = form.querySelectorAll("[required]");
      for (var i = 0; i < fields.length; i++) {
        var f = fields[i];
        if (f.type === "checkbox" ? !f.checked : !String(f.value).trim()) {
          var label = form.querySelector('label[for="' + f.id + '"]');
          return invalid(f, f.type === "checkbox" ? t("Please confirm the details and consent to continue.") : t("Please fill in {0}.", label ? label.textContent.toLowerCase() : t("all required fields")));
        }
      }
      var meter = form.querySelector('[name="meterNumber"]');
      if (!/^\d{6,20}$/.test(meter.value.replace(/[\s-]/g, ""))) return invalid(meter, t("The meter number should be 6 to 20 digits."));
      var email = form.querySelector('[name="email"]');
      if (!/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(email.value.trim())) return invalid(email, t("Please enter a valid email address."));
      var phone = form.querySelector('[name="phone"]');
      if (phone.value.replace(/\D/g, "").length < 7) return invalid(phone, t("Please enter a valid phone number."));
      return true;
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!check()) return;
      var button = form.querySelector('[type="submit"]');
      var body = jsonFromForm(form);
      delete body.consent;
      button.disabled = true;
      setMessage(msg, t("Registering your meter…"), "");

      api("/api/meters/register", { method: "POST", body: body })
        .then(function (result) {
          // Only a registration the database accepted is emailed, so the signup
          // inbox never holds a meter that is not in the register.
          return sendToInbox(form, { reference: result.reference }).then(function () { return result; });
        })
        .then(function (result) {
          done.querySelector("[data-register-reply]").textContent = result.reply;
          done.querySelector("[data-register-ref]").textContent = result.reference;
          done.querySelector("[data-register-meter]").textContent = result.meter.meterNumber;
          form.hidden = true;
          done.hidden = false;
          done.focus();
          window.scrollTo({ top: done.getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" });
        })
        .catch(function (err) {
          button.disabled = false;
          setMessage(msg, err.message, "bad");
        });
    });
  }

  /* ---------------------------------------------------------- payment pages */

  // "Get help" under a receipt: one box, then a case number.
  function helpForm(after, reference) {
    if (document.querySelector("[data-help]")) return;
    var box = document.createElement("form");
    box.setAttribute("data-help", "");
    box.className = "card";
    box.style.marginTop = "22px";
    box.innerHTML =
      '<h3>Something wrong?</h3><p class="small">Tell us here. You get a case number straight away, and we reply by email within one working day.</p>' +
      '<div class="field"><label for="help-message">What went wrong?</label><textarea id="help-message" name="message" maxlength="2000" required></textarea></div>' +
      '<button class="btn" type="submit">Get help</button><div data-msg role="status" hidden></div>';
    after.insertAdjacentElement("afterend", box);
    box.addEventListener("submit", function (event) {
      event.preventDefault();
      var button = box.querySelector("button");
      var msg = box.querySelector("[data-msg]");
      button.disabled = true;
      setMessage(msg, "Sending…", "");
      api("/api/help", { method: "POST", body: { reference: reference, message: box.elements.message.value } })
        .then(function (r) {
          box.innerHTML = "<h3>We have your message</h3><p>Your case number is <b class=\"mono\">" + escapeHtml(r.caseNumber) + '</b>.</p><p class="small">' + escapeHtml(r.reply) + " Order " + escapeHtml(reference) + ".</p>";
        })
        .catch(function (err) { button.disabled = false; setMessage(msg, err.message, "bad"); });
    });
  }

  function initPaymentReturn() {
    var host = document.querySelector("[data-payment-return]");
    if (!host) return;
    var reference = new URLSearchParams(window.location.search).get("reference");
    var out = host.querySelector("[data-result]");
    var waits = 0, lost = 0;
    if (!reference) { out.innerHTML = '<p class="small">No payment reference in the link.</p>'; return; }

    function render(data) {
      lost = 0;
      helpForm(out, reference);
      if (data.status === "failed" || data.status === "expired") {
        out.innerHTML =
          '<p class="tiny">Reference</p><p class="mono">' + escapeHtml(reference) + "</p>" +
          '<div class="msg bad">' + (data.status === "expired" ? "This payment page expired before it was paid. No money was taken." : (data.bill ? "The payment didn't go through. Nothing was bought." : "The payment didn't go through. No units were issued.")) +
          ' <a href="' + (data.bill ? "/bills#" + encodeURIComponent(data.bill.kind) : "/meter#topup") + '">Try again</a></div>';
        return;
      }
      if (data.status !== "paid") {
        out.innerHTML =
          '<p class="tiny">Reference</p><p class="mono">' + escapeHtml(reference) + "</p>" +
          '<div class="msg">Payment is still pending. This page refreshes itself every few seconds.</div>';
        setTimeout(poll, 4000);
        return;
      }
      var bought = data.disco || data.bill;
      if (bought && ["refund-due", "refunding", "refunded"].indexOf(bought.state) >= 0) return renderReturned(data, bought);
      if (data.disco) return renderDisco(data);
      if (data.bill) return renderBill(data);
      var sent = Boolean(data.token && data.token.status === "delivered");
      // The meter can take a few seconds to accept the units, so look again for a while.
      if (!sent && waits++ < 6) setTimeout(poll, 4000);
      out.innerHTML =
        '<div class="badge"><span class="dot"></span>Payment confirmed</div>' +
        '<div class="readout" style="margin:18px 0 10px"><b>' + kwh(data.order.unitsKwhMilli) + "</b><span>" + (sent ? "credited" : "bought") + '</span></div>' +
        '<div class="spec-row"><span class="k">Reference</span><span class="v mono">' + escapeHtml(data.order.reference) + "</span></div>" +
        '<div class="spec-row"><span class="k">Amount</span><span class="v">' + naira(data.order.amountKobo) + "</span></div>" +
        '<div class="spec-row"><span class="k">Meter</span><span class="v mono">' + escapeHtml(data.order.meterNumber || "—") + "</span></div>" +
        '<div class="spec-row"><span class="k">Delivery</span><span class="v"><span class="tag ' +
        (sent ? "ok" : "warn") + '">' + (sent ? "Sent to your meter" : "Waiting") + "</span></span></div>" +
        '<p class="small" style="margin-top:16px">' + (sent
          ? "Keep this reference in case you need help."
          : "Your payment is safe, but the units haven't reached your meter yet. Our team will credit it. For help, email info@enapoint.com with this reference.") + "</p>";
    }

    // Airtime, data, TV, internet and exam PINs.
    function renderBill(data) {
      var b = data.bill;
      var done = b.state === "delivered";
      var line = function (k, v, mono) { return v ? '<div class="spec-row"><span class="k">' + k + '</span><span class="v' + (mono ? " mono" : "") + '">' + escapeHtml(v) + "</span></div>" : ""; };
      if (!done && b.state !== "stuck" && waits++ < 60) setTimeout(poll, 5000);
      out.innerHTML =
        '<div class="badge"><span class="dot"></span>Payment confirmed</div>' +
        '<p style="margin:18px 0"><b>' + (done ? (b.pins.length ? "Your PIN is ready." : "Done. Your purchase is confirmed.") : b.state === "stuck" ? "Our team is checking this order." : '<span class="spinner"></span> Waiting for ' + escapeHtml(b.name) + "…") + "</b></p>" +
        b.pins.map(function (p) { return line("PIN", p.pin, true) + line("Serial number", p.serial, true); }).join("") +
        line("Service", b.name) + line("Plan", b.plan) + line("For", b.account, true) + line("Reference", data.order.reference, true) +
        '<div class="spec-row"><span class="k">Paid</span><span class="v">' + naira(data.order.amountKobo) + "</span></div>" +
        '<p class="small" style="margin-top:16px">' + (done ? "We also sent this to your email. If you paid in the ENA Point app, you can go back to it now."
          : "Your payment is safe and you don't need to pay again. We email you as soon as this is finished.") + "</p>";
    }

    // A Disco purchase: the token is the thing the customer came for, so it goes first.
    function renderDisco(data) {
      var d = data.disco;
      var done = d.state === "delivered";
      if (!done && d.state !== "stuck" && waits++ < 60) setTimeout(poll, 5000);
      out.innerHTML =
        '<div class="badge"><span class="dot"></span>Payment confirmed</div>' +
        (d.token
          ? '<p class="tiny" style="margin-top:18px">Your token</p><p class="mono token" data-token>' + escapeHtml(d.token) + '</p><button class="btn" type="button" data-copy>Copy the token</button>'
          : '<p style="margin:18px 0"><b>' + (done ? "Your electricity company has recorded the payment." : d.state === "stuck" ? "Our team is checking this order." : '<span class="spinner"></span> Getting your token…') + "</b></p>") +
        '<div class="spec-row"><span class="k">Reference</span><span class="v mono">' + escapeHtml(data.order.reference) + "</span></div>" +
        '<div class="spec-row"><span class="k">Paid</span><span class="v">' + naira(data.order.amountKobo) + "</span></div>" +
        (d.units ? '<div class="spec-row"><span class="k">Units</span><span class="v">' + escapeHtml(d.units) + " kWh</span></div>" : "") +
        '<div class="spec-row"><span class="k">Meter</span><span class="v mono">' + escapeHtml(data.order.meterNumber) + "</span></div>" +
        '<div class="spec-row"><span class="k">Name on the meter</span><span class="v">' + escapeHtml(d.holder) + "</span></div>" +
        '<div class="spec-row"><span class="k">Supplied by</span><span class="v">' + escapeHtml(d.name) + "</span></div>" +
        '<p class="small" style="margin-top:16px">' + (d.token
          ? "Type the 20 digits into your meter, then press Enter. We also sent the token to your email."
          : done ? "Keep this reference in case you need help."
          : "Your payment is safe and you don't need to pay again. We email you as soon as this is finished. You can close this page and open it again later.") + "</p>";
      var copy = out.querySelector("[data-copy]");
      if (copy) copy.addEventListener("click", function () {
        navigator.clipboard.writeText(d.token.replace(/\D/g, "")).then(function () { copy.textContent = "Copied"; }).catch(function () { copy.textContent = "Press and hold the token to copy it"; });
      });
    }

    // Paid but never delivered: the money goes back the way it came.
    function renderReturned(data, bought) {
      var sent = bought.state === "refunded", due = bought.state === "refund-due";
      if (!sent && waits++ < 6) setTimeout(poll, 10000);
      out.innerHTML =
        '<div class="badge"><span class="dot"></span>' + (due ? "Refund waiting for approval" : sent ? "Money sent back" : "Sending your money back") + "</div>" +
        '<p style="margin:18px 0"><b>We couldn\'t deliver this, so ' + (due ? "the full amount is owed back to you." : sent ? "we sent back the full amount." : "you get the full amount back.") + "</b></p>" +
        '<div class="spec-row"><span class="k">Amount</span><span class="v">' + naira(data.order.amountKobo) + "</span></div>" +
        '<div class="spec-row"><span class="k">Service</span><span class="v">' + escapeHtml(bought.name) + "</span></div>" +
        '<div class="spec-row"><span class="k">Reference</span><span class="v mono">' + escapeHtml(data.order.reference) + "</span></div>" +
        '<p class="small" style="margin-top:16px">' + (due ? "Our team has to approve the refund first. We email you when they have. Please don't pay again for this order."
          : "It goes back to the way you paid and can take up to 10 working days to show in your account. You don't need to do anything.") + "</p>";
    }

    function poll() {
      api("/api/payments/verify/" + encodeURIComponent(reference)).then(render).catch(function (err) {
        if (err.status === 404) {
          out.innerHTML = '<div class="msg bad">We couldn\'t find that payment reference. Check the link, or contact info@enapoint.com.</div>';
          return;
        }
        // A lost signal says nothing about the payment, so what is on the page stays and we keep asking.
        var note = out.querySelector("[data-lost]");
        if (!note) {
          note = document.createElement("div");
          note.className = "msg";
          note.setAttribute("data-lost", "");
          out.appendChild(note);
        }
        note.textContent = "We can't check this payment right now. We keep trying. If you've paid, don't pay again. Your order number is " + reference + ".";
        setTimeout(poll, Math.min(4000 + 1000 * lost++, 20000));
      });
    }
    out.innerHTML = '<p class="small"><span class="spinner"></span> Verifying the payment…</p>';
    poll();
  }

  function initPaymentSimulator() {
    var host = document.querySelector("[data-payment-simulate]");
    if (!host) return;
    var reference = new URLSearchParams(window.location.search).get("reference");
    var out = host.querySelector("[data-result]");
    var button = host.querySelector("[data-confirm-payment]");
    var refEl = host.querySelector("[data-reference]");
    if (refEl) refEl.textContent = reference || "—";
    if (!reference) { button.disabled = true; return; }

    button.addEventListener("click", function () {
      button.disabled = true;
      setMessage(out, "Settling…", "");
      api("/api/payments/simulate", { method: "POST", body: { reference: reference } })
        .then(function () { window.location.href = "/pay/return.html?reference=" + encodeURIComponent(reference); })
        .catch(function (err) {
          // Settling a simulated order is an operator action; say so plainly instead
          // of leaving a visitor with a bare "Authentication required".
          if (err.status === 401 || err.status === 403) {
            setMessage(out, "Only signed-in Enapoint staff can settle orders. Your order is saved under the reference above.", "");
            return;
          }
          button.disabled = false;
          setMessage(out, err.message, "bad");
        });
    });
  }

  /* -------------------------------------------------------------- bootstrap */

  window.ENA = { api: api, onSale: onSale, helpForm: helpForm, naira: naira, kwh: kwh, when: when, escapeHtml: escapeHtml, setMessage: setMessage };

  document.addEventListener("DOMContentLoaded", function () {
    initTheme();
    initNav();
    initStatus();
    initProducts();
    initSalesEnquiry();
    initUpdates();
    initUnitsCta();
    initTopup();
    initApiForms();
    initGridEstimator();
    initRegister();
    initPaymentReturn();
    initPaymentSimulator();
  });
})();
