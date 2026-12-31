# SupportIQ demo walkthrough

Use this three-minute walkthrough to show how one customer request moves through the product. [Start the isolated demo](../README.md#run-the-local-demo). The screenshots below show synthetic records.

## 1. Open the ticket in two profiles

Open [the demo](http://127.0.0.1:4177) and click **Try the demo**. Use two different browser profiles or one regular and one private window. Tabs within one profile share a refresh cookie.

| Role | Starting view | What to demonstrate |
| --- | --- | --- |
| Support agent | My tickets | Review a suggested reply, send it and resolve the request. |
| Customer | My requests | See only public messages and rate the resolution. |
| Workspace owner | Overview | Inspect assignment rules, SLA targets, the team and CSAT. |
| Platform admin | Platform overview | Check the demo billing mode, audit history and system health. |

Choose **Support agent** in the first profile and **Customer** in the second. Open **Where can I download my invoice?** on both sides. Point out the private note that appears only for the agent. The dashboard uses actual API responses from the temporary database. The landing page ticket is a separate interactive example.

## 2. Review an answer and send it

In the agent view, select **Suggest reply**. Open the citation for **Download an invoice**. Compare the source with the reply, then choose **Use draft**. Edit it if desired and select **Send reply**. Watch the customer view update without a refresh.

![An agent reviewing an invoice article before sending the reply](screenshots/ticket.png)

## 3. Resolve and measure the result

Choose **Change status**, set **Resolved** and save. In the customer view, select a star rating, add a short comment and submit it. Reload the request to see its receipt.

Sign out through the agent profile menu. Choose **Workspace owner**, open **Analytics**, then **Customer satisfaction**. Find the new comment under **Recent feedback**. A 4 or 5 counts as satisfied. The sentiment estimate uses the comment text independently.

![CSAT distribution, daily satisfaction, resolver scores and comment sentiment](screenshots/feedback.png)

## 4. Show why the ticket went to that agent

Open **Automations**. The invoice rule assigns unclaimed requests and sets high priority unless a staff member chose a priority. Open **Execution history** to see the rule version and reminder. The worker rechecks eligibility at delivery time, so a resolved request can still show a scheduled reminder until its due-time check.

For a fresh example, create a customer request with the subject **Refund for a duplicate payment**. An agent can also try **Knowledge base** or the customer can ask the portal chat how to download an invoice.

## Environment and reset

The launcher creates four temporary accounts, a sample Pro subscription, 58 tickets, five articles and one routing rule. All sample data is fictional. The launcher embeds throwaway sign-in details only in its local page. It uses the normal authentication API. Anyone with access to that page can sign in as any sample role. Do not expose it through a tunnel, deploy it or enter sensitive data.

Stop the process with Ctrl+C. Restart to reset the dataset. If the port is occupied, set `DEMO_PORT` to another unused high port before launching. Use the printed 127.0.0.1 address. Reload old tabs after a restart to obtain fresh demo credentials.

The [browser test](../e2e/portfolio.mjs) uses a separate database. To regenerate the four screenshots after building the client and installing the e2e dependencies, run `node e2e/portfolio.mjs --screenshots` from the repository root.
