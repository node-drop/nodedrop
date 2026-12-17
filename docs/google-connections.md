# Google connections in NodeDrop

Open **All Credentials → New → Connect Google**. Select the services you want, then choose **Sign in with Google**. A Google Analytics 4 or Google Search Console node also has a Connect Google button. After connecting, choose the account and property in the node.

To add a service, open the account under **All Credentials**, select the additional service and approve the updated permissions with the same account. Connecting a second Google identity creates a second entry. The existing Google OAuth2 form remains available for manual setup.

## Configure an installation

1. Create a Google Cloud project and configure Google Auth Platform branding and audience. For local testing, keep the app in Testing and add each test email under Audience.
2. Enable Google Analytics Data API for reports, Analytics Admin API for property selection, and Search Console API for site selection and reports. Enable Sheets, Drive, Gmail or Calendar APIs if offering those options.
3. Create an OAuth client of type **Web application** for workflow connections. Register the exact redirect URI displayed by NodeDrop. For the default local installation it is `http://localhost:5678/oauth/callback`. Every distinct scheme, hostname and port needs a registered URI. Cloud workspace subdomains each require an exact redirect. Use separate Google projects for development and production.
4. Configure `GOOGLE_CONNECTION_CLIENT_ID` and `GOOGLE_CONNECTION_CLIENT_SECRET` on both the server and workers through your secret manager. Keep them separate from NodeDrop login settings. Set `PUBLIC_URL` for Docker Compose or `FRONTEND_URL` for the backend. Recreate the affected services to apply changes. Never put secrets in frontend variables, workflow JSON or a committed file.
5. On a fresh browser session, verify both property lists, run a read-only report, then add a second service and confirm the same credential remains selected. Check that the account actually has access to the selected Google properties.

## Access and lifecycle

NodeDrop requests read-only access for Analytics and Search Console. Other services have separate checkboxes with their permissions. Google account identity is verified by Google subject ID, with one connection per workspace and subject. Another workspace member can use it when the owner shares the credential. Sharing applies to the whole connection, including services added later.

NodeDrop stores the access and refresh tokens in the encrypted credentials table. Workers refresh tokens on use. A disconnected account must be reselected after reconnecting. Disconnect removes the credential from NodeDrop. To revoke the Google grant as well, remove the app from [Google account connections](https://myaccount.google.com/connections).

For public availability, review [Google's OAuth verification requirements](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) and [token expiration rules](https://developers.google.com/identity/protocols/oauth2#expiration). Testing grants for these services can expire after seven days.
