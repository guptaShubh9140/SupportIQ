import assert from "node:assert/strict";
import test from "node:test";
import { billingApi, purchase } from "../src/dashboard/billingApi.ts";

test("demo checkout sends only a plan and skips the external script", async () => {
  const api = billingApi({ request: async (...args) => {
    assert.deepEqual(args, ["/org/billing/checkout", "POST", { plan: "pro" }]);
    return { demo: true };
  } }, "org");
  assert.match(await purchase(api, { mode: "demo" }, "pro"), /No money/);
});

test("checkout uses the selected mode and verifies only expected payment fields", async t => {
  const proof = { razorpay_payment_id: "pay_a", razorpay_subscription_id: "sub_a", razorpay_signature: "signature" };
  const calls = [];
  const api = billingApi({ request: async (...args) => {
    calls.push(args);
    return { demo: false, keyId: "rzp_test_abc", subscriptionId: "sub_a" };
  } }, "org");
  await assert.rejects(purchase(api, { mode: "live" }, "pro"), /mode changed/);
  const info = { mode: "test", plans: { pro: { name: "Pro" } } };
  let dismiss = false;
  globalThis.window = { Razorpay: class {
    constructor(opts) { this.open = () => {
      assert.equal(opts.subscription_id, "sub_a");
      if (dismiss) opts.modal.ondismiss();
      else opts.handler({ ...proof, extra: true });
    }; }
  } };
  t.after(() => { delete globalThis.window; });
  await purchase(api, info, "pro");
  assert.deepEqual(calls.at(-1), ["/org/billing/verify", "POST", proof]);
  dismiss = true;
  assert.match(await purchase(api, info, "pro"), /closed/);
  assert.equal(calls.at(-1)[0], "/org/billing/checkout");
});
