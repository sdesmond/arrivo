# Try Arrivo's API in Hoppscotch

1. In Hoppscotch Desktop, open **Collections → Import → OpenAPI** and select [openapi.json](./openapi.json). Repeat the import when the API changes.
2. Set the server origin for your requests, for example `http://localhost:3000` for [local development](../README.md#quick-start). The spec includes `/api/v1` in each path. Send `GET /api/v1/meta` to check connectivity.
3. Send `POST /api/v1/auth/session` with authentication set to **None**, header `X-Arrivo-Client: app` and this JSON body. Replace the username and password with your own.

   ```json
   {
     "client": "app",
     "label": "Hoppscotch",
     "username": "your-username",
     "password": "your-password"
   }
   ```

4. If `mfaRequired` is true, send `POST /api/v1/auth/session/mfa` with the same header, `client` and `label`. Replace `username` and `password` with `mfaTicket` from the response and `code` from your authenticator.
5. Save the returned `sessionToken` as a secret environment variable. Open `GET /api/v1/trips`, choose **Authorization → Bearer Token**, enter `<<sessionToken>>` and send. Use the same authorization for other protected requests.

The import covers [API v1](./api-v1.md). Health checks, event streams and stored file downloads use routes outside v1. See [app sign-in](./api-v1.md#app-sign-in) for session details.
