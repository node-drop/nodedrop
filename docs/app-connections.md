# Connecting workflow apps

Open **Credentials → New** or the account selector in a supported workflow node. Choose the app, check the permissions, then continue to the provider. The connection appears in the workspace once consent succeeds. Canceling keeps the existing selection. Manual token credentials remain available.

[Google services](./google-connections.md) share a Google account. Other providers use their own OAuth apps. Signing in to a developer dashboard with Google does not authorize NodeDrop to access customer data.

## Server setup

Register the exact callback shown by the connection panel. A development API configured with `FRONTEND_URL=http://localhost:5678` uses `http://localhost:5678/oauth/callback`. Use HTTPS for hosted deployments. Each workspace hostname must be registered with the provider. A callback registered for one origin cannot finish a connection started on a different origin.

Set credentials on the API and workers using the relevant variables in `.env.example`. Restart the affected services. Never put secrets in Vite variables, app manifests or checked-in files.

| Workflow app | Configuration | Consent and limits |
| --- | --- | --- |
| [Airtable](https://airtable.com/create/oauth) | `AIRTABLE_CONNECTION_CLIENT_ID` and an optional `AIRTABLE_CONNECTION_CLIENT_SECRET` if one was generated | Request `schema.bases:read`, `data.records:read` and `data.records:write`. Select **Custom access** to restrict access to individual bases. Development integrations are limited to the creator. |
| [HubSpot](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/oauth/working-with-oauth) | `HUBSPOT_CONNECTION_CLIENT_ID` and `HUBSPOT_CONNECTION_CLIENT_SECRET` | Use the [private project](../deploy/integrations/hubspot/src/app/app-hsmeta.json). Replace its local redirect for a hosted environment. The project requires OAuth and contact, company and deal read/write scopes. Approve installing accounts under Distribution. Custom objects require additional access. |
| [Slack](https://api.slack.com/apps) | `SLACK_CONNECTION_CLIENT_ID` and `SLACK_CONNECTION_CLIENT_SECRET` | Configure an HTTPS redirect and bot scopes `channels:read`, `users:read`, `chat:write`. Invite the bot to channels where it must post. History, events and private-channel access require separate setup. |
| [GitHub](https://github.com/settings/developers) | `GITHUB_CONNECTION_CLIENT_ID` and `GITHUB_CONNECTION_CLIENT_SECRET` | Register an OAuth app for the workflow node. The `public_repo` scope allows changes to public repositories. Use a separate manual credential for private repositories or Git synchronization. |

## Verification

1. Open a supported node. The selector shows accounts that can be used, a connection action and manual setup.
2. Cancel once at the provider. Confirm the node and saved credentials are unchanged.
3. Connect an isolated account. Reload the editor and select the saved credential. Run a read operation such as listing the tables in the permitted Airtable base.
4. Reconnect from Credentials with the same provider identity. A different identity must use a separate connection.

The backend binds each single-use state to the user, workspace and callback for ten minutes. It verifies the returned account and scopes before saving an encrypted credential. Workers receive only the access needed by the supported node. Expiring tokens refresh under a database row lock. To withdraw provider access, revoke the grant at the provider and remove the saved credential from NodeDrop.
