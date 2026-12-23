import test from "node:test";
import assert from "node:assert/strict";
import { ago, esc, groupMeter, money, orderState, sales, validMeter } from "../web/js/logic.js";
import { payUrl } from "../web/js/native.js";

test("units are only for sale when the website's server says so", () => {
  assert.equal(sales(null).any, false);
  assert.equal(sales({ topups: { provider: "none" }, discos: null }).any, false);
  assert.equal(sales({ topups: { provider: "paystack" }, discos: null }).ena, true);
  assert.equal(sales({ topups: { provider: "none" }, discos: { list: [{ id: "x" }] } }).ena, false);
});

test("complaint 1: paid is never shown as delivered until the meter has the units", () => {
  const waiting = orderState({ status: "paid", token: { status: "queued" } });
  assert.equal(waiting.tone, "wait");
  assert.equal(waiting.poll, true);
  assert.equal(orderState({ status: "paid", token: { status: "delivered" } }).label, "Sent to your meter");
  assert.equal(orderState({ status: "pending" }).tone, "wait");
  assert.equal(orderState({ status: "processing" }).canPay, false);
  assert.equal(orderState({ status: "failed" }).tone, "bad");
});

test("a Disco token shows only once the supplier delivered it", () => {
  assert.equal(orderState({ status: "paid", disco: { state: "buying" } }).poll, true);
  assert.equal(orderState({ status: "paid", disco: { state: "stuck" } }).label, "Being checked");
  assert.equal(orderState({ status: "paid", disco: { state: "delivered", token: "1" } }).label, "Token ready");
});

test("the app opens payment pages only at Paystack, Stripe or Enapoint, over https", () => {
  assert.ok(payUrl("https://checkout.paystack.com/abc"));
  assert.ok(payUrl("https://checkout.stripe.com/c/pay/cs_1"));
  assert.equal(payUrl("/pay/confirm.html?reference=A"), "https://www.enapoint.com/pay/confirm.html?reference=A");
  for (const bad of ["http://checkout.paystack.com/a", "https://checkout.paystack.com.evil.test/a", "javascript:alert(1)", "https://user@evil.test/"]) assert.equal(payUrl(bad), null);
});

test("small helpers", () => {
  assert.equal(money(510050), "₦5,100.50");
  assert.equal(money(52400, "USD"), "$524");
  assert.equal(groupMeter("45128890231"), "4512 8890 231");
  assert.equal(validMeter("4512 8890-231"), true);
  assert.equal(esc(`<img onerror="x">`), "&lt;img onerror=&quot;x&quot;&gt;");
  assert.equal(ago(new Date(0).toISOString(), 5 * 60000), "5 min ago");
});
