import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(PROJECT_ROOT, 'server.js');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateKey(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function getNextOpenDateAfterTomorrow() {
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() + 2);
  while (cursor.getDay() === 0) {
    cursor.setDate(cursor.getDate() + 1);
  }
  return formatDateKey(cursor);
}

function request(baseUrl, urlPath, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    const bodyText = options.body !== undefined ? JSON.stringify(options.body) : null;
    const headers = { ...(options.headers || {}) };
    if (bodyText !== null) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyText);
    }

    const req = http.request(
      url,
      {
        method: options.method || 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = raw ? JSON.parse(raw) : null;
          } catch (_) {
            json = null;
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            raw,
            json,
          });
        });
      }
    );

    req.on('error', reject);
    if (bodyText !== null) {
      req.write(bodyText);
    }
    req.end();
  });
}

function openSseStream(baseUrl, urlPath) {
  const events = [];
  const waiters = [];
  let buffer = '';
  let req;
  let resRef = null;

  const notify = () => {
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const w = waiters[i];
      const idx = events.findIndex((e) => e.event === w.eventName);
      if (idx !== -1) {
        waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(events.splice(idx, 1)[0]);
      }
    }
  };

  const parseBuffer = () => {
    let sepIdx;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (!block.trim() || block.startsWith(':')) continue;

      let eventName = 'message';
      const dataLines = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      const dataText = dataLines.join('\n');
      let data = dataText;
      try {
        data = JSON.parse(dataText);
      } catch (_) {
        // Düz metin olarak bırak
      }
      events.push({ event: eventName, data });
      notify();
    }
  };

  req = http.get(new URL(urlPath, baseUrl), { headers: { Accept: 'text/event-stream' } }, (res) => {
    resRef = res;
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buffer += chunk.replace(/\r\n/g, '\n');
      parseBuffer();
    });
  });

  req.on('error', () => {
    // Bağlantı kapanırken oluşabilecek iptal hatasını yoksay
  });

  return {
    waitForEvent(eventName, timeoutMs = 4000) {
      const existingIdx = events.findIndex((e) => e.event === eventName);
      if (existingIdx !== -1) {
        return Promise.resolve(events.splice(existingIdx, 1)[0]);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const wIdx = waiters.findIndex((w) => w.resolve === resolve);
          if (wIdx !== -1) waiters.splice(wIdx, 1);
          reject(new Error(`SSE olayı zaman aşımına uğradı: ${eventName}`));
        }, timeoutMs);
        waiters.push({ eventName, resolve, reject, timer });
      });
    },
    close() {
      for (const w of waiters) {
        clearTimeout(w.timer);
      }
      waiters.length = 0;
      try {
        if (resRef) resRef.destroy();
      } catch (_) {
        // ignore
      }
      try {
        req.destroy();
      } catch (_) {
        // ignore
      }
    },
  };
}

