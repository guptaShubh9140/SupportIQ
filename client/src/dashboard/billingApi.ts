import type { WorkspaceApi } from "../workspaces/api";

export type Paid = "pro" | "enterprise";
type Tier = "free" | Paid;
type Plan = { name: string; amount: number; staff: number; chat: number };
export type BillingInfo = {
  plans: Record<Tier, Plan>;
  mode: "demo" | "off" | "test" | "live";
  cycles: number;
  plan: Tier;
  subscription: null | {
    id?: string; plan: Paid; status: string; cancelAtEnd: boolean;
    currentEnd?: string | null; paidCount: number; amount: number;
  };
  usage: { staff: number; chat: number; resetAt: string };
  receipts: { plan: Paid; amount: number; paymentId: string; paidAt: string }[];
};
type Checkout = { demo: true } | { demo: false; keyId: string; subscriptionId: string };
type Proof = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };

export function billingApi(client: WorkspaceApi, orgId: string) {
  const path = "/" + orgId + "/billing";
  return {
    load: () => client.request<BillingInfo>(path),
    start: (plan: Paid) => client.request<Checkout>(path + "/checkout", "POST", { plan }),
    refresh: () => client.request<void>(path + "/refresh", "POST", {}),
    cancel: (id: string, status: string) => client.request<void>(path + "/cancel", "POST", { id, status }),
    verify: ({ razorpay_payment_id, razorpay_subscription_id, razorpay_signature }: Proof) =>
      client.request<void>(path + "/verify", "POST", { razorpay_payment_id, razorpay_subscription_id, razorpay_signature }),
  };
}

type Options = {
  key: string; subscription_id: string; name: string; description: string;
  handler: (proof: Proof) => void; modal: { ondismiss: () => void };
};
declare global {
  interface Window { Razorpay?: new (options: Options) => { open: () => void } }
}

async function loadCheckout() {
  if (!window.Razorpay) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      const fail = () => {
        window.clearTimeout(timer);
        script.remove();
        reject(new Error("Could not load Razorpay. Check your connection and resume checkout."));
      };
      const timer = window.setTimeout(fail, 15000);
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => { window.clearTimeout(timer); resolve(); };
      script.onerror = fail;
      document.head.append(script);
    });
  }
  if (!window.Razorpay) throw new Error("Checkout is unavailable. Please resume later.");
  return window.Razorpay;
}

export async function purchase(api: ReturnType<typeof billingApi>, info: BillingInfo, plan: Paid) {
  const result = await api.start(plan);
  if (result.demo) return "Demo plan activated. No money was charged.";
  if (!["test", "live"].includes(info.mode) || !result.keyId.startsWith("rzp_" + info.mode + "_")) {
    throw new Error("Billing mode changed. Refresh before continuing.");
  }
  const Checkout = await loadCheckout();
  const proof = await new Promise<Proof | null>(resolve => {
    new Checkout({
      key: result.keyId, subscription_id: result.subscriptionId, name: "SupportIQ",
      description: info.plans[plan].name + " monthly subscription",
      handler: resolve, modal: { ondismiss: () => resolve(null) },
    }).open();
  });
  if (!proof) return "Checkout closed. You can resume or cancel the pending checkout.";
  if (proof.razorpay_subscription_id !== result.subscriptionId) throw new Error("Unexpected subscription. Refresh billing.");
  await api.verify(proof);
  return "Payment verified. Access updates when Razorpay confirms activation.";
}
