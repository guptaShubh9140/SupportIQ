# Step 36 - API security, monitoring and performance

## Explore the API

Start MongoDB and the server as described in the [development guide](../client/README.md). Open [the local API reference](http://127.0.0.1:5000/api/docs). Docker Compose users can open [the same reference on port 8080](http://localhost:8080/api/docs).

1. Select **Check the HTTP service** and choose **Run check**. The result includes a request ID for finding the matching server log.
2. Search for **Create a support ticket**. Review its Bearer authentication requirement, JSON example and 201 response.
3. Select **Analytics** to compare the reporting endpoints. Use both dates together for a custom UTC range.
4. Open [the raw OpenAPI definition](http://127.0.0.1:5000/api/openapi.json) or export a local copy with the command below.

```powershell
npm run docs:export --prefix server
```

The exporter uses isolated settings and writes `server/dist/openapi.json` for import into Swagger Editor or Postman. It runs without a database or real credentials. Keep personal tokens and customer data out of shared tools. The built-in viewer runs only the three public health checks. Other operations display their contract. Some responses use the shared success envelope where a detailed output schema is unavailable. There are 87 HTTP operations across 69 paths. Socket.IO events are outside this document.

## Request handling

- Each request receives a server-generated `X-Request-Id`. The API uses `Cache-Control: no-store`. Static, versioned dashboard assets retain their separate cache policy.
- The API rejects duplicate query parameters, operator-shaped keys, reserved object properties, unsupported nested query syntax and excessive nesting. JSON payload size limits and endpoint-level Zod validation remain in place. Send UTF-8 JSON without compression. Attachment endpoints also accept multipart uploads.
- Razorpay signature verification runs on the raw request before JSON parsing. Requests still pass through the API rate limit. Session and account checks run in parallel on authenticated calls. Both must succeed before business data is returned.
- The OpenAPI document and browser reference are on by default in development and off by default in production. The local Compose configuration explicitly enables them. Setting `API_DOCS=true` makes the documentation public on the server. No credentials are embedded.
- Use `HTTP_LOGS=false` to disable request summaries. Each summary contains an ID, method, route template, status and duration. Raw URLs, bodies, headers, cookies, IPs and query values are excluded. The route template can be relative to a mounted router. Use the request ID to correlate events. Restrict access to runtime logs.

## Monitor a running instance

Use `GET /api/admin/metrics` with a platform super admin's Bearer access token. Workspace ownership alone does not grant access. Existing role checks still run for every request.

- `http` reports uptime, active requests, completed and aborted responses, client and server errors, rate-limited requests, mean latency and duration buckets. Counts are per bucket. The last bucket covers requests above 5,000 ms.
- `reports` tracks Redis readiness, cache hits, misses, shared work, bypasses, cache failures and current in-flight lookups. Counters reset at process startup. They are diagnostic snapshots, not durable historical monitoring.
- `GET /readyz` remains the unauthenticated database readiness probe. A Redis outage does not prevent an otherwise healthy app from serving reports.

## Report caching

The analytics middleware checks membership, permissions and archive status before any cache read. Only overview and daily trend aggregates are cached. Keys separate the workspace, report and normalized UTC date range. No agent names, conversation text, individual tickets or session credentials are cached here.

Identical concurrent requests share work within the process. A ticket change clears matching in-flight entries and advances a per-workspace Redis version. Cached reports expire after 20 seconds. A missed invalidation can leave a report briefly stale. Unavailable Redis or cache read errors fall back to MongoDB.

Compose uses the private `reports` Redis service. Outside Compose, set `REPORT_CACHE_URL` privately for a dedicated cache. If omitted, the app uses the existing `REDIS_URL` when available. Leave both unset to use MongoDB with concurrent request sharing only. Use separate Redis instances when applying an eviction policy to cached reports so that queued jobs are unaffected.

The CI container job sends `scripts/redis-check.mjs` to Node inside the running app. It checks the first read, repeated read and invalidation with a temporary random key. To repeat this with Docker Compose running in PowerShell, use the following command.

```powershell
Get-Content -Raw scripts/redis-check.mjs | docker compose exec -T app node --input-type=module
```

## Reproduce the performance check

Choose **Terminal > Run Task > SupportIQ: Benchmark local dashboard** in VS Code or run the command below. Node 22 and a local `mongod` executable are required.

```powershell
npm run test:performance --prefix server
```

The test creates a disposable local database, seeds 2,000 synthetic tickets and signs in a test owner. Every twentieth ticket has urgent priority. It uses MongoDB execution statistics to compare the previous workspace and update-time index with the new priority index on the same query. Both return the newest 20 urgent tickets. The test then warms two endpoints and runs 60 authenticated requests with six concurrent clients against the temporary loopback server. There is no remote target option.

| Measurement | Local sample |
| --- | ---: |
| Documents examined using the previous index | 381 |
| Documents examined using the priority index | 20 |
| Matching rows returned in each case | 20 |
| Successful requests | 60 of 60 |
| Median response time | 45 ms |
| 95th percentile response time | 70 ms |
| Requests per second | 123 |

This is a synthetic development sample without a live Redis server. The document counts compare two index choices. They do not measure a percentage reduction in response time. Timing varies with machine load. The benchmark checks returned data and the reduction in examined documents, with no fixed throughput threshold.

The app also uses lean reads for staff ticket lists and a creation-time index with an ID tie-breaker for report lists. Existing installations create the new indexes during startup. No previous database index is dropped automatically.

## Check the changes

```powershell
npm test --prefix client
npm test --prefix server
npm run test:db --prefix server
npm run build --prefix client
npm run build --prefix server
npm run test:production --prefix server
```

The production smoke test also verifies that the default production server returns 404 for the explorer and OpenAPI JSON. The unit suite uses a cache substitute for deterministic isolation, concurrency and outage tests. The Redis container check is separate.

## References

[OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0.html) | [OWASP REST security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) | [OWASP logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) | [MongoDB indexed sorting](https://www.mongodb.com/docs/manual/tutorial/sort-results-with-indexes/)
