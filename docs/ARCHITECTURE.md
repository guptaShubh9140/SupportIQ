# SupportIQ architecture

The React app serves customers, support teams and platform operators. One Express server handles REST requests and Socket.IO connections. MongoDB stores workspaces, sessions, tickets, messages and durable jobs. The local demo needs no external service.

```mermaid
flowchart TD
  UI["React workspace and portal"] --> API["Express REST API"]
  Widget["Embedded chat"] --> API
  UI <-->|Live events| Socket["Socket.IO"]
  API --> Auth["Session and workspace checks"]
  Socket --> Auth
  Auth --> Core["Tickets, knowledge and billing"]
  Core --> DB[("MongoDB")]
  Core --> Search["Local retrieval or optional OpenAI"]
  Core --> Providers["Optional Razorpay and Cloudinary"]
  DB <--> Jobs["SLA, workflow and email workers"]
  Jobs --> Socket
  Jobs --> Mail["Preview queue or Resend"]
  API -.-> Cache["Optional Redis report cache"]
```

## Follow one invoice request

```mermaid
sequenceDiagram
  participant C as Customer
  participant S as API and live events
  participant D as MongoDB
  participant A as Agent
  C->>S: Submit a request
  S->>D: Save linked ticket and classification
  S->>D: Apply first matching rule and record execution
  S-->>A: Notify staff
  A->>S: Request a draft
  S->>D: Retrieve published workspace passages
  S-->>A: Return draft and evidence
  A->>S: Approve and send reply
  S->>D: Save public reply
  S-->>C: Deliver reply through Socket.IO
  A->>S: Mark ticket resolved
  C->>S: Submit rating and optional comment
  S->>D: Save once with resolver and submission date
```

## Decisions worth inspecting

| Problem | Implementation | Trade-off |
| --- | --- | --- |
| A user belongs to multiple teams | [Workspace middleware](../server/src/middlewares/organization.middleware.ts) resolves ownership or active membership before permission checks. Customer reads include the authenticated requester ID. | A database lookup keeps permission changes visible on later requests. |
| Staff notes must remain private | [Conversation service](../server/src/services/conversation.service.ts) distinguishes public replies from notes. Customer history and attachment reads filter by message kind. [Socket delivery](../server/src/realtime.ts) also checks the audience. | Each delivery path needs its own privacy tests. |
| Model suggestions need review | [Classification](../server/src/classification/classifier.ts) uses TF-IDF and nearest neighbors. [Knowledge retrieval](../server/src/services/knowledge.service.ts) searches published articles, with local excerpts and optional OpenAI support. | Short or unfamiliar text can be ambiguous. Agents review drafts and may override priorities. |
| Two agents can claim one ticket | [Ticket updates](../server/src/services/ticket.service.ts) check the stored document version when saving. | The losing client refreshes after a conflict. |
| Background work may be retried | [Workflow worker](../server/src/workflow-worker.ts) leases reminders and reuses each run ID as its notification ID. | A crash between separate ticket and history writes can still leave an incomplete execution record. |
| Ratings must remain attributable | [Feedback service](../server/src/services/feedback.service.ts) conditionally writes one embedded response with the resolver snapshot. | A reopened ticket keeps its first rating. |

## Deployment boundary

The production container serves the compiled React client and the API from the same origin. The [demo launcher](../server/scripts/demo.mjs) and seed script are excluded from the runtime image. [GitHub Actions](../.github/workflows/ci.yml) defines build, test and container checks. The [deployment guide](../DEPLOYMENT.md) covers Render configuration and rollback.

The current live event distribution uses in-process listeners. Before running several API replicas, introduce shared event distribution, coordinate Socket.IO delivery across replicas and review rate limiting across processes. The optional Redis reporting cache and BullMQ SLA scheduling have separate responsibilities. A durable outbox or transaction would also improve recovery between event writes.
