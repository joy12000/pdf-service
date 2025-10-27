import express from 'express';
import cors from 'cors';
import compression from 'compression';
import { body, validationResult } from 'express-validator';
import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

const PORT = process.env.PORT || 3000;
const PAGED_JS_CDN = process.env.PAGED_JS_CDN || 'https://unpkg.com/pagedjs/dist/paged.polyfill.js';

const app = express();
app.use(cors());
app.use(compression());
const requestLimit = process.env.REQUEST_LIMIT || '25mb';
app.use(express.json({ limit: requestLimit }));

let browserPromise;

async function getBrowser() {
  if (!browserPromise) {
    const executablePath =
      process.env.CHROME_EXECUTABLE_PATH ||
      process.env.PUPPETEER_EXECUTABLE_PATH ||
      (await chromium.executablePath());

    const launchOptions = {
      args: [...chromium.args, '--font-render-hinting=none'],
      defaultViewport: chromium.defaultViewport,
      executablePath,
      headless: chromium.headless,
      ignoreHTTPSErrors: true,
    };

    browserPromise = puppeteer.launch(launchOptions).catch(err => {
      browserPromise = null;
      throw err;
    });
  }
  return browserPromise;
}

function sanitizeFileName(name) {
  return (name || 'document')
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'document';
}

function buildHtmlDocument({ html, styles, styleUrls = [] }) {
  const baseStyles = `
    :root {
      color-scheme: light dark;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: white;
      color: black;
      font-family: "Noto Sans KR", "Segoe UI", system-ui, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .pagedjs_page {
      box-shadow: none !important;
    }
  `;

  const linkTags = styleUrls
    .filter(Boolean)
    .map(url => `<link rel="stylesheet" href="${url}" />`)
    .join('\n');

  return `<!DOCTYPE html>
  <html lang="ko">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      ${linkTags}
      <style>${baseStyles}\n${styles || ''}</style>
    </head>
    <body>
      ${html}
      <script src="${PAGED_JS_CDN}"></script>
      <script>
        document.addEventListener('DOMContentLoaded', () => {
          const finish = () => {
            document.dispatchEvent(new Event('studious:pagedready'));
          };

          if (window.PagedPolyfill) {
            document.addEventListener('pagedjs:rendered', finish, { once: true });
            document.addEventListener('pagedjs:error', event => {
              console.error('Paged.js error', event);
              finish();
            }, { once: true });
          } else {
            finish();
          }
        });
      </script>
    </body>
  </html>`;
}

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

app.post(
  '/render',
  [
    body('html').isString().notEmpty(),
    body('styles').optional().isString(),
    body('styleUrls').optional().isArray(),
    body('fileName').optional().isString(),
    body('pdfOptions').optional().isObject(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { html, styles, styleUrls, fileName, pdfOptions } = req.body;
    const finalHtml = buildHtmlDocument({ html, styles, styleUrls });

    let browser;
    let page;

    try {
      browser = await getBrowser();
      page = await browser.newPage();

      await page.setContent(finalHtml, {
        waitUntil: ['domcontentloaded', 'networkidle0'],
      });

      await page.evaluate(() => {
        return new Promise((resolve, reject) => {
          const done = () => resolve(true);
          const fail = event => reject(event?.detail || new Error('Paged.js rendering failed'));

          document.addEventListener('studious:pagedready', done, { once: true });
          document.addEventListener('pagedjs:error', fail, { once: true });

          setTimeout(() => resolve(false), 10000);
        });
      });

      const defaultPdfOptions = {
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: '12mm', right: '12mm', bottom: '16mm', left: '12mm' },
      };

      const pdfBuffer = await page.pdf({ ...defaultPdfOptions, ...(pdfOptions || {}) });
      const safeName = sanitizeFileName(fileName);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      console.error('[pdf-service] Failed to render PDF', error);
      res.status(500).json({ error: 'Failed to create PDF', detail: String(error?.message || error) });
    } finally {
      if (page) {
        await page.close().catch(() => {});
      }
    }
  }
);

app.listen(PORT, () => {
  console.log(`[pdf-service] Listening on port ${PORT}`);
});

async function shutdown() {
  console.log('[pdf-service] Shutting down');
  if (browserPromise) {
    try {
      const browser = await browserPromise;
      await browser.close();
    } catch (err) {
      console.error('[pdf-service] Error closing browser', err);
    }
  }
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
