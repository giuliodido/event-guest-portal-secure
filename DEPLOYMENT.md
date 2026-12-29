# Deployment

## Single origin (recommended)

Run Express on one service (for example Render): it serves both pages and API, so all security headers apply and CORS is not needed.

- Build command: `npm ci`
- Start command: `npm start`
- Variables: `NODE_ENV=production`, `TRUST_PROXY=1`, `ADMIN_USER`, `ADMIN_PASS`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`

## Cloudflare R2

- Keep the bucket private. Do not enable public access.
- Create an API token limited to Object Read and Write on this bucket only.
- Add a lifecycle rule that deletes objects under `incoming/` after one day.
- CORS policy:

```json
[
  {
    "AllowedOrigins": ["https://your-site.example"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 600
  }
]
```

## Split hosting

If the static files are hosted elsewhere: set `apiBaseUrl` in `public/config.js`, set `CORS_ORIGIN` on the API, and configure on the static host the headers that `helmet` would have sent. The CSP must add the API origin and the R2 origin to `connect-src` and `img-src`.
