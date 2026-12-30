# Deploy Hurvyn

The primary site is https://hurvyn.pages.dev/ and the GitHub Pages mirror has its own build with the /hurvyn/ base. GitHub Actions publishes the mirror on main. To update the primary Cloudflare Pages deployment, run the following in PowerShell from web/ with dependencies installed in both web/ and api/ and a Pages-authorized Wrangler session.

```powershell
$env:SITE_URL = "https://hurvyn.pages.dev/"
$env:PUBLIC_API_ORIGIN = "https://hurvyn-api.hurvyn-api.workers.dev"
$env:RELEASE_REPO = "MaksimGuglyk/hurvyn"
$env:VISUALS_TAG = "visuals-v1"
npm run build
if ($LASTEXITCODE -eq 0) {
  ..\api\node_modules\.bin\wrangler.cmd pages deploy dist --project-name hurvyn --branch main
}
```

Set ALLOWED_ORIGIN to https://hurvyn.pages.dev and MIRROR_ORIGIN to https://maksimguglyk.github.io for the two Worker environments. The contact form stays disabled until its widget key and service credentials are configured.

Use Node 24, npm and a public GitHub repository named `hurvyn`. The project site defaults to `https://username.github.io/hurvyn/`. The API lives on a separate HTTPS origin. Configure independent staging and production databases. The GitHub repository needs the root workflows, shared types, web, api, CHANGELOG.md and the existing brand assets.

## 1. Prepare GitHub Pages

Create the repository and choose **Settings → Pages → Build and deployment → GitHub Actions**. Enable HTTPS. For a new repository that needs an initial commit, start with the README before pushing the workflows. The production branch is main. Enable Issues for the existing GitHub contact link. Use the public repository only for files you intend to publish. Keep local app binaries, credentials, logs and test output out of commits.

## 2. Create the Workers and D1 databases

Pages can deploy independently first. Until both database IDs are configured the Worker job is skipped. Without the public API and widget configuration the site directs contact requests to GitHub Issues. Before the first stable app release the Pages build checks the pack bytes from the visuals-v1 prerelease against their manifests. Update VISUALS_TAG in pages.yml if that prerelease changes.

Create a Cloudflare account and choose a workers.dev subdomain. Create the two Worker services `hurvyn-api-staging` and `hurvyn-api` in the dashboard. In the api directory run the following.

```sh
npm ci
npx wrangler login
npx wrangler d1 create hurvyn-staging
npx wrangler d1 create hurvyn
```

Keep wrangler.toml as the template. Record both database IDs. Configure the following **repository variables** in GitHub Actions. Use origins without paths or trailing slashes.

| Variable | Example or meaning |
| --- | --- |
| D1_ID | Production database UUID |
| STAGING_D1_ID | Separate staging database UUID |
| ALLOWED_ORIGIN | https://username.github.io (defaults to repository owner) |
| MIRROR_ORIGIN | Optional second exact HTTPS origin for the other production site. Leave empty without a mirror. |
| CONTACT_FROM | Hurvyn &lt;website@your-verified-domain.example&gt; |
| CONTACT_TO | Recipient mailbox |
| PUBLIC_API_ORIGIN | https://hurvyn-api.your-subdomain.workers.dev |
| STAGING_API_ORIGIN | https://hurvyn-api-staging.your-subdomain.workers.dev |
| PUBLIC_TURNSTILE_SITE_KEY | Public widget key from step 4 |

The deployment job renders a local, ignored wrangler.deploy.toml using these variables, GITHUB_REPOSITORY as owner/hurvyn and GITHUB_SHA as the build version. To apply the initial migrations manually, set these same environment variables in your shell, including GITHUB_REPOSITORY and GITHUB_SHA, then run in api:

```sh
node scripts/config.mjs
npx wrangler d1 migrations apply DB --remote --config wrangler.deploy.toml --env staging
npx wrangler d1 migrations apply DB --remote --config wrangler.deploy.toml --env=""
```

CI repeats this before each deployment. Only pending migrations run. Add numbered SQL files instead of editing a migration already in production.

## 3. Set Worker secrets

Create a read-only GitHub token with Contents read access for the release repository. Verify the sender domain in Resend and create a sending-only key. Enter the values at Wrangler's prompts. Repeat each command for production by replacing `--env staging` with `--env=""`. Do not put these values in GitHub, the site or wrangler.toml.

```sh
npx wrangler secret put GITHUB_READ_TOKEN --env staging
npx wrangler secret put RESEND_API_KEY --env staging
```

## 4. Configure Turnstile

Create a managed Turnstile widget for username.github.io or your custom hostname, without the path. Add its public site key to the repository variable above. Run `npx wrangler secret put TURNSTILE_SECRET --env staging` and repeat for production. The widget action must be `contact`. For local testing, use test credentials on a separate development Worker and a test mailbox. Never put the secret key in a PUBLIC_ variable.

## 5. Set GitHub secrets

Store only CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN as repository secrets. Limit the account token to Workers Scripts and D1 edit in the target account. Pages uses the automatic GitHub token with read-only contents permission for the build. Protect main and the github-pages environment. Pull request checks use no deploy credentials.

## 6. Push and verify

Push the configured project to main. Confirm the Pages and Worker workflows in Actions. The Worker workflow applies staging migrations, deploys staging, and checks HTTP 200, status and the current commit on /api/v1/health before it touches production. It repeats that check after deploying production. A failed check leaves a failed workflow. A failed post-deploy check does not roll back a migration. Inspect the logs and use Cloudflare's version rollback if necessary.

Visit the health endpoint on both hostnames and check the published site at /hurvyn/ and /hurvyn/uk/. Check the release links and SHA-256 against GitHub. Verify the catalog with consent declined and accepted. Use a test mailbox when checking real contact delivery. Follow [the release procedure](../web/README.md#deployment-and-releases) for the installer, archive, packs and SHA256SUMS. Publishing a stable release dispatches pages.yml with the expected tag. Before the first release, the page keeps the pending state. A manual Pages build can use the last verified snapshot if GitHub is unavailable.

## 7. Optional custom domain

Add the hostname alone to web/public/CNAME. Configure that custom domain in Pages, add the DNS record for the Pages host, wait for validation and enable HTTPS. Set ALLOWED_ORIGIN to the new origin and add the hostname to Turnstile. Actions passes the Pages URL to Astro. Use SITE_URL=https://example.org/ for equivalent local builds with a root path. Rerun both deployments.

## Local checks

In api, run npm ci, npm run check, npm test and npm run integration. Integration applies migrations to an isolated local D1 directory and runs wrangler dev on port 8976. For interactive work, copy .dev.vars.example to .dev.vars, use development secrets and run `npx wrangler d1 migrations apply DB --local` before `npm run dev`. A local Worker defaults to port 8787. Use a trusted HTTPS development origin or staging as the browser API origin. The browser allowlist includes http://localhost:4321.

In web, run npm ci, npm run build, npm run check and npm test with Chrome installed. Run npm run preview and open http://localhost:4321/hurvyn/. Without PUBLIC_API_ORIGIN the preview stays offline. Set the public variables in the environment for connected builds. The CI browser test uses a reserved host intercepted by Playwright, a synthetic verified release, and a simulated Turnstile callback. It does not deliver mail. Rebuild normally after running that fixture locally.
