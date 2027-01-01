'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const salonConfig = require('./data/salonConfig');
const store = require('./data/store');

const DEFAULT_PORT = Number(process.env.PORT) || 3456;
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const MAX_BODY_BYTES = 100 * 1024;
const SSE_HEARTBEAT_MS = 20000;
const EXTERNAL_TIMEOUT_MS = 5000;
const PANEL_PIN = String(process.env.PANEL_PIN || '1234').trim();
const SESSION_COOKIE_NAME = 'ravza_panel_session';

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  String(cookieHeader)
    .split(';')
    .forEach((pair) => {
      const idx = pair.indexOf('=');
      if (idx === -1) return;
      const key = pair.slice(0, idx).trim();
      const val = pair.slice(idx + 1).trim();
      if (!key) return;
      try {
        out[key] = decodeURIComponent(val);
      } catch (_) {
        out[key] = val;
      }
    });
  return out;
}

function timingSafePinMatch(inputPin, expectedPin) {
  const a = Buffer.from(String(inputPin || ''), 'utf8');
  const b = Buffer.from(String(expectedPin || ''), 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

function applyCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  applyCorsHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (statusCode, message) => {
      if (settled) return;
      settled = true;
      const err = new Error(message);
      err.statusCode = statusCode;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        fail(413, 'İstek gövdesi çok büyük (maksimum 100 KB).');
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        settled = true;
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          fail(400, 'İstek gövdesi geçerli bir JSON nesnesi olmalıdır.');
          return;
        }
        settled = true;
        resolve(parsed);
      } catch (_) {
        fail(400, 'Geçersiz JSON formatı.');
      }
    });

    req.on('error', () => {
      fail(400, 'İstek gövdesi okunamadı.');
    });
  });
}

function postJsonFireAndForget(targetUrl, bodyObj) {
  try {
    const parsedUrl = new URL(targetUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return false;
    }
    const client = parsedUrl.protocol === 'https:' ? https : http;
    const body = JSON.stringify(bodyObj);

    const request = client.request(
      parsedUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: EXTERNAL_TIMEOUT_MS,
      },
      (response) => {
        response.resume();
      }
    );

    request.on('timeout', () => {
      request.destroy();
    });
    request.on('error', () => {
      // Dış bildirim hatası ana randevu akışını etkilemez
    });

    request.write(body);
    request.end();
    return true;
  } catch (_) {
    return false;
  }
}

function dispatchExternalNotifications(appointment) {
  const result = {
    telegram: false,
    webhook: false,
  };

  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (botToken && chatId) {
    const text = [
      `Yeni Randevu Talebi (${appointment.bookingCode})`,
      `Müşteri: ${appointment.customerName}`,
      `Telefon: ${appointment.customerPhone}`,
      `Usta: ${appointment.barberName}`,
      `Hizmet: ${appointment.serviceNames}`,
      `Tarih/Saat: ${appointment.date} ${appointment.time} - ${appointment.endTime}`,
      `Tutar: ${appointment.totalPrice} TL`,
    ].join('\n');
    const tgUrl = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
    result.telegram = postJsonFireAndForget(tgUrl, {
      chat_id: chatId,
      text,
    });
  }

  const webhookUrl = process.env.WEBHOOK_URL;
  if (webhookUrl) {
    result.webhook = postJsonFireAndForget(webhookUrl, {
      event: 'new_appointment',
      service: 'ravza-kuafor-demo',
      appointment,
      sentAt: new Date().toISOString(),
    });
  }

  return result;
}

