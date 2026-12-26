import test from "node:test";
import assert from "node:assert/strict";
import { ago, amountOf, esc, groupMeter, merge, money, networkOf, orderState, phoneNumber, places, planLength, recents, sales, validMeter, withCommas } from "../web/js/logic.js";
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

test("phone numbers, networks and how long a plan lasts", () => {
  assert.deepEqual(["0803 111 2222", "+234 803 111 2222", "8031112222", "0123", ""].map(phoneNumber), ["08031112222", "08031112222", "08031112222", "", ""]);
  assert.deepEqual(["0803", "+234805111", "0802", "0909 1", "0700"].map(networkOf), ["MTN", "Glo", "Airtel", "T2", null]);
  assert.deepEqual(["100MB - 24 hrs", "25MB - 1Day", "6GB (7 Days)", "1.5GB - 30 days", "GOtv Lite (3 Months)", "Supa - monthly", "N100000 - 300GB"].map(planLength), ["Daily", "Daily", "Weekly", "Monthly", "Longer", "Monthly", "Other"]);
});

test("a bill is never shown as delivered before it is", () => {
  const bill = { kind: "airtime", name: "MTN airtime", pins: [] };
  assert.deepEqual([orderState({ status: "paid", bill: { ...bill, state: "buying" } })].map((s) => [s.tone, s.poll]), [["wait", true]]);
  assert.equal(orderState({ status: "paid", bill: { ...bill, state: "stuck" } }).label, "Being checked");
  assert.equal(orderState({ status: "paid", bill: { ...bill, state: "delivered" } }).title, "Airtime sent");
  for (const kind of ["bill", "disco"]) {
    assert.match(orderState({ status: "paid", [kind]: { state: "refund-due" } }).title, /waiting for approval/);
    assert.equal(orderState({ status: "paid", [kind]: { state: "refunding" } }).label, "Money coming back");
    assert.equal(orderState({ status: "paid", [kind]: { state: "refunded" } }).label, "Money sent back");
  }
});

test("'Buy again' offers each paid thing once, and only while it is on sale", () => {
  const o = (ref, again, paid = true) => ({ ref, again, paid });
  const orders = [o("a", { kind: "power", disco: "x", meterNumber: "1" }), o("b", { kind: "power", disco: "x", meterNumber: "1" }), o("c", { kind: "tv", service: "dstv", account: "2" }), o("d", { kind: "tv", service: "dstv", account: "3" }, false), o("e")];
  const bills = { kinds: [{ kind: "tv", services: [{ id: "dstv" }] }] }, discos = { list: [{ id: "x" }] };
  assert.deepEqual(recents(orders, { discos, bills }).map((x) => x.ref), ["a", "c"]);
  assert.deepEqual(recents(orders, { discos, bills: null }).map((x) => x.ref), ["a"]);
});

test("the amount on the home page is read as the customer meant it", () => {
  for (const [typed, naira] of [["7,500", 7500], ["₦7500", 7500], ["7500.00", 7500], ["", 0], ["abc", 0], ["0", 0]]) assert.equal(amountOf(typed), naira, typed);
  assert.equal(withCommas(33000000), "33,000,000");
});

test("the home page knows each meter once, the last used first, and only while its company is on sale", () => {
  const on = { ena: true, discos: { list: [{ id: "ikeja-electric", name: "Ikeja Electric" }] } };
  const power = (n, disco, paid = true) => ({ paid, again: { kind: "power", disco, type: "prepaid", meterNumber: n } });
  const known = { places: [{ disco: "ikeja-electric", type: "prepaid", number: "222222", label: "Shop" }],
    orders: [power("222222", "ikeja-electric"), power("333333", "eko-electric"), power("444444", "ikeja-electric", false), power("555555", "")], meters: [{ number: "555555", label: "Home" }, { number: "666666", label: "" }] };
  assert.deepEqual(places(known, on).map((p) => [p.number, p.supplier, p.label]), [["222222", "Ikeja Electric", "Shop"], ["555555", "ENA", "Home"], ["666666", "ENA", ""]]);
  assert.deepEqual(places(known, { ena: false, discos: null }), []);
});

test("two phones' lists: what each one added, renamed or removed survives", () => {
  const m = (number, label = "") => ({ number, label }), by = (x) => x.number;
  const base = [m("1", "Home"), m("2"), m("3")];
  assert.deepEqual(merge(base, [m("4", "Shop"), m("1", "House"), m("2")], [m("1", "Home"), m("3"), m("5", "Mum")], by), [m("4", "Shop"), m("1", "House"), m("5", "Mum")]);
  assert.deepEqual(merge([], [m("1")], [m("1", "Home")], by), [m("1", "Home")]); // the first time, a name wins over none
  assert.deepEqual(merge(["a"], ["a", "b"], ["c"]), ["b", "c"]);
});

test("an order from another phone never picks the meter or shows under Buy again", () => {
  const on = { ena: true, discos: null, bills: null };
  const theirs = { ref: "X", paid: true, elsewhere: true, again: { kind: "power", type: "prepaid", meterNumber: "999999" } };
  assert.deepEqual(places({ orders: [theirs], meters: [{ number: "111111", label: "Home" }] }, on).map((p) => p.number), ["111111"]);
  assert.deepEqual(recents([theirs], on), []);
});
