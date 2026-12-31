# SupportIQ

**AI-assisted customer support for teams** &nbsp; / &nbsp; React, TypeScript, Node.js, Express, MongoDB and Socket.IO

[**Open the live app**](https://supportiq-preview.onrender.com/?open=app) &nbsp; / &nbsp; [Preview without signing in](https://supportiq-preview.onrender.com/) &nbsp; / &nbsp; [CI results](https://github.com/guptaShubh9140/SupportIQ/actions/workflows/ci.yml)

The free server sleeps when idle. The launch page checks that the app and database are ready before opening the [full site](https://supportiq-ixhp.onrender.com/). Allow about a minute after a quiet period. You can cancel and explore the sample ticket at any time.

In the live app, select **Create workspace** to register, sign in and create your team. Accounts and tickets are stored in MongoDB Atlas. Use sample tickets and keep confidential information out of this portfolio deployment. Email delivery and payments are disabled.

For a quick tour, try the invoice ticket and explore the screenshots in the preview. To switch among all four roles with disposable data, [run the local demo](#run-the-local-demo).

A customer needs an invoice. SupportIQ classifies the request, routes it to the billing agent and retrieves an article for the agent to review. The customer sees the reply in real time. The team can track the resolution and the customer's rating without exposing internal notes.

[Demo walkthrough](docs/DEMO.md) &nbsp; / &nbsp; [Architecture](docs/ARCHITECTURE.md) &nbsp; / &nbsp; [API reference](server/OPERATIONS.md) &nbsp; / &nbsp; [Deployment](DEPLOYMENT.md)

![SupportIQ workspace overview with synthetic ticket volumes and resolution times](docs/screenshots/overview.png)

## Run the local demo

Use Node.js 22.19 or newer in the 22.x line, npm and MongoDB Community Server with `mongod` on PATH. From the repository root, run the following commands. The first two install dependencies on a fresh checkout.

```sh
npm ci --prefix client
npm ci --prefix server
npm --prefix server run demo
```

In VS Code you can also select **Terminal > Run Task > SupportIQ: Start portfolio demo** after installing dependencies.

Open [SupportIQ on port 4177](http://127.0.0.1:4177) and select **Try the demo**. Start as **Support agent**, then use a separate browser profile as **Customer**. Look for **Where can I download my invoice?** in both views.

The launcher starts a temporary loopback-only MongoDB instance. It uses synthetic data, a demo subscription, local article retrieval and an email preview queue. No Atlas account or provider keys are needed. Anyone who can open the local demo can use its four sample roles. Keep it local and use only sample data. Press Ctrl+C to stop. A new launch creates a fresh workspace.

## Explore the product

| View | What to look for |
| --- | --- |
| [Landing page](docs/screenshots/landing.png) | Follow a sample ticket through routing, reply review and resolution. |
| [Agent inbox](docs/screenshots/ticket.png) | Compare the staff-only note with the cited article excerpt in the draft composer. |
| [Customer satisfaction](docs/screenshots/feedback.png) | Compare ratings, resolver scores and comment sentiment. All figures come from synthetic records. |
| Platform admin | Inspect account status, workspace holds, billing mode and operational health. |

## Development and deployment

- **Development** - Follow [client setup](client/README.md) to run Vite and Express separately.
- **Production build on your computer** - Follow the [local smoke test](DEPLOYMENT.md#1-test-the-production-build-without-docker). It uses a disposable database.
- **Docker Compose** - Follow the [container setup](DEPLOYMENT.md#2-run-with-docker-compose) for the combined application and a persistent local MongoDB.
- **GitHub Actions and Render** - See [deployment and rollback](DEPLOYMENT.md). Publishing requires a linked repository and a separate database.

## API reference and performance

With the development API running, open [the API explorer](http://127.0.0.1:5000/api/docs). To generate a standalone OpenAPI 3.1 file, run `npm run docs:export --prefix server`. See [security, monitoring and benchmarks](server/OPERATIONS.md) for the reproducible local test and cache settings.

## Implementation guides

| Area | Implementation notes |
| --- | --- |
| Tickets | [Conversations](server/CONVERSATIONS.md), [notifications](server/NOTIFICATIONS.md), [attachments](server/ATTACHMENTS.md) |
| Support automation | [Workflow rules](server/WORKFLOWS.md), [Classification](server/CLASSIFICATION.md), [reply suggestions](server/REPLY-SUGGESTIONS.md), [knowledge base](server/KNOWLEDGE.md), [chat widget](server/CHAT.md) |
| Operations | [Analytics](server/ANALYTICS.md), [customer satisfaction](server/FEEDBACK.md), [SLA escalation](server/SLA.md), [email](server/EMAIL.md), [billing](server/BILLING.md) |
| Platform management | [Admin dashboard, access controls, audit history and health](server/PLATFORM.md) |

## Verify the project

```sh
npm --prefix client test
npm --prefix server test
npm --prefix server run test:db
npm --prefix client run build
npm --prefix server run build
npm --prefix server run test:production
```

For the browser walkthrough, install Google Chrome and run the commands below after building the client. The test launches a separate demo on port 4189. It checks the public preview, role access, private notes, real-time replies, feedback, registration and workspace isolation.

```sh
npm ci --prefix e2e
npm --prefix e2e test
```

See [the demo guide](docs/DEMO.md) for screenshot capture and [the design notes](docs/ARCHITECTURE.md) for failure modes and scaling considerations.
