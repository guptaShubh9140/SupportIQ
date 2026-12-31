# Step 19 - Reply suggestions

Step 32 adds [workspace knowledge retrieval](KNOWLEDGE.md) before the original drafting flow. If a published article matches, the suggestion can include an exact excerpt or a generated answer and source passages. To test the original fallback, use a workspace with no published articles.

## Try it locally

Start the server as usual. In Postman, set ticket to http://localhost:5000/api/organizations/{{organizationId}}/tickets/{{ticketId}} and use a Bearer access token for the owner, an admin or the assigned agent. Choose a ticket that is open for replies.

1. POST {{ticket}}/suggest-reply with Content-Type application/json and the following body.

```json
{ "tone": "empathetic" }
```

2. Read data.suggestion.body. Check data.suggestion.source for template or openai. An empty JSON object selects professional tone. The other choices are friendly and empathetic.
3. Review the draft against the current conversation. Check the facts, remove unnecessary requests and edit the text. Discard the draft or request another if the conversation changed.
4. To send, POST {{ticket}}/messages with a new JSON body containing only the approved text. For example, use the following for a missing receipt.

```json
{ "body": "Could you confirm the purchase date so we can locate your receipt? Please leave out card details." }
```

A draft is returned only to the requesting staff member. SupportIQ does not store, publish or send the draft. The separate send request enforces current permissions and triggers the usual message and notification flow. Render the text as plain text in a future editor.

## Provider options

The default local mode uses the Step 18 text classifier and English reply templates. It works offline. It is not a generative language model.

To enable generative drafts, set these variables in server/.env and restart the server. Replace the placeholder locally. Never commit the key or put it in a client environment file.

```dotenv
REPLY_PROVIDER=openai
OPENAI_API_KEY=replace_with_server_key
OPENAI_REPLY_MODEL=gpt-5.4-mini
```

This switch affects all organizations served by this server. Enable it only if sending ticket content to OpenAI is approved. API requests can incur charges. A missing key with openai selected prevents startup. To disable remote drafting, set REPLY_PROVIDER=local.

Each explicit request sends the tone, ticket subject, up to 3000 characters of description and up to eight recent public replies (1000 characters each, oldest first within that window). The request sets store=false. Internal notes, requester email field, author IDs and other ticket metadata are excluded. Common sensitive values in free text are masked on a best-effort basis. Other personal data can remain. Treat generated drafts as untrusted and verify them before sending.

A provider failure, 15-second timeout, refusal or invalid response produces a template with fallbackReason provider_unavailable. No automatic retry occurs. An unassigned agent receives 403 and closed tickets return 409 for otherwise authorized users.

## Verification

Run npm run build and npm test from the server directory. Run the conversation integration test with mongod on PATH.

```powershell
.\node_modules\.bin\tsx.cmd --import ./test/setup-env.ts --test test/conversation.integration.ts
```

Tests use a simulated provider and disposable MongoDB. For a live smoke test after configuration, use a synthetic ticket and check that data.suggestion.source equals openai.
