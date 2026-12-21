# OpenBorder merchant onboarding

The merchant onboarding form (`public/`) and the Netlify function that receives it (`netlify/functions/submit-onboarding.mjs`). `shared/schema.mjs` defines the canonical submission and is used by both. The server validates every answer and builds every output itself (email, Google Doc, Slack post, `onboarding.json`, `intake-prefill.json`, bot tasks).

Each Netlify site picks what a submission does with `SUBMIT_MODE`:

- `ops-bot` emails Operations from the bot account with `onboarding.json`, `intake-prefill.json` and any tax forms attached.
- `tam-doc` uploads the same files plus a Google Doc to a Shared drive folder, then posts a link in Slack. It never changes file sharing; files inherit the folder's access.

With `OBGPT_WEBHOOK_URL` set, the validated submission (never the tax form bytes) is also posted to OBGPT. A failed handoff is logged and doesn't fail the submission.

## Environment variables

See [`.env.example`](.env.example). `SUBMIT_MODE` and `ONBOARDING_ACCESS_CODE` are required; without them the function refuses all submissions. Merchants open the form with `?code=<ONBOARDING_ACCESS_CODE>`.

## Local development

Requires Node 20 or newer.

```sh
npm ci
cp .env.example .env   # fill in SUBMIT_MODE, ONBOARDING_ACCESS_CODE and the mode's settings
npm run dev            # http://127.0.0.1:8888/?code=<your code>
```

## Tests

```sh
npm test               # API, security and UI suites
npm run test:api
npm run test:security
npm run test:ui        # headless Chrome via Playwright; PLAYWRIGHT_CHANNEL=chromium to use the bundled browser
npm audit
```

Tests run against local mocks of SMTP, Google, Slack and OBGPT; nothing is sent anywhere.

## Deploy

Netlify builds with `npm run build` and publishes only `public/`. Security headers live in `netlify.toml`. Set the environment variables on each site, then trigger a deploy. Function errors appear under Logs > Functions > submit-onboarding.
