# Step 34 - Workspace subscriptions

Each workspace has its own plan, usage and payment history. Only the owner can view billing or make changes. This implementation uses Razorpay Subscriptions with hosted Checkout. The demo works offline with local MongoDB and the existing development setup.

## Try the demo

1. Follow the [local startup guide](../client/README.md). The development default is `BILLING_MODE=demo`. If you change server settings, restart the server.
2. Sign in as a workspace owner and open **Billing** in the sidebar. Check for the demo banner.
3. Choose **Pro** and select **Activate demo**. Reload the page to confirm you still have Pro.
4. Ask a question in **Knowledge base** and reopen **Billing**. The staff counter increases by one.
5. Select **Cancel subscription** and confirm. Free limits return immediately. Usage and the simulated payment remain visible. Try Enterprise or switch workspaces to check isolation.

A demo lasts 30 days and never renews. Each billing mode has separate records. An unset mode defaults to `off` in production. Explicit `demo` allows simulated upgrades, including in a deployed portfolio demo. Choose `off` for Free access only.

## Sample pricing and limits

| Workspace plan | Monthly price | Staff AI requests | Chatbot questions |
| --- | ---: | ---: | ---: |
| Free | INR 0 | 50 | 100 |
| Pro | INR 999 | 1,000 | 2,500 |
| Enterprise | INR 3,999 | 10,000 | 25,000 |

The server defines these editable defaults in [entitlements.ts](src/services/entitlements.ts). Amounts use integer paise. Update the matching Razorpay plan IDs before using a changed price. Existing subscriptions retain their original amount.

- Usage resets at midnight UTC on the first day of each calendar month, independently of the payment date. A plan change preserves the current month's counters.
- Staff requests include knowledge base questions and reply suggestions. A request counts when it starts, including local answers and fallbacks. At the limit, the API returns HTTP 429 with `PLAN_LIMIT`.
- Chatbot questions use their own counter. After the limit, a new question opens a support ticket. Explicit human handoff skips the AI counter. Ticket creation and ordinary support conversations remain available.

## Connect Razorpay test mode

1. Create two monthly plans in the Razorpay test account. Set the interval to 1 and use INR 999 for Pro and INR 3,999 for Enterprise. The server checks these amounts as 99900 and 399900 paise respectively.
2. Configure a test webhook pointing to the publicly reachable HTTPS backend at `/api/billing/razorpay/webhook`. Choose a separate signing secret. Enable subscription events for authentication, activation, charges, pending, halted, paused, resumed, cancelled, completed and updated states. Include `subscription.charged` for renewal history.
3. Set the following variables in the server environment. Replace every placeholder. Keep secrets out of Git, client code and logs.

```dotenv
BILLING_MODE=test
RAZORPAY_KEY_ID=rzp_test_REPLACE
RAZORPAY_KEY_SECRET=replace-with-test-api-secret
RAZORPAY_WEBHOOK_SECRET=replace-with-distinct-webhook-secret
RAZORPAY_PRO_PLAN_ID=plan_PRO
RAZORPAY_ENTERPRISE_PLAN_ID=plan_ENTERPRISE
```

4. Restart the server. Check that Billing shows **Razorpay test mode**. Choose Pro and close the checkout. Resume it and authorize using Razorpay's test payment details. Verify the status and latest payment against the test dashboard. Use **Refresh billing** if authorization or activation is still pending.
5. Check webhook delivery, renewal history and cycle-end cancellation. Replay a test event and verify that it adds no duplicate payment. Test a failed renewal and recovery before considering live use.

For live payments, configure a separate production environment with `BILLING_MODE=live`, live keys, matching live plan IDs and a live webhook. Changing modes never cancels existing provider subscriptions. Keep the original environment and webhook operating while it has outstanding subscriptions.

## Lifecycle and scope

- The server reserves one open subscription per workspace and mode. Checkout uses one unit and up to 12 monthly payments. The initial authorization window is 24 hours. Cancel an unfinished checkout or refresh after it expires.
- The server verifies the Checkout signature using the saved subscription ID and checks the captured payment. The webhook handler verifies the raw body with the webhook secret, tracks recent event IDs and deduplicates payment IDs. It fetches the current subscription to reconcile late events.
- A paid allowance requires an active subscription with a payment and a future cycle end. Pending, halted and expired access falls back to Free. Refresh reconciles status. Renewal receipts depend on successful webhook delivery.
- An active Razorpay subscription cancels at cycle end. Other open states request immediate cancellation. Cancel first and wait for the subscription to close before changing paid plans. No proration or automatic refunds are implemented.
- The owner sees up to 12 recent captures. This history does not issue tax invoices. For production, review pricing, taxes, refunds and webhook delivery monitoring with the business owner.

## HTTP routes

Owner endpoints use the existing bearer token under `/api/organizations/:organizationId/billing`. POST bodies use JSON.

| Method | Suffix | Request |
| --- | --- | --- |
| GET | Root | Read mode, plans, usage, subscription and payments |
| POST | `/checkout` | Send `{"plan":"pro"}` or `{"plan":"enterprise"}` |
| POST | `/verify` | Send `razorpay_payment_id`, `razorpay_subscription_id` and `razorpay_signature` |
| POST | `/refresh` | Send `{}` to check provider status |
| POST | `/cancel` | Send the current subscription's `id` and `status` |

The separate webhook endpoint accepts POST with the original JSON bytes and the `X-Razorpay-Signature` and `x-razorpay-event-id` headers.

## Verify locally

From the server folder run `npm test`, `npm run build` and `npm run test:db` with mongod on PATH. From the client folder run `npm test` and `npm run build`. The automated billing tests simulate Razorpay. No payment account is required.

See [Razorpay Subscriptions](https://razorpay.com/docs/payments/subscriptions/) and [webhook validation](https://razorpay.com/docs/webhooks/validate-test/) when configuring a merchant account.
