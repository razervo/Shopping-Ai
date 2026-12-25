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
} from '../src/lib/aiHandlers';

interface AssetsFetcher {
  fetch(input: Request | URL | string, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsFetcher;
  GEMINI_API_KEY?: string;
  NVDIA_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_GROUNDED_MODEL?: string;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, service: 'shopping-hisab', runtime: 'cloudflare-worker' });
    }

    if (url.pathname.startsWith('/api/ai/')) {
      if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed.' }, 405);
      }

      if (request.headers.get('x-requested-with') !== 'ShoppingHisab') {
        return jsonResponse({ error: 'Request rejected: missing application header.' }, 403);
      }

      let body: unknown = {};
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }

      const cfg = {
        apiKey: env.GEMINI_API_KEY,
        nvidiaApiKey: env.NVDIA_API_KEY || env.NVIDIA_API_KEY,
        model: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        groundedModel: env.GEMINI_GROUNDED_MODEL || 'gemini-3.5-flash-lite',
      };

      if (url.pathname === '/api/ai/parse-items') {
        const res = await handleParseItems(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/estimate-prices') {
        const res = await handleEstimatePrices(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/scan-bill') {
        const res = await handleScanBill(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/scan-list') {
        const res = await handleScanList(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/compare-prices') {
        const res = await handleComparePrices(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/online-prices') {
        const res = await handleOnlinePrices(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/local-rates') {
        const res = await handleLocalRates(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/help-chat') {
        const res = await handleHelpChat(body, cfg);
        return jsonResponse(res.body, res.status);
      }
      if (url.pathname === '/api/ai/scan-product') {
        const res = await handleScanProduct(body, cfg);
        return jsonResponse(res.body, res.status);
      }

      return jsonResponse({ error: 'API route not found.' }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
