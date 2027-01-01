# Step 35 - Docker, CI/CD and production deployment

Run commands from the SupportIQ root in VS Code. Use the first section if Docker is unavailable. The two local options leave your existing development database alone.

The image serves React, the public chat page, Express and Socket.IO from one origin. The same Node process runs the SLA and email workers. MongoDB is a separate service. Vite is only needed during development and the build.

## 1. Test the production build without Docker

Use Node 22.19 or newer in the Node 22 line, npm and a local `mongod` executable on PATH. On a fresh checkout, install locked dependencies once with `npm ci --prefix server` and `npm ci --prefix client`.

Open the SupportIQ folder in VS Code. Choose **Terminal > Run Task > SupportIQ: Verify production build**. To run the same steps manually, use these commands.

```powershell
npm run build --prefix client
npm run build --prefix server
npm run test:production --prefix server
```

The last command starts a temporary MongoDB instance and the compiled server on random loopback ports. It tests the dashboard bundles, widget, Socket.IO origin checks, API routing, secure cookie, refresh, registration, workspace creation and billing. It shuts down both processes and removes the test database. External payments and email are off.

To run the other suites individually, use the following commands.

```powershell
npm test --prefix client
npm test --prefix server
npm run test:db --prefix server
```

## 2. Run with Docker Compose

Use Docker with Linux containers and a recent Compose v2 supporting `up --wait`. The PowerShell commands below create a temporary random JWT secret in this terminal. Keep the same terminal open for subsequent Compose commands. A new secret invalidates existing access tokens.

```powershell
$env:JWT_ACCESS_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
docker compose config --quiet
docker compose up --build --wait --wait-timeout 150
docker compose ps
node scripts/smoke.mjs
```