async function waitForServer(baseUrl, child, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Sunucu erken kapandı (exitCode=${child.exitCode})`);
    }
    try {
      const res = await request(baseUrl, '/api/health');
      if (res.status === 200) return;
    } catch (_) {
      // Henüz dinlemeye başlamadı
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Sunucu zamanında ayağa kalkmadı.');
}

async function runTests() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ravza-kuafor-test-'));
  const port = 3499;
  const baseUrl = `http://127.0.0.1:${port}`;
  let stderrText = '';

  const child = spawn(process.execPath, [SERVER_PATH], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      RAVZA_DATA_DIR: tempDir,
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_CHAT_ID: '',
      WEBHOOK_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stderr.on('data', (chunk) => {
    stderrText += chunk.toString('utf8');
  });

  let sse = null;
  let passed = 0;
  let failed = 0;

  async function test(name, fn) {
    try {
      await fn();
      passed += 1;
      console.log(`PASS  ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL  ${name}`);
      console.error(`      ${err && err.stack ? err.stack : err}`);
    }
  }

  try {
    await waitForServer(baseUrl, child);

    let defaultDate = '';
    const testDate = getNextOpenDateAfterTomorrow();
    let createdAppointmentId = '';
    let createdBookingCode = '';
    let blockId = '';

    await test('1. GET /api/health -> 200 ve ok: true', async () => {
      const res = await request(baseUrl, '/api/health');
      assert.equal(res.status, 200);
      assert.equal(res.json?.ok, true);
      assert.equal(res.json?.service, 'ravza-kuafor-demo');
      assert.equal(res.json?.port, port);
    });

    await test('2. GET /api/config -> 3 usta, 6 hizmet, reviews, Selçuklu adresi ve defaultDate', async () => {
      const res = await request(baseUrl, '/api/config');
      assert.equal(res.status, 200);
      assert.equal(res.json?.barbers?.length, 3);
      assert.equal(res.json?.services?.length, 6);
      assert.ok(Array.isArray(res.json?.reviews) && res.json.reviews.length >= 4);
      assert.match(String(res.json?.brand?.address || ''), /Selçuklu/i);
      assert.equal(res.json?.brand?.openTime, '09:00');
      assert.match(res.json?.defaultDate, /^\d{4}-\d{2}-\d{2}$/);
      defaultDate = res.json.defaultDate;
      const [y, m, d] = defaultDate.split('-').map(Number);
      assert.notEqual(new Date(y, m - 1, d).getDay(), 0, 'defaultDate Pazar olamaz');
    });

    await test('3. GET /api/availability -> demo dolu slotları booked/DOLU döner', async () => {
      const resUsta1 = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(defaultDate)}&barberId=usta-1&duration=30`
      );
      assert.equal(resUsta1.status, 200);
      assert.equal(resUsta1.json?.closed, false);

      const byTime = new Map(resUsta1.json.slots.map((s) => [s.time, s]));
      for (const bookedTime of ['11:00', '14:00', '14:30', '16:30']) {
        const slot = byTime.get(bookedTime);
        assert.ok(slot, `${bookedTime} slotu bulunmalı`);
        assert.equal(slot.status, 'booked', `${bookedTime} booked olmalı`);
        assert.equal(slot.label, 'DOLU', `${bookedTime} label DOLU olmalı`);
      }

      const resUsta2 = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(defaultDate)}&barberId=usta-2&duration=30`
      );
      assert.equal(resUsta2.status, 200);
      const usta2Slot13 = resUsta2.json.slots.find((s) => s.time === '13:00');
      assert.equal(usta2Slot13?.status, 'booked');
      assert.equal(usta2Slot13?.label, 'DOLU');
    });

    await test('4. SSE /api/notifications/stream bağlantısı açılır ve connected olayı gelir', async () => {
      sse = openSseStream(baseUrl, '/api/notifications/stream');
      const evt = await sse.waitForEvent('connected', 4000);
      assert.equal(evt.event, 'connected');
      assert.equal(evt.data?.ok, true);
    });

    await test('5. POST /api/appointments (60 dk) -> 201, RVZ kodu, bildirim ve SSE new_appointment', async () => {
      const ssePromise = sse.waitForEvent('new_appointment', 4000);
      const res = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'Test Müşteri',
          customerPhone: '0533 111 22 33',
          customerNotes: 'Otomatik test randevusu',
          barberId: 'usta-3',
          serviceIds: ['sac-sakal'],
          date: testDate,
          time: '10:00',
        },
      });
      assert.equal(res.status, 201);
      assert.ok(res.json?.appointment?.id);
      assert.match(res.json?.appointment?.bookingCode, /^RVZ-[A-Z0-9]{4}$/);
      assert.equal(res.json?.appointment?.totalDurationMin, 60);
      assert.equal(res.json?.appointment?.endTime, '11:00');
      assert.equal(res.json?.notification?.type, 'new_appointment');
      assert.equal(res.json?.notification?.read, false);
      createdAppointmentId = res.json.appointment.id;
      createdBookingCode = res.json.appointment.bookingCode;

      const sseEvent = await ssePromise;
      assert.equal(sseEvent.event, 'new_appointment');
      assert.equal(sseEvent.data?.appointment?.id, createdAppointmentId);
      assert.equal(sseEvent.data?.notification?.bookingCode, res.json.appointment.bookingCode);
      assert.ok(sseEvent.data?.unreadCount >= 1);
    });

    await test('6. Aynı usta + tarih + 10:00 ikinci randevu -> 409', async () => {
      const res = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'Çakışan Kişi',
          customerPhone: '0533 222 33 44',
          barberId: 'usta-3',
          serviceId: 'sac-kesim',
          date: testDate,
          time: '10:00',
        },
      });
      assert.equal(res.status, 409);
      assert.equal(res.json?.conflict, true);
    });

    await test('7. Aynı usta + tarih + 10:30 (ikinci yarı çakışması) -> 409', async () => {
      const res = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'İkinci Yarı',
          customerPhone: '0533 333 44 55',
          barberId: 'usta-3',
          serviceId: 'sac-kesim',
          date: testDate,
          time: '10:30',
        },
      });
      assert.equal(res.status, 409);
      assert.equal(res.json?.conflict, true);
    });

    await test('8. 09:30 için 60 dk (09:30-10:30) -> 409 ve availability insufficient', async () => {
      const avail = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(testDate)}&barberId=usta-3&duration=60`
      );
      assert.equal(avail.status, 200);
      const slot0930 = avail.json.slots.find((s) => s.time === '09:30');
      assert.ok(slot0930, '09:30 slotu bulunmalı');
      assert.equal(slot0930.status, 'insufficient');
      assert.equal(slot0930.label, 'Süre yetmez');

      const res = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'Önceki Slot',
          customerPhone: '0533 444 55 66',
          barberId: 'usta-3',
          serviceIds: ['sac-sakal'],
          date: testDate,
          time: '09:30',
        },
      });
      assert.equal(res.status, 409);
      assert.equal(res.json?.conflict, true);
    });

    await test('9. PATCH cancelled -> 200 ve 10:00 ile 10:30 tekrar available', async () => {
      assert.ok(createdAppointmentId, 'Test 5 randevu ID mevcut olmalı');
      const ssePromise = sse.waitForEvent('appointment_updated', 4000);
      const res = await request(baseUrl, `/api/appointments/${encodeURIComponent(createdAppointmentId)}`, {
        method: 'PATCH',
        body: { status: 'cancelled' },
      });
      assert.equal(res.status, 200);
      assert.equal(res.json?.appointment?.status, 'cancelled');

      const updatedEvt = await ssePromise;
      assert.equal(updatedEvt.data?.appointment?.status, 'cancelled');

      const avail = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(testDate)}&barberId=usta-3&duration=30`
      );
      assert.equal(avail.status, 200);
      const byTime = new Map(avail.json.slots.map((s) => [s.time, s]));
      assert.equal(byTime.get('10:00')?.status, 'available');
      assert.equal(byTime.get('10:30')?.status, 'available');
    });

    await test('10. POST /api/appointments geçersiz veri -> 400', async () => {
      const shortName = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'Al',
          customerPhone: '0533 555 66 77',
          barberId: 'usta-3',
          serviceId: 'sac-kesim',
          date: testDate,
          time: '12:00',
        },
      });
      assert.equal(shortName.status, 400);

      const shortPhone = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'Geçerli İsim',
          customerPhone: '0533 12',
          barberId: 'usta-3',
          serviceId: 'sac-kesim',
          date: testDate,
          time: '12:00',
        },
      });
      assert.equal(shortPhone.status, 400);
    });

    await test('11. POST /api/notifications/read-all -> unreadCount: 0', async () => {
      const ssePromise = sse.waitForEvent('notifications_read', 4000);
      const res = await request(baseUrl, '/api/notifications/read-all', {
        method: 'POST',
      });
      assert.equal(res.status, 200);
      assert.equal(res.json?.ok, true);
      assert.equal(res.json?.unreadCount, 0);

      const evt = await ssePromise;
      assert.equal(evt.data?.unreadCount, 0);

      const listRes = await request(baseUrl, '/api/notifications');
      assert.equal(listRes.status, 200);
      assert.equal(listRes.json?.unreadCount, 0);
    });

    await test('12. GET /api/next-available?duration=30 -> found: true ve geçerli slot', async () => {
      const res = await request(baseUrl, '/api/next-available?duration=30');
      assert.equal(res.status, 200);
      assert.equal(res.json?.found, true);
      assert.match(res.json?.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(res.json?.time, /^\d{2}:\d{2}$/);
      assert.match(res.json?.endTime, /^\d{2}:\d{2}$/);
      assert.ok(res.json?.barberId);
      assert.ok(res.json?.barberName);
      assert.ok(res.json?.dateLabel);
      assert.equal(res.json?.duration, 30);
    });

    await test('13. GET /api/appointments/lookup -> kod ve telefon ile bulma, geçersizde 400', async () => {
      const badRes = await request(baseUrl, '/api/appointments/lookup?query=12');
      assert.equal(badRes.status, 400);

      const byCode = await request(
        baseUrl,
        `/api/appointments/lookup?query=${encodeURIComponent(createdBookingCode.toLowerCase())}`
      );
      assert.equal(byCode.status, 200);
      assert.equal(byCode.json?.ok, true);
      assert.equal(byCode.json?.appointments?.length, 1);
      assert.equal(byCode.json.appointments[0].id, createdAppointmentId);

      const byPhone = await request(
        baseUrl,
        `/api/appointments/lookup?query=${encodeURIComponent('5331112233')}`
      );
      assert.equal(byPhone.status, 200);
      assert.ok(byPhone.json?.appointments?.some((a) => a.id === createdAppointmentId));
    });

    await test('14. POST /api/blocks -> 201, 409 çakışma, lookup hariç, stats.blocksCount ve kilidi açma', async () => {
      const beforeList = await request(baseUrl, `/api/appointments?date=${encodeURIComponent(testDate)}`);
      assert.equal(beforeList.status, 200);
      const revBefore = beforeList.json.stats.estimatedRevenue;
      const blocksBefore = beforeList.json.stats.blocksCount;

      const blockRes = await request(baseUrl, '/api/blocks', {
        method: 'POST',
        body: {
          barberId: 'usta-3',
          date: testDate,
          time: '15:00',
          durationMin: 60,
          reason: 'Öğle Molası',
        },
      });
      assert.equal(blockRes.status, 201);
      assert.equal(blockRes.json?.block?.type, 'block');
      assert.equal(blockRes.json?.block?.status, 'blocked');
      assert.match(blockRes.json?.block?.bookingCode, /^BLK-[A-Z0-9]{4}$/);
      blockId = blockRes.json.block.id;

      // Aynı saate randevu -> 409
      const clashRes = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'Blokaj Çakışma',
          customerPhone: '0533 999 00 11',
          barberId: 'usta-3',
          serviceId: 'sac-kesim',
          date: testDate,
          time: '15:30',
        },
      });
      assert.equal(clashRes.status, 409);
      assert.equal(clashRes.json?.conflict, true);

      // Availability -> booked / DOLU + blocked: true
      const availBlocked = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(testDate)}&barberId=usta-3&duration=30`
      );
      const slot1500 = availBlocked.json.slots.find((s) => s.time === '15:00');
      const slot1530 = availBlocked.json.slots.find((s) => s.time === '15:30');
      assert.equal(slot1500?.status, 'booked');
      assert.equal(slot1500?.label, 'DOLU');
      assert.equal(slot1500?.blocked, true);
      assert.equal(slot1530?.status, 'booked');

      // Lookup blokajları dışlamalı
      const lookupBlock = await request(
        baseUrl,
        `/api/appointments/lookup?query=${encodeURIComponent(blockRes.json.block.bookingCode)}`
      );
      assert.equal(lookupBlock.status, 200);
      assert.equal(lookupBlock.json?.appointments?.length, 0);

      // İstatistikler: blocksCount +1, estimatedRevenue değişmemeli
      const duringList = await request(baseUrl, `/api/appointments?date=${encodeURIComponent(testDate)}`);
      assert.equal(duringList.json.stats.blocksCount, blocksBefore + 1);
      assert.equal(duringList.json.stats.estimatedRevenue, revBefore);

      // Kilidi aç (PATCH cancelled) -> slot tekrar available
      const unlockEvtPromise = sse.waitForEvent('appointment_updated', 4000);
      const unlockRes = await request(baseUrl, `/api/appointments/${encodeURIComponent(blockId)}`, {
        method: 'PATCH',
        body: { status: 'cancelled' },
      });
      assert.equal(unlockRes.status, 200);
      assert.equal(unlockRes.json?.appointment?.status, 'cancelled');
      await unlockEvtPromise;

      const availUnlocked = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(testDate)}&barberId=usta-3&duration=30`
      );
      assert.equal(availUnlocked.json.slots.find((s) => s.time === '15:00')?.status, 'available');
      assert.equal(availUnlocked.json.slots.find((s) => s.time === '15:30')?.status, 'available');

      const afterList = await request(baseUrl, `/api/appointments?date=${encodeURIComponent(testDate)}`);
      assert.equal(afterList.json.stats.blocksCount, blocksBefore);
    });

    await test('15. POST /api/appointments/cancel -> yanlışta 403, doğruda 200 + customer_cancelled SSE + slot açılır', async () => {
      const createRes = await request(baseUrl, '/api/appointments', {
        method: 'POST',
        body: {
          customerName: 'İptal Müşteri',
          customerPhone: '0534 777 88 99',
          barberId: 'usta-3',
          serviceId: 'sac-kesim',
          date: testDate,
          time: '17:00',
        },
      });
      assert.equal(createRes.status, 201);
      const cancelId = createRes.json.appointment.id;
      const cancelCode = createRes.json.appointment.bookingCode;

      const wrongRes = await request(baseUrl, '/api/appointments/cancel', {
        method: 'POST',
        body: { id: cancelId, query: 'RVZ-0000' },
      });
      assert.equal(wrongRes.status, 403);

      const notifPromise = sse.waitForEvent('notification', 4000);
      const updatedPromise = sse.waitForEvent('appointment_updated', 4000);
      const okRes = await request(baseUrl, '/api/appointments/cancel', {
        method: 'POST',
        body: { id: cancelId, query: cancelCode.toLowerCase() },
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.json?.ok, true);
      assert.equal(okRes.json?.appointment?.status, 'cancelled');
      assert.equal(okRes.json?.notification?.type, 'customer_cancelled');
      assert.equal(okRes.json?.notification?.read, false);

      const notifEvt = await notifPromise;
      assert.equal(notifEvt.data?.notification?.type, 'customer_cancelled');
      await updatedPromise;

      const repeatRes = await request(baseUrl, '/api/appointments/cancel', {
        method: 'POST',
        body: { id: cancelId, query: '5347778899' },
      });
      assert.equal(repeatRes.status, 400);

      const avail = await request(
        baseUrl,
        `/api/availability?date=${encodeURIComponent(testDate)}&barberId=usta-3&duration=30`
      );
      assert.equal(avail.json.slots.find((s) => s.time === '17:00')?.status, 'available');
    });

    await test('16. Statik route kontrolleri (/, /panel, /assets/logo-ravza.jpg)', async () => {
      const logoRes = await request(baseUrl, '/assets/logo-ravza.jpg');
      assert.equal(logoRes.status, 200);
      assert.match(String(logoRes.headers['content-type']), /image\/jpeg/i);

      const indexRes = await request(baseUrl, '/');
      assert.equal(indexRes.status, 200);
      assert.match(String(indexRes.headers['content-type']), /text\/html/i);

      const panelRes = await request(baseUrl, '/panel');
      assert.equal(panelRes.status, 200);
      assert.match(String(panelRes.headers['content-type']), /text\/html/i);

      // Path traversal koruması
      const traversalRes = await request(baseUrl, '/..%2fpackage.json');
      assert.ok(traversalRes.status === 403 || traversalRes.status === 404);
    });

    await test('17. PIN Auth (/api/auth/status, login 401/200, cookie, logout)', async () => {
      const initial = await request(baseUrl, '/api/auth/status');
      assert.equal(initial.status, 200);
      assert.equal(initial.json?.authenticated, false);

      const badLogin = await request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { pin: '0000' },
      });
      assert.equal(badLogin.status, 401);
      assert.equal(badLogin.json?.authenticated, false);

      const goodLogin = await request(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { pin: '1234' },
      });
      assert.equal(goodLogin.status, 200);
      assert.equal(goodLogin.json?.authenticated, true);
      const setCookieHeader = goodLogin.headers['set-cookie'];
      const cookiePair = Array.isArray(setCookieHeader)
        ? setCookieHeader[0].split(';')[0]
        : String(setCookieHeader || '').split(';')[0];
      assert.match(cookiePair, /^ravza_panel_session=/);

      const authedStatus = await request(baseUrl, '/api/auth/status', {
        headers: { Cookie: cookiePair },
      });
      assert.equal(authedStatus.status, 200);
      assert.equal(authedStatus.json?.authenticated, true);

      const logoutRes = await request(baseUrl, '/api/auth/logout', {
        method: 'POST',
        headers: { Cookie: cookiePair },
      });
      assert.equal(logoutRes.status, 200);
      assert.equal(logoutRes.json?.authenticated, false);

      const afterLogout = await request(baseUrl, '/api/auth/status', {
        headers: { Cookie: cookiePair },
      });
      assert.equal(afterLogout.status, 200);
      assert.equal(afterLogout.json?.authenticated, false);
    });
  } finally {
    if (sse) sse.close();
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          resolve();
        }, 2000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(`\nÖzet: ${passed} PASS, ${failed} FAIL`);
  if (failed > 0) {
    if (stderrText) console.error('Sunucu stderr:\n' + stderrText);
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Test çalıştırıcı hatası:', err);
  process.exit(1);
});
