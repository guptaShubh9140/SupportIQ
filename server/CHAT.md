# Step 33 - Support chatbot and embeddable widget

## Local demo

Start SupportIQ as usual with the client and API running. The widget starts disabled for every workspace. Owners and admins can configure it.

1. Open **Knowledge base > New article**. Set the title to **Invoice downloads** and enter **Open Billing and choose Download invoice to get a receipt.** Check **Allow public chat to answer from this article when published**, then publish. For existing articles open Edit article, check the same box and save.
2. Open **Knowledge base > Chat widget**. Enable public and portal chat, choose a welcome message and save.
3. Choose **Open guest chat**. Ask **How do I download my invoice?** Check the displayed source title. In local mode this is an exact excerpt from the article.
4. Ask **Why was my subscription cancelled twice?** with no matching article, or select **Talk to a person**. This creates a real ticket in the workspace. Use a test workspace for demos.
5. In **All tickets**, find the new request. Reply as the owner, admin or assigned agent. The visitor sees public replies and can download their attachments. An internal note stays private.
6. For a signed-in handoff, open the customer portal for this workspace and select **Chat with us**. The ticket also appears in **My requests**.

## Embed in a website

Use **Copy code** in Chat widget settings. Put the generated script before the website's closing body tag. A sample with placeholder values follows.

```html
<script async src="https://desk.example.org/supportiq-widget.js" data-workspace="YOUR_WORKSPACE_ID"></script>
```

The loader creates an isolated launcher and embeds the chat page from the script's own origin. The public workspace ID identifies the inbox. Never put an API key, JWT or chat token in the snippet. For a public deployment, use the public HTTPS client origin. Serve both chat.html and supportiq-widget.js from the built client before any SPA rewrite and proxy /api to the API server. Ensure the hosting site's script and frame policies allow that origin. Configure framing for the chat page separately from the rest of the dashboard.

## Access and retention

- Website visitors get a random guest credential scoped to the chat and workspace. Signed-in portal chats also require the original account. Chat tokens are kept in session storage when available, with an in-memory fallback. Guests should keep the tab open. Reload recovery depends on the browser permitting storage and passing the embedding origin.
- The browser sends the credential in a header. Only its digest is stored on the server. The server checks expiration on every chat read and write. Sessions expire 24 hours after creation. MongoDB removes expired session records asynchronously.
- The widget retains the latest 20 assistant exchanges. An unanswered question or explicit human request opens one ticket with the latest question and up to 8,900 characters of earlier chat. Classification, SLA tracking, notifications and ticket persistence follow the existing support workflow.
- Once handed off, messages use the ticket thread. The widget checks for replies every five seconds while visible and shows the last 100 public replies. Guests have no email address or account link. They cannot recover the conversation from another device. Signed-in customers can still access their portal tickets after chat expiry.
- Disabling chat blocks widget access and new chat messages, including existing guest sessions. Tickets already created and their messages remain in the workspace. Re-enabling before expiry allows the same session to resume.
- Public chat is available to anyone with the workspace ID while enabled. The current limits allow eight new sessions and twenty message submissions per minute per IP, in addition to the global API limit. For a public launch, set proxy forwarding correctly, review privacy and retention requirements, monitor abuse and set provider spending limits.

## Answer generation

Only published articles explicitly approved for public chat are eligible. Moving one to drafts clears that permission. With the default local setting, the assistant retrieves matching text and identifies the source article. It escalates when it finds no suitable passage. Write customer-facing instructions and keep confidential material out of approved articles.

For semantic retrieval and generated answers, see [KNOWLEDGE.md](KNOWLEDGE.md). OpenAI mode can send approved article text and the current visitor question to the provider. It does not send earlier chat exchanges or private notes as context for the widget. Each question is searched independently. If generation fails, a matching approved excerpt can still be shown. Citations do not guarantee factual accuracy.

## Verification

Run `npm run build` and `npm test` in each project. From the server directory with mongod on PATH, run `node --import tsx --import ./test/setup-env.ts --test test/chat.integration.ts`. This uses temporary database records and simulated provider responses.
