(() => {
  'use strict';

  /* ==========================================================================
     Ravza Erkek Kuaförü — Müşteri Web Sitesi & Canlı Randevu Motoru (app.js)
     Faz 2B: Dual-Mode (API + SSE ↔ localStorage + BroadcastChannel),
             Canlı Açık/Kapalı, En Yakın Müsait Saat, Yorumlar,
             Randevu Sorgula / İptal Et, Google Maps & Adres Kopyalama
     ========================================================================== */

  const STORAGE_APPOINTMENTS_KEY = 'ravza_demo_appointments_v1';
  const STORAGE_NOTIFICATIONS_KEY = 'ravza_demo_notifications_v1';
  const BROADCAST_CHANNEL_NAME = 'ravza_booking_sync';

  const TR_WEEKDAYS_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const TR_WEEKDAYS_LONG = [
    'Pazar',
    'Pazartesi',
    'Salı',
    'Çarşamba',
    'Perşembe',
    'Cuma',
    'Cumartesi',
  ];
  const TR_MONTHS_SHORT = [
    'Oca',
    'Şub',
    'Mar',
    'Nis',
    'May',
    'Haz',
    'Tem',
    'Ağu',
    'Eyl',
    'Eki',
    'Kas',
    'Ara',
  ];
  const TR_MONTHS_LONG = [
    'Ocak',
    'Şubat',
    'Mart',
    'Nisan',
    'Mayıs',
    'Haziran',
    'Temmuz',
    'Ağustos',
    'Eylül',
    'Ekim',
    'Kasım',
    'Aralık',
  ];

  const STATUS_LABELS = {
    pending: 'Beklemede',
    confirmed: 'Onaylandı',
    completed: 'Tamamlandı',
    cancelled: 'İptal Edildi',
  };

  // data/salonConfig.js ile birebir eşdeğer yerleşik konfigürasyon (API kapalıysa fallback)
  const FALLBACK_CONFIG = {
    brand: {
      name: 'Ravza Erkek Kuaförü',
      shortName: 'Ravza Kuaför',
      tagline: 'Ödüllü Erkek Saç & Sakal Tasarım Stüdyosu',
      city: 'Konya',
      district: 'Selçuklu / Konya',
      address:
        'Kılınçarslan Mah. Adakale Cad. Antakya Sok. No:2 D:E, Selçuklu / Konya',
      mapsQuery: 'Ravza Erkek Kuaförü Kılınçarslan Selçuklu Konya',
      mapsEmbedUrl:
        'https://maps.google.com/maps?q=Ravza%20Erkek%20Kuaf%C3%B6r%C3%BC%20K%C4%B1l%C4%B1n%C3%A7arslan%20Sel%C3%A7uklu%20Konya&t=&z=16&ie=UTF8&iwloc=&output=embed',
      mapsDirectionsUrl:
        'https://www.google.com/maps/search/?api=1&query=Ravza+Erkek+Kuaf%C3%B6r%C3%BC+K%C4%B1l%C4%B1n%C3%A7arslan+Sel%C3%A7uklu+Konya',
      googleRating: 4.9,
      googleReviewCount: 128,
      instagramHandle: '@ravzakuaforkonya',
      instagramUrl: 'https://www.instagram.com/ravzakuaforkonya/',
      phoneDisplay: '0 (506) 146 41 57',
      whatsappNumber: '905061464157',
      workingHoursText: 'Pazartesi – Cumartesi · 09:00 – 21:00',
      closedDays: [0],
      openTime: '09:00',
      closeTime: '21:00',
      slotIntervalMin: 30,
    },
    barbers: [
      {
        id: 'usta-1',
        name: 'Baş Stilist (Kurucu)',
        title: 'Power Hair Fest 2 Ödüllü · Master Barber',
        specialty: 'Modern Fade & Kişiye Özel Saç Tasarımı',
        experience: 'Ödüllü Master',
        avatar: 'assets/barber-1.svg',
        avatarPosition: '50% 50%',
        badge: 'Ödüllü Usta',
      },
      {
        id: 'usta-2',
        name: 'Kıdemli Stilist',
        title: 'Klasik & Modern Kesim Uzmanı',
        specialty: 'Makas Kesim & Sakal Şekillendirme',
        experience: 'Kıdemli Usta',
        avatar: 'assets/barber-2.svg',
        avatarPosition: '50% 50%',
        badge: 'Popüler',
      },
      {
        id: 'usta-3',
        name: 'Bakım & Tasarım Uzmanı',
        title: 'Sakal, Cilt & Keratin Bakımı',
        specialty: 'Sıcak Havlu Tıraşı & VIP Damat Paketi',
        experience: 'Bakım Uzmanı',
        avatar: 'assets/barber-3.svg',
        avatarPosition: '50% 50%',
        badge: 'VIP Bakım',
      },
    ],
    services: [
      {
        id: 'sac-kesim',
        name: 'Saç Kesimi & Fön',
        category: 'Kesim',
        durationMin: 30,
        price: 450,
        description:
          'Yüz şekline özel modern veya klasik kesim, yıkama ve profesyonel fön şekillendirme.',
        popular: false,
      },
      {
        id: 'sac-sakal',
        name: 'Saç + Sakal Tasarımı',
        category: 'Kombin',
        durationMin: 60,
        price: 650,
        description:
          'İmza saç kesimi, sakal tasarımı, sıcak havlu uygulaması, yıkama ve bakım yağı.',
        popular: true,
      },
      {
        id: 'sakal-bakim',
        name: 'Sakal Tıraşı & Buhar Bakımı',
        category: 'Sakal',
        durationMin: 30,
        price: 250,
        description:
          'Hassas ustura hat belirleme, buhar ve sıcak havlu eşliğinde yatıştırıcı sakal bakımı.',
        popular: false,
      },
      {
        id: 'cilt-bakim',
        name: 'Cilt Bakımı & Siyah Maske',
        category: 'Bakım',
        durationMin: 30,
        price: 300,
        description:
          'Gözenek temizliği, buhar terapisi, siyah maske ve ferahlatıcı tonik uygulaması.',
        popular: false,
      },
      {
        id: 'keratin',
        name: 'Keratin & Saç Bakım Ritüeli',
        category: 'Bakım',
        durationMin: 60,
        price: 750,
        description:
          'Yıpranmış saç tellerini onaran, parlaklık ve kolay şekil kazandıran keratin bakımı.',
        popular: false,
      },
      {
        id: 'vip-damat',
        name: 'VIP Damat & Özel Gün Paketi',
        category: 'VIP',
        durationMin: 90,
        price: 1800,
        description:
          'Özel günlere özel saç & sakal tasarımı, detaylı cilt bakımı, keratin ve VIP hazırlık.',
        popular: false,
      },
    ],
    reviews: [
      {
        id: 'rev-1',
        author: 'Furkan K.',
        dateLabel: '2 hafta önce',
        rating: 5,
        service: 'Modern Fade & Sakal',
        text: 'Power Hair Fest ödülünü boşuna almamışlar. Fade geçişleri jilet gibi, randevu saatinde tek dakika bile bekletmiyorlar.',
      },
      {
        id: 'rev-2',
        author: 'Burak A.',
        dateLabel: '1 ay önce',
        rating: 5,
        service: 'Saç + Sakal Tasarımı',
        text: 'Konya’da hijyen, ilgi ve işçilik konusunda tartışmasız favorim. Sıcak havlu sakal bakımı ve atmosfer harika.',
      },
      {
        id: 'rev-3',
        author: 'Emrah Y.',
        dateLabel: '1 ay önce',
        rating: 5,
        service: 'Keratin & Saç Bakımı',
        text: 'Saç yapına göre öneri vermeleri çok güven veriyor. Keratin bakım sonrası saçlarım resmen canlandı, herkese öneririm.',
      },
      {
        id: 'rev-4',
        author: 'Mustafa T.',
        dateLabel: '2 ay önce',
        rating: 5,
        service: 'VIP Damat Paketi',
        text: 'Düğünüm için VIP paket aldım; saç, sakal ve cilt bakımı eksiksizdi. Online randevu sistemi de aşırı pratik olmuş.',
      },
    ],
  };

  /* --------------------------------------------------------------------------
     State & DOM Cache
     -------------------------------------------------------------------------- */
  const state = {
    mode: 'api',
    config: structuredCloneSafe(FALLBACK_CONFIG),
    selectedServiceIds: new Set(['sac-sakal']),
    selectedBarberId: 'usta-1',
    selectedDate: '',
    selectedTime: '',
    slots: [],
    nextAvailable: null,
    lastConfirmation: null,
    lastLookupQuery: '',
    activeTab: 'new', // 'new' | 'lookup'
    submitting: false,
    introTimers: [],
    alertHideTimer: null,
    alertShowTimer: null,
    copyResetTimer: null,
    sse: null,
    broadcast: null,
    scrollTicking: false,
    revealObserver: null,
    slotRequestId: 0,
  };

  const dom = {};

  function cacheDom() {
    const ids = [
      'introOverlay',
      'introSkipBtn',
      'replayIntroBtn',
      'backdropStage',
      'scrollProgressBar',
      'openPanelLink',
      'navNotifCount',
      'mobileMenuBtn',
      'navLinks',
      'openStatusPill',
      'contactOpenStatus',
      'nextAvailableRibbon',
      'nextAvailableText',
      'nextAvailableBtn',
      'servicesShowcaseGrid',
      'barbersShowcaseGrid',
      'reviewsGrid',
      'tabNewBooking',
      'tabLookupBooking',
      'lookupWorkspace',
      'lookupForm',
      'lookupQuery',
      'lookupResults',
      'bookingWorkspace',
      'bookingServiceList',
      'bookingBarberList',
      'bookingDateRibbon',
      'bookingAvailabilityMeta',
      'bookingSlotGrid',
      'bookingForm',
      'customerName',
      'customerPhone',
      'customerNotes',
      'bookingError',
      'bookingSubmitBtn',
      'bookingSummary',
      'summaryContent',
      'bookingConfirmation',
      'confirmCode',
      'confirmDetails',
      'confirmWhatsappBtn',
      'confirmCalendarBtn',
      'newBookingBtn',
      'googleMapFrame',
      'mapsDirectionsBtn',
      'copyAddressBtn',
      'barberAlertPreview',
      'barberAlertBody',
      'barberAlertClose',
      'barberAlertPanelLink',
    ];
    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });
    if (dom.lookupForm && !dom.lookupQuery) {
      dom.lookupQuery = dom.lookupForm.querySelector('input');
    }
    dom.backdropLayers = Array.from(
      document.querySelectorAll('#backdropStage .backdrop-layer[data-scene]')
    );
    dom.sceneDots = Array.from(
      document.querySelectorAll(
        '.scene-rail [data-rail-scene], .scene-rail [data-scene-dot]'
      )
    );
    dom.availabilityInfo = document.querySelector(
      '#bookingAvailabilityMeta .availability-info'
    );
    dom.sceneSections = Array.from(
      document.querySelectorAll('section[data-bg-scene]')
    );
    dom.header =
      document.querySelector('.site-header') ||
      document.querySelector('header');
  }

  /* --------------------------------------------------------------------------
     Security & Utility Helpers
     -------------------------------------------------------------------------- */
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeAssetPath(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (/^(https?:|\/|assets\/|\.\/)/i.test(raw)) {
      return escapeHtml(raw);
    }
    return '';
  }

  function structuredCloneSafe(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toIsoDate(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(
      date.getDate()
    )}`;
  }

  function parseIsoDate(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }

  function addDays(baseDate, days) {
    const d = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate(),
      12,
      0,
      0
    );
    d.setDate(d.getDate() + days);
    return d;
  }

  function timeToMinutes(hhmm) {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return (Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m);
  }

  function minutesToTime(totalMin) {
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `${pad2(h)}:${pad2(m)}`;
  }

  function formatPrice(amount) {
    const n = Number(amount) || 0;
    return `${n.toLocaleString('tr-TR')} ₺`;
  }

  function formatDateTurkishLong(iso) {
    const d = parseIsoDate(iso);
    return `${d.getDate()} ${TR_MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}, ${
      TR_WEEKDAYS_LONG[d.getDay()]
    }`;
  }

  function formatDateTurkishShort(iso) {
    const d = parseIsoDate(iso);
    return `${d.getDate()} ${TR_MONTHS_SHORT[d.getMonth()]} ${
      TR_WEEKDAYS_SHORT[d.getDay()]
    }`;
  }

  function formatRelativeDayLabel(iso) {
    const today = new Date();
    const todayIso = toIsoDate(today);
    const tomorrowIso = toIsoDate(addDays(today, 1));
    if (iso === todayIso) return 'Bugün';
    if (iso === tomorrowIso) return 'Yarın';
    return formatDateTurkishShort(iso);
  }

  function isClosedDate(iso) {
    const closedDays = Array.isArray(state.config.brand.closedDays)
      ? state.config.brand.closedDays
      : [0];
    return closedDays.includes(parseIsoDate(iso).getDay());
  }

  function getFirstOpenDate(preferredIso) {
    if (
      preferredIso &&
      /^\d{4}-\d{2}-\d{2}$/.test(preferredIso) &&
      !isClosedDate(preferredIso)
    ) {
      return preferredIso;
    }
    const today = new Date();
    for (let i = 0; i < 14; i += 1) {
      const candidate = addDays(today, i);
      const iso = toIsoDate(candidate);
      if (!isClosedDate(iso)) {
        return iso;
      }
    }
    return toIsoDate(today);
  }

  function formatPhoneDigitsToMask(rawValue) {
    let digits = String(rawValue || '').replace(/\D/g, '');
    if (digits.startsWith('90') && digits.length > 10) {
      digits = '0' + digits.slice(2);
    } else if (digits.length > 0 && digits[0] === '5') {
      digits = '0' + digits;
    }
    digits = digits.slice(0, 11);

    if (!digits) return '';
    if (digits.length <= 1) return digits;
    if (digits.length <= 4) return `${digits.slice(0, 1)} (${digits.slice(1)}`;
    if (digits.length <= 7) {
      return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(4)}`;
    }
    if (digits.length <= 9) {
      return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(
        4,
        7
      )} ${digits.slice(7)}`;
    }
    return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(
      4,
      7
    )} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
  }

  function extractPhoneDigits(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.startsWith('90') && digits.length >= 12) {
      digits = '0' + digits.slice(2);
    }
    return digits;
  }

  function last10Digits(value) {
    const digits = String(value || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : '';
  }

  function getSelectedServices() {
    return state.config.services.filter((s) => state.selectedServiceIds.has(s.id));
  }

  function getSelectedDurationMin() {
    const total = getSelectedServices().reduce(
      (sum, s) => sum + (Number(s.durationMin) || 30),
      0
    );
    return Math.max(30, total);
  }

  function getSelectedPrice() {
    return getSelectedServices().reduce(
      (sum, s) => sum + (Number(s.price) || 0),
      0
    );
  }

  function getBarberById(id) {
    return (
      state.config.barbers.find((b) => b.id === id) ||
      state.config.barbers[0] ||
      null
    );
  }

  function randomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 4; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return `RVZ-${out}`;
  }

  function generateId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;
  }

  function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal }).finally(() =>
      clearTimeout(timer)
    );
  }

  /* --------------------------------------------------------------------------
     Live Open/Closed Status Pill (#openStatusPill & #contactOpenStatus)
     -------------------------------------------------------------------------- */
  function updateOpenStatus() {
    const brand = state.config.brand || FALLBACK_CONFIG.brand;
    const openTime = brand.openTime || '09:00';
    const closeTime = brand.closeTime || '21:00';
    const closedDays = Array.isArray(brand.closedDays) ? brand.closedDays : [0];

    const now = new Date();
    const day = now.getDay();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const openMin = timeToMinutes(openTime);
    const closeMin = timeToMinutes(closeTime);

    const isClosedDay = closedDays.includes(day);
    const isOpenNow = !isClosedDay && nowMin >= openMin && nowMin < closeMin;

    let label;
    if (isOpenNow) {
      label = `Şu An Açık · ${closeTime}'e Kadar`;
    } else if (isClosedDay) {
      label = `Şu An Kapalı · Pazartesi ${openTime}'da Açılır`;
    } else if (nowMin < openMin) {
      label = `Şu An Kapalı · ${openTime}'da Açılır`;
    } else {
      const tomorrow = addDays(now, 1);
      if (closedDays.includes(tomorrow.getDay())) {
        label = `Şu An Kapalı · Pazartesi ${openTime}'da Açılır`;
      } else {
        label = `Şu An Kapalı · Yarın ${openTime}'da Açılır`;
      }
    }

    [dom.openStatusPill, dom.contactOpenStatus].forEach((el) => {
      if (!el) return;
      el.classList.toggle('is-open', isOpenNow);
      el.classList.toggle('is-closed', !isOpenNow);
      const textSpan = el.querySelector('.status-text, .open-status-text');
      if (textSpan) {
        textSpan.textContent = label;
      } else {
        el.textContent = label;
      }
      el.setAttribute('aria-label', label);
    });
  }

  /* --------------------------------------------------------------------------
     Local Demo Store (localStorage + BroadcastChannel)
     -------------------------------------------------------------------------- */
  function readStorageJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function writeStorageJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Yoksay
    }
  }

  function seedLocalDataIfNeeded() {
    const existingAppointments = readStorageJson(STORAGE_APPOINTMENTS_KEY, null);
    const existingNotifications = readStorageJson(STORAGE_NOTIFICATIONS_KEY, null);

    if (
      Array.isArray(existingAppointments) &&
      existingAppointments.length > 0 &&
      Array.isArray(existingNotifications)
    ) {
      return;
    }

    const baseDate = getFirstOpenDate();
    const nextOpenDate = getFirstOpenDate(
      toIsoDate(addDays(parseIsoDate(baseDate), 1))
    );
    const nowIso = new Date().toISOString();

    const demoAppointments = [
      {
        id: 'demo-apt-1',
        bookingCode: 'RVZ-1042',
        code: 'RVZ-1042',
        customerName: 'Emre Kaya',
        customerPhone: '0 (532) 410 28 91',
        customerNotes: 'Yanlar low fade, üstler doğal kalsın.',
        notes: 'Yanlar low fade, üstler doğal kalsın.',
        barberId: 'usta-1',
        barberName: state.config.barbers[0].name,
        serviceIds: ['sac-sakal'],
        serviceNames: 'Saç + Sakal Tasarımı',
        date: baseDate,
        time: '11:00',
        startTime: '11:00',
        endTime: '12:00',
        totalDurationMin: 60,
        durationMin: 60,
        totalPrice: 650,
        status: 'confirmed',
        createdAt: nowIso,
      },
      {
        id: 'demo-apt-2',
        bookingCode: 'RVZ-2085',
        code: 'RVZ-2085',
        customerName: 'Burak Demir',
        customerPhone: '0 (544) 615 04 33',
        customerNotes: 'Sıcak havlu tıraşı özellikle rica ediyorum.',
        notes: 'Sıcak havlu tıraşı özellikle rica ediyorum.',
        barberId: 'usta-1',
        barberName: state.config.barbers[0].name,
        serviceIds: ['sac-kesim'],
        serviceNames: 'Saç Kesimi & Fön',
        date: baseDate,
        time: '14:00',
        startTime: '14:00',
        endTime: '14:30',
        totalDurationMin: 30,
        durationMin: 30,
        totalPrice: 450,
        status: 'pending',
        createdAt: nowIso,
      },
      {
        id: 'demo-apt-3',
        bookingCode: 'RVZ-3119',
        code: 'RVZ-3119',
        customerName: 'Kerem Arslan',
        customerPhone: '0 (555) 892 17 60',
        customerNotes: 'Sakal hatları keskin olsun.',
        notes: 'Sakal hatları keskin olsun.',
        barberId: 'usta-2',
        barberName: state.config.barbers[1].name,
        serviceIds: ['sac-sakal'],
        serviceNames: 'Saç + Sakal Tasarımı',
        date: baseDate,
        time: '15:30',
        startTime: '15:30',
        endTime: '16:30',
        totalDurationMin: 60,
        durationMin: 60,
        totalPrice: 650,
        status: 'confirmed',
        createdAt: nowIso,
      },
      {
        id: 'demo-apt-4',
        bookingCode: 'RVZ-4091',
        code: 'RVZ-4091',
        customerName: 'Mert Şahin',
        customerPhone: '0 (536) 204 75 18',
        customerNotes: 'Cilt bakımı dahil VIP hazırlık.',
        notes: 'Cilt bakımı dahil VIP hazırlık.',
        barberId: 'usta-1',
        barberName: state.config.barbers[0].name,
        serviceIds: ['keratin', 'cilt-bakim'],
        serviceNames: 'Keratin & Saç Bakım Ritüeli, Cilt Bakımı & Siyah Maske',
        date: nextOpenDate,
        time: '16:00',
        startTime: '16:00',
        endTime: '17:30',
        totalDurationMin: 90,
        durationMin: 90,
        totalPrice: 1050,
        status: 'pending',
        createdAt: nowIso,
      },
    ];

    const demoNotifications = [
      {
        id: 'demo-notif-1',
        type: 'new_appointment',
        title: 'Yeni Randevu Talebi',
        message: `Burak Demir — Saç Kesimi & Fön (${formatDateTurkishShort(
          baseDate
        )} · 14:00)`,
        appointmentId: 'demo-apt-2',
        bookingCode: 'RVZ-2085',
        read: false,
        createdAt: nowIso,
      },
      {
        id: 'demo-notif-2',
        type: 'new_appointment',
        title: 'Onaylı Randevu',
        message: `Emre Kaya — Saç + Sakal Tasarımı (${formatDateTurkishShort(
          baseDate
        )} · 11:00)`,
        appointmentId: 'demo-apt-1',
        bookingCode: 'RVZ-1042',
        read: false,
        createdAt: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
      },
    ];

    writeStorageJson(STORAGE_APPOINTMENTS_KEY, demoAppointments);
    writeStorageJson(STORAGE_NOTIFICATIONS_KEY, demoNotifications);
  }

  function computeLocalAvailability(dateIso, barberId, durationMin) {
    if (isClosedDate(dateIso)) {
      return { date: dateIso, barberId, durationMin, closed: true, slots: [] };
    }

    const openMin = timeToMinutes(state.config.brand.openTime || '09:00');
    const closeMin = timeToMinutes(state.config.brand.closeTime || '21:00');
    const step = Number(state.config.brand.slotIntervalMin) || 30;
    const duration = Math.max(step, Number(durationMin) || step);

    const appointments = readStorageJson(STORAGE_APPOINTMENTS_KEY, []).filter(
      (apt) =>
        apt &&
        apt.date === dateIso &&
        apt.barberId === barberId &&
        apt.status !== 'cancelled'
    );

    const now = new Date();
    const todayIso = toIsoDate(now);
    const isToday = dateIso === todayIso;
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const slots = [];
    for (let t = openMin; t + step <= closeMin; t += step) {
      const slotEnd = t + duration;
      const startTime = minutesToTime(t);
      const endTime = minutesToTime(t + step);

      const exactBooked = appointments.some((apt) => {
        const aptStart = timeToMinutes(apt.time || apt.startTime);
        const aptDur = Number(apt.totalDurationMin ?? apt.durationMin) || step;
        const aptEnd = apt.endTime ? timeToMinutes(apt.endTime) : aptStart + aptDur;
        return t < aptEnd && aptStart < t + step;
      });

      const hasDurationConflict =
        slotEnd > closeMin ||
        appointments.some((apt) => {
          const aptStart = timeToMinutes(apt.time || apt.startTime);
          const aptDur = Number(apt.totalDurationMin ?? apt.durationMin) || step;
          const aptEnd = apt.endTime ? timeToMinutes(apt.endTime) : aptStart + aptDur;
          return t < aptEnd && aptStart < slotEnd;
        });

      let status = 'available';
      let reason = '';
      if (exactBooked) {
        status = 'booked';
        reason = 'DOLU';
      } else if (dateIso < todayIso || (isToday && t <= nowMin)) {
        status = 'past';
        reason = 'Geçti';
      } else if (hasDurationConflict) {
        status = 'insufficient';
        reason = 'Süre yetmez';
      }

      slots.push({ time: startTime, endTime, status, reason });
    }

    return { date: dateIso, barberId, durationMin: duration, closed: false, slots };
  }

  function findLocalNextAvailable(durationMin = 30) {
    const today = new Date();
    let best = null;

    for (let d = 0; d < 7; d += 1) {
      const dateObj = addDays(today, d);
      const dateIso = toIsoDate(dateObj);
      if (isClosedDate(dateIso)) continue;

      for (const barber of state.config.barbers) {
        const avail = computeLocalAvailability(dateIso, barber.id, durationMin);
        const firstFree = avail.slots.find((s) => s.status === 'available');
        if (firstFree) {
          if (
            !best ||
            dateIso < best.date ||
            (dateIso === best.date && firstFree.time < best.time)
          ) {
            best = {
              date: dateIso,
              time: firstFree.time,
              barberId: barber.id,
              barberName: barber.name,
            };
          }
        }
      }

      if (best) return best;
    }

    return null;
  }

  function createLocalAppointment(payload) {
    const {
      customerName,
      customerPhone,
      notes,
      barberId,
      serviceIds,
      date,
      startTime,
    } = payload;
    const barber = getBarberById(barberId);
    const chosenServices = state.config.services.filter((s) =>
      serviceIds.includes(s.id)
    );
    if (!barber || !chosenServices.length) {
      throw Object.assign(new Error('Lütfen geçerli hizmet ve usta seçiniz.'), {
        status: 400,
      });
    }

    const durationMin = chosenServices.reduce(
      (sum, s) => sum + (Number(s.durationMin) || 30),
      0
    );
    const totalPrice = chosenServices.reduce(
      (sum, s) => sum + (Number(s.price) || 0),
      0
    );

    const check = computeLocalAvailability(date, barberId, durationMin);
    const slotMatch = check.slots.find((s) => s.time === startTime);
    if (!slotMatch || slotMatch.status !== 'available') {
      throw Object.assign(
        new Error(
          'Seçtiğiniz saat az önce doldu veya bu süre için uygun değil. Lütfen yeni bir saat seçiniz.'
        ),
        { status: 409 }
      );
    }

    const code = randomCode();
    const endTime = minutesToTime(timeToMinutes(startTime) + durationMin);
    const serviceNames = chosenServices.map((s) => s.name).join(', ');
    const appointment = {
      id: generateId('apt'),
      bookingCode: code,
      code,
      customerName,
      customerPhone,
      customerNotes: notes || '',
      notes: notes || '',
      barberId: barber.id,
      barberName: barber.name,
      serviceIds: chosenServices.map((s) => s.id),
      serviceNames,
      date,
      time: startTime,
      startTime,
      endTime,
      totalDurationMin: durationMin,
      durationMin,
      totalPrice,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    const notification = {
      id: generateId('notif'),
      type: 'new_appointment',
      title: 'Yeni Randevu Alındı',
      message: `${customerName} — ${serviceNames} (${formatDateTurkishShort(
        date
      )} · ${startTime})`,
      appointmentId: appointment.id,
      bookingCode: code,
      barberName: barber.name,
      customerName,
      date,
      time: startTime,
      read: false,
      createdAt: appointment.createdAt,
    };

    const appointments = readStorageJson(STORAGE_APPOINTMENTS_KEY, []);
    appointments.unshift(appointment);
    writeStorageJson(STORAGE_APPOINTMENTS_KEY, appointments);

    const notifications = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []);
    notifications.unshift(notification);
    writeStorageJson(STORAGE_NOTIFICATIONS_KEY, notifications);

    broadcastSync({
      type: 'new_appointment',
      appointment,
      notification,
      unreadCount: notifications.filter((n) => !n.read).length,
    });

    return {
      appointment,
      notification,
      unreadCount: notifications.filter((n) => !n.read).length,
    };
  }

  function lookupLocalAppointments(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const upper = q.toUpperCase();
    const qPhone10 = last10Digits(q);

    return readStorageJson(STORAGE_APPOINTMENTS_KEY, [])
      .filter((apt) => apt && apt.type !== 'block')
      .filter((apt) => {
        const code = String(apt.bookingCode || apt.code || '').toUpperCase();
        if (code && code === upper) return true;
        if (qPhone10 && last10Digits(apt.customerPhone) === qPhone10) return true;
        return false;
      })
      .sort((a, b) =>
        `${b.date || ''} ${b.time || b.startTime || ''}`.localeCompare(
          `${a.date || ''} ${a.time || a.startTime || ''}`
        )
      );
  }

  function cancelLocalAppointment(id, query) {
    const list = readStorageJson(STORAGE_APPOINTMENTS_KEY, []);
    const idx = list.findIndex((a) => a && a.id === id && a.type !== 'block');
    if (idx === -1) {
      throw Object.assign(new Error('Randevu bulunamadı.'), { status: 404 });
    }

    const apt = list[idx];
    const qUpper = String(query || '').trim().toUpperCase();
    const qPhone10 = last10Digits(query);
    const code = String(apt.bookingCode || apt.code || '').toUpperCase();
    const matchesOwner =
      (qUpper && code === qUpper) ||
      (qPhone10 && last10Digits(apt.customerPhone) === qPhone10);

    if (!matchesOwner) {
      throw Object.assign(
        new Error('Bu randevuyu iptal etmek için kod veya telefon doğrulaması gereklidir.'),
        { status: 403 }
      );
    }

    apt.status = 'cancelled';
    apt.updatedAt = new Date().toISOString();
    writeStorageJson(STORAGE_APPOINTMENTS_KEY, list);

    const notification = {
      id: generateId('notif'),
      type: 'customer_cancelled',
      title: 'Müşteri Randevuyu İptal Etti',
      message: `${apt.customerName} (${code}) — ${formatDateTurkishShort(
        apt.date
      )} · ${apt.time || apt.startTime} randevusunu iptal etti. Saat tekrar müsait.`,
      appointmentId: apt.id,
      bookingCode: code,
      customerName: apt.customerName,
      date: apt.date,
      time: apt.time || apt.startTime,
      read: false,
      createdAt: apt.updatedAt,
    };

    const notifications = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []);
    notifications.unshift(notification);
    writeStorageJson(STORAGE_NOTIFICATIONS_KEY, notifications);

    const unreadCount = notifications.filter((n) => !n.read).length;
    broadcastSync({
      type: 'appointment_updated',
      eventType: 'customer_cancelled',
      appointment: apt,
      notification,
      unreadCount,
    });

    return { appointment: apt, notification, unreadCount };
  }

  function getLocalUnreadCount() {
    const notifications = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []);
    return notifications.filter((n) => n && !n.read).length;
  }

  function broadcastSync(message) {
    if (state.broadcast) {
      try {
        state.broadcast.postMessage(message);
      } catch {
        // Yoksay
      }
    }
  }

  /* --------------------------------------------------------------------------
     API Adapters
     -------------------------------------------------------------------------- */
  function isStaticHost() {
    return (
      window.location.hostname.endsWith('github.io') ||
      window.location.protocol === 'file:'
    );
  }

  async function loadConfig() {
    if (isStaticHost()) {
      state.mode = 'local';
      state.config = structuredCloneSafe(FALLBACK_CONFIG);
      seedLocalDataIfNeeded();
      updateUnreadBadge(getLocalUnreadCount());
      return;
    }
    try {
      const res = await fetchWithTimeout(
        '/api/config',
        { headers: { Accept: 'application/json' } },
        3500
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ctype = res.headers.get('content-type') || '';
      if (!ctype.includes('application/json')) {
        throw new Error('JSON dışı yanıt');
      }
      const payload = await res.json();
      const data = payload && payload.data ? payload.data : payload;
      if (data && Array.isArray(data.services) && Array.isArray(data.barbers)) {
        state.mode = 'api';
        state.config = {
          brand: { ...FALLBACK_CONFIG.brand, ...(data.brand || {}) },
          barbers: data.barbers,
          services: data.services,
          reviews: Array.isArray(data.reviews)
            ? data.reviews
            : FALLBACK_CONFIG.reviews,
          defaultDate: data.defaultDate || '',
        };
        if (typeof data.unreadCount === 'number') {
          updateUnreadBadge(data.unreadCount);
        }
        return;
      }
      throw new Error('Geçersiz config şeması');
    } catch {
      state.mode = 'local';
      state.config = structuredCloneSafe(FALLBACK_CONFIG);
      seedLocalDataIfNeeded();
      updateUnreadBadge(getLocalUnreadCount());
    }
  }

  async function fetchUnreadCount() {
    if (state.mode === 'local') {
      updateUnreadBadge(getLocalUnreadCount());
      return;
    }
    try {
      const res = await fetchWithTimeout(
        '/api/notifications?limit=1',
        { headers: { Accept: 'application/json' } },
        3000
      );
      if (!res.ok) return;
      const payload = await res.json();
      const data = payload && payload.data ? payload.data : payload;
      if (typeof data.unreadCount === 'number') {
        updateUnreadBadge(data.unreadCount);
      } else if (Array.isArray(data.notifications)) {
        updateUnreadBadge(data.notifications.filter((n) => !n.read).length);
      }
    } catch {
      // Yoksay
    }
  }

  async function loadNextAvailableSlot() {
    if (!dom.nextAvailableText && !dom.nextAvailableRibbon) return;

    let slot = null;
    if (state.mode === 'local') {
      slot = findLocalNextAvailable(30);
    } else {
      try {
        const res = await fetchWithTimeout(
          '/api/next-available?duration=30',
          { headers: { Accept: 'application/json' } },
          3500
        );
        if (res.ok) {
          const json = await res.json();
          const data = json && json.data ? json.data : json;
          if (data && data.date && (data.time || data.startTime)) {
            slot = {
              date: data.date,
              time: data.time || data.startTime,
              barberId: data.barberId || state.config.barbers[0]?.id,
              barberName:
                data.barberName ||
                getBarberById(data.barberId)?.name ||
                'Stilist',
            };
          } else if (data && data.slot && data.slot.date) {
            slot = {
              date: data.slot.date,
              time: data.slot.time || data.slot.startTime,
              barberId: data.slot.barberId || state.config.barbers[0]?.id,
              barberName:
                data.slot.barberName ||
                getBarberById(data.slot.barberId)?.name ||
                'Stilist',
            };
          }
        }
      } catch {
        slot = null;
      }
    }

    state.nextAvailable = slot;
    if (!dom.nextAvailableText) return;

    if (slot) {
      const dayText = formatRelativeDayLabel(slot.date);
      dom.nextAvailableText.textContent = `En yakın müsait saat: ${dayText} ${slot.time} · ${slot.barberName}`;
      if (dom.nextAvailableRibbon) dom.nextAvailableRibbon.hidden = false;
      if (dom.nextAvailableBtn) dom.nextAvailableBtn.disabled = false;
    } else {
      dom.nextAvailableText.textContent =
        'Önümüzdeki günlerde müsait saatler takvimde listeleniyor.';
      if (dom.nextAvailableBtn) dom.nextAvailableBtn.disabled = true;
    }
  }

  async function fetchAvailability(dateIso, barberId, durationMin) {
    if (state.mode === 'local') {
      return computeLocalAvailability(dateIso, barberId, durationMin);
    }
    const qs = new URLSearchParams({
      date: dateIso,
      barberId,
      duration: String(durationMin),
    });
    const res = await fetchWithTimeout(
      `/api/availability?${qs.toString()}`,
      { headers: { Accept: 'application/json' } },
      4500
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    const data = payload && payload.data ? payload.data : payload;

    const rawSlots = Array.isArray(data.slots) ? data.slots : [];
    const normalizedSlots = rawSlots.map((slot) => {
      let status = slot.status;
      if (!status) {
        status = slot.available === false ? 'booked' : 'available';
      }
      return {
        time: slot.time || slot.startTime || '',
        endTime:
          slot.endTime ||
          minutesToTime(timeToMinutes(slot.time || slot.startTime) + durationMin),
        status,
        reason:
          slot.reason ||
          slot.label ||
          (status === 'booked'
            ? 'DOLU'
            : status === 'past'
            ? 'Geçti'
            : status === 'insufficient'
            ? 'Süre yetmez'
            : ''),
      };
    });

    return {
      date: data.date || dateIso,
      barberId: data.barberId || barberId,
      durationMin: Number(data.duration ?? data.durationMin) || durationMin,
      closed: Boolean(data.closed || data.isClosed),
      slots: normalizedSlots,
    };
  }

  async function submitAppointmentRequest(payload) {
    if (state.mode === 'local') {
      return createLocalAppointment(payload);
    }
    const body = {
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      customerNotes: payload.notes,
      barberId: payload.barberId,
      serviceIds: payload.serviceIds,
      date: payload.date,
      time: payload.startTime,
    };
    const res = await fetchWithTimeout(
      '/api/appointments',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
      },
      6000
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMessage =
        json.error ||
        json.message ||
        (res.status === 409
          ? 'Seçtiğiniz saat az önce başka bir müşteri tarafından alındı.'
          : 'Randevu kaydedilirken bir hata oluştu.');
      throw Object.assign(new Error(errMessage), { status: res.status });
    }
    const data = json && json.data ? json.data : json;
    return {
      appointment: data.appointment || data,
      notification: data.notification || null,
      unreadCount:
        typeof data.unreadCount === 'number' ? data.unreadCount : null,
    };
  }

  /* --------------------------------------------------------------------------
     Cinematic Intro Controller
     -------------------------------------------------------------------------- */
  function clearIntroTimers() {
    state.introTimers.forEach((id) => clearTimeout(id));
    state.introTimers = [];
  }

  function startIntroSequence() {
    const overlay = dom.introOverlay;
    if (!overlay) return;

    clearIntroTimers();
    document.body.classList.add('intro-active');
    overlay.classList.remove('is-hidden', 'is-exiting');
    overlay.setAttribute('aria-hidden', 'false');

    void overlay.offsetWidth;
    overlay.querySelectorAll('*').forEach((child) => {
      if (child instanceof HTMLElement) {
        child.style.animation = 'none';
        void child.offsetWidth;
        child.style.animation = '';
      }
    });

    const exitTimer = setTimeout(() => {
      triggerIntroExit();
    }, 1900);
    state.introTimers.push(exitTimer);
  }

  function triggerIntroExit() {
    const overlay = dom.introOverlay;
    if (!overlay) return;

    clearIntroTimers();
    document.body.classList.remove('intro-active');
    overlay.classList.add('is-exiting');

    const hideTimer = setTimeout(() => {
      overlay.classList.add('is-hidden');
      overlay.setAttribute('aria-hidden', 'true');
    }, 950);
    state.introTimers.push(hideTimer);
  }

  function bindIntroControls() {
    if (dom.introSkipBtn) {
      dom.introSkipBtn.addEventListener('click', () => triggerIntroExit());
    }
    if (dom.replayIntroBtn) {
      dom.replayIntroBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'auto' });
        startIntroSequence();
      });
    }
    startIntroSequence();
  }

  /* --------------------------------------------------------------------------
     Scroll-Driven Parallax, Scene Crossfade & Reveal Animations
     -------------------------------------------------------------------------- */
  function updateScrollEffects() {
    state.scrollTicking = false;

    const scrollY = window.scrollY || window.pageYOffset || 0;
    const docHeight =
      document.documentElement.scrollHeight - window.innerHeight;
    const progress =
      docHeight > 0 ? Math.min(100, Math.max(0, (scrollY / docHeight) * 100)) : 0;

    if (dom.scrollProgressBar) {
      dom.scrollProgressBar.style.transform = `scaleX(${(
        progress / 100
      ).toFixed(4)})`;
    }

    if (dom.header) {
      dom.header.classList.toggle('is-scrolled', scrollY > 36);
    }

    if (!dom.backdropLayers.length) return;

    const viewportH = window.innerHeight || 900;
    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    const smoothstep = (edge0, edge1, x) => {
      const denom = edge1 - edge0;
      if (Math.abs(denom) < 0.001) return x >= edge1 ? 1 : 0;
      const t = clamp01((x - edge0) / denom);
      return t * t * (3 - 2 * t);
    };

    const ekipEl = document.getElementById('ekip');
    const iletisimEl = document.getElementById('iletisim');
    const hizmetlerEl = document.getElementById('hizmetler');
    const yorumlarEl = document.getElementById('yorumlar');
    const randevuEl = document.getElementById('randevu');

    // Kaydırmaya başlar başlamaz 2. foto (craft / bg-kesim.jpg) hızlı ve belirgin gelsin
    const toCraft =
      scrollY <= 30 ? 0 : smoothstep(30, viewportH * 0.58, scrollY);

    // #ekip yaklaşınca 3. foto (awards / bg-odul.jpg) pürüzsüz devreye girsin
    let toAwards = 0;
    if (ekipEl) {
      const ekipTop = ekipEl.getBoundingClientRect().top;
      toAwards = smoothstep(viewportH * 0.92, viewportH * 0.28, ekipTop);
    }

    // #iletisim ekrana girince tekrar 2. foto (craft) sahnesine dönsün
    let backToCraft = 0;
    if (iletisimEl) {
      const iletisimTop = iletisimEl.getBoundingClientRect().top;
      backToCraft = smoothstep(viewportH * 0.88, viewportH * 0.28, iletisimTop);
    }

    let heroOpacity = 1 - toCraft;
    let craftOpacity = toCraft * (1 - toAwards);
    let awardsOpacity = toAwards * (1 - backToCraft);
    craftOpacity = Math.max(craftOpacity, backToCraft);

    if (scrollY <= 30) {
      heroOpacity = 1;
      craftOpacity = 0;
      awardsOpacity = 0;
    }

    const layerOpacityMap = {
      hero: heroOpacity,
      craft: craftOpacity,
      awards: awardsOpacity,
    };

    const dominantScene =
      awardsOpacity >= craftOpacity && awardsOpacity >= heroOpacity
        ? 'awards'
        : craftOpacity >= heroOpacity
        ? 'craft'
        : 'hero';

    dom.backdropLayers.forEach((layer, idx) => {
      const scene = layer.dataset.scene;
      const opacity = clamp01(layerOpacityMap[scene] ?? (idx === 0 ? 1 : 0));
      const normScroll = docHeight > 0 ? scrollY / docHeight : 0;
      const parallaxY = (normScroll - 0.5) * (-32 - idx * 10);
      const scale = 1.03 + opacity * 0.025 + normScroll * 0.02;

      layer.style.opacity = opacity.toFixed(3);
      layer.style.setProperty('--parallax-y', `${parallaxY.toFixed(1)}px`);
      layer.style.transform = `translate3d(0, ${(parallaxY * 0.3).toFixed(
        1
      )}px, 0) scale(${scale.toFixed(4)})`;
      layer.classList.toggle('is-active', scene === dominantScene);
    });

    // Sağ sahne rayı aktif noktasını görünür bölüme göre kesin eşleştir
    if (dom.sceneDots.length) {
      const anchorY = viewportH * 0.42;
      let activeRailKey = 'hero';
      const railCandidates = [
        { key: 'hero', el: document.getElementById('giris') },
        { key: 'craft', el: hizmetlerEl },
        { key: 'awards', el: ekipEl },
        { key: 'reviews', el: yorumlarEl },
        { key: 'booking', el: randevuEl },
      ];
      railCandidates.forEach(({ key, el }) => {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorY) {
          activeRailKey = key;
        }
      });

      dom.sceneDots.forEach((dot) => {
        const dotScene = dot.dataset.railScene || dot.dataset.sceneDot;
        const isCurrent = dotScene === activeRailKey;
        dot.classList.toggle('is-active', isCurrent);
        if (isCurrent) {
          dot.setAttribute('aria-current', 'true');
        } else {
          dot.removeAttribute('aria-current');
        }
      });
    }
  }

  function scheduleScrollUpdate() {
    if (state.scrollTicking) return;
    state.scrollTicking = true;
    window.requestAnimationFrame(updateScrollEffects);
  }

  function setupScrollAndReveal() {
    window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    window.addEventListener('resize', scheduleScrollUpdate, { passive: true });
    updateScrollEffects();

    if ('IntersectionObserver' in window) {
      state.revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-revealed');
              state.revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
      );
      observeRevealTargets();
    } else {
      document
        .querySelectorAll(
          '.reveal, [data-reveal], .service-card, .barber-card, .review-card'
        )
        .forEach((el) => el.classList.add('is-revealed'));
    }
  }

  function observeRevealTargets() {
    const targets = document.querySelectorAll(
      '.reveal:not(.is-revealed), [data-reveal]:not(.is-revealed), .service-card:not(.is-revealed), .barber-card:not(.is-revealed), .review-card:not(.is-revealed)'
    );
    if (!state.revealObserver) {
      targets.forEach((el) => el.classList.add('is-revealed'));
      return;
    }
    targets.forEach((el) => state.revealObserver.observe(el));
  }

  /* --------------------------------------------------------------------------
     Navbar, Tabs, Maps & Address Copy
     -------------------------------------------------------------------------- */
  function bindNavigation() {
    if (dom.mobileMenuBtn && dom.navLinks) {
      dom.mobileMenuBtn.addEventListener('click', () => {
        const isOpen = dom.navLinks.classList.toggle('is-open');
        dom.mobileMenuBtn.classList.toggle('is-open', isOpen);
        dom.mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
      });

      dom.navLinks.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => {
          dom.navLinks.classList.remove('is-open');
          dom.mobileMenuBtn.classList.remove('is-open');
          dom.mobileMenuBtn.setAttribute('aria-expanded', 'false');
        });
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && dom.navLinks.classList.contains('is-open')) {
          dom.navLinks.classList.remove('is-open');
          dom.mobileMenuBtn.classList.remove('is-open');
          dom.mobileMenuBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    dom.sceneDots.forEach((dot) => {
      dot.addEventListener('click', (e) => {
        const href = dot.getAttribute('href');
        if (href && href.startsWith('#')) return;
        e.preventDefault();
        const targetScene = dot.dataset.railScene || dot.dataset.sceneDot;
        const section = dom.sceneSections.find(
          (s) => s.dataset.bgScene === targetScene
        );
        if (section) {
          section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    if (dom.nextAvailableBtn) {
      dom.nextAvailableBtn.addEventListener('click', async () => {
        if (!state.nextAvailable) return;
        const { date, time, barberId } = state.nextAvailable;
        state.selectedBarberId = barberId;
        state.selectedDate = date;
        state.selectedTime = time;

        // 30 dk tek slot önerildiyse mevcut seçim sığmıyorsa 30 dk hizmete geçir
        const avail = await fetchAvailability(
          date,
          barberId,
          getSelectedDurationMin()
        ).catch(() => null);
        const canFitCurrent =
          avail &&
          avail.slots.some((s) => s.time === time && s.status === 'available');
        if (!canFitCurrent) {
          const shortSvc = state.config.services.find(
            (s) => (Number(s.durationMin) || 30) <= 30
          );
          if (shortSvc) state.selectedServiceIds = new Set([shortSvc.id]);
        }

        switchBookingTab('new');
        renderBookingServices();
        renderBookingBarbers();
        renderDateRibbon();
        renderSummary();
        await loadAvailability();
        scrollToBookingSection();
      });
    }

    if (dom.tabNewBooking) {
      dom.tabNewBooking.addEventListener('click', () => switchBookingTab('new'));
    }
    if (dom.tabLookupBooking) {
      dom.tabLookupBooking.addEventListener('click', () =>
        switchBookingTab('lookup')
      );
    }
  }

  function switchBookingTab(tab) {
    state.activeTab = tab === 'lookup' ? 'lookup' : 'new';
    const isLookup = state.activeTab === 'lookup';

    if (dom.tabNewBooking) {
      dom.tabNewBooking.classList.toggle('is-active', !isLookup);
      dom.tabNewBooking.setAttribute('aria-selected', String(!isLookup));
    }
    if (dom.tabLookupBooking) {
      dom.tabLookupBooking.classList.toggle('is-active', isLookup);
      dom.tabLookupBooking.setAttribute('aria-selected', String(isLookup));
    }

    if (dom.lookupWorkspace) {
      dom.lookupWorkspace.hidden = !isLookup;
    }

    if (isLookup) {
      if (dom.bookingWorkspace) dom.bookingWorkspace.hidden = true;
      if (dom.bookingConfirmation) dom.bookingConfirmation.hidden = true;
    } else if (state.lastConfirmation && dom.bookingConfirmation?.classList.contains('is-visible')) {
      if (dom.bookingWorkspace) dom.bookingWorkspace.hidden = true;
      if (dom.bookingConfirmation) dom.bookingConfirmation.hidden = false;
    } else {
      if (dom.bookingWorkspace) dom.bookingWorkspace.hidden = false;
      if (dom.bookingConfirmation) dom.bookingConfirmation.hidden = true;
    }
  }

  function hydrateLocationAndMaps() {
    const brand = state.config.brand || FALLBACK_CONFIG.brand;

    if (dom.googleMapFrame && brand.mapsEmbedUrl) {
      const url = String(brand.mapsEmbedUrl);
      if (/^https:\/\//i.test(url) && dom.googleMapFrame.getAttribute('src') !== url) {
        dom.googleMapFrame.setAttribute('src', url);
      }
    }

    if (dom.mapsDirectionsBtn && brand.mapsDirectionsUrl) {
      const url = String(brand.mapsDirectionsUrl);
      if (/^https:\/\//i.test(url)) {
        dom.mapsDirectionsBtn.setAttribute('href', url);
      }
    }

    if (dom.copyAddressBtn) {
      const originalHtml = dom.copyAddressBtn.innerHTML;
      dom.copyAddressBtn.addEventListener('click', async () => {
        const address = brand.address || FALLBACK_CONFIG.brand.address;
        let copied = false;
        if (navigator.clipboard && window.isSecureContext) {
          try {
            await navigator.clipboard.writeText(address);
            copied = true;
          } catch {
            copied = false;
          }
        }
        if (!copied) {
          try {
            const ta = document.createElement('textarea');
            ta.value = address;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            copied = document.execCommand('copy');
            ta.remove();
          } catch {
            copied = false;
          }
        }

        clearTimeout(state.copyResetTimer);
        dom.copyAddressBtn.textContent = copied
          ? 'Adres Kopyalandı ✓'
          : 'Adres Seçilemedi';
        dom.copyAddressBtn.classList.toggle('is-copied', copied);
        state.copyResetTimer = setTimeout(() => {
          dom.copyAddressBtn.innerHTML = originalHtml;
          dom.copyAddressBtn.classList.remove('is-copied');
        }, 2000);
      });
    }
  }

  function updateUnreadBadge(count) {
    if (!dom.navNotifCount) return;
    const safeCount = Math.max(0, Number(count) || 0);
    dom.navNotifCount.textContent = String(safeCount);
    dom.navNotifCount.classList.toggle('is-empty', safeCount === 0);
    dom.navNotifCount.setAttribute(
      'aria-label',
      `${safeCount} okunmamış bildirim`
    );
  }

  function scrollToBookingSection() {
    const target =
      document.getElementById('randevu') ||
      dom.bookingWorkspace ||
      dom.bookingForm;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /* --------------------------------------------------------------------------
     Render: Showcase (Hizmetler, Ustalar, Google Yorumları)
     -------------------------------------------------------------------------- */
  function renderServicesShowcase() {
    if (!dom.servicesShowcaseGrid) return;

    dom.servicesShowcaseGrid.innerHTML = state.config.services
      .map((service) => {
        const popularBadge = service.popular
          ? '<span class="service-badge">İmza Seçim</span>'
          : '';
        return `
          <article class="service-card reveal${
            service.popular ? ' is-popular' : ''
          }" data-service-card="${escapeHtml(service.id)}">
            <div class="service-card-top">
              <span class="service-category">${escapeHtml(
                service.category || 'Hizmet'
              )}</span>
              ${popularBadge}
            </div>
            <h3 class="service-name">${escapeHtml(service.name)}</h3>
            <p class="service-desc">${escapeHtml(service.description || '')}</p>
            <div class="service-card-footer">
              <div>
                <strong class="service-price">${escapeHtml(
                  formatPrice(service.price)
                )}</strong>
                <div class="service-duration">${escapeHtml(
                  service.durationMin
                )} dk</div>
              </div>
              <button type="button" class="service-action-btn" data-pick-service="${escapeHtml(
                service.id
              )}">
                Seç &amp; Randevu Al
              </button>
            </div>
          </article>
        `;
      })
      .join('');

    dom.servicesShowcaseGrid
      .querySelectorAll('[data-pick-service]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const serviceId = btn.dataset.pickService;
          if (!serviceId) return;
          state.selectedServiceIds = new Set([serviceId]);
          state.selectedTime = '';
          showBookingWorkspace();
          switchBookingTab('new');
          renderBookingServices();
          renderSummary();
          loadAvailability();
          scrollToBookingSection();
        });
      });

    observeRevealTargets();
  }

  function renderBarbersShowcase() {
    if (!dom.barbersShowcaseGrid) return;

    dom.barbersShowcaseGrid.innerHTML = state.config.barbers
      .map((barber) => {
        const avatar = safeAssetPath(barber.avatar);
        const pos = escapeHtml(barber.avatarPosition || '50% 25%');
        return `
          <article class="barber-card reveal" data-barber-card="${escapeHtml(
            barber.id
          )}">
            <div class="barber-media">
              <img
                src="${avatar}"
                alt="${escapeHtml(barber.name)}"
                style="object-position: ${pos};"
                loading="lazy"
              />
              <span class="barber-badge">${escapeHtml(
                barber.badge || barber.experience || 'Usta'
              )}</span>
            </div>
            <div class="barber-body">
              <h3 class="barber-name">${escapeHtml(barber.name)}</h3>
              <p class="barber-title">${escapeHtml(barber.title || '')}</p>
              <p class="barber-specialty">${escapeHtml(
                barber.specialty || ''
              )}</p>
              <div class="barber-card-footer">
                <span class="barber-exp">${escapeHtml(
                  barber.experience || barber.badge || 'Uzman'
                )}</span>
                <button type="button" class="barber-select-btn" data-pick-barber="${escapeHtml(
                  barber.id
                )}">
                  Bu Ustadan Randevu Al
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    dom.barbersShowcaseGrid
      .querySelectorAll('[data-pick-barber]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const barberId = btn.dataset.pickBarber;
          if (!barberId) return;
          state.selectedBarberId = barberId;
          state.selectedTime = '';
          showBookingWorkspace();
          switchBookingTab('new');
          renderBookingBarbers();
          renderSummary();
          loadAvailability();
          scrollToBookingSection();
        });
      });

    observeRevealTargets();
  }

  function renderReviews() {
    if (!dom.reviewsGrid) return;
    const reviews = Array.isArray(state.config.reviews)
      ? state.config.reviews
      : FALLBACK_CONFIG.reviews;

    dom.reviewsGrid.innerHTML = reviews
      .map((rev) => {
        const starCount = Math.max(1, Math.min(5, Number(rev.rating) || 5));
        const stars = '★'.repeat(starCount) + '☆'.repeat(5 - starCount);
        return `
          <article class="review-card glass-card reveal">
            <div class="review-card-top">
              <span class="review-stars" aria-label="${starCount} üzerinden 5 yıldız">${escapeHtml(
          stars
        )}</span>
              <span class="review-date">${escapeHtml(rev.dateLabel || '')}</span>
            </div>
            <p class="review-text">“${escapeHtml(rev.text || '')}”</p>
            <div class="review-footer">
              <strong class="review-author">${escapeHtml(
                rev.author || 'Misafir'
              )}</strong>
              <span class="review-service">${escapeHtml(
                rev.service || 'Google Yorumu'
              )}</span>
            </div>
          </article>
        `;
      })
      .join('');

    observeRevealTargets();
  }

  /* --------------------------------------------------------------------------
     Render: Booking Controls
     -------------------------------------------------------------------------- */
  function renderBookingServices() {
    if (!dom.bookingServiceList) return;

    dom.bookingServiceList.innerHTML = state.config.services
      .map((service) => {
        const isSelected = state.selectedServiceIds.has(service.id);
        return `
          <button
            type="button"
            class="choice-card${isSelected ? ' is-selected' : ''}"
            data-service-id="${escapeHtml(service.id)}"
            aria-pressed="${isSelected ? 'true' : 'false'}"
          >
            <div class="choice-card-head">
              <span class="choice-title">${escapeHtml(service.name)}</span>
              <span class="choice-check" aria-hidden="true">${
                isSelected ? '✓' : '+'
              }</span>
            </div>
            <div class="choice-meta">
              <span>${escapeHtml(service.durationMin)} dk · ${escapeHtml(
          service.category || 'Hizmet'
        )}</span>
              <span class="choice-price">${escapeHtml(
                formatPrice(service.price)
              )}</span>
            </div>
          </button>
        `;
      })
      .join('');

    dom.bookingServiceList
      .querySelectorAll('[data-service-id]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.serviceId;
          if (!id) return;
          clearBookingError();

          if (state.selectedServiceIds.has(id)) {
            if (state.selectedServiceIds.size <= 1) {
              showBookingError('En az bir hizmet seçili kalmalıdır.');
              return;
            }
            state.selectedServiceIds.delete(id);
          } else {
            state.selectedServiceIds.add(id);
          }

          state.selectedTime = '';
          renderBookingServices();
          renderSummary();
          loadAvailability();
        });
      });
  }

  function renderBookingBarbers() {
    if (!dom.bookingBarberList) return;

    dom.bookingBarberList.innerHTML = state.config.barbers
      .map((barber) => {
        const isSelected = state.selectedBarberId === barber.id;
        const avatar = safeAssetPath(barber.avatar);
        const pos = escapeHtml(barber.avatarPosition || '50% 25%');
        return `
          <button
            type="button"
            class="choice-card${isSelected ? ' is-selected' : ''}"
            data-barber-id="${escapeHtml(barber.id)}"
            aria-pressed="${isSelected ? 'true' : 'false'}"
          >
            <div class="choice-barber-top">
              <img
                class="choice-avatar"
                src="${avatar}"
                alt="${escapeHtml(barber.name)}"
                style="object-position: ${pos};"
              />
              <div>
                <div class="choice-title">${escapeHtml(barber.name)}</div>
                <div class="choice-sub">${escapeHtml(
                  barber.badge || barber.title || ''
                )}</div>
              </div>
            </div>
          </button>
        `;
      })
      .join('');

    dom.bookingBarberList
      .querySelectorAll('[data-barber-id]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.barberId;
          if (!id || id === state.selectedBarberId) return;
          state.selectedBarberId = id;
          state.selectedTime = '';
          clearBookingError();
          renderBookingBarbers();
          renderSummary();
          loadAvailability();
        });
      });
  }

  function renderDateRibbon() {
    if (!dom.bookingDateRibbon) return;

    const today = new Date();
    const todayIso = toIsoDate(today);
    const items = [];

    for (let i = 0; i < 14; i += 1) {
      const d = addDays(today, i);
      const iso = toIsoDate(d);
      const closed = isClosedDate(iso);
      const selected = iso === state.selectedDate;
      const dayLabel = i === 0 ? 'Bugün' : TR_WEEKDAYS_SHORT[d.getDay()];

      items.push(`
        <button
          type="button"
          class="date-pill${selected ? ' is-selected' : ''}${
        closed ? ' is-closed' : ''
      }${iso === todayIso ? ' is-today' : ''}"
          data-date="${escapeHtml(iso)}"
          ${closed ? 'disabled' : ''}
          aria-selected="${selected ? 'true' : 'false'}"
        >
          <span class="date-weekday">${escapeHtml(dayLabel)}</span>
          <span class="date-day">${escapeHtml(String(d.getDate()))}</span>
          <span class="date-month">${escapeHtml(
            closed ? 'Kapalı' : TR_MONTHS_SHORT[d.getMonth()]
          )}</span>
        </button>
      `);
    }

    dom.bookingDateRibbon.innerHTML = items.join('');

    dom.bookingDateRibbon
      .querySelectorAll('[data-date]:not([disabled])')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const iso = btn.dataset.date;
          if (!iso || iso === state.selectedDate) return;
          state.selectedDate = iso;
          state.selectedTime = '';
          clearBookingError();
          renderDateRibbon();
          renderSummary();
          loadAvailability();
        });
      });
  }

  async function loadAvailability() {
    if (!dom.bookingSlotGrid) return;
    const reqId = ++state.slotRequestId;

    const durationMin = getSelectedDurationMin();
    dom.bookingSlotGrid.classList.add('is-loading');
    if (dom.availabilityInfo) {
      dom.availabilityInfo.textContent = 'Müsait saatler kontrol ediliyor...';
    }

    try {
      const result = await fetchAvailability(
        state.selectedDate,
        state.selectedBarberId,
        durationMin
      );
      if (reqId !== state.slotRequestId) return;
      state.slots = result.slots || [];

      if (state.selectedTime) {
        const stillAvailable = state.slots.find(
          (s) => s.time === state.selectedTime && s.status === 'available'
        );
        if (!stillAvailable) {
          state.selectedTime = '';
        }
      }

      renderSlots(result);
      renderSummary();
    } catch {
      if (reqId !== state.slotRequestId) return;
      dom.bookingSlotGrid.innerHTML =
        '<div class="slot-empty">Saat bilgileri şu an alınamadı. Lütfen birkaç saniye sonra tekrar deneyin.</div>';
      if (dom.availabilityInfo) {
        dom.availabilityInfo.textContent = 'Bağlantı yenileniyor...';
      }
    } finally {
      if (reqId === state.slotRequestId) {
        dom.bookingSlotGrid.classList.remove('is-loading');
      }
    }
  }

  function renderSlots(result) {
    if (!dom.bookingSlotGrid) return;

    if (result.closed) {
      dom.bookingSlotGrid.innerHTML =
        '<div class="slot-empty">Seçili gün salonumuz kapalıdır. Lütfen başka bir gün seçiniz.</div>';
      if (dom.availabilityInfo) {
        dom.availabilityInfo.textContent = 'Pazar günü kapalı';
      }
      return;
    }

    const availableCount = state.slots.filter(
      (s) => s.status === 'available'
    ).length;
    const bookedCount = state.slots.filter((s) => s.status === 'booked').length;

    const metaText = `${availableCount} müsait · ${bookedCount} dolu · Toplam süre ${getSelectedDurationMin()} dk${
      state.mode === 'local' ? ' · Yerel Demo' : ''
    }`;
    if (dom.availabilityInfo) {
      dom.availabilityInfo.textContent = metaText;
    }

    if (!state.slots.length) {
      dom.bookingSlotGrid.innerHTML =
        '<div class="slot-empty">Bu tarih için görüntülenecek saat bulunamadı.</div>';
      return;
    }

    dom.bookingSlotGrid.innerHTML = state.slots
      .map((slot) => {
        const isAvailable = slot.status === 'available';
        const isBooked = slot.status === 'booked';
        const isPast = slot.status === 'past';
        const isInsufficient = slot.status === 'insufficient';
        const isSelected = isAvailable && state.selectedTime === slot.time;

        let statusClass = '';
        let badgeHtml = '';
        if (isBooked) {
          statusClass = 'is-booked';
          badgeHtml = '<span class="slot-sub">DOLU</span>';
        } else if (isPast) {
          statusClass = 'is-past';
          badgeHtml = '<span class="slot-sub">Geçti</span>';
        } else if (isInsufficient) {
          statusClass = 'is-insufficient';
          badgeHtml = '<span class="slot-sub">Süre yetmez</span>';
        }

        return `
          <button
            type="button"
            class="slot-btn${statusClass ? ' ' + statusClass : ''}${
          isSelected ? ' is-selected' : ''
        }"
            data-slot-time="${escapeHtml(slot.time)}"
            ${isAvailable ? '' : 'disabled'}
            aria-pressed="${isSelected ? 'true' : 'false'}"
          >
            <span>${escapeHtml(slot.time)}</span>
            ${badgeHtml}
          </button>
        `;
      })
      .join('');

    dom.bookingSlotGrid
      .querySelectorAll('[data-slot-time]:not([disabled])')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const time = btn.dataset.slotTime;
          if (!time) return;
          state.selectedTime = time;
          clearBookingError();

          dom.bookingSlotGrid.querySelectorAll('.slot-btn').forEach((el) => {
            const active = el.dataset.slotTime === time;
            el.classList.toggle('is-selected', active);
            el.setAttribute('aria-pressed', String(active));
          });

          renderSummary();
        });
      });
  }

  function renderSummary() {
    if (!dom.summaryContent) return;

    const services = getSelectedServices();
    const barber = getBarberById(state.selectedBarberId);
    const totalDuration = getSelectedDurationMin();
    const totalPrice = getSelectedPrice();
    const endTime = state.selectedTime
      ? minutesToTime(timeToMinutes(state.selectedTime) + totalDuration)
      : '';
    const serviceNamesStr = services.map((s) => s.name).join(', ');

    dom.summaryContent.innerHTML = `
      <div class="summary-row">
        <span class="summary-row-label">Hizmetler</span>
        <span class="summary-row-value">${escapeHtml(serviceNamesStr)}</span>
      </div>
      <div class="summary-row">
        <span class="summary-row-label">Usta</span>
        <span class="summary-row-value">${escapeHtml(
          barber ? barber.name : '-'
        )}</span>
      </div>
      <div class="summary-row">
        <span class="summary-row-label">Tarih</span>
        <span class="summary-row-value">${escapeHtml(
          state.selectedDate ? formatDateTurkishLong(state.selectedDate) : '-'
        )}</span>
      </div>
      <div class="summary-row">
        <span class="summary-row-label">Saat</span>
        <span class="summary-row-value">${
      state.selectedTime
        ? `${escapeHtml(state.selectedTime)} – ${escapeHtml(endTime)}`
        : 'Henüz seçilmedi'
    }</span>
      </div>
      <div class="summary-row">
        <span class="summary-row-label">Tahmini Süre</span>
        <span class="summary-row-value">${escapeHtml(totalDuration)} dk</span>
      </div>
      <div class="summary-total">
        <span>Toplam Tutar</span>
        <strong>${escapeHtml(formatPrice(totalPrice))}</strong>
      </div>
    `;
  }

  function showBookingError(msg) {
    if (!dom.bookingError) return;
    dom.bookingError.textContent = msg;
    dom.bookingError.hidden = false;
    dom.bookingError.classList.add('is-visible');
  }

  function clearBookingError() {
    if (!dom.bookingError) return;
    dom.bookingError.textContent = '';
    dom.bookingError.hidden = true;
    dom.bookingError.classList.remove('is-visible');
  }

  function showBookingWorkspace() {
    if (dom.bookingWorkspace) {
      dom.bookingWorkspace.hidden = false;
      dom.bookingWorkspace.classList.remove('is-hidden');
    }
    if (dom.bookingConfirmation) {
      dom.bookingConfirmation.hidden = true;
      dom.bookingConfirmation.classList.remove('is-visible');
    }
  }

  function showBookingConfirmation() {
    if (dom.bookingWorkspace) {
      dom.bookingWorkspace.hidden = true;
      dom.bookingWorkspace.classList.add('is-hidden');
    }
    if (dom.bookingConfirmation) {
      dom.bookingConfirmation.hidden = false;
      dom.bookingConfirmation.classList.add('is-visible');
    }
  }

  /* --------------------------------------------------------------------------
     Booking Lookup & Customer Self-Cancel (#lookupForm / #lookupResults)
     -------------------------------------------------------------------------- */
  function bindLookupForm() {
    if (!dom.lookupForm) return;
    dom.lookupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const query = (dom.lookupQuery ? dom.lookupQuery.value : '').trim();
      if (!query || query.length < 4) {
        if (dom.lookupResults) {
          dom.lookupResults.innerHTML =
            '<div class="lookup-empty">Lütfen randevu kodunuzu (örn. RVZ-1042) veya telefon numaranızı giriniz.</div>';
        }
        return;
      }
      state.lastLookupQuery = query;
      await runLookup(query);
    });
  }

  async function runLookup(query) {
    if (!dom.lookupResults) return;
    dom.lookupResults.innerHTML =
      '<div class="lookup-empty">Randevularınız sorgulanıyor...</div>';

    try {
      let list = [];
      if (state.mode === 'local') {
        list = lookupLocalAppointments(query);
      } else {
        const res = await fetchWithTimeout(
          `/api/appointments/lookup?query=${encodeURIComponent(query)}`,
          { headers: { Accept: 'application/json' } },
          4500
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json.error || 'Sorgulama sırasında hata oluştu.');
        }
        const data = json && json.data ? json.data : json;
        list = Array.isArray(data.appointments)
          ? data.appointments
          : Array.isArray(data)
          ? data
          : [];
      }

      renderLookupResults(list, query);
    } catch (err) {
      dom.lookupResults.innerHTML = `<div class="lookup-empty">${escapeHtml(
        err.message || 'Randevular şu an sorgulanamadı.'
      )}</div>`;
    }
  }

  function renderLookupResults(list, query) {
    if (!dom.lookupResults) return;
    if (!list.length) {
      dom.lookupResults.innerHTML =
        '<div class="lookup-empty">Bu bilgiyle eşleşen bir randevu bulunamadı. Lütfen kodu veya telefon numarasını kontrol edin.</div>';
      return;
    }

    dom.lookupResults.innerHTML = list
      .map((apt) => {
        const status = STATUS_LABELS[apt.status] ? apt.status : 'pending';
        const statusLabel = STATUS_LABELS[status];
        const code = apt.bookingCode || apt.code || 'RVZ';
        const start = apt.time || apt.startTime || '--:--';
        const end = apt.endTime ? ` – ${apt.endTime}` : '';
        const servicesText = Array.isArray(apt.serviceNames)
          ? apt.serviceNames.join(', ')
          : typeof apt.serviceNames === 'string' && apt.serviceNames.trim()
          ? apt.serviceNames
          : '-';
        const canCancel = status === 'pending' || status === 'confirmed';

        return `
          <article class="lookup-card${
            status === 'cancelled' ? ' is-cancelled' : ''
          }">
            <div class="lookup-card-head">
              <strong class="lookup-code">${escapeHtml(code)}</strong>
              <span class="lookup-status lookup-status--${escapeHtml(
                status
              )}">${escapeHtml(statusLabel)}</span>
            </div>
            <div class="lookup-meta">
              <div><span>Tarih &amp; Saat:</span> <strong>${escapeHtml(
                formatDateTurkishLong(apt.date)
              )} · ${escapeHtml(start + end)}</strong></div>
              <div><span>Usta:</span> <strong>${escapeHtml(
                apt.barberName || '-'
              )}</strong></div>
              <div><span>Hizmet:</span> <strong>${escapeHtml(
                servicesText
              )}</strong></div>
              <div><span>Tutar:</span> <strong>${escapeHtml(
                formatPrice(apt.totalPrice)
              )}</strong></div>
            </div>
            ${
              canCancel
                ? `<div class="lookup-actions">
                    <button type="button" class="btn btn-outline btn-sm lookup-cancel-btn" data-cancel-id="${escapeHtml(
                      apt.id
                    )}">
                      Randevuyu İptal Et
                    </button>
                  </div>`
                : ''
            }
          </article>
        `;
      })
      .join('');

    dom.lookupResults
      .querySelectorAll('[data-cancel-id]')
      .forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.cancelId;
          if (!id) return;
          const ok = window.confirm(
            'Bu randevuyu iptal etmek istediğinize emin misiniz? Saat diğer müşteriler için yeniden açılacaktır.'
          );
          if (!ok) return;

          btn.disabled = true;
          btn.textContent = 'İptal Ediliyor...';

          try {
            if (state.mode === 'local') {
              const res = cancelLocalAppointment(id, query);
              updateUnreadBadge(res.unreadCount);
            } else {
              const res = await fetchWithTimeout(
                '/api/appointments/cancel',
                {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                  },
                  body: JSON.stringify({ id, query }),
                },
                5000
              );
              const json = await res.json().catch(() => ({}));
              if (!res.ok) {
                throw new Error(json.error || 'Randevu iptal edilemedi.');
              }
              if (typeof json.unreadCount === 'number') {
                updateUnreadBadge(json.unreadCount);
              }
            }

            await Promise.all([
              runLookup(query),
              loadAvailability(),
              loadNextAvailableSlot(),
            ]);
          } catch (err) {
            btn.disabled = false;
            btn.textContent = 'Randevuyu İptal Et';
            window.alert(err.message || 'İptal işlemi başarısız oldu.');
          }
        });
      });
  }

  /* --------------------------------------------------------------------------
     .ics Calendar Export & WhatsApp Link
     -------------------------------------------------------------------------- */
  function toIcsUtcStamp(dateIso, hhmm) {
    const [y, m, d] = dateIso.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    const utcMs = Date.UTC(y, m - 1, d, hh - 3, mm, 0);
    const u = new Date(utcMs);
    return (
      `${u.getUTCFullYear()}${pad2(u.getUTCMonth() + 1)}${pad2(u.getUTCDate())}` +
      `T${pad2(u.getUTCHours())}${pad2(u.getUTCMinutes())}00Z`
    );
  }

  function escapeIcsText(val) {
    return String(val || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function downloadIcsFile(apt) {
    const startUtc = toIcsUtcStamp(apt.date, apt.startTime);
    const endUtc = toIcsUtcStamp(apt.date, apt.endTime);
    const nowUtc = new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');

    const serviceText = Array.isArray(apt.serviceNames)
      ? apt.serviceNames.join(', ')
      : '';
    const desc = [
      `Randevu Kodu: ${apt.code}`,
      `Müşteri: ${apt.customerName}`,
      `Hizmet: ${serviceText}`,
      `Usta: ${apt.barberName}`,
      `Ücret: ${formatPrice(apt.totalPrice)}`,
      apt.notes ? `Not: ${apt.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Ravza Erkek Kuaforu//Randevu Sistemi//TR',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${apt.code || generateId('rvz')}@ravzakuafor.konya`,
      `DTSTAMP:${nowUtc}`,
      `DTSTART:${startUtc}`,
      `DTEND:${endUtc}`,
      `SUMMARY:${escapeIcsText(`Ravza Erkek Kuaförü · ${serviceText}`)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      `LOCATION:${escapeIcsText(state.config.brand.address || 'Selçuklu / Konya')}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ravza-kuafor-${String(apt.code || 'randevu').toLowerCase()}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildWhatsappUrl(apt) {
    const salonWa = String(
      state.config.brand.whatsappNumber || '905061464157'
    ).replace(/\D/g, '');
    const servicesText = Array.isArray(apt.serviceNames)
      ? apt.serviceNames.join(', ')
      : '';
    const msg = [
      `Merhaba Ravza Erkek Kuaförü, randevu talebim oluşturuldu.`,
      ``,
      `Randevu Kodu: ${apt.code}`,
      `Ad Soyad: ${apt.customerName}`,
      `Hizmet: ${servicesText}`,
      `Usta: ${apt.barberName}`,
      `Tarih & Saat: ${formatDateTurkishLong(apt.date)} · ${apt.startTime} – ${apt.endTime}`,
      `Tahmini Tutar: ${formatPrice(apt.totalPrice)}`,
      apt.notes ? `Not: ${apt.notes}` : '',
    ]
      .filter((line) => line !== undefined)
      .join('\n');

    return `https://wa.me/${salonWa}?text=${encodeURIComponent(msg)}`;
  }

  /* --------------------------------------------------------------------------
     Live Barber Alert Toast
     -------------------------------------------------------------------------- */
  function showBarberAlertPreview(apt) {
    if (!dom.barberAlertPreview || !dom.barberAlertBody) return;

    clearTimeout(state.alertShowTimer);
    clearTimeout(state.alertHideTimer);

    const serviceText = Array.isArray(apt.serviceNames)
      ? apt.serviceNames.join(', ')
      : '';

    dom.barberAlertBody.innerHTML = `
      <strong class="alert-title">Kuaföre Bildirim İletildi!</strong>
      <p class="alert-line"><strong>${escapeHtml(
        apt.customerName
      )}</strong> · ${escapeHtml(apt.code)}</p>
      <p class="alert-line">${escapeHtml(serviceText)} — ${escapeHtml(
      apt.barberName
    )}</p>
      <p class="alert-time">${escapeHtml(
        formatDateTurkishShort(apt.date)
      )} · ${escapeHtml(apt.startTime)} – ${escapeHtml(apt.endTime)}</p>
    `;

    state.alertShowTimer = setTimeout(() => {
      dom.barberAlertPreview.hidden = false;
      dom.barberAlertPreview.classList.add('is-visible');
    }, 450);

    state.alertHideTimer = setTimeout(() => {
      hideBarberAlertPreview();
    }, 10500);
  }

  function hideBarberAlertPreview() {
    clearTimeout(state.alertShowTimer);
    clearTimeout(state.alertHideTimer);
    if (!dom.barberAlertPreview) return;
    dom.barberAlertPreview.classList.remove('is-visible');
    dom.barberAlertPreview.hidden = true;
  }

  /* --------------------------------------------------------------------------
     Booking Form Binding & Submission
     -------------------------------------------------------------------------- */
  function bindBookingForm() {
    if (dom.customerPhone) {
      dom.customerPhone.addEventListener('input', (e) => {
        e.target.value = formatPhoneDigitsToMask(e.target.value);
      });
    }

    if (dom.bookingForm) {
      dom.bookingForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (state.submitting) return;
        clearBookingError();

        const name = (dom.customerName ? dom.customerName.value : '').trim();
        const phoneRaw = dom.customerPhone ? dom.customerPhone.value : '';
        const phoneDigits = extractPhoneDigits(phoneRaw);
        const notes = (dom.customerNotes ? dom.customerNotes.value : '').trim();
        const serviceIds = Array.from(state.selectedServiceIds);

        if (name.length < 3) {
          showBookingError('Lütfen en az 3 karakterli ad soyad giriniz.');
          dom.customerName && dom.customerName.focus();
          return;
        }
        if (phoneDigits.length < 10) {
          showBookingError(
            'Lütfen geçerli bir telefon numarası giriniz (en az 10 rakam).'
          );
          dom.customerPhone && dom.customerPhone.focus();
          return;
        }
        if (!serviceIds.length) {
          showBookingError('Lütfen en az bir hizmet seçiniz.');
          return;
        }
        if (!state.selectedBarberId) {
          showBookingError('Lütfen bir usta seçiniz.');
          return;
        }
        if (!state.selectedDate || isClosedDate(state.selectedDate)) {
          showBookingError('Lütfen açık bir iş günü seçiniz.');
          return;
        }
        if (!state.selectedTime) {
          showBookingError('Lütfen listeden müsait bir saat seçiniz.');
          return;
        }

        const originalBtnText = dom.bookingSubmitBtn
          ? dom.bookingSubmitBtn.textContent
          : 'Randevuyu Onayla';

        state.submitting = true;
        if (dom.bookingSubmitBtn) {
          dom.bookingSubmitBtn.disabled = true;
          dom.bookingSubmitBtn.textContent = 'Randevu Oluşturuluyor...';
        }

        try {
          const res = await submitAppointmentRequest({
            customerName: name,
            customerPhone: formatPhoneDigitsToMask(phoneRaw) || phoneRaw.trim(),
            notes,
            barberId: state.selectedBarberId,
            serviceIds,
            date: state.selectedDate,
            startTime: state.selectedTime,
          });

          const rawApt = res.appointment || {};
          const selectedBarber = getBarberById(state.selectedBarberId);
          const chosenServices = getSelectedServices();
          const totalDuration =
            Number(rawApt.totalDurationMin ?? rawApt.durationMin) ||
            getSelectedDurationMin();

          const normalizedServiceNames = Array.isArray(rawApt.serviceNames)
            ? rawApt.serviceNames
            : typeof rawApt.serviceNames === 'string' && rawApt.serviceNames.trim()
            ? rawApt.serviceNames.split(',').map((s) => s.trim())
            : Array.isArray(rawApt.services)
            ? rawApt.services.map((s) => (typeof s === 'string' ? s : s.name))
            : chosenServices.map((s) => s.name);

          const confirmedApt = {
            id: rawApt.id || generateId('apt'),
            code: rawApt.bookingCode || rawApt.code || randomCode(),
            customerName: rawApt.customerName || name,
            customerPhone:
              rawApt.customerPhone || formatPhoneDigitsToMask(phoneRaw),
            notes: rawApt.customerNotes ?? rawApt.notes ?? notes,
            barberId: rawApt.barberId || state.selectedBarberId,
            barberName:
              rawApt.barberName || (selectedBarber ? selectedBarber.name : ''),
            serviceNames: normalizedServiceNames,
            date: rawApt.date || state.selectedDate,
            startTime: rawApt.time || rawApt.startTime || state.selectedTime,
            endTime:
              rawApt.endTime ||
              minutesToTime(
                timeToMinutes(rawApt.time || rawApt.startTime || state.selectedTime) +
                  totalDuration
              ),
            durationMin: totalDuration,
            totalPrice:
              Number(rawApt.totalPrice ?? rawApt.price) || getSelectedPrice(),
          };

          state.lastConfirmation = confirmedApt;
          renderConfirmation(confirmedApt);
          showBookingConfirmation();
          scrollToBookingSection();

          if (typeof res.unreadCount === 'number') {
            updateUnreadBadge(res.unreadCount);
          } else {
            fetchUnreadCount();
          }

          loadNextAvailableSlot();
          showBarberAlertPreview(confirmedApt);
        } catch (err) {
          showBookingError(
            err.message || 'Randevu oluşturulamadı. Lütfen tekrar deneyiniz.'
          );
          if (err.status === 409) {
            state.selectedTime = '';
            renderSummary();
            loadAvailability();
            loadNextAvailableSlot();
          }
        } finally {
          state.submitting = false;
          if (dom.bookingSubmitBtn) {
            dom.bookingSubmitBtn.disabled = false;
            dom.bookingSubmitBtn.textContent = originalBtnText;
          }
        }
      });
    }

    if (dom.confirmCalendarBtn) {
      dom.confirmCalendarBtn.addEventListener('click', () => {
        if (state.lastConfirmation) downloadIcsFile(state.lastConfirmation);
      });
    }

    if (dom.newBookingBtn) {
      dom.newBookingBtn.addEventListener('click', () => {
        if (dom.bookingForm) dom.bookingForm.reset();
        clearBookingError();
        state.selectedTime = '';
        state.lastConfirmation = null;
        showBookingWorkspace();
        switchBookingTab('new');
        renderSummary();
        loadAvailability();
        loadNextAvailableSlot();
        scrollToBookingSection();
      });
    }

    if (dom.barberAlertClose) {
      dom.barberAlertClose.addEventListener('click', hideBarberAlertPreview);
    }
  }

  function renderConfirmation(apt) {
    if (dom.confirmCode) {
      dom.confirmCode.textContent = apt.code;
    }

    if (dom.confirmDetails) {
      const notesRow = apt.notes
        ? `<div class="ticket-detail-item"><span class="ticket-detail-label">Not</span><span class="ticket-detail-value">${escapeHtml(
            apt.notes
          )}</span></div>`
        : '';
      dom.confirmDetails.innerHTML = `
        <div class="ticket-detail-item"><span class="ticket-detail-label">Müşteri</span><span class="ticket-detail-value">${escapeHtml(
          apt.customerName
        )}</span></div>
        <div class="ticket-detail-item"><span class="ticket-detail-label">Telefon</span><span class="ticket-detail-value">${escapeHtml(
          apt.customerPhone
        )}</span></div>
        <div class="ticket-detail-item"><span class="ticket-detail-label">Hizmet</span><span class="ticket-detail-value">${escapeHtml(
          (apt.serviceNames || []).join(', ')
        )}</span></div>
        <div class="ticket-detail-item"><span class="ticket-detail-label">Usta</span><span class="ticket-detail-value">${escapeHtml(
          apt.barberName
        )}</span></div>
        <div class="ticket-detail-item"><span class="ticket-detail-label">Tarih</span><span class="ticket-detail-value">${escapeHtml(
          formatDateTurkishLong(apt.date)
        )}</span></div>
        <div class="ticket-detail-item"><span class="ticket-detail-label">Saat</span><span class="ticket-detail-value">${escapeHtml(
          `${apt.startTime} – ${apt.endTime} (${apt.durationMin} dk)`
        )}</span></div>
        <div class="ticket-detail-item"><span class="ticket-detail-label">Tahmini Tutar</span><span class="ticket-detail-value">${escapeHtml(
          formatPrice(apt.totalPrice)
        )}</span></div>
        ${notesRow}
      `;
    }

    if (dom.confirmWhatsappBtn) {
      dom.confirmWhatsappBtn.href = buildWhatsappUrl(apt);
    }
  }

  /* --------------------------------------------------------------------------
     Live Sync: SSE + BroadcastChannel
     -------------------------------------------------------------------------- */
  function handleLiveSyncEvent(eventType, payload) {
    if (payload && typeof payload.unreadCount === 'number') {
      updateUnreadBadge(payload.unreadCount);
    } else if (eventType === 'notifications_read') {
      updateUnreadBadge(0);
    } else {
      fetchUnreadCount();
    }

    if (
      eventType === 'new_appointment' ||
      eventType === 'appointment_updated' ||
      eventType === 'customer_cancelled'
    ) {
      const apt = payload && payload.appointment ? payload.appointment : payload;
      const relevant =
        !apt ||
        !apt.date ||
        (apt.date === state.selectedDate &&
          (!apt.barberId || apt.barberId === state.selectedBarberId));
      if (relevant) {
        loadAvailability();
      }
      loadNextAvailableSlot();
      if (state.activeTab === 'lookup' && state.lastLookupQuery) {
        runLookup(state.lastLookupQuery);
      }
    }
  }

  function connectRealtimeSync() {
    if ('BroadcastChannel' in window) {
      try {
        state.broadcast = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        state.broadcast.addEventListener('message', (event) => {
          const data = event.data || {};
          handleLiveSyncEvent(data.type || 'appointment_updated', data);
        });
      } catch {
        state.broadcast = null;
      }
    }

    window.addEventListener('storage', (event) => {
      if (
        event.key === STORAGE_APPOINTMENTS_KEY ||
        event.key === STORAGE_NOTIFICATIONS_KEY
      ) {
        if (state.mode === 'local') {
          updateUnreadBadge(getLocalUnreadCount());
          loadAvailability();
          loadNextAvailableSlot();
        }
      }
    });

    if (state.mode !== 'api' || !('EventSource' in window)) return;

    try {
      const es = new EventSource('/api/notifications/stream');
      state.sse = es;

      const parseData = (e) => {
        try {
          return JSON.parse(e.data || '{}');
        } catch {
          return {};
        }
      };

      es.addEventListener('new_appointment', (e) => {
        handleLiveSyncEvent('new_appointment', parseData(e));
      });
      es.addEventListener('appointment_updated', (e) => {
        handleLiveSyncEvent('appointment_updated', parseData(e));
      });
      es.addEventListener('customer_cancelled', (e) => {
        handleLiveSyncEvent('customer_cancelled', parseData(e));
      });
      es.addEventListener('notifications_read', (e) => {
        handleLiveSyncEvent('notifications_read', parseData(e));
      });
      es.onmessage = (e) => {
        const data = parseData(e);
        if (data && data.type) {
          handleLiveSyncEvent(data.type, data);
        }
      };
    } catch {
      // Yoksay
    }
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  async function init() {
    cacheDom();
    bindIntroControls();
    bindNavigation();
    setupScrollAndReveal();
    bindBookingForm();
    bindLookupForm();

    await loadConfig();

    updateOpenStatus();
    setInterval(updateOpenStatus, 60000);
    hydrateLocationAndMaps();

    state.selectedDate = getFirstOpenDate(state.config.defaultDate);
    if (!state.config.barbers.some((b) => b.id === state.selectedBarberId)) {
      state.selectedBarberId = state.config.barbers[0]?.id || '';
    }
    if (!state.config.services.some((s) => state.selectedServiceIds.has(s.id))) {
      state.selectedServiceIds = new Set(
        state.config.services[0] ? [state.config.services[0].id] : []
      );
    }

    renderServicesShowcase();
    renderBarbersShowcase();
    renderReviews();
    renderBookingServices();
    renderBookingBarbers();
    renderDateRibbon();
    renderSummary();

    await Promise.all([loadAvailability(), loadNextAvailableSlot()]);
    if (state.mode === 'api') {
      fetchUnreadCount();
    }
    connectRealtimeSync();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