Open [SupportIQ on localhost](http://localhost:8080). Use the exact hostname shown so refresh requests and Socket.IO use the configured origin. The application binds to loopback on the host. MongoDB has a private network, no published port and a named volume. The reports service runs a disposable Redis cache on that network. The local [API explorer](http://localhost:8080/api/docs) is enabled in Compose and disabled by default on Render. Local billing uses demo mode. Email uses preview mode.

```powershell
docker compose logs --tail 80 app
docker compose down
```

Stopping with `down` keeps local data. The CI workflow uses a separate disposable volume. Do not copy its volume removal command into a workspace with data you want to keep. The optional `--exercise` flag on the smoke script creates an account and workspace, so reserve it for disposable databases.

## 3. How CI and deployment connect

[GitHub Actions](.github/workflows/ci.yml) runs on pull requests, pushes to main and manual dispatch. Both package jobs install locked dependencies, run tests and build. After both succeed, the container job validates Compose, runs integration tests with a MongoDB binary inside an isolated test image, builds the production image and checks the running stack. It creates a fresh JWT secret for that run. It needs no production secrets.

The [Render Blueprint](render.yaml) selects a Docker web service and `autoDeployTrigger: checksPass`. Render handles deployment from the linked main branch after GitHub checks pass. No deploy hook or Render token is stored in GitHub. The workflow also checks Redis cache hits and invalidation against the Compose service. The container runs as the unprivileged Node user. Its production stage copies the built frontend, compiled server, server package metadata and runtime dependencies. The [build context](.dockerignore) excludes local databases, developer settings, generated output and installed packages.

## 4. Publish later

These steps create external resources. Local setup does not publish the app.

1. Create an empty GitHub repository for this project. Review `git status --short` and the files staged for the initial commit. Exclude secrets, database files and personal test data. Push the SupportIQ root, including both lockfiles and the hidden `.github` directory, to `main`. Check the first Actions run before creating the service.
2. Prepare a separate MongoDB Atlas database and an application database user limited to the SupportIQ database. Allow the hosting service's outbound addresses in Atlas. Use a connection string with a database name, for example `mongodb+srv://USER:PASSWORD@CLUSTER/supportiq`. Encode special characters in credentials. Do not paste credentials into chat, source files or logs.
3. In the [Render Dashboard](https://dashboard.render.com/), create a Blueprint from the GitHub repository. Review the service name, plan and region before applying. If the name is already in use, choose an unused one in the Blueprint. Supply the two private values below in Render. Check the deployment logs and health status.
4. Visit the assigned HTTPS address, then open `/readyz`. Expect HTTP 200 with `{"ready":true}`. Verify sign-in, refresh after a page reload, notifications, an embedded guest chat and a ticket handoff using a test workspace. Verify the billing page shows checkout disabled.
5. For subsequent releases, merge through a reviewed pull request, check the main branch run and confirm the deployed commit in Render. Keep the previous successful commit available.

### Runtime settings

| Name | Configuration |
| --- | --- |
| `MONGODB_URI` | Required private Atlas URI with a database name. Keep it only on the service. |
| `JWT_ACCESS_SECRET` | Generate a new production-only value with `npm run secret:generate --prefix server` in a private terminal. Store the 64 hexadecimal characters in Render. |
| `CLIENT_ORIGIN` | Defaults to Render's `RENDER_EXTERNAL_URL` in production. For a custom domain, set the exact HTTPS origin without a trailing slash. Use one canonical hostname. |
| `PORT`, `HOST` | The image defaults to 8080 and 0.0.0.0. Render can supply its own port. |
| `TRUST_PROXY_HOPS` | Zero on direct connections. The Blueprint assumes one trusted proxy. Verify the forwarding chain before changing it. |
| `SERVE_CLIENT` | True in the image. Leave false when using the Vite development server. |
| `EMAIL_MODE`, `BILLING_MODE` | Both off on Render. To enable a provider, update the corresponding Blueprint setting and supply its secrets privately. See [email](server/EMAIL.md) and [billing](server/BILLING.md). |
| AI, storage and queues | Local knowledge and reply providers, MongoDB attachments and MongoDB SLA scanning work without external keys. See [server environment settings](server/.env.example) for optional integrations. |

### Operations and rollback

- **Availability** - The selected free compute plan is for portfolio demos. It can sleep when idle. Background work pauses while asleep. Use an always-on service for continuous SLA processing, email delivery and payment webhooks. Keep one replica until realtime event delivery and rate limiting are shared between processes.
- **Readiness** - The Docker and Render health checks use `/readyz` outside the customer API rate limit. HTTP 503 means MongoDB is not ready. Check the URI, named database, credentials, Atlas network access and service logs. The existing `/api/health` endpoint reports HTTP availability.
- **Authentication** - If refresh or live updates fail, check the exact HTTPS origin, host and proxy settings. Leave the production cookie Secure and HttpOnly.
- **Rollback** - Pause automatic releases during an incident. Redeploy the last known good commit in Render, verify readiness and login, and revert the faulty change through GitHub before re-enabling releases. Rolling back code leaves database changes intact. Back up Atlas before incompatible data changes.

## Live homepage

Share [the live homepage](https://supportiq-live-desk.onrender.com/). Deploy it as a Render static site from the repository root using Node 22, build command `npm ci --prefix client && npm run build:live --prefix client` and publish directory `client/dist/live`. It needs no secrets.

The homepage makes one anonymous readiness request on arrival. Sign-in, registration and help wait for a fresh positive `/readyz` response before navigating to the application. A timeout offers retry or cancel. The static origin never handles credentials. If the hostname changes, update the readiness allowlist and its test in the server, then verify both account links in a browser.

## Public portfolio preview

The hosted preview at `https://supportiq-preview.onrender.com/` also serves as a launch page. **Open live app** or the `?open=app` link starts a time-limited check of the production `/readyz` endpoint. It sends no cookies. Only a positive JSON readiness response opens the full site. After 90 seconds visitors can retry or continue the walkthrough. The preview never polls in the background to keep Render awake.

For a different deployment, update both hosted origins in `client/src/portfolio.tsx`, `client/src/launch.ts` and `server/src/app.ts` together. The API continues to accept credentials only from the application origin. Verify the preview, launcher and direct app separately after deploys.

For a static walkthrough, build from the repository root with `npm ci --prefix client && npm run build:portfolio --prefix client` and publish **only** `client/dist/portfolio`. The build reads three sample screenshots from `docs/screenshots`. Visitors can step through ticket routing, reply review and resolution and view the workspace screens. The preview has no backend, sign-in or persistence. Do not supply credentials.

Use the Docker deployment above for the full application. Keep the four-role demo launcher on loopback.

### References

[Render Blueprint specification](https://render.com/docs/blueprint-spec) | [CI checks and deploys](https://render.com/docs/deploys) | [Render environment variables](https://render.com/docs/environment-variables) | [Free service limitations](https://render.com/docs/free) | [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)
