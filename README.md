# OpenBorder Merchant Onboarding (Netlify)

One codebase, two Netlify sites. Merchants fill in the same form on both. What happens when they click **Submit to OpenBorder** depends on the site's `SUBMIT_MODE` setting.

| Site | `SUBMIT_MODE` | On submit | Who shares the link |
|---|---|---|---|
| Bot flow (current, ob-external-onboarding-flow-v2) | `ops-bot` (or unset) | Emails operations@openborder.com from the onboarding bot account, which triggers the Ops onboarding bot | Ops |
| CSM/TAM flow (new) | `tam-doc` | Creates a Google Doc of the answers that anyone at openborder.com can open, then posts it in Slack #hq | Gowtham / CSM team |

Both sites deploy from this same GitHub repo. A change to the form shows up on both.

## Bot flow site (ops-bot)

Environment variables:

| Name | Value |
|---|---|
| `BOT_SMTP_USER` | The onboarding bot's sending account |
| `BOT_SMTP_PASSWORD` | Its Gmail App Password (mark as secret) |
| `ONBOARDING_ACCESS_CODE` | Optional. If set, only links with `?code=...` can submit. Delete it to let the plain link submit |
| `ONBOARDING_TO` | Optional. Defaults to `operations@openborder.com` |

The email has a readable summary, `onboarding.json` (full submission), `intake-prefill.json` (for the intake form) and the tax form if one was uploaded.

## CSM/TAM flow site (tam-doc)

### 1. Create the second Netlify site

Netlify: **Add new project** > **Import an existing project** > GitHub > pick this same repo (`openborder-merchant-onboarding`) > **Deploy**. Rename it under **Project configuration** > **Project details**, e.g. `ob-merchant-onboarding`.

### 2. Google service account (creates the Docs)

1. In Google Cloud console, pick or create a project, then **APIs & Services** > **Enable APIs** > enable **Google Drive API**.
2. **IAM & Admin** > **Service accounts** > **Create service account** (e.g. `onboarding-docs`). No roles needed.
3. Open it > **Keys** > **Add key** > **JSON**. Keep the file safe; you need two values from it.
4. In Google Drive, open (or create) a folder **inside a Shared drive** for onboarding forms. Add the service account's email to the Shared drive as **Content manager**. Service accounts can't store files in My Drive, so it has to be a Shared drive.
5. Copy the folder ID from its URL: `drive.google.com/drive/folders/<FOLDER_ID>`.

### 3. Slack webhook for #hq

1. api.slack.com/apps > **Create New App** > From scratch, name it e.g. "Onboarding forms", pick the OpenBorder workspace.
2. **Incoming Webhooks** > turn on > **Add New Webhook to Workspace** > pick **#hq** > Allow.
3. Copy the webhook URL (starts with `https://hooks.slack.com/services/`).

### 4. Environment variables (on the new site only)

| Name | Value |
|---|---|
| `SUBMIT_MODE` | `tam-doc` |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key, pasted as is, including the BEGIN and END lines (mark as secret) |
| `ONBOARDING_DRIVE_FOLDER_ID` | The Shared drive folder ID |
| `SLACK_WEBHOOK_URL` | The #hq webhook URL (mark as secret) |
| `SHARE_DOMAIN` | Optional. Defaults to `openborder.com` |
| `ONBOARDING_ACCESS_CODE` | Optional, same as above |

Then **Deploys** > **Trigger deploy** > **Deploy site**.

### What each submission creates

In the Shared drive folder:
- **[Brand] - Merchant onboarding form ([date])**: a Google Doc with every answer, grouped by step, plus links to the files below
- **[Brand] - intake-prefill.json**: load into the TAM/CSM intake form
- **[Brand] - W-9 / W-8BEN**, if the merchant uploaded one

All of them are viewable by anyone at openborder.com. In #hq the bot posts the brand, platform and plan, launch markets, test market, main contact and a link to the Doc. If Slack fails, the Doc is still saved and the merchant still sees the thank-you screen; the error shows in the function logs.

## Test

Fill the form with test data and submit. Check operations@ (bot flow) or the Drive folder and #hq (CSM/TAM flow). Errors show in Netlify > Logs > Functions > submit-onboarding.
