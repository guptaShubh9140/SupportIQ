# Step 18 - Local ticket classification

SupportIQ classifies the subject and description on creation and whenever either field is edited. It uses no API key, external network, message history, internal notes or customer email field. Staff see the result on the ticket. The customer API keeps the existing public ticket fields.

## Try it in Postman

Set tickets to http://localhost:5000/api/organizations/{{organizationId}}/tickets and use a staff Bearer token with application/json. POST {{tickets}} with this example.

```json
{
  "subject": "Production outage",
  "description": "Website down for all users. This is unacceptable.",
  "requesterEmail": "demo@example.org"
}
```

Inspect data.ticket.classification. The expected category is technical, suggestedPriority is urgent and sentiment is negative. The ticket priority is urgent with prioritySource model. Customer submissions through the existing customer route also run classification.

- GET {{tickets}}?category=technical&sentiment=negative filters the staff queue.
- GET {{tickets}}?needsReview=true finds uncertain classifications. Older unclassified records have no review flag.
- PATCH {{tickets}}/{{ticketId}} with {"priority":"high"} as an owner or admin sets a manual priority.
- POST {{tickets}}/{{ticketId}}/classify with {} as an owner or admin recalculates the suggestion. The manual priority stays high. Reopen closed tickets before changing them.

An explicit priority on creation also wins. Existing tickets keep their priorities and can be classified individually. When the source is model, changing the text updates the working priority even when needsReview is true. Staff should check flagged tickets. The flag describes the prediction and is independent of manual priority overrides.

## Model and limits

The server fits three small nearest-neighbor models from synthetic English examples in src/classification/examples.ts on startup. Each compares words and adjacent word pairs with binary TF-IDF weighting. The three nearest examples vote using squared cosine similarity. A weak match or close vote falls back to general, medium or neutral for the respective task. needsReview flags a weak or ambiguous result on any task. These cutoffs are heuristics, not calibrated probabilities.

Categories are billing, account, technical, security, feature_request and general. Sentiments are positive, neutral and negative. Priorities are low, medium, high and urgent.

This is an English demo model. It can miss sarcasm, unfamiliar phrasing, negation and mixed issues. The automated checks exercise selected examples and application behavior. Accuracy on real support traffic has not been measured. Use a separately labeled evaluation set before relying on predictions for escalation. When changing the examples or algorithm, bump the model version in src/classification/classifier.ts and rerun tests.

Run npm run build and npm test in the server directory. For database integration tests, run npm run test:db with mongod on PATH.