function serveStaticFile(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Bu yöntem desteklenmiyor.' });
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch (_) {
    sendJson(res, 400, { error: 'Geçersiz URL yolu.' });
    return;
  }

  if (decodedPath.includes('\0')) {
    sendJson(res, 400, { error: 'Geçersiz URL yolu.' });
    return;
  }

  let relativePath = decodedPath;
  if (relativePath === '/') {
    relativePath = '/index.html';
  } else if (relativePath === '/panel') {
    relativePath = '/panel.html';
  }

  const normalizedRel = relativePath.replace(/^\/+/, '');
  const resolvedPath = path.resolve(PUBLIC_DIR, normalizedRel);
  const relCheck = path.relative(PUBLIC_DIR, resolvedPath);

  if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    sendJson(res, 403, { error: 'Erişim reddedildi.' });
    return;
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendJson(res, 404, { error: 'İstenen dosya bulunamadı.' });
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isImmutableAsset = ['.jpg', '.jpeg', '.png', '.svg', '.webp', '.ico', '.woff2', '.woff', '.ttf'].includes(ext);

    applyCorsHeaders(res);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': isImmutableAsset ? 'public, max-age=3600' : 'no-cache',
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(resolvedPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Dosya okunurken bir hata oluştu.' });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
}

function createAppServer() {
  const sseClients = new Set();
  const activeSessions = new Set();

  function getSessionToken(req) {
    const cookies = parseCookies(req.headers.cookie);
    return cookies[SESSION_COOKIE_NAME] || '';
  }

  function isAuthenticated(req) {
    const token = getSessionToken(req);
    return Boolean(token && activeSessions.has(token));
  }

  function broadcastSse(eventName, data) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(frame);
      } catch (_) {
        sseClients.delete(client);
      }
    }
  }

  const heartbeatTimer = setInterval(() => {
    for (const client of sseClients) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(': heartbeat\n\n');
      } catch (_) {
        sseClients.delete(client);
      }
    }
  }, SSE_HEARTBEAT_MS);

  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || 'localhost';
      const parsedUrl = new URL(req.url || '/', `http://${host}`);
      const pathname = parsedUrl.pathname;
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'OPTIONS') {
        applyCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
      }

      if (pathname === '/panel/' && (method === 'GET' || method === 'HEAD')) {
        res.writeHead(302, { Location: '/panel.html' });
        res.end();
        return;
      }

      if (pathname === '/api/auth/status' && method === 'GET') {
        sendJson(res, 200, { ok: true, authenticated: isAuthenticated(req) });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        if (!timingSafePinMatch(String(body.pin || '').trim(), PANEL_PIN)) {
          sendJson(res, 401, {
            ok: false,
            authenticated: false,
            error: 'Hatalı PIN. Lütfen tekrar deneyin.',
          });
          return;
        }
        const token = crypto.randomBytes(32).toString('hex');
        activeSessions.add(token);
        sendJson(
          res,
          200,
          { ok: true, authenticated: true },
          {
            'Set-Cookie': `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/`,
          }
        );
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        const token = getSessionToken(req);
        if (token) activeSessions.delete(token);
        sendJson(
          res,
          200,
          { ok: true, authenticated: false },
          {
            'Set-Cookie': `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
          }
        );
        return;
      }

      if (pathname === '/api/health' && method === 'GET') {
        const addr = server.address();
        const activePort = addr && typeof addr === 'object' ? addr.port : DEFAULT_PORT;
        sendJson(res, 200, {
          ok: true,
          service: 'ravza-kuafor-demo',
          timestamp: new Date().toISOString(),
          port: activePort,
        });
        return;
      }

      if (pathname === '/api/config' && method === 'GET') {
        sendJson(res, 200, {
          brand: salonConfig.brand,
          barbers: salonConfig.barbers,
          services: salonConfig.services,
          reviews: Array.isArray(salonConfig.reviews) ? salonConfig.reviews : [],
          serverToday: store.formatDateKey(new Date()),
          defaultDate: store.getFirstOpenDate(new Date()),
        });
        return;
      }

      if (pathname === '/api/next-available' && method === 'GET') {
        const durationParam = parsedUrl.searchParams.get('duration');
        const duration = durationParam === null ? undefined : durationParam;
        const result = store.findNextAvailable({ duration });
        if (result.ok === false) {
          sendJson(res, result.statusCode || 400, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/appointments/lookup' && method === 'GET') {
        const query = parsedUrl.searchParams.get('query') || '';
        const result = store.lookupAppointments(query);
        if (!result.ok) {
          sendJson(res, result.statusCode || 400, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/appointments/cancel' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.cancelCustomerAppointment({
          id: body.id,
          query: body.query,
        });
        if (!result.ok) {
          sendJson(res, result.statusCode || 400, { error: result.error });
          return;
        }

        broadcastSse('appointment_updated', {
          appointment: result.appointment,
          notification: result.notification,
          unreadCount: result.unreadCount,
        });
        broadcastSse('notification', {
          notification: result.notification,
          appointment: result.appointment,
          unreadCount: result.unreadCount,
        });

        sendJson(res, 200, {
          ok: true,
          appointment: result.appointment,
          notification: result.notification,
          unreadCount: result.unreadCount,
        });
        return;
      }

      if (pathname === '/api/blocks' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.createBlock(body);
        if (!result.ok) {
          const payload = { error: result.error };
          if (result.conflict) {
            payload.conflict = true;
          }
          sendJson(res, result.statusCode || 400, payload);
          return;
        }

        broadcastSse('appointment_updated', {
          appointment: result.block,
        });

        sendJson(res, 201, {
          ok: true,
          block: result.block,
          appointment: result.block,
        });
        return;
      }

      if (pathname === '/api/availability' && method === 'GET') {
        const date = parsedUrl.searchParams.get('date') || '';
        const barberId = parsedUrl.searchParams.get('barberId') || '';
        const durationParam = parsedUrl.searchParams.get('duration');
        const duration = durationParam === null ? undefined : durationParam;

        const result = store.getAvailability({ date, barberId, duration });
        if (result.ok === false) {
          sendJson(res, result.statusCode || 400, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/appointments' && method === 'GET') {
        const date = parsedUrl.searchParams.get('date') || undefined;
        const barberId = parsedUrl.searchParams.get('barberId') || undefined;
        const status = parsedUrl.searchParams.get('status') || undefined;
        const result = store.listAppointments({ date, barberId, status });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/appointments' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.createAppointment(body);
        if (!result.ok) {
          const payload = { error: result.error };
          if (result.conflict) {
            payload.conflict = true;
          }
          sendJson(res, result.statusCode || 400, payload);
          return;
        }

        const externalNotification = dispatchExternalNotifications(result.appointment);
        broadcastSse('new_appointment', {
          appointment: result.appointment,
          notification: result.notification,
          unreadCount: result.unreadCount,
        });

        sendJson(res, 201, {
          appointment: result.appointment,
          notification: result.notification,
          externalNotification,
        });
        return;
      }

      const patchMatch = /^\/api\/appointments\/([^/]+)$/.exec(pathname);
      if (patchMatch && method === 'PATCH') {
        let appointmentId;
        try {
          appointmentId = decodeURIComponent(patchMatch[1]);
        } catch (_) {
          sendJson(res, 400, { error: 'Geçersiz randevu kimliği.' });
          return;
        }

        const body = await readJsonBody(req);
        const result = store.updateAppointmentStatus(appointmentId, body.status);
        if (!result.ok) {
          sendJson(res, result.statusCode || 400, { error: result.error });
          return;
        }

        broadcastSse('appointment_updated', {
          appointment: result.appointment,
        });

        sendJson(res, 200, {
          appointment: result.appointment,
          notification: result.notification,
          unreadCount: result.unreadCount,
        });
        return;
      }

      if (pathname === '/api/notifications/stream' && method === 'GET') {
        applyCorsHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        if (typeof res.flushHeaders === 'function') {
          res.flushHeaders();
        }
        res.write('event: connected\ndata: {"ok":true}\n\n');
        sseClients.add(res);

        const cleanup = () => {
          sseClients.delete(res);
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
        res.on('error', cleanup);
        return;
      }

      if (pathname === '/api/notifications/read-all' && method === 'POST') {
        const result = store.markAllNotificationsRead();
        broadcastSse('notifications_read', { unreadCount: 0 });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/notifications' && method === 'GET') {
        const limitParam = parsedUrl.searchParams.get('limit');
        const result = store.getNotifications(limitParam === null ? 50 : limitParam);
        sendJson(res, 200, result);
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'API uç noktası bulunamadı.' });
        return;
      }

      serveStaticFile(req, res, pathname);
    } catch (err) {
      if (err && err.statusCode) {
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }
      sendJson(res, 500, { error: 'Sunucu tarafında beklenmeyen bir hata oluştu.' });
    }
  });

  server.on('close', () => {
    clearInterval(heartbeatTimer);
    for (const client of sseClients) {
      try {
        client.end();
      } catch (_) {
        // Kapatma hatasını yoksay
      }
    }
    sseClients.clear();
  });

  return server;
}

if (require.main === module) {
  store.ensureSeeded();
  const server = createAppServer();
  server.listen(DEFAULT_PORT, () => {
    const addr = server.address();
    const port = addr && typeof addr === 'object' ? addr.port : DEFAULT_PORT;
    console.log(`Ravza Kuaför sunucusu hazır: http://localhost:${port}`);
    console.log(`Yönetim paneli: http://localhost:${port}/panel`);
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  createAppServer,
};
