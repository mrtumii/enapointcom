/* /bills: electricity, airtime, data, TV, internet and exam PINs in one place.
   The server decides what is on sale and sets every price. The electricity form itself is in ena.js. */
(function () {
  "use strict";
  var ENA = window.ENA, esc = ENA.escapeHtml, naira = ENA.naira;

  var KINDS = {
    electricity: { name: "Electricity" },
    airtime: { name: "Airtime", ask: "Network" },
    data: { name: "Data", ask: "Network" },
    tv: { name: "TV", ask: "Which TV?" },
    internet: { name: "Internet", ask: "Provider" },
    exam: { name: "Exam PINs", ask: "Which PIN?" },
  };
  var ACCOUNTS = {
    phone: { label: "Phone number", attrs: 'type="tel" autocomplete="tel" maxlength="20" placeholder="0803 000 0000"', missing: "Enter a Nigerian phone number, such as 0803 000 0000." },
    card: { label: "Smartcard or IUC number", attrs: 'inputmode="numeric" autocomplete="off" maxlength="20"', missing: "Enter the smartcard or IUC number." },
    smile: { label: "Smile email or account number", attrs: 'autocomplete="off" autocapitalize="off" maxlength="120"', missing: "Enter the Smile email or account number." },
    jamb: { label: "JAMB profile code", attrs: 'inputmode="numeric" autocomplete="off" maxlength="14" placeholder="10 digits"', missing: "Enter the JAMB profile code." },
  };
  var AMOUNTS = [100, 200, 500, 1000, 2000, 5000];

  function phoneNumber(v) {
    var m = /^(?:\+?234|0)?([789]\d{9})$/.exec(String(v || "").replace(/[\s()-]/g, ""));
    return m ? "0" + m[1] : "";
  }
  function row(k, v) {
    return '<div class="spec-row"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + "</span></div>";
  }
  function field(name, label, attrs, value) {
    return '<div class="field"><label for="bl-' + name + '">' + esc(label) + '</label><input id="bl-' + name + '" name="' + name + '" value="' + esc(value || "") + '" ' + attrs + "></div>";
  }

  document.addEventListener("DOMContentLoaded", function () {
    var page = document.querySelector("[data-bills]");
    if (!page) return;
    var off = page.querySelector("[data-bills-off]");
    var on = page.querySelector("[data-bills-on]");
    var tabs = page.querySelector("[data-bill-tabs]");
    var electricity = page.querySelector("[data-bill-electricity]");
    var other = page.querySelector("[data-bill-other]");
    var shop = null;
    var order = {}; // what the customer has typed and chosen so far
    var turn = 0;   // answers that arrive after the customer moved on are dropped

    ENA.onSale().then(function (d) {
      var kinds = [];
      if (d && (d.discos || (d.topups && d.topups.provider !== "none"))) kinds.push("electricity");
      if (d && d.bills) d.bills.kinds.forEach(function (k) { kinds.push(k.kind); });
      if (!kinds.length) {
        off.textContent = d ? "We're getting ready to sell here. You can't buy yet, so please don't send money for a token or airtime."
          : "We couldn't load this page's prices. Check your connection and open the page again.";
        if (!d) off.className = "msg bad";
        return;
      }
      shop = d;
      off.hidden = true;
      on.hidden = false;
      tabs.innerHTML = kinds.map(function (k) { return '<button class="chip" type="button" data-kind="' + k + '">' + KINDS[k].name + "</button>"; }).join("");
      tabs.addEventListener("click", function (e) {
        var b = e.target.closest("[data-kind]");
        if (!b) return;
        history.replaceState(null, "", "#" + b.getAttribute("data-kind"));
        show(b.getAttribute("data-kind"));
      });
      function fromAddress() {
        var k = location.hash.slice(1);
        show(kinds.indexOf(k) < 0 ? kinds[0] : k);
      }
      window.addEventListener("hashchange", fromAddress);
      fromAddress();
    });

    function show(kind) {
      turn++;
      tabs.querySelectorAll("[data-kind]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-kind") === kind)); });
      electricity.hidden = kind !== "electricity";
      other.hidden = kind === "electricity";
      if (kind === "electricity") return;
      order = { kind: kind, email: order.email, phone: order.phone };
      start();
    }
    function services() {
      return shop.bills.kinds.filter(function (k) { return k.kind === order.kind; })[0].services;
    }
    function chosen() {
      var list = services();
      return list.filter(function (s) { return s.id === order.service; })[0] || (list.length === 1 ? list[0] : null);
    }

    /** Draws one step. */
    function draw(html, focus) {
      other.innerHTML = '<form class="card raised bill-form" novalidate>' + html + '<div class="msg" data-msg role="alert" hidden></div></form>';
      if (!focus) return;
      var form = other.firstChild;
      form.tabIndex = -1;
      form.focus({ preventScroll: true });
      if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ block: "start" });
    }
    function say(text, kind) { ENA.setMessage(other.querySelector("[data-msg]"), text, kind); }
    /** Runs one request with the buttons off, so a double tap can't order twice. */
    function busy(text, work) {
      var buttons = other.querySelectorAll("button"), mine = turn;
      buttons.forEach(function (b) { b.disabled = true; });
      say(text, "");
      work().then(function (next) { if (mine === turn) next(); }).catch(function (err) {
        if (mine !== turn) return;
        buttons.forEach(function (b) { b.disabled = false; });
        say(err.message, "bad");
      });
    }

    /* Step 1: which service, which number, how much. */
    function start(focus) {
      var s = chosen();
      var account = (s || services()[0]).account;
      var pick = '<fieldset><legend>' + KINDS[order.kind].ask + '</legend><div class="flex">' + services().map(function (x) {
        return '<button class="chip" type="button" data-service="' + esc(x.id) + '" aria-pressed="' + String(Boolean(s) && s.id === x.id) + '">' + esc(x.name) + "</button>";
      }).join("") + "</div></fieldset>";
      var a = ACCOUNTS[account];
      var custom = order.amount && AMOUNTS.indexOf(order.amount) < 0 ? String(order.amount) : "";
      draw("<h2>" + KINDS[order.kind].name + "</h2>" + pick + (a ? field("account", a.label, a.attrs, order.account) : "") +
        (order.kind === "airtime" ? '<fieldset><legend>Amount</legend><div class="flex">' + AMOUNTS.map(function (n) {
          return '<button class="chip" type="button" data-amount="' + n + '" aria-pressed="' + String(order.amount === n) + '">' + naira(n * 100) + "</button>";
        }).join("") + "</div></fieldset>" + field("other", "Or another amount (₦)", 'inputmode="numeric" autocomplete="off" placeholder="750"', custom) : "") +
        '<div class="field-row">' + field("email", "Email for the receipt", 'type="email" autocomplete="email" autocapitalize="off" placeholder="you@example.com"', order.email) +
        (account === "phone" ? "" : field("phone", "Your phone number", 'type="tel" autocomplete="tel" maxlength="20" placeholder="0803 000 0000"', order.phone)) + "</div>" +
        '<button class="btn" type="submit">' + (order.kind === "airtime" ? "Continue" : "See plans and prices") + '</button><p class="note">You check everything before you pay.</p>', focus);
      var form = other.firstChild;
      form.addEventListener("click", function (e) {
        var b = e.target.closest("[data-service], [data-amount]");
        if (!b) return;
        keep(form);
        if (b.hasAttribute("data-service")) {
          var before = (chosen() || services()[0]).account;
          order.service = b.getAttribute("data-service");
          if (chosen().account !== before) order.account = "";
        } else order.amount = Number(b.getAttribute("data-amount"));
        start();
        other.querySelector(b.hasAttribute("data-service") ? '[data-service][aria-pressed="true"]' : '[data-amount][aria-pressed="true"]').focus({ preventScroll: true });
      });
      form.addEventListener("submit", function (e) { e.preventDefault(); keep(form); next(); });
    }
    function keep(form) {
      ["account", "email", "phone"].forEach(function (n) { if (form.elements[n]) order[n] = form.elements[n].value.trim(); });
      if (form.elements.other && form.elements.other.value.trim()) order.amount = Number(form.elements.other.value.replace(/[₦,\s]/g, "")) || null;
      else if (order.amount && AMOUNTS.indexOf(order.amount) < 0) order.amount = null;
    }
    function next() {
      var s = chosen();
      if (!s) return say(order.kind === "airtime" || order.kind === "data" ? "Choose the network." : "Choose one first.", "bad");
      order.service = s.id;
      if (s.account === "none") order.account = "";
      else if (s.account === "phone") {
        if (!phoneNumber(order.account)) return say(ACCOUNTS.phone.missing, "bad");
        order.account = order.phone = phoneNumber(order.account);
      } else if (!order.account) return say(ACCOUNTS[s.account].missing, "bad");
      if (!/^[^@\s]+@[^@\s.]+\.[^@\s]+$/.test(order.email || "")) return say("Please enter a valid email address for your receipt.", "bad");
      if (!phoneNumber(order.phone)) return say("Please enter your phone number, such as 0803 000 0000.", "bad");
      if (order.kind === "airtime") {
        if (!order.amount || order.amount % 1) return say("Choose an amount, or type one in whole naira.", "bad");
        return check({ amountNaira: order.amount });
      }
      busy("Getting the plans and prices…", function () {
        return Promise.all([
          ENA.api("/api/bills/plans?service=" + encodeURIComponent(s.id)),
          order.kind === "tv" ? ENA.api("/api/bills/check", { method: "POST", body: { service: s.id, account: order.account, find: true } }) : null,
        ]).then(function (r) { return function () { plans(s, r[0].plans, r[1]); }; });
      });
    }

    /* Step 2, for everything except airtime: which plan. */
    function plans(s, list, found) {
      var due = found && found.renewal;
      function item(code, name, kobo, note) {
        return '<li><button type="button" data-plan="' + esc(code) + '"><span>' + esc(name) + (note ? "<small>" + esc(note) + "</small>" : "") + "</span><b>" + naira(kobo) + "</b></button></li>";
      }
      draw("<h2>" + esc(s.name) + "</h2>" + (found && found.holder ? row("Name", found.holder) + row("Number", order.account) : "") +
        (due ? '<h3>Renew what you have</h3><ul class="plan-list">' + item("", due.name, due.kobo, "Keeps the same package") + "</ul><h3>Or change package</h3>" : "") +
        (list.length > 12 ? field("find", "Find a plan", 'type="search" autocomplete="off" placeholder="30 days, 2GB, 1000"', "") : "") +
        (list.length ? '<ul class="plan-list" data-plans>' + list.map(function (p) { return item(p.code, p.name, p.kobo); }).join("") + "</ul>" : "<p>The provider has no plans today. Please try again later.</p>") +
        '<button class="btn ghost" type="button" data-back>Back</button>', true);
      var form = other.firstChild;
      var search = form.elements.find;
      if (search) search.addEventListener("input", function () {
        var words = search.value.toLowerCase().replace(/,/g, "").split(/\s+/);
        form.querySelectorAll("[data-plans] li").forEach(function (li) {
          var text = li.textContent.toLowerCase().replace(/,/g, "");
          li.hidden = !words.every(function (w) { return text.indexOf(w) >= 0; });
        });
      });
      form.addEventListener("submit", function (e) { e.preventDefault(); });
      form.addEventListener("click", function (e) {
        if (e.target.closest("[data-back]")) return start(true);
        var b = e.target.closest("[data-plan]");
        if (b) check(b.getAttribute("data-plan") ? { plan: b.getAttribute("data-plan") } : { renew: true });
      });
    }

    /* Last step: what it is, who it is for and what it costs, all from the server. */
    function check(choice) {
      busy("Checking the price…", function () {
        return ENA.api("/api/bills/check", { method: "POST", body: Object.assign({ service: order.service, account: order.account }, choice) })
          .then(function (q) { return function () { review(q, choice); }; });
      });
    }
    function review(q, choice) {
      var sent = order.kind === "airtime" || order.kind === "data";
      draw("<h2>Check before you pay</h2>" + row("You're buying", q.title) + (q.plan ? row("Plan", q.plan) : "") +
        (q.account ? row(sent ? "Phone number" : "Number", q.account) : "") + (q.holder ? row("Name", q.holder) : "") +
        row("Price", naira(q.amountKobo)) + row("Service charge", q.serviceChargeKobo ? naira(q.serviceChargeKobo) : "Free") +
        row("Receipt goes to", order.email) + row("You pay", naira(q.totalKobo)) +
        '<p class="note" style="margin-bottom:16px">' + (sent ? "Check the number. Nobody can take airtime or data back once it is sent."
          : q.holder ? "Not the right name? Go back and check the number." : order.kind === "exam" ? "PINs can't be returned once they are issued." : "Check the number before you pay.") + "</p>" +
        '<button class="btn" type="submit">Pay ' + naira(q.totalKobo) + '</button><button class="btn ghost" type="button" data-back>Change something</button>', true);
      var form = other.firstChild;
      form.querySelector("[data-back]").addEventListener("click", function () { start(true); });
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        if (form.querySelector('[type="submit"]').disabled) return;
        busy("Opening the payment page…", function () {
          return ENA.api("/api/bills/initialize", { method: "POST", body: Object.assign({ service: order.service, account: order.account, email: order.email, phone: order.phone, totalKobo: q.totalKobo }, choice) })
            .then(function (r) { return function () { window.location.href = r.authorizationUrl; }; });
        });
      });
    }

    // Back from the payment page with the browser's Back button: the form must work again.
    window.addEventListener("pageshow", function (e) { if (e.persisted && shop && !other.hidden) start(); });
  });
})();
