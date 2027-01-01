'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const salonConfig = require('./salonConfig');

const VALID_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled'];
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SHORT_DAYS_TR = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const SHORT_MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

const STATUS_LABELS = {
  pending: 'Beklemede',
  confirmed: 'Onaylandı',
  completed: 'Tamamlandı',
  cancelled: 'İptal Edildi',
  blocked: 'Blokaj',
};

function getDataDir() {
  return process.env.RAVZA_DATA_DIR
    ? path.resolve(process.env.RAVZA_DATA_DIR)
    : __dirname;
}

function getFilePaths() {
  const dir = getDataDir();
  return {
    dir,
    appointmentsFile: path.join(dir, 'appointments.json'),
    notificationsFile: path.join(dir, 'notifications.json'),
  };
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const suffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = `${filePath}.${suffix}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch (_) {
      // Temp dosya temizleme hatasını yoksay
    }
    throw err;
  }
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function formatDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Geçersiz tarih nesnesi.');
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseDateKey(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function timeToMin(timeStr) {
  if (typeof timeStr !== 'string') return NaN;
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return NaN;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return NaN;
  return hour * 60 + minute;
}

function minToTime(totalMin) {
  const clamped = Math.max(0, Math.floor(Number(totalMin) || 0));
  const hour = Math.floor(clamped / 60);
  const minute = clamped % 60;
  return `${pad2(hour)}:${pad2(minute)}`;
}

function getNowMinutes(now = new Date()) {
  return now.getHours() * 60 + now.getMinutes();
}

function isClosedDate(dateStr) {
  const parsed = parseDateKey(dateStr);
  if (!parsed) return false;
  const closedDays = Array.isArray(salonConfig.brand.closedDays)
    ? salonConfig.brand.closedDays
    : [];
  return closedDays.includes(parsed.getDay());
}

function getFirstOpenDate(fromDate = new Date()) {
  const base = fromDate instanceof Date ? fromDate : new Date(fromDate);
  const cursor = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, 0, 0, 0);
  const closedDays = Array.isArray(salonConfig.brand.closedDays)
    ? salonConfig.brand.closedDays
    : [];
  for (let i = 0; i < 14; i += 1) {
    if (!closedDays.includes(cursor.getDay())) {
      return formatDateKey(cursor);
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return formatDateKey(cursor);
}

function findBarber(barberId) {
  return salonConfig.barbers.find((b) => b.id === barberId) || null;
}

function findService(serviceId) {
  return salonConfig.services.find((s) => s.id === serviceId) || null;
}

function generateCode(existingAppointments, prefix = 'RVZ') {
  const used = new Set(existingAppointments.map((a) => a.bookingCode));
  for (let attempt = 0; attempt < 500; attempt += 1) {
    let suffix = '';
    for (let i = 0; i < 4; i += 1) {
      suffix += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    }
    const code = `${prefix}-${suffix}`;
    if (!used.has(code)) {
      return code;
    }
  }
  return `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 4)}`;
}

function generateBookingCode(existingAppointments) {
  return generateCode(existingAppointments, 'RVZ');
}

function formatReadableDate(dateStr) {
  const parsed = parseDateKey(dateStr);
  if (!parsed) return dateStr;
  return `${pad2(parsed.getDate())}.${pad2(parsed.getMonth() + 1)}.${parsed.getFullYear()}`;
}

function formatShortDateLabel(dateObj) {
  return `${SHORT_DAYS_TR[dateObj.getDay()]}, ${dateObj.getDate()} ${SHORT_MONTHS_TR[dateObj.getMonth()]}`;
}

function isBlockRecord(record) {
  return Boolean(record && record.type === 'block');
}

function buildDemoSeedData() {
  const targetDate = getFirstOpenDate(new Date());
  const nowIso = new Date().toISOString();

  const definitions = [
    {
      barberId: 'usta-1',
      time: '11:00',
      serviceId: 'sac-kesim',
      status: 'confirmed',
      customerName: 'Emre Kaya',
      customerPhone: '0532 411 22 33',
      customerNotes: 'Modern taper fade tercih ediyor.',
      bookingCode: 'RVZ-1042',
    },
    {
      barberId: 'usta-1',
      time: '14:00',
      serviceId: 'sac-sakal',
      status: 'confirmed',
      customerName: 'Mert Yılmaz',
      customerPhone: '0544 612 78 90',
      customerNotes: 'Sıcak havlu bakımı dahil.',
      bookingCode: 'RVZ-2084',
    },
    {
      barberId: 'usta-1',
      time: '16:30',
      serviceId: 'sakal-bakim',
      status: 'pending',
      customerName: 'Ahmet Demir',
      customerPhone: '0555 203 44 19',
      customerNotes: 'Ustura hattı doğal kalsın.',
      bookingCode: 'RVZ-3159',
    },
    {
      barberId: 'usta-2',
      time: '13:00',
      serviceId: 'sac-kesim',
      status: 'confirmed',
      customerName: 'Kaan Öztürk',
      customerPhone: '0507 889 15 42',
      customerNotes: 'Klasik makas kesim.',
      bookingCode: 'RVZ-4271',
    },
  ];

  const appointments = definitions.map((item, index) => {
    const barber = findBarber(item.barberId);
    const service = findService(item.serviceId);
    const startMin = timeToMin(item.time);
    const endTime = minToTime(startMin + service.durationMin);
    const createdAt = new Date(Date.now() - (definitions.length - index) * 18 * 60 * 1000).toISOString();

    return {
      id: crypto.randomUUID(),
      bookingCode: item.bookingCode,
      status: item.status,
      barberId: barber.id,
      barberName: barber.name,
      services: [
        {
          id: service.id,
          name: service.name,
          durationMin: service.durationMin,
          price: service.price,
        },
      ],
      serviceNames: service.name,
      totalDurationMin: service.durationMin,
      totalPrice: service.price,
      customerName: item.customerName,
      customerPhone: item.customerPhone,
      customerNotes: item.customerNotes,
      date: targetDate,
      time: item.time,
      endTime,
      createdAt,
      updatedAt: nowIso,
    };
  });

  const pendingDemo = appointments.find((a) => a.status === 'pending') || appointments[2];
  const confirmedDemo = appointments.find((a) => a.bookingCode === 'RVZ-2084') || appointments[1];

  const notifications = [
    {
      id: crypto.randomUUID(),
      type: 'new_appointment',
      appointmentId: pendingDemo.id,
      bookingCode: pendingDemo.bookingCode,
      title: 'Yeni Randevu Talebi',
      message: `${pendingDemo.customerName}, ${pendingDemo.barberName} için ${formatReadableDate(pendingDemo.date)} ${pendingDemo.time} saatinde ${pendingDemo.serviceNames} randevusu talep etti.`,
      customerName: pendingDemo.customerName,
      customerPhone: pendingDemo.customerPhone,
      barberName: pendingDemo.barberName,
      serviceNames: pendingDemo.serviceNames,
      date: pendingDemo.date,
      time: pendingDemo.time,
      totalPrice: pendingDemo.totalPrice,
      read: false,
      createdAt: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'new_appointment',
      appointmentId: confirmedDemo.id,
      bookingCode: confirmedDemo.bookingCode,
      title: 'Randevu Onaylandı',
      message: `${confirmedDemo.customerName} (${confirmedDemo.bookingCode}) için ${formatReadableDate(confirmedDemo.date)} ${confirmedDemo.time} ${confirmedDemo.serviceNames} randevusu onaylandı.`,
      customerName: confirmedDemo.customerName,
      customerPhone: confirmedDemo.customerPhone,
      barberName: confirmedDemo.barberName,
      serviceNames: confirmedDemo.serviceNames,
      date: confirmedDemo.date,
      time: confirmedDemo.time,
      totalPrice: confirmedDemo.totalPrice,
      read: true,
      createdAt: new Date(Date.now() - 42 * 60 * 1000).toISOString(),
    },
  ];

  return { appointments, notifications };
}

function ensureSeeded() {
  const { dir, appointmentsFile, notificationsFile } = getFilePaths();
  fs.mkdirSync(dir, { recursive: true });

  const hasAppointments = fs.existsSync(appointmentsFile);
  const hasNotifications = fs.existsSync(notificationsFile);

  if (!hasAppointments || !hasNotifications) {
    const seed = buildDemoSeedData();
    if (!hasAppointments) {
      writeJsonAtomic(appointmentsFile, seed.appointments);
    }
    if (!hasNotifications) {
      if (hasAppointments) {
        const currentAppointments = readAppointments();
        const pendingItem = currentAppointments.find((a) => a.status === 'pending') || currentAppointments[0];
        const confirmedItem =
          currentAppointments.find((a) => a.status === 'confirmed') || currentAppointments[1];
        const rebuilt = [];
        if (pendingItem) {
          rebuilt.push({
            id: crypto.randomUUID(),
            type: 'new_appointment',
            appointmentId: pendingItem.id,
            bookingCode: pendingItem.bookingCode,
            title: 'Yeni Randevu Talebi',
            message: `${pendingItem.customerName}, ${pendingItem.barberName} için ${formatReadableDate(pendingItem.date)} ${pendingItem.time} saatinde ${pendingItem.serviceNames} randevusu talep etti.`,
            customerName: pendingItem.customerName,
            customerPhone: pendingItem.customerPhone,
            barberName: pendingItem.barberName,
            serviceNames: pendingItem.serviceNames,
            date: pendingItem.date,
            time: pendingItem.time,
            totalPrice: pendingItem.totalPrice,
            read: false,
            createdAt: new Date().toISOString(),
          });
        }
        if (confirmedItem && confirmedItem.id !== (pendingItem && pendingItem.id)) {
          rebuilt.push({
            id: crypto.randomUUID(),
            type: 'new_appointment',
            appointmentId: confirmedItem.id,
            bookingCode: confirmedItem.bookingCode,
            title: 'Randevu Onaylandı',
            message: `${confirmedItem.customerName} (${confirmedItem.bookingCode}) için ${formatReadableDate(confirmedItem.date)} ${confirmedItem.time} ${confirmedItem.serviceNames} randevusu onaylandı.`,
            customerName: confirmedItem.customerName,
            customerPhone: confirmedItem.customerPhone,
            barberName: confirmedItem.barberName,
            serviceNames: confirmedItem.serviceNames,
            date: confirmedItem.date,
            time: confirmedItem.time,
            totalPrice: confirmedItem.totalPrice,
            read: true,
            createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
          });
        }
        writeJsonAtomic(notificationsFile, rebuilt);
      } else {
        writeJsonAtomic(notificationsFile, seed.notifications);
      }
    }
  }
}

function readAppointments() {
  const { appointmentsFile } = getFilePaths();
  if (!fs.existsSync(appointmentsFile)) {
    ensureSeeded();
  }
  const data = readJsonFile(appointmentsFile);
  return Array.isArray(data) ? data : [];
}

function readNotifications() {
  const { notificationsFile } = getFilePaths();
  if (!fs.existsSync(notificationsFile)) {
    ensureSeeded();
  }
  const data = readJsonFile(notificationsFile);
  return Array.isArray(data) ? data : [];
}

function saveAppointments(appointments) {
  const { appointmentsFile } = getFilePaths();
  writeJsonAtomic(appointmentsFile, appointments);
}

function saveNotifications(notifications) {
  const { notificationsFile } = getFilePaths();
  writeJsonAtomic(notificationsFile, notifications);
}

function countUnread(notifications) {
  let count = 0;
  for (const item of notifications) {
    if (!item.read) count += 1;
  }
  return count;
}

function sortAppointments(list) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    return timeToMin(a.time) - timeToMin(b.time);
  });
}

function getAvailability({ date, barberId, duration } = {}) {
  const parsedDate = parseDateKey(date);
  if (!parsedDate) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçerli bir tarih giriniz (YYYY-AA-GG).',
    };
  }

  const normalizedDate = formatDateKey(parsedDate);
  const barber = findBarber(barberId);
  if (!barber) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçerli bir usta seçiniz.',
    };
  }

  let dur = 30;
  if (duration !== undefined && duration !== null && duration !== '') {
    const parsedDur = Number(duration);
    if (!Number.isInteger(parsedDur) || parsedDur <= 0 || parsedDur > 600) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Geçerli bir işlem süresi (dakika) giriniz.',
      };
    }
    dur = parsedDur;
  }

  if (isClosedDate(normalizedDate)) {
    return {
      date: normalizedDate,
      barberId: barber.id,
      duration: dur,
      closed: true,
      slots: [],
      reason: 'Salonumuz Pazar günleri kapalıdır.',
    };
  }

  const openMin = timeToMin(salonConfig.brand.openTime);
  const closeMin = timeToMin(salonConfig.brand.closeTime);
  const interval = salonConfig.brand.slotIntervalMin;

  const appointments = readAppointments().filter(
    (appt) =>
      appt.date === normalizedDate &&
      appt.barberId === barber.id &&
      appt.status !== 'cancelled'
  );

  const apptRanges = appointments.map((appt) => {
    const start = timeToMin(appt.time);
    const end = start + (Number(appt.totalDurationMin) || interval);
    return {
      start,
      end,
      bookingCode: appt.bookingCode,
      blocked: isBlockRecord(appt),
    };
  });

  const now = new Date();
  const todayKey = formatDateKey(now);
  const nowMin = getNowMinutes(now);
  const isPastDay = normalizedDate < todayKey;
  const isToday = normalizedDate === todayKey;

  const slots = [];
  for (let slotStart = openMin; slotStart + interval <= closeMin; slotStart += interval) {
    const slotEnd = slotStart + interval;
    const requestedEnd = slotStart + dur;

    const overlappingSlot = apptRanges.find(
      (r) => slotStart < r.end && r.start < slotEnd
    );

    let status;
    let label;
    let bookedCode;
    let blocked = false;

    if (overlappingSlot) {
      status = 'booked';
      label = 'DOLU';
      bookedCode = overlappingSlot.bookingCode;
      blocked = overlappingSlot.blocked;
    } else if (isPastDay || (isToday && slotStart <= nowMin)) {
      status = 'past';
      label = 'Geçti';
    } else if (
      requestedEnd > closeMin ||
      apptRanges.some((r) => slotStart < r.end && r.start < requestedEnd)
    ) {
      status = 'insufficient';
      label = 'Süre yetmez';
    } else {
      status = 'available';
      label = 'Müsait';
    }

    const slot = {
      time: minToTime(slotStart),
      endTime: minToTime(slotEnd),
      status,
      label,
    };
    if (bookedCode) {
      slot.bookedCode = bookedCode;
    }
    if (blocked) {
      slot.blocked = true;
    }
    slots.push(slot);
  }

  return {
    date: normalizedDate,
    barberId: barber.id,
    duration: dur,
    closed: false,
    openTime: salonConfig.brand.openTime,
    closeTime: salonConfig.brand.closeTime,
    slotIntervalMin: interval,
    slots,
  };
}

function listAppointments({ date, barberId, status } = {}) {
  ensureSeeded();
  const allAppointments = readAppointments();
  const notifications = readNotifications();

  let filtered = allAppointments;

  if (date && date !== 'all') {
    filtered = filtered.filter((a) => a.date === String(date).trim());
  }
  if (barberId && barberId !== 'all') {
    filtered = filtered.filter((a) => a.barberId === String(barberId).trim());
  }
  if (status && status !== 'all') {
    filtered = filtered.filter((a) => a.status === String(status).trim());
  }

  const ordered = sortAppointments(filtered);

  const stats = {
    total: 0,
    pending: 0,
    confirmed: 0,
    completed: 0,
    cancelled: 0,
    estimatedRevenue: 0,
    blocksCount: 0,
    unreadNotifications: countUnread(notifications),
  };

  for (const appt of ordered) {
    if (isBlockRecord(appt)) {
      if (appt.status === 'blocked') {
        stats.blocksCount += 1;
      }
      continue;
    }
    stats.total += 1;
    if (Object.prototype.hasOwnProperty.call(stats, appt.status)) {
      stats[appt.status] += 1;
    }
    if (appt.status !== 'cancelled') {
      stats.estimatedRevenue += Number(appt.totalPrice) || 0;
    }
  }

  return {
    todayDate: formatDateKey(new Date()),
    defaultDate: getFirstOpenDate(new Date()),
    appointments: ordered,
    stats,
  };
}

function createAppointment(payload) {
  ensureSeeded();

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçersiz randevu verisi gönderildi.',
    };
  }

  const customerName =
    typeof payload.customerName === 'string' ? payload.customerName.trim() : '';
  if (customerName.length < 3) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Ad soyad alanı en az 3 karakter olmalıdır.',
    };
  }
  if (customerName.length > 100) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Ad soyad alanı en fazla 100 karakter olabilir.',
    };
  }

  const rawPhone =
    typeof payload.customerPhone === 'string' ? payload.customerPhone.trim() : '';
  const phoneDigits = rawPhone.replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Lütfen en az 10 haneli geçerli bir telefon numarası giriniz.',
    };
  }

  const customerNotes =
    typeof payload.customerNotes === 'string'
      ? payload.customerNotes.trim().slice(0, 500)
      : '';

  const barberId = typeof payload.barberId === 'string' ? payload.barberId.trim() : '';
  const barber = findBarber(barberId);
  if (!barber) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Seçilen usta bulunamadı. Lütfen geçerli bir usta seçiniz.',
    };
  }

  let rawServiceIds = [];
  if (Array.isArray(payload.serviceIds)) {
    rawServiceIds = payload.serviceIds;
  } else if (typeof payload.serviceId === 'string' && payload.serviceId.trim()) {
    rawServiceIds = [payload.serviceId];
  } else if (typeof payload.serviceIds === 'string' && payload.serviceIds.trim()) {
    rawServiceIds = [payload.serviceIds];
  }

  const uniqueServiceIds = [];
  const seen = new Set();
  for (const id of rawServiceIds) {
    if (typeof id !== 'string') continue;
    const cleanId = id.trim();
    if (cleanId && !seen.has(cleanId)) {
      seen.add(cleanId);
      uniqueServiceIds.push(cleanId);
    }
  }

  if (uniqueServiceIds.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Lütfen en az bir hizmet seçiniz.',
    };
  }

  const selectedServices = [];
  for (const id of uniqueServiceIds) {
    const svc = findService(id);
    if (!svc) {
      return {
        ok: false,
        statusCode: 400,
        error: `Geçersiz hizmet seçimi: ${id}`,
      };
    }
    selectedServices.push({
      id: svc.id,
      name: svc.name,
      durationMin: svc.durationMin,
      price: svc.price,
    });
  }

  const dateStr = typeof payload.date === 'string' ? payload.date.trim() : '';
  const parsedDate = parseDateKey(dateStr);
  if (!parsedDate) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Lütfen geçerli bir tarih seçiniz (YYYY-AA-GG).',
    };
  }
  const normalizedDate = formatDateKey(parsedDate);

  if (isClosedDate(normalizedDate)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Salonumuz Pazar günleri kapalıdır. Lütfen başka bir gün seçiniz.',
    };
  }

  const timeStr = typeof payload.time === 'string' ? payload.time.trim() : '';
  const startMin = timeToMin(timeStr);
  const openMin = timeToMin(salonConfig.brand.openTime);
  const closeMin = timeToMin(salonConfig.brand.closeTime);
  const interval = salonConfig.brand.slotIntervalMin;

  if (!Number.isInteger(startMin)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Lütfen geçerli bir saat seçiniz (SS:DD).',
    };
  }

  if (startMin < openMin || startMin >= closeMin || (startMin - openMin) % interval !== 0) {
    return {
      ok: false,
      statusCode: 400,
      error: `Lütfen çalışma saatleri (${salonConfig.brand.openTime}–${salonConfig.brand.closeTime}) içinde ${interval} dakikalık aralıklarla bir saat seçiniz.`,
    };
  }

  const now = new Date();
  const todayKey = formatDateKey(now);
  const nowMin = getNowMinutes(now);

  if (normalizedDate < todayKey) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçmiş bir tarihe randevu oluşturulamaz.',
    };
  }

  if (normalizedDate === todayKey && startMin <= nowMin) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçmiş bir saate randevu oluşturulamaz. Lütfen ileri bir saat seçiniz.',
    };
  }

  const totalDurationMin = selectedServices.reduce((sum, s) => sum + s.durationMin, 0);
  const totalPrice = selectedServices.reduce((sum, s) => sum + s.price, 0);
  const endMin = startMin + totalDurationMin;

  if (endMin > closeMin) {
    return {
      ok: false,
      statusCode: 400,
      error: `Seçilen hizmetlerin toplam süresi (${totalDurationMin} dk) salon kapanış saatini (${salonConfig.brand.closeTime}) aşıyor.`,
    };
  }

  const appointments = readAppointments();
  const hasConflict = appointments.some((existing) => {
    if (
      existing.barberId !== barber.id ||
      existing.date !== normalizedDate ||
      existing.status === 'cancelled'
    ) {
      return false;
    }
    const existingStart = timeToMin(existing.time);
    const existingEnd = existingStart + (Number(existing.totalDurationMin) || interval);
    return startMin < existingEnd && existingStart < endMin;
  });

  if (hasConflict) {
    return {
      ok: false,
      conflict: true,
      statusCode: 409,
      error: 'Seçtiğiniz saat dolu. Lütfen müsait bir saat seçin.',
    };
  }

  const nowIso = new Date().toISOString();
  const serviceNames = selectedServices.map((s) => s.name).join(', ');
  const normalizedTime = minToTime(startMin);
  const endTime = minToTime(endMin);

  const appointment = {
    id: crypto.randomUUID(),
    bookingCode: generateBookingCode(appointments),
    status: 'pending',
    barberId: barber.id,
    barberName: barber.name,
    services: selectedServices,
    serviceNames,
    totalDurationMin,
    totalPrice,
    customerName,
    customerPhone: rawPhone,
    customerNotes,
    date: normalizedDate,
    time: normalizedTime,
    endTime,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  appointments.push(appointment);
  saveAppointments(appointments);

  const notifications = readNotifications();
  const notification = {
    id: crypto.randomUUID(),
    type: 'new_appointment',
    appointmentId: appointment.id,
    bookingCode: appointment.bookingCode,
    title: 'Yeni Randevu Talebi',
    message: `${customerName}, ${barber.name} için ${formatReadableDate(normalizedDate)} ${normalizedTime} saatinde ${serviceNames} randevusu oluşturdu.`,
    customerName,
    customerPhone: rawPhone,
    barberName: barber.name,
    serviceNames,
    date: normalizedDate,
    time: normalizedTime,
    totalPrice,
    read: false,
    createdAt: nowIso,
  };

  notifications.unshift(notification);
  saveNotifications(notifications);

  return {
    ok: true,
    appointment,
    notification,
    unreadCount: countUnread(notifications),
  };
}

function updateAppointmentStatus(id, newStatus) {
  ensureSeeded();

  if (typeof id !== 'string' || !id.trim()) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçersiz randevu kimliği.',
    };
  }

  const normalizedStatus = typeof newStatus === 'string' ? newStatus.trim() : '';
  const appointments = readAppointments();
  const index = appointments.findIndex((a) => a.id === id.trim());
  if (index === -1) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Randevu bulunamadı.',
    };
  }

  const current = appointments[index];
  const isBlock = isBlockRecord(current);
  const allowedStatuses = isBlock ? ['blocked', 'cancelled'] : VALID_STATUSES;
  if (!allowedStatuses.includes(normalizedStatus)) {
    return {
      ok: false,
      statusCode: 400,
      error: `Geçersiz durum değeri. İzin verilenler: ${allowedStatuses.join(', ')}.`,
    };
  }

  const previousStatus = current.status;
  const nowIso = new Date().toISOString();

  const updated = {
    ...current,
    status: normalizedStatus,
    updatedAt: nowIso,
  };

  appointments[index] = updated;
  saveAppointments(appointments);

  const notifications = readNotifications();
  let notification = null;

  if (previousStatus !== normalizedStatus) {
    const label = STATUS_LABELS[normalizedStatus] || normalizedStatus;
    notification = {
      id: crypto.randomUUID(),
      type: 'status_updated',
      appointmentId: updated.id,
      bookingCode: updated.bookingCode,
      title: isBlock ? 'Saat Kilidi Kaldırıldı' : `Randevu ${label}`,
      message: isBlock
        ? `${updated.barberName} için ${formatReadableDate(updated.date)} ${updated.time} blokajı kaldırıldı.`
        : `${updated.customerName} (${updated.bookingCode}) randevusu "${label}" durumuna güncellendi.`,
      customerName: updated.customerName,
      customerPhone: updated.customerPhone,
      barberName: updated.barberName,
      serviceNames: updated.serviceNames,
      date: updated.date,
      time: updated.time,
      totalPrice: updated.totalPrice,
      read: true,
      createdAt: nowIso,
    };
    notifications.unshift(notification);
    saveNotifications(notifications);
  }

  return {
    ok: true,
    appointment: updated,
    notification,
    unreadCount: countUnread(notifications),
  };
}

function findNextAvailable({ duration = 30 } = {}) {
  ensureSeeded();

  let dur = 30;
  if (duration !== undefined && duration !== null && duration !== '') {
    const parsedDur = Number(duration);
    if (!Number.isInteger(parsedDur) || parsedDur <= 0 || parsedDur > 600) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Geçerli bir işlem süresi (dakika) giriniz.',
      };
    }
    dur = parsedDur;
  }

  const now = new Date();
  const todayKey = formatDateKey(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const tomorrowKey = formatDateKey(tomorrow);
  const startDate = parseDateKey(getFirstOpenDate(now));

  for (let offset = 0; offset < 7; offset += 1) {
    const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + offset, 0, 0, 0, 0);
    const dateKey = formatDateKey(cursor);
    if (isClosedDate(dateKey)) continue;

    const barberAvailabilities = salonConfig.barbers.map((barber) => ({
      barber,
      availability: getAvailability({ date: dateKey, barberId: barber.id, duration: dur }),
    }));

    const slotCount = barberAvailabilities[0]?.availability?.slots?.length || 0;
    for (let slotIdx = 0; slotIdx < slotCount; slotIdx += 1) {
      for (const entry of barberAvailabilities) {
        const slot = entry.availability.slots[slotIdx];
        if (slot && slot.status === 'available') {
          const startMin = timeToMin(slot.time);
          const dateLabel =
            dateKey === todayKey
              ? 'Bugün'
              : dateKey === tomorrowKey
                ? 'Yarın'
                : formatShortDateLabel(cursor);
          return {
            found: true,
            date: dateKey,
            time: slot.time,
            endTime: minToTime(startMin + dur),
            barberId: entry.barber.id,
            barberName: entry.barber.name,
            duration: dur,
            isToday: dateKey === todayKey,
            dateLabel,
          };
        }
      }
    }
  }

  return {
    found: false,
    duration: dur,
  };
}

function matchesLookupQuery(appt, rawQuery) {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (appt.bookingCode && appt.bookingCode.toUpperCase() === upper) {
    return true;
  }
  const queryDigits = trimmed.replace(/\D/g, '');
  const phoneDigits = String(appt.customerPhone || '').replace(/\D/g, '');
  if (queryDigits.length >= 10 && phoneDigits.length >= 10) {
    return phoneDigits.slice(-10) === queryDigits.slice(-10);
  }
  if (queryDigits.length >= 7 && queryDigits.length < 10 && phoneDigits.length >= 7) {
    return phoneDigits.endsWith(queryDigits);
  }
  return false;
}

function lookupAppointments(query) {
  ensureSeeded();
  const rawQuery = typeof query === 'string' ? query.trim() : '';
  const digits = rawQuery.replace(/\D/g, '');
  const isCodeLike = /^(?:RVZ|BLK)-?[A-Z0-9]{1,8}$/i.test(rawQuery) && rawQuery.length >= 3;

  if (!isCodeLike && digits.length < 7) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Lütfen geçerli bir randevu kodu (ör. RVZ-1234) veya en az 7 haneli telefon numarası giriniz.',
    };
  }

  const matched = readAppointments()
    .filter((appt) => !isBlockRecord(appt) && matchesLookupQuery(appt, rawQuery))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      const diff = timeToMin(b.time) - timeToMin(a.time);
      if (diff !== 0) return diff;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

  return {
    ok: true,
    query: rawQuery,
    appointments: matched,
  };
}

function cancelCustomerAppointment({ id, query } = {}) {
  ensureSeeded();
  const cleanId = typeof id === 'string' ? id.trim() : '';
  const cleanQuery = typeof query === 'string' ? query.trim() : '';

  if (!cleanId || !cleanQuery) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Randevu kimliği ve doğrulama bilgisi (kod veya telefon) zorunludur.',
    };
  }

  const appointments = readAppointments();
  const index = appointments.findIndex((a) => a.id === cleanId && !isBlockRecord(a));
  if (index === -1) {
    return {
      ok: false,
      statusCode: 404,
      error: 'Randevu bulunamadı.',
    };
  }

  const current = appointments[index];
  const upperQuery = cleanQuery.toUpperCase();
  const codeMatches = Boolean(current.bookingCode && current.bookingCode.toUpperCase() === upperQuery);
  const queryDigits = cleanQuery.replace(/\D/g, '');
  const phoneDigits = String(current.customerPhone || '').replace(/\D/g, '');
  const phoneMatches =
    queryDigits.length >= 10 &&
    phoneDigits.length >= 10 &&
    phoneDigits.slice(-10) === queryDigits.slice(-10);

  if (!codeMatches && !phoneMatches) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Doğrulama başarısız. Randevu kodu veya telefon numarası eşleşmiyor.',
    };
  }

  if (current.status === 'cancelled') {
    return {
      ok: false,
      statusCode: 400,
      error: 'Bu randevu zaten iptal edilmiş.',
    };
  }

  const nowIso = new Date().toISOString();
  const updated = {
    ...current,
    status: 'cancelled',
    updatedAt: nowIso,
  };
  appointments[index] = updated;
  saveAppointments(appointments);

  const notifications = readNotifications();
  const notification = {
    id: crypto.randomUUID(),
    type: 'customer_cancelled',
    appointmentId: updated.id,
    bookingCode: updated.bookingCode,
    title: 'Müşteri Randevuyu İptal Etti',
    message: `${updated.customerName} (${updated.bookingCode}), ${formatReadableDate(updated.date)} ${updated.time} saatindeki randevusunu iptal etti.`,
    customerName: updated.customerName,
    customerPhone: updated.customerPhone,
    barberName: updated.barberName,
    serviceNames: updated.serviceNames,
    date: updated.date,
    time: updated.time,
    totalPrice: updated.totalPrice,
    read: false,
    createdAt: nowIso,
  };
  notifications.unshift(notification);
  saveNotifications(notifications);

  return {
    ok: true,
    appointment: updated,
    notification,
    unreadCount: countUnread(notifications),
  };
}

function createBlock(payload) {
  ensureSeeded();

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçersiz blokaj verisi gönderildi.',
    };
  }

  const barberId = typeof payload.barberId === 'string' ? payload.barberId.trim() : '';
  const barber = findBarber(barberId);
  if (!barber) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçerli bir usta seçiniz.',
    };
  }

  const dateStr = typeof payload.date === 'string' ? payload.date.trim() : '';
  const parsedDate = parseDateKey(dateStr);
  if (!parsedDate) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Geçerli bir tarih giriniz (YYYY-AA-GG).',
    };
  }
  const normalizedDate = formatDateKey(parsedDate);

  if (isClosedDate(normalizedDate)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Salonumuz Pazar günleri kapalıdır.',
    };
  }

  const timeStr = typeof payload.time === 'string' ? payload.time.trim() : '';
  const startMin = timeToMin(timeStr);
  const openMin = timeToMin(salonConfig.brand.openTime);
  const closeMin = timeToMin(salonConfig.brand.closeTime);
  const interval = salonConfig.brand.slotIntervalMin;

  if (!Number.isInteger(startMin) || startMin < openMin || startMin >= closeMin) {
    return {
      ok: false,
      statusCode: 400,
      error: `Lütfen çalışma saatleri (${salonConfig.brand.openTime}–${salonConfig.brand.closeTime}) içinde geçerli bir başlangıç saati giriniz.`,
    };
  }

  const durationMin = Number(payload.durationMin);
  if (!Number.isInteger(durationMin) || durationMin < 15 || durationMin > 480) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Blokaj süresi 15 ile 480 dakika arasında bir tam sayı olmalıdır.',
    };
  }

  const endMin = startMin + durationMin;
  if (endMin > closeMin) {
    return {
      ok: false,
      statusCode: 400,
      error: `Blokaj bitiş saati (${minToTime(endMin)}) salon kapanış saatini (${salonConfig.brand.closeTime}) aşıyor.`,
    };
  }

  const appointments = readAppointments();
  const hasConflict = appointments.some((existing) => {
    if (
      existing.barberId !== barber.id ||
      existing.date !== normalizedDate ||
      existing.status === 'cancelled'
    ) {
      return false;
    }
    const existingStart = timeToMin(existing.time);
    const existingEnd = existingStart + (Number(existing.totalDurationMin) || interval);
    return startMin < existingEnd && existingStart < endMin;
  });

  if (hasConflict) {
    return {
      ok: false,
      conflict: true,
      statusCode: 409,
      error: 'Bu saat aralığında aktif bir randevu veya blokaj bulunuyor.',
    };
  }

  const reason = typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 200) : '';
  const nowIso = new Date().toISOString();

  const block = {
    id: crypto.randomUUID(),
    type: 'block',
    status: 'blocked',
    bookingCode: generateCode(appointments, 'BLK'),
    barberId: barber.id,
    barberName: barber.name,
    services: [],
    serviceNames: 'Mola / Kapalı Saat',
    totalDurationMin: durationMin,
    totalPrice: 0,
    customerName: reason || 'Mola / Kapalı Saat',
    customerPhone: '',
    customerNotes: reason,
    date: normalizedDate,
    time: minToTime(startMin),
    endTime: minToTime(endMin),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  appointments.push(block);
  saveAppointments(appointments);

  return {
    ok: true,
    block,
    appointment: block,
  };
}

function getNotifications(limit = 50) {
  ensureSeeded();
  const notifications = readNotifications();
  const parsedLimit = Number(limit);
  const safeLimit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 200)
      : 50;

  return {
    notifications: notifications.slice(0, safeLimit),
    unreadCount: countUnread(notifications),
  };
}

function markAllNotificationsRead() {
  ensureSeeded();
  const notifications = readNotifications().map((item) => ({
    ...item,
    read: true,
  }));
  saveNotifications(notifications);
  return {
    ok: true,
    unreadCount: 0,
  };
}

module.exports = {
  VALID_STATUSES,
  getDataDir,
  formatDateKey,
  parseDateKey,
  timeToMin,
  minToTime,
  isClosedDate,
  getFirstOpenDate,
  ensureSeeded,
  getAvailability,
  listAppointments,
  createAppointment,
  updateAppointmentStatus,
  findNextAvailable,
  lookupAppointments,
  cancelCustomerAppointment,
  createBlock,
  getNotifications,
  markAllNotificationsRead,
};
