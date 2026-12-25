import 'dotenv/config';
import http from 'http';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  handleComparePrices,
  handleEstimatePrices,
  handleHelpChat,
  handleLocalRates,
  handleOnlinePrices,
  handleParseItems,
  handleScanBill,
  handleScanList,
  handleScanProduct,
} from './src/lib/aiHandlers';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

// Simple in-memory sliding-window rate limiter for AI endpoints
const rateBuckets = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQ = 30;

function aiRateLimit(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  const key = req.ip || 'unknown';
  const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQ) {
    res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    return;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  next();
}

function requireAppHeader(req: Request, res: Response, next: NextFunction) {
  const marker = req.headers['x-requested-with'];
  if (marker !== 'ShoppingHisab') {
    res.status(403).json({ error: 'Request rejected: missing application header.' });
    return;
  }
  next();
}

function getAiConfig() {
  return {
    apiKey: process.env.GEMINI_API_KEY,
    nvidiaApiKey: process.env.NVDIA_API_KEY || process.env.NVIDIA_API_KEY,
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groundedModel: process.env.GEMINI_GROUNDED_MODEL || 'gemini-3.5-flash-lite',
    userAgent: 'aistudio-build',
  };
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'shopping-hisab', runtime: 'express' });
});

app.post('/api/ai/parse-items', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleParseItems(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/estimate-prices', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleEstimatePrices(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/scan-bill', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleScanBill(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/scan-list', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleScanList(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/compare-prices', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleComparePrices(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/online-prices', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleOnlinePrices(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/local-rates', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleLocalRates(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/help-chat', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleHelpChat(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

app.post('/api/ai/scan-product', aiRateLimit, requireAppHeader, async (req: Request, res: Response) => {
  const result = await handleScanProduct(req.body, getAiConfig());
  res.status(result.status).json(result.body);
});

async function startServer() {
  const httpServer = http.createServer(app);
  const disableHmr = process.env.DISABLE_HMR === 'true';

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : { ws: { server: httpServer } }),
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', async (_req: Request, res: Response, next: NextFunction) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) {
            next();
            return;
          }
          const patched = transformed.code
            .replace('transport.connect(createHMRHandler(handleMessage));', 'void 0;')
            .replace('else throw new SendBeforeConnectError("send was called before connect");', 'else return;')
            .replace('else throw new SendBeforeConnectError("invoke was called before connect");', 'else return;');
          res.type('application/javascript').send(patched);
        } catch {
          next();
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname);
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Shopping Hisab server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
