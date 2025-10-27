# Studious PDF Service

Paged.js + Puppeteer PDF renderer designed to run as a standalone service (e.g. on Render web service).

## Quick start

```bash
cd pdf-service
npm install
npm start
```

The service exposes:

- `GET /healthz` – simple health probe
- `POST /render` – accepts a JSON payload `{ html: string, styles?: string, styleUrls?: string[], fileName?: string, pdfOptions?: object }` and returns an `application/pdf` response.

## Deploying to Render

1. Push this directory to its own repository or a subdirectory in your monorepo.
2. On Render: **Create New → Web Service**.
3. Build Command: `npm install`
4. Start Command: `npm start`
5. Environment variables:
   - `NODE_ENV=production`
   - (optional) `REQUEST_LIMIT=40mb` (defaults to 40 MB)

Render already provides the required `PORT`. The service uses `@sparticuz/chromium`, so no extra system packages are required.

## Request payload

```json
{
  "html": "<main>...</main>",
  "styles": "/* optional inline CSS */",
  "styleUrls": ["https://example.com/styles.css"],
  "fileName": "My Note",
  "pdfOptions": {
    "format": "A4",
    "margin": { "top": "10mm", "bottom": "10mm", "left": "12mm", "right": "12mm" }
  }
}
```

The `pdfOptions` are passed directly to `page.pdf()` and can be used to tweak margins, format, etc.
