/*
 * Enapoint meter top-up widget for www.enapoint.com
 *
 *   <div id="ena-topup" data-api="https://api.enapoint.com"></div>
 *   <script src="https://api.enapoint.com/widget/topup-widget.js" defer></script>
 *
 * Shows a meter's balance and power status, quotes kWh for an amount, and sends
 * the customer to Paystack (NGN) or Stripe (USD) checkout.
 */
(function () {
  var root = document.getElementById('ena-topup');
  if (!root) return;
  var api = (root.getAttribute('data-api') || '').replace(/\/+$/, '');

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text) e.textContent = text;
    return e;
  }
  function call(method, path, body) {
    return fetch(api + '/api/public' + path, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (j.success !== '1') throw new Error(j.errorMsg || 'Request failed');
      return j.data;
    });
  }

  var style = el('style');
  style.textContent =
    '.ena-w{font:16px/1.4 system-ui,sans-serif;max-width:420px;padding:20px;border:1px solid #d9d4c7;border-radius:12px;background:#fffdf7;color:#14262b}' +
    '.ena-w label{display:block;margin:12px 0 4px;font-weight:600}' +
    '.ena-w input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #bfb9aa;border-radius:8px;font:inherit}' +
    '.ena-w button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:8px;background:#10282c;color:#f6f4ec;font:inherit;font-weight:600;cursor:pointer}' +
    '.ena-w button[disabled]{opacity:.5;cursor:default}' +
    '.ena-w .st{margin-top:12px;padding:12px;border-radius:8px;background:#f2ede0}' +
    '.ena-w .err{color:#a1260d;margin-top:10px}';
  document.head.appendChild(style);

  var box = el('form', { class: 'ena-w', novalidate: '' });
  var meterIn = el('input', { id: 'ena-meter', inputmode: 'numeric', autocomplete: 'off', required: '' });
  var amountIn = el('input', { id: 'ena-amount', type: 'number', min: '1', step: '1', required: '' });
  var emailIn = el('input', { id: 'ena-email', type: 'email', autocomplete: 'email', required: '' });
  var status = el('div', { class: 'st', 'aria-live': 'polite' });
  var err = el('div', { class: 'err', role: 'alert' });
  var btn = el('button', { type: 'submit' }, 'Continue to payment');
  status.hidden = true;

  box.appendChild(el('label', { for: 'ena-meter' }, 'Meter number'));
  box.appendChild(meterIn);
  box.appendChild(status);
  box.appendChild(el('label', { for: 'ena-amount' }, 'Amount'));
  box.appendChild(amountIn);
  box.appendChild(el('label', { for: 'ena-email' }, 'Email for the receipt'));
  box.appendChild(emailIn);
  box.appendChild(btn);
  box.appendChild(err);
  root.appendChild(box);

  var meter = null;
  function lookup() {
    err.textContent = '';
    var n = meterIn.value.replace(/\s+/g, '');
    if (!n) return;
    call('GET', '/meters/' + encodeURIComponent(n)).then(function (m) {
      meter = m;
      status.hidden = false;
      status.textContent = 'Balance: ' + Number(m.balance_kwh).toFixed(1) + ' kWh · Power ' +
        (m.power === 'on' ? 'on' : m.power === 'off' ? 'off' : 'status unknown') +
        (m.online ? '' : ' · meter offline (credit will apply when it reconnects)') +
        ' · Tariff ' + m.currency + ' ' + m.tariff_per_kwh + '/kWh';
      quote();
    }).catch(function (e) { meter = null; status.hidden = true; err.textContent = e.message; });
  }
  function quote() {
    if (!meter || !(Number(amountIn.value) > 0)) return;
    btn.textContent = 'Pay ' + meter.currency + ' ' + Number(amountIn.value).toLocaleString() + ' for ' +
      (Number(amountIn.value) / meter.tariff_per_kwh).toFixed(2) + ' kWh';
  }
  meterIn.addEventListener('change', lookup);
  amountIn.addEventListener('input', quote);

  box.addEventListener('submit', function (ev) {
    ev.preventDefault();
    err.textContent = '';
    if (!meter) { lookup(); return; }
    btn.disabled = true;
    call('POST', '/topups', { meter: meterIn.value.replace(/\s+/g, ''), amount: Number(amountIn.value), email: emailIn.value })
      .then(function (t) {
        if (t.checkoutUrl) window.location.assign(t.checkoutUrl);
        else { err.textContent = 'Payment reference ' + t.reference + ' created. Checkout is not configured yet.'; btn.disabled = false; }
      })
      .catch(function (e) { err.textContent = e.message; btn.disabled = false; });
  });
})();
