import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const SOURCE_ZIP_PATH = path.resolve(__dirname, 'public', 'mehfil-complete-source.zip');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const MIME_EXT_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB

// --- Server-Side Owner PIN Gate & Bearer Session Tokens ---
const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const OWNER_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

interface ClaimedPinHash {
  saltHex: string;
  hashHex: string;
}

// In-memory first-run claimed PIN hash (used only when process.env.OWNER_PORTAL_PIN is unset)
let claimedOwnerPin: ClaimedPinHash | null = null;

// Basic IP rate limiter for PIN verification
const pinAttemptLog = new Map<string, { count: number; resetAt: number }>();
const PIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_PIN_ATTEMPTS = 15;

function getConfiguredEnvPin(): string {
  return (process.env.OWNER_PORTAL_PIN || '').trim();
}

function getPinSource(): 'env' | 'claimed' | 'unconfigured' {
  if (getConfiguredEnvPin().length > 0) return 'env';
  if (claimedOwnerPin) return 'claimed';
  return 'unconfigured';
}

function hashPinScrypt(pin: string): ClaimedPinHash {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(pin, salt, 64);
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
  };
}

function verifyPinScrypt(pin: string, stored: ClaimedPinHash): boolean {
  const salt = Buffer.from(stored.saltHex, 'hex');
  const expected = Buffer.from(stored.hashHex, 'hex');
  const candidate = crypto.scryptSync(pin, salt, 64);
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function verifyConstantTimeString(input: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function verifyOwnerPin(candidatePin: string): boolean {
  const envPin = getConfiguredEnvPin();
  if (envPin.length > 0) {
    return verifyConstantTimeString(candidatePin, envPin);
  }
  if (claimedOwnerPin) {
    return verifyPinScrypt(candidatePin, claimedOwnerPin);
  }
  return false;
}

function issueOwnerToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + OWNER_TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      scope: 'mehfil_owner_portal',
      exp: expiresAt,
      jti: crypto.randomBytes(12).toString('hex'),
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifyOwnerToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      scope?: string;
      exp?: number;
    };
    return (
      parsed.scope === 'mehfil_owner_portal' &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    );
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

function requireOwnerBearer(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !verifyOwnerToken(token)) {
    res.status(401).json({ error: 'Owner PIN authentication required.' });
    return;
  }
  next();
}

function checkPinRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = pinAttemptLog.get(ip);
  if (!entry || entry.resetAt <= now) {
    pinAttemptLog.set(ip, { count: 1, resetAt: now + PIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_PIN_ATTEMPTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

// --- Razorpay Test Mode Checkout Helpers ---
interface PendingTestOrder {
  amountPaise: number;
  currency: string;
  createdAt: number;
}

const pendingTestOrders = new Map<string, PendingTestOrder>();
const TEST_ORDER_TTL_MS = 30 * 60 * 1000;

function prunePendingTestOrders(): void {
  const cutoff = Date.now() - TEST_ORDER_TTL_MS;
  for (const [id, order] of pendingTestOrders.entries()) {
    if (order.createdAt < cutoff) {
      pendingTestOrders.delete(id);
    }
  }
  if (pendingTestOrders.size > 500) {
    const firstKey = pendingTestOrders.keys().next().value;
    if (firstKey) pendingTestOrders.delete(firstKey);
  }
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (
    !keyId ||
    !keySecret ||
    keyId.includes('YOUR_KEY_ID') ||
    keySecret.includes('YOUR_RAZORPAY')
  ) {
    return null;
  }
  return { keyId, keySecret };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'mehfil-ordering-platform',
      env: process.env.NODE_ENV || 'development',
    });
  });

  // --- Owner Portal PIN Authentication Routes ---
  app.get('/api/owner/pin-status', (_req, res) => {
    const source = getPinSource();
    res.json({
      configured: source !== 'unconfigured',
      source,
    });
  });

  app.post('/api/owner/pin-setup', (req, res) => {
    if (getPinSource() !== 'unconfigured') {
      res.status(409).json({ error: 'Owner PIN is already configured.' });
      return;
    }
    const { pin } = req.body as { pin?: unknown };
    if (typeof pin !== 'string' || pin.trim().length < 4 || pin.trim().length > 32) {
      res.status(400).json({ error: 'PIN must be between 4 and 32 characters.' });
      return;
    }
    claimedOwnerPin = hashPinScrypt(pin.trim());
    const session = issueOwnerToken();
    res.status(201).json({ ok: true, ...session });
  });

  app.post('/api/owner/pin-verify', (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkPinRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many PIN attempts. Please wait a few minutes.' });
      return;
    }
    if (getPinSource() === 'unconfigured') {
      res.status(400).json({ error: 'Owner PIN has not been set up yet.' });
      return;
    }
    const { pin } = req.body as { pin?: unknown };
    if (typeof pin !== 'string' || pin.trim().length === 0 || pin.trim().length > 64) {
      res.status(400).json({ error: 'Please enter a valid PIN.' });
      return;
    }
    if (!verifyOwnerPin(pin.trim())) {
      res.status(401).json({ error: 'Incorrect Owner PIN.' });
      return;
    }
    pinAttemptLog.delete(clientIp);
    const session = issueOwnerToken();
    res.json({ ok: true, ...session });
  });

  app.post('/api/owner/pin-change', requireOwnerBearer, (req, res) => {
    if (getPinSource() === 'env') {
      res.status(400).json({
        error:
          'Owner PIN is controlled by the OWNER_PORTAL_PIN environment secret. Update it in Secrets to change.',
      });
      return;
    }
    const { currentPin, newPin } = req.body as { currentPin?: unknown; newPin?: unknown };
    if (typeof currentPin !== 'string' || !verifyOwnerPin(currentPin.trim())) {
      res.status(401).json({ error: 'Current PIN is incorrect.' });
      return;
    }
    if (typeof newPin !== 'string' || newPin.trim().length < 4 || newPin.trim().length > 32) {
      res.status(400).json({ error: 'New PIN must be between 4 and 32 characters.' });
      return;
    }
    claimedOwnerPin = hashPinScrypt(newPin.trim());
    const session = issueOwnerToken();
    res.json({ ok: true, ...session });
  });

  app.get('/api/owner/session', requireOwnerBearer, (_req, res) => {
    res.json({ authenticated: true });
  });

  // --- Razorpay Test Mode Checkout Endpoints ---
  app.post('/api/payments/razorpay/create-order', async (req, res) => {
    try {
      const { amountInRupees, receipt } = req.body as {
        amountInRupees?: unknown;
        receipt?: unknown;
      };
      const numericAmount = Number(amountInRupees);
      if (!Number.isFinite(numericAmount) || numericAmount < 1 || numericAmount > 500000) {
        res.status(400).json({ error: 'Invalid payment amount.' });
        return;
      }

      const amountPaise = Math.round(numericAmount * 100);
      const safeReceipt =
        typeof receipt === 'string' && receipt.trim()
          ? receipt.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36)
          : `mehfil_${Date.now()}`;

      const creds = getRazorpayCredentials();
      if (creds) {
        const authHeader = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
        const rzResp = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt: safeReceipt,
          }),
        });

        if (!rzResp.ok) {
          res.status(502).json({ error: 'Razorpay order initialization failed.' });
          return;
        }
        const rzData = (await rzResp.json()) as { id: string; amount: number; currency: string };
        res.status(201).json({
          mode: 'razorpay_sdk',
          keyId: creds.keyId,
          razorpayOrderId: rzData.id,
          amountPaise: rzData.amount,
          currency: rzData.currency || 'INR',
        });
        return;
      }

      // Preview Test Mode checkout when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not configured yet
      prunePendingTestOrders();
      const testOrderId = `order_test_${crypto.randomBytes(6).toString('hex')}`;
      pendingTestOrders.set(testOrderId, {
        amountPaise,
        currency: 'INR',
        createdAt: Date.now(),
      });
      res.status(201).json({
        mode: 'razorpay_test_checkout',
        keyId: 'rzp_test_mode',
        razorpayOrderId: testOrderId,
        amountPaise,
        currency: 'INR',
      });
    } catch {
      res.status(500).json({ error: 'Unable to initialize online payment.' });
    }
  });

  app.post('/api/payments/razorpay/verify', (req, res) => {
    const { mode, razorpayOrderId, razorpayPaymentId, razorpaySignature, methodLabel } =
      req.body as {
        mode?: unknown;
        razorpayOrderId?: unknown;
        razorpayPaymentId?: unknown;
        razorpaySignature?: unknown;
        methodLabel?: unknown;
      };

    if (typeof razorpayOrderId !== 'string' || !razorpayOrderId.trim()) {
      res.status(400).json({ error: 'Missing Razorpay order ID.' });
      return;
    }

    const cleanMethod =
      typeof methodLabel === 'string' && methodLabel.trim()
        ? methodLabel.trim().slice(0, 32)
        : 'UPI / Card';

    const creds = getRazorpayCredentials();
    if (mode === 'razorpay_sdk' && creds) {
      if (
        typeof razorpayPaymentId !== 'string' ||
        typeof razorpaySignature !== 'string' ||
        !razorpayPaymentId.trim() ||
        !razorpaySignature.trim()
      ) {
        res.status(400).json({ error: 'Incomplete Razorpay payment response.' });
        return;
      }
      const expectedSig = crypto
        .createHmac('sha256', creds.keySecret)
        .update(`${razorpayOrderId.trim()}|${razorpayPaymentId.trim()}`)
        .digest('hex');
      const sigBuf = Buffer.from(razorpaySignature.trim());
      const expBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.status(400).json({ error: 'Payment signature verification failed.' });
        return;
      }
      res.json({
        verified: true,
        paymentConfirmationId: razorpayPaymentId.trim(),
        gateway: `Razorpay (${cleanMethod})`,
      });
      return;
    }

    // Verify server-issued Test Mode order
    prunePendingTestOrders();
    const tracked = pendingTestOrders.get(razorpayOrderId.trim());
    if (!tracked) {
      res.status(400).json({ error: 'Invalid or expired test payment session.' });
      return;
    }
    pendingTestOrders.delete(razorpayOrderId.trim());
    const confirmationId = `pay_test_${crypto.randomBytes(6).toString('hex')}`;
    res.json({
      verified: true,
      paymentConfirmationId: confirmationId,
      gateway: `Razorpay Test Mode (${cleanMethod})`,
    });
  });

  app.get('/api/download-source', (_req, res) => {
    if (!fs.existsSync(SOURCE_ZIP_PATH)) {
      res.status(404).json({ error: 'Source archive not generated yet.' });
      return;
    }
    res.download(SOURCE_ZIP_PATH, 'mehfil-complete-source.zip');
  });

  app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

  app.post('/api/upload-image', requireOwnerBearer, (req, res) => {
    try {
      const { dataUrl } = req.body as { dataUrl?: unknown };
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
        res.status(400).json({ error: 'Invalid image payload.' });
        return;
      }

      const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are supported.' });
        return;
      }

      const mimeType = match[1];
      const ext = MIME_EXT_MAP[mimeType];
      if (!ext) {
        res.status(400).json({ error: 'Unsupported image format.' });
        return;
      }

      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Image must be smaller than 3 MB.' });
        return;
      }

      const fileName = `dish_${crypto.randomUUID()}${ext}`;
      const targetPath = path.resolve(UPLOADS_DIR, fileName);
      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid target path.' });
        return;
      }

      fs.writeFileSync(targetPath, buffer);
      res.status(201).json({ imageUrl: `/uploads/${fileName}` });
    } catch {
      res.status(500).json({ error: 'Failed to store uploaded image.' });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false, maxAge: '7d' }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mehfil server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
