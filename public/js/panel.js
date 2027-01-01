(() => {
  'use strict';

  /* ==========================================================================
     Ravza Erkek Kuaförü — Kuaför Yönetim & Canlı Bildirim Paneli (panel.js)
     Faz 2B: Hızlı Randevu, Saat Bloke Et / Mola, WhatsApp Hatırlatma,
             Sıfır-CDN ISO/IEC 18004 QR Masa Kartı, SSE customer_cancelled
     ========================================================================== */

  const STORAGE_APPOINTMENTS_KEY = 'ravza_demo_appointments_v1';
  const STORAGE_NOTIFICATIONS_KEY = 'ravza_demo_notifications_v1';
  const STORAGE_SOUND_KEY = 'ravza_panel_sound_enabled';
  const STORAGE_AUTH_KEY = 'ravza_panel_auth_v1';
  const DEMO_PANEL_PIN = '1234';
  const BROADCAST_CHANNEL_NAME = 'ravza_booking_sync';

  function isStaticHost() {
    return (
      window.location.hostname.endsWith('github.io') ||
      window.location.protocol === 'file:'
    );
  }

  function getDemoBaseUrl() {
    try {
      return new URL('./', window.location.href).href;
    } catch {
      return `${window.location.origin}/`;
    }
  }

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

  const STATUS_LABELS = {
    pending: 'Beklemede',
    confirmed: 'Onaylandı',
    completed: 'Tamamlandı',
    blocked: 'Mola / Blokaj',
    cancelled: 'İptal Edildi',
  };

  const FALLBACK_CONFIG = {
    brand: {
      name: 'Ravza Erkek Kuaförü',
      shortName: 'Ravza Kuaför',
      tagline: 'Ödüllü Erkek Saç & Sakal Tasarım Stüdyosu',
      district: 'Selçuklu / Konya',
      address:
        'Kılınçarslan Mah. Adakale Cad. Antakya Sok. No:2 D:E, Selçuklu / Konya',
      instagramHandle: '@ravzakuaforkonya',
      phoneDisplay: '0 (506) 146 41 57',
      whatsappNumber: '905061464157',
      closedDays: [0],
      openTime: '09:00',
      closeTime: '21:00',
      slotIntervalMin: 30,
    },
    barbers: [
      { id: 'usta-1', name: 'Baş Stilist (Kurucu)' },
      { id: 'usta-2', name: 'Kıdemli Stilist' },
      { id: 'usta-3', name: 'Bakım & Tasarım Uzmanı' },
    ],
    services: [
      { id: 'sac-kesim', name: 'Saç Kesimi & Fön', durationMin: 30, price: 450 },
      { id: 'sac-sakal', name: 'Saç + Sakal Tasarımı', durationMin: 60, price: 650 },
      { id: 'sakal-bakim', name: 'Sakal Tıraşı & Buhar Bakımı', durationMin: 30, price: 250 },
      { id: 'cilt-bakim', name: 'Cilt Bakımı & Siyah Maske', durationMin: 30, price: 300 },
      { id: 'keratin', name: 'Keratin & Saç Bakım Ritüeli', durationMin: 60, price: 750 },
      { id: 'vip-damat', name: 'VIP Damat & Özel Gün Paketi', durationMin: 90, price: 1800 },
    ],
  };

  /* --------------------------------------------------------------------------
     Kompakt ISO/IEC 18004 QR Code Encoder (Byte Mode, ECC Level M, V1–V7)
     Sıfır dış bağımlılık — Telefon kameralarıyla anında taranır.
     -------------------------------------------------------------------------- */
  const QR = (() => {
    const GF_EXP = new Uint8Array(512);
    const GF_LOG = new Uint8Array(256);
    (() => {
      let x = 1;
      for (let i = 0; i < 255; i += 1) {
        GF_EXP[i] = x;
        GF_LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
      }
      for (let i = 255; i < 512; i += 1) {
        GF_EXP[i] = GF_EXP[i - 255];
      }
    })();

    function gfMul(a, b) {
      return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function rsGeneratorPoly(ecCount) {
      let poly = [1];
      for (let i = 0; i < ecCount; i += 1) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j += 1) {
          next[j] ^= poly[j];
          next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
      }
      return poly;
    }

    function rsEncode(data, ecCount) {
      const gen = rsGeneratorPoly(ecCount);
      const buf = new Array(data.length + ecCount).fill(0);
      for (let i = 0; i < data.length; i += 1) buf[i] = data[i];
      for (let i = 0; i < data.length; i += 1) {
        const coef = buf[i];
        if (coef !== 0) {
          for (let j = 0; j < gen.length; j += 1) {
            buf[i + j] ^= gfMul(gen[j], coef);
          }
        }
      }
      return buf.slice(data.length);
    }

    // ECC Level M — ISO/IEC 18004 Table 7 & Table 9
    const VERSION_SPECS = [
      null,
      { v: 1, dataCw: 16, ecPerBlock: 10, blocks: 1, align: [] },
      { v: 2, dataCw: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
      { v: 3, dataCw: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
      { v: 4, dataCw: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
      { v: 5, dataCw: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
      { v: 6, dataCw: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] },
      { v: 7, dataCw: 124, ecPerBlock: 18, blocks: 4, align: [6, 22, 38] },
    ];

    function utf8Bytes(str) {
      if (typeof TextEncoder !== 'undefined') {
        return Array.from(new TextEncoder().encode(String(str)));
      }
      const enc = unescape(encodeURIComponent(String(str)));
      const out = [];
      for (let i = 0; i < enc.length; i += 1) out.push(enc.charCodeAt(i));
      return out;
    }

    function bchEncode(data, dataBits, totalBits, genPoly) {
      let rem = data << (totalBits - dataBits);
      const genDeg = Math.floor(Math.log2(genPoly));
      for (let i = totalBits - 1; i >= genDeg; i -= 1) {
        if ((rem >> i) & 1) {
          rem ^= genPoly << (i - genDeg);
        }
      }
      return ((data << (totalBits - dataBits)) | rem) >>> 0;
    }

    function formatBitsForMask(mask) {
      // ECC Level M indicator = 00
      const data5 = (0b00 << 3) | (mask & 7);
      return (bchEncode(data5, 5, 15, 0x537) ^ 0x5412) >>> 0;
    }

    function versionBits(v) {
      return bchEncode(v, 6, 18, 0x1f25) >>> 0;
    }

    function maskPredicate(mask, r, c) {
      switch (mask) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return false;
      }
    }

    function penaltyScore(grid, size) {
      let score = 0;

      // Kural 1: Yatay & dikey 5+ ardışık aynı renk
      for (let r = 0; r < size; r += 1) {
        let run = 1;
        for (let c = 1; c < size; c += 1) {
          if (grid[r][c] === grid[r][c - 1]) {
            run += 1;
          } else {
            if (run >= 5) score += 3 + (run - 5);
            run = 1;
          }
        }
        if (run >= 5) score += 3 + (run - 5);
      }
      for (let c = 0; c < size; c += 1) {
        let run = 1;
        for (let r = 1; r < size; r += 1) {
          if (grid[r][c] === grid[r - 1][c]) {
            run += 1;
          } else {
            if (run >= 5) score += 3 + (run - 5);
            run = 1;
          }
        }
        if (run >= 5) score += 3 + (run - 5);
      }

      // Kural 2: 2x2 aynı blok
      for (let r = 0; r < size - 1; r += 1) {
        for (let c = 0; c < size - 1; c += 1) {
          const val = grid[r][c];
          if (
            val === grid[r][c + 1] &&
            val === grid[r + 1][c] &&
            val === grid[r + 1][c + 1]
          ) {
            score += 3;
          }
        }
      }

      // Kural 3: Finder-benzeri desen
      const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
      const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
      for (let r = 0; r < size; r += 1) {
        for (let c = 0; c <= size - 11; c += 1) {
          let m1 = true;
          let m2 = true;
          for (let k = 0; k < 11; k += 1) {
            if (grid[r][c + k] !== p1[k]) m1 = false;
            if (grid[r][c + k] !== p2[k]) m2 = false;
          }
          if (m1 || m2) score += 40;
        }
      }
      for (let c = 0; c < size; c += 1) {
        for (let r = 0; r <= size - 11; r += 1) {
          let m1 = true;
          let m2 = true;
          for (let k = 0; k < 11; k += 1) {
            if (grid[r + k][c] !== p1[k]) m1 = false;
            if (grid[r + k][c] !== p2[k]) m2 = false;
          }
          if (m1 || m2) score += 40;
        }
      }

      // Kural 4: Koyu modül oranı
      let dark = 0;
      for (let r = 0; r < size; r += 1) {
        for (let c = 0; c < size; c += 1) {
          if (grid[r][c]) dark += 1;
        }
      }
      const pct = (dark * 100) / (size * size);
      const fiveSteps = Math.floor(Math.abs(pct - 50) / 5);
      score += fiveSteps * 10;
      return score;
    }

    function encode(text) {
      const bytes = utf8Bytes(text);
      let spec = null;
      for (let v = 1; v < VERSION_SPECS.length; v += 1) {
        if (bytes.length + 2 <= VERSION_SPECS[v].dataCw) {
          spec = VERSION_SPECS[v];
          break;
        }
      }
      if (!spec) {
        throw new Error('QR URL çok uzun (maks. 122 byte).');
      }

      // Bitstream: Byte Mode (0100) + length (8 bit, V1-V9) + data
      const bits = [];
      const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i -= 1) {
          bits.push((val >> i) & 1);
        }
      };

      pushBits(0b0100, 4);
      pushBits(bytes.length, 8);
      bytes.forEach((b) => pushBits(b, 8));

      const totalDataBits = spec.dataCw * 8;
      const terminator = Math.min(4, totalDataBits - bits.length);
      pushBits(0, terminator);
      while (bits.length % 8 !== 0) bits.push(0);

      const dataCw = [];
      for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b += 1) byte = (byte << 1) | bits[i + b];
        dataCw.push(byte);
      }

      const padBytes = [0xec, 0x11];
      let pIdx = 0;
      while (dataCw.length < spec.dataCw) {
        dataCw.push(padBytes[pIdx % 2]);
        pIdx += 1;
      }

      // Split into blocks & compute RS ECC + interleave
      const blockSize = spec.dataCw / spec.blocks;
      const dataBlocks = [];
      const ecBlocks = [];
      for (let b = 0; b < spec.blocks; b += 1) {
        const slice = dataCw.slice(b * blockSize, (b + 1) * blockSize);
        dataBlocks.push(slice);
        ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
      }

      const finalCw = [];
      for (let i = 0; i < blockSize; i += 1) {
        for (let b = 0; b < spec.blocks; b += 1) finalCw.push(dataBlocks[b][i]);
      }
      for (let i = 0; i < spec.ecPerBlock; i += 1) {
        for (let b = 0; b < spec.blocks; b += 1) finalCw.push(ecBlocks[b][i]);
      }

      const finalBits = [];
      finalCw.forEach((cw) => {
        for (let i = 7; i >= 0; i -= 1) finalBits.push((cw >> i) & 1);
      });

      const size = 17 + 4 * spec.v;
      const base = Array.from({ length: size }, () => new Array(size).fill(0));
      const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

      const setFunc = (r, c, val) => {
        base[r][c] = val ? 1 : 0;
        reserved[r][c] = true;
      };

      // Finder patterns + separators
      const drawFinder = (top, left) => {
        for (let r = -1; r <= 7; r += 1) {
          for (let c = -1; c <= 7; c += 1) {
            const rr = top + r;
            const cc = left + c;
            if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
            const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
            const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
            const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
            setFunc(rr, cc, inOuter && (onBorder || inCenter));
          }
        }
      };
      drawFinder(0, 0);
      drawFinder(0, size - 7);
      drawFinder(size - 7, 0);

      // Alignment patterns
      const aligns = spec.align;
      for (let i = 0; i < aligns.length; i += 1) {
        for (let j = 0; j < aligns.length; j += 1) {
          const ar = aligns[i];
          const ac = aligns[j];
          // Finder köşeleriyle çakışma kontrolü
          if (reserved[ar][ac]) continue;
          for (let r = -2; r <= 2; r += 1) {
            for (let c = -2; c <= 2; c += 1) {
              const dist = Math.max(Math.abs(r), Math.abs(c));
              setFunc(ar + r, ac + c, dist !== 1);
            }
          }
        }
      }

      // Timing patterns
      for (let i = 8; i < size - 8; i += 1) {
        if (!reserved[6][i]) setFunc(6, i, i % 2 === 0);
        if (!reserved[i][6]) setFunc(i, 6, i % 2 === 0);
      }

      // Dark module
      setFunc(4 * spec.v + 9, 8, 1);

      // Reserve format info areas
      for (let i = 0; i < 9; i += 1) {
        if (!reserved[8][i]) reserved[8][i] = true;
        if (!reserved[i][8]) reserved[i][8] = true;
      }
      for (let i = 0; i < 8; i += 1) {
        reserved[8][size - 1 - i] = true;
      }
      for (let i = 0; i < 7; i += 1) {
        reserved[size - 1 - i][8] = true;
      }

      // Version info (V >= 7)
      if (spec.v >= 7) {
        const vb = versionBits(spec.v);
        for (let i = 0; i < 18; i += 1) {
          const bit = (vb >> i) & 1;
          const a = Math.floor(i / 3);
          const b = (i % 3) + size - 11;
          setFunc(a, b, bit);
          setFunc(b, a, bit);
        }
      }

      // Place data bits (zigzag)
      let bitIdx = 0;
      let goingUp = true;
      for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col -= 1;
        for (let step = 0; step < size; step += 1) {
          const r = goingUp ? size - 1 - step : step;
          for (let dx = 0; dx < 2; dx += 1) {
            const c = col - dx;
            if (!reserved[r][c]) {
              base[r][c] = bitIdx < finalBits.length ? finalBits[bitIdx] : 0;
              bitIdx += 1;
            }
          }
        }
        goingUp = !goingUp;
      }

      // Evaluate masks 0..7 & pick lowest penalty
      let bestGrid = null;
      let bestScore = Infinity;
      let bestMask = 0;

      for (let mask = 0; mask < 8; mask += 1) {
        const candidate = base.map((row) => row.slice());
        for (let r = 0; r < size; r += 1) {
          for (let c = 0; c < size; c += 1) {
            if (!reserved[r][c] && maskPredicate(mask, r, c)) {
              candidate[r][c] ^= 1;
            }
          }
        }

        const fb = formatBitsForMask(mask);
        // Copy 1: around top-left finder
        for (let i = 0; i < 6; i += 1) candidate[8][i] = (fb >> (14 - i)) & 1;
        candidate[8][7] = (fb >> 8) & 1;
        candidate[8][8] = (fb >> 7) & 1;
        candidate[7][8] = (fb >> 6) & 1;
        for (let i = 0; i < 6; i += 1) {
          candidate[5 - i][8] = (fb >> (5 - i)) & 1;
        }
        // Copy 2: bottom-left & top-right
        for (let i = 0; i < 7; i += 1) {
          candidate[size - 1 - i][8] = (fb >> (14 - i)) & 1;
        }
        for (let i = 0; i < 8; i += 1) {
          candidate[8][size - 8 + i] = (fb >> (7 - i)) & 1;
        }

        const score = penaltyScore(candidate, size);
        if (score < bestScore) {
          bestScore = score;
          bestGrid = candidate;
          bestMask = mask;
        }
      }

      return { version: spec.v, size, mask: bestMask, modules: bestGrid };
    }

    return { encode };
  })();

  /* --------------------------------------------------------------------------
     State & DOM Cache
     -------------------------------------------------------------------------- */
  const state = {
    mode: 'api',
    config: JSON.parse(JSON.stringify(FALLBACK_CONFIG)),
    allDates: false,
    filterDate: '',
    filterBarber: 'all',
    filterStatus: 'all',
    appointments: [],
    notifications: [],
    unreadCount: 0,
    soundEnabled: readSoundPreference(),
    audioCtx: null,
    sse: null,
    broadcast: null,
    toastTimer: null,
    freshNotifIds: new Set(),
    freshAptIds: new Set(),
    logoImg: null,
  };

  const dom = {};

  function cacheDom() {
    const ids = [
      'openQuickBookingBtn',
      'openBlockSlotBtn',
      'openQrModalBtn',
      'panelLogoutBtn',
      'panelAuthGate',
      'pinLoginForm',
      'pinInput',
      'pinDots',
      'pinError',
      'pinSubmitBtn',
      'liveStatusBadge',
      'soundToggleBtn',
      'desktopNotifBtn',
      'kpiTotal',
      'kpiTotalLabel',
      'kpiTotalFoot',
      'kpiPending',
      'kpiRevenue',
      'kpiUnread',
      'filterDate',
      'filterAllDatesBtn',
      'filterBarber',
      'filterStatus',
      'appointmentsList',
      'appointmentsCountChip',
      'notifHeaderBadge',
      'markAllReadBtn',
      'notificationsList',
      'quickBookingModal',
      'quickBookingForm',
      'qbName',
      'qbPhone',
      'qbService',
      'qbBarber',
      'qbDate',
      'qbTime',
      'qbNotes',
      'qbError',
      'qbSubmitBtn',
      'blockSlotModal',
      'blockSlotForm',
      'bkBarber',
      'bkDate',
      'bkTime',
      'bkDuration',
      'bkReason',
      'bkError',
      'bkSubmitBtn',
      'qrCardModal',
      'qrTargetUrl',
      'qrCardCanvas',
      'downloadQrCardBtn',
      'printQrCardBtn',
      'panelLiveToast',
      'panelToastTitle',
      'panelToastBody',
      'panelToastClose',
    ];
    ids.forEach((id) => {
      dom[id] = document.getElementById(id);
    });
  }

  /* --------------------------------------------------------------------------
     Helpers & Security
     -------------------------------------------------------------------------- */
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseIsoDate(iso) {
    const parts = String(iso || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }

  function timeToMin(hhmm) {
    const [h, m] = String(hhmm || '00:00').split(':').map(Number);
    return (Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m);
  }

  function minToTime(totalMin) {
    return `${pad2(Math.floor(totalMin / 60))}:${pad2(totalMin % 60)}`;
  }

  function getFirstOpenDate(preferredIso) {
    if (preferredIso && /^\d{4}-\d{2}-\d{2}$/.test(preferredIso)) {
      return preferredIso;
    }
    const closed = Array.isArray(state.config.brand?.closedDays)
      ? state.config.brand.closedDays
      : [0];
    const d = new Date();
    for (let i = 0; i < 7; i += 1) {
      if (!closed.includes(d.getDay())) return toIsoDate(d);
      d.setDate(d.getDate() + 1);
    }
    return toIsoDate(new Date());
  }

  function formatDateShort(iso) {
    if (!iso) return '-';
    const d = parseIsoDate(iso);
    return `${d.getDate()} ${TR_MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatPrice(value) {
    return `${(Number(value) || 0).toLocaleString('tr-TR')} ₺`;
  }

  function formatRelativeTime(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSec < 45) return 'Az önce';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} dk önce`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} sa önce`;
    return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)} ${pad2(
      date.getHours()
    )}:${pad2(date.getMinutes())}`;
  }

  function formatPhoneMask(rawValue) {
    let digits = String(rawValue || '').replace(/\D/g, '');
    if (digits.startsWith('90') && digits.length > 10) digits = '0' + digits.slice(2);
    else if (digits.length > 0 && digits[0] === '5') digits = '0' + digits;
    digits = digits.slice(0, 11);
    if (!digits) return '';
    if (digits.length <= 1) return digits;
    if (digits.length <= 4) return `${digits.slice(0, 1)} (${digits.slice(1)}`;
    if (digits.length <= 7) return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(4)}`;
    if (digits.length <= 9) {
      return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(4, 7)} ${digits.slice(7)}`;
    }
    return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
  }

  function normalizePhoneForTel(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.startsWith('90') ? `+${digits}` : digits;
  }

  function normalizePhoneForWhatsapp(phone) {
    let digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('0')) digits = '90' + digits.slice(1);
    else if (digits.length === 10 && digits.startsWith('5')) digits = '90' + digits;
    return digits;
  }

  function randomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
    return `RVZ-${out}`;
  }

  function generateId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function readSoundPreference() {
    try {
      const v = localStorage.getItem(STORAGE_SOUND_KEY);
      return v === null ? true : v === 'true';
    } catch {
      return true;
    }
  }

  function saveSoundPreference(enabled) {
    try {
      localStorage.setItem(STORAGE_SOUND_KEY, String(enabled));
    } catch {
      // Yoksay
    }
  }

  function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetch(url, { ...options, signal: controller.signal }).finally(() =>
      clearTimeout(timer)
    );
  }

  /* --------------------------------------------------------------------------
     Local Storage Layer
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

  function writeStorageJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Yoksay
    }
  }

  function seedLocalDataIfNeeded() {
    const apts = readStorageJson(STORAGE_APPOINTMENTS_KEY, null);
    const notifs = readStorageJson(STORAGE_NOTIFICATIONS_KEY, null);
    if (Array.isArray(apts) && apts.length > 0 && Array.isArray(notifs)) return;

    const baseDate = getFirstOpenDate();
    const next = new Date(parseIsoDate(baseDate));
    next.setDate(next.getDate() + 1);
    if (next.getDay() === 0) next.setDate(next.getDate() + 1);
    const nextOpenDate = toIsoDate(next);
    const nowIso = new Date().toISOString();

    const demoAppointments = [
      {
        id: 'demo-apt-1',
        bookingCode: 'RVZ-1042',
        code: 'RVZ-1042',
        customerName: 'Emre Kaya',
        customerPhone: '0 (532) 410 28 91',
        customerNotes: 'Yanlar low fade, üstler doğal kalsın.',
        barberId: 'usta-1',
        barberName: state.config.barbers[0].name,
        serviceIds: ['sac-sakal'],
        serviceNames: 'Saç + Sakal Tasarımı',
        date: baseDate,
        time: '11:00',
        endTime: '12:00',
        totalDurationMin: 60,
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
        barberId: 'usta-1',
        barberName: state.config.barbers[0].name,
        serviceIds: ['sac-kesim'],
        serviceNames: 'Saç Kesimi & Fön',
        date: baseDate,
        time: '14:00',
        endTime: '14:30',
        totalDurationMin: 30,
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
        barberId: 'usta-2',
        barberName: state.config.barbers[1].name,
        serviceIds: ['sac-sakal'],
        serviceNames: 'Saç + Sakal Tasarımı',
        date: baseDate,
        time: '15:30',
        endTime: '16:30',
        totalDurationMin: 60,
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
        barberId: 'usta-1',
        barberName: state.config.barbers[0].name,
        serviceIds: ['keratin', 'cilt-bakim'],
        serviceNames: 'Keratin & Saç Bakım Ritüeli, Cilt Bakımı & Siyah Maske',
        date: nextOpenDate,
        time: '16:00',
        endTime: '17:30',
        totalDurationMin: 90,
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
        message: `Burak Demir — Saç Kesimi & Fön (${formatDateShort(baseDate)} · 14:00)`,
        appointmentId: 'demo-apt-2',
        bookingCode: 'RVZ-2085',
        read: false,
        createdAt: nowIso,
      },
      {
        id: 'demo-notif-2',
        type: 'new_appointment',
        title: 'Onaylı Randevu',
        message: `Emre Kaya — Saç + Sakal Tasarımı (${formatDateShort(baseDate)} · 11:00)`,
        appointmentId: 'demo-apt-1',
        bookingCode: 'RVZ-1042',
        read: false,
        createdAt: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
      },
    ];

    writeStorageJson(STORAGE_APPOINTMENTS_KEY, demoAppointments);
    writeStorageJson(STORAGE_NOTIFICATIONS_KEY, demoNotifications);
  }

  function hasLocalOverlap(date, barberId, startTime, durationMin) {
    const startMin = timeToMin(startTime);
    const endMin = startMin + durationMin;
    return readStorageJson(STORAGE_APPOINTMENTS_KEY, []).some((apt) => {
      if (!apt || apt.date !== date || apt.barberId !== barberId || apt.status === 'cancelled') {
        return false;
      }
      const aStart = timeToMin(apt.time || apt.startTime);
      const aDur = Number(apt.totalDurationMin ?? apt.durationMin) || 30;
      const aEnd = apt.endTime ? timeToMin(apt.endTime) : aStart + aDur;
      return startMin < aEnd && aStart < endMin;
    });
  }

  function broadcastSync(msg) {
    if (state.broadcast) {
      try {
        state.broadcast.postMessage(msg);
      } catch {
        // Yoksay
      }
    }
  }

  /* --------------------------------------------------------------------------
     Web Audio Luxury Chime + Toast + Desktop Notification
     -------------------------------------------------------------------------- */
  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!state.audioCtx) state.audioCtx = new AudioCtx();
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(() => {});
    }
    return state.audioCtx;
  }

  function playNotificationChime(force = false) {
    if (!force && !state.soundEnabled) return;
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = [
        { freq: 659.25, start: 0, dur: 0.42, gain: 0.14 },
        { freq: 987.77, start: 0.14, dur: 0.65, gain: 0.12 },
      ];
      notes.forEach((n) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.0001, now + n.start);
        gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.04);
      });
    } catch {
      // Yoksay
    }
  }

  function showLiveToast(title, bodyText) {
    if (!dom.panelLiveToast) return;
    clearTimeout(state.toastTimer);
    if (dom.panelToastTitle) dom.panelToastTitle.textContent = title;
    if (dom.panelToastBody) dom.panelToastBody.textContent = bodyText;
    dom.panelLiveToast.hidden = false;
    void dom.panelLiveToast.offsetWidth;
    dom.panelLiveToast.classList.add('is-visible');
    state.toastTimer = setTimeout(() => hideLiveToast(), 6500);
  }

  function hideLiveToast() {
    clearTimeout(state.toastTimer);
    if (!dom.panelLiveToast) return;
    dom.panelLiveToast.classList.remove('is-visible');
    setTimeout(() => {
      if (!dom.panelLiveToast.classList.contains('is-visible')) {
        dom.panelLiveToast.hidden = true;
      }
    }, 280);
  }

  function sendDesktopNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      new Notification(title, {
        body,
        icon: 'assets/logo-ravza.jpg',
        tag: 'ravza-kuafor-live',
      });
    } catch {
      // Yoksay
    }
  }

  /* --------------------------------------------------------------------------
     Modals & QR Masa Kartı Canvas Çizimi
     -------------------------------------------------------------------------- */
  function openModal(id) {
    const el = dom[id] || document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    if (id === 'qrCardModal') {
      renderQrCard();
    }
  }

  function closeModal(id) {
    const el = dom[id] || document.getElementById(id);
    if (!el) return;
    el.hidden = true;
    const anyOpen = document.querySelector('.panel-modal:not([hidden])');
    if (!anyOpen) document.body.style.overflow = '';
  }

  function fillTimeSelectOptions(selectEl, startHHMM = '09:00', endHHMM = '20:30') {
    if (!selectEl) return;
    const start = timeToMin(startHHMM);
    const end = timeToMin(endHHMM);
    const opts = [];
    for (let m = start; m <= end; m += 30) {
      const t = minToTime(m);
      opts.push(`<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`);
    }
    selectEl.innerHTML = opts.join('');
  }

  function populateModalSelects() {
    const barbersHtml = state.config.barbers
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
      .join('');
    const servicesHtml = state.config.services
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${escapeHtml(
            s.durationMin
          )} dk · ${escapeHtml(formatPrice(s.price))})</option>`
      )
      .join('');

    if (dom.qbBarber) dom.qbBarber.innerHTML = barbersHtml;
    if (dom.bkBarber) dom.bkBarber.innerHTML = barbersHtml;
    if (dom.qbService) dom.qbService.innerHTML = servicesHtml;

    const openT = state.config.brand?.openTime || '09:00';
    const closeMin = timeToMin(state.config.brand?.closeTime || '21:00');
    const lastStart = minToTime(Math.max(timeToMin(openT), closeMin - 30));
    fillTimeSelectOptions(dom.qbTime, openT, lastStart);
    fillTimeSelectOptions(dom.bkTime, openT, lastStart);

    const defaultDate = getFirstOpenDate(state.filterDate || state.config.defaultDate);
    if (dom.qbDate && !dom.qbDate.value) dom.qbDate.value = defaultDate;
    if (dom.bkDate && !dom.bkDate.value) dom.bkDate.value = defaultDate;
    if (dom.qbTime) dom.qbTime.value = '10:00';
    if (dom.bkTime) dom.bkTime.value = '13:00';
  }

  function loadLogoImage() {
    return new Promise((resolve) => {
      if (state.logoImg) {
        resolve(state.logoImg);
        return;
      }
      const img = new Image();
      img.onload = () => {
        state.logoImg = img;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = 'assets/logo-ravza.jpg';
    });
  }

  async function renderQrCard() {
    const canvas = dom.qrCardCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const targetUrl =
      (dom.qrTargetUrl ? dom.qrTargetUrl.value.trim() : '') || getDemoBaseUrl();

    const W = canvas.width;
    const H = canvas.height;

    // 1. Obsidian gradient arka plan
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#0c0f16');
    bgGrad.addColorStop(0.5, '#07090e');
    bgGrad.addColorStop(1, '#120f09');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Yumuşak altın spot ışıltısı
    const glow = ctx.createRadialGradient(W / 2, 220, 20, W / 2, 220, 390);
    glow.addColorStop(0, 'rgba(236, 194, 91, 0.20)');
    glow.addColorStop(1, 'rgba(236, 194, 91, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 2. Çift fırçalanmış altın çerçeve
    ctx.strokeStyle = 'rgba(236, 194, 91, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, W - 56, H - 56);

    ctx.strokeStyle = 'rgba(236, 194, 91, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(42, 42, W - 84, H - 84);

    // Köşe altın süs noktaları
    const corners = [
      [42, 42],
      [W - 42, 42],
      [42, H - 42],
      [W - 42, H - 42],
    ];
    ctx.fillStyle = '#ecc25b';
    corners.forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // 3. Üstte yuvarlak maskeli logo
    const logo = await loadLogoImage();
    const logoCx = W / 2;
    const logoCy = 128;
    const logoR = 52;

    const ringGrad = ctx.createLinearGradient(logoCx - logoR, logoCy - logoR, logoCx + logoR, logoCy + logoR);
    ringGrad.addColorStop(0, '#f7da88');
    ringGrad.addColorStop(1, '#b98f32');
    ctx.fillStyle = ringGrad;
    ctx.beginPath();
    ctx.arc(logoCx, logoCy, logoR + 4, 0, Math.PI * 2);
    ctx.fill();

    if (logo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logo, logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = '#090b10';
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ecc25b';
      ctx.font = '700 44px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('R', logoCx, logoCy + 2);
    }

    // 4. Başlık & Alt başlık
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ecc25b';
    ctx.font = '700 42px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('RAVZA ERKEK KUAFÖRÜ', W / 2, 232);

    ctx.fillStyle = '#b9b4a8';
    ctx.font = '500 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('Power Hair Fest 2 Ödüllü Saç & Sakal Stüdyosu', W / 2, 266);

    // İnce altın ayırıcı çizgi
    const lineGrad = ctx.createLinearGradient(150, 0, W - 150, 0);
    lineGrad.addColorStop(0, 'rgba(236,194,91,0)');
    lineGrad.addColorStop(0.5, 'rgba(236,194,91,0.75)');
    lineGrad.addColorStop(1, 'rgba(236,194,91,0)');
    ctx.fillStyle = lineGrad;
    ctx.fillRect(150, 288, W - 300, 1.5);

    // 5. Beyaz QR kartı + Gerçek ISO/IEC 18004 QR Matrisi
    const cardSize = 380;
    const cardX = (W - cardSize) / 2;
    const cardY = 324;

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(cardX, cardY, cardSize, cardSize, 22);
    } else {
      ctx.rect(cardX, cardY, cardSize, cardSize);
    }
    ctx.fill();

    try {
      const qr = QR.encode(targetUrl);
      const quiet = 4;
      const totalModules = qr.size + quiet * 2;
      const cell = Math.floor(cardSize / totalModules);
      const drawSize = cell * totalModules;
      const ox = Math.floor((W - drawSize) / 2);
      const oy = Math.floor(cardY + (cardSize - drawSize) / 2);

      ctx.fillStyle = '#090b10';
      for (let r = 0; r < qr.size; r += 1) {
        for (let c = 0; c < qr.size; c += 1) {
          if (qr.modules[r][c]) {
            ctx.fillRect(ox + (c + quiet) * cell, oy + (r + quiet) * cell, cell, cell);
          }
        }
      }
    } catch (err) {
      ctx.fillStyle = '#b91c1c';
      ctx.font = '600 18px sans-serif';
      ctx.fillText(err.message || 'QR oluşturulamadı', W / 2, cardY + cardSize / 2);
    }

    // 6. Çağrı metni & İletişim bilgileri
    ctx.fillStyle = '#f7da88';
    ctx.font = '700 28px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('Randevu Almak İçin Okutun', W / 2, 756);

    ctx.fillStyle = '#f5f0e6';
    ctx.font = '600 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('Anlık Müsaitlik · Beklemeden Koltuk Ayırın', W / 2, 790);

    const brand = state.config.brand || FALLBACK_CONFIG.brand;
    ctx.fillStyle = '#d3cdc0';
    ctx.font = '600 17px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(
      `${brand.phoneDisplay || '0 (506) 146 41 57'}   ·   ${brand.instagramHandle || '@ravzakuaforkonya'}`,
      W / 2,
      844
    );

    ctx.fillStyle = '#9aa0af';
    ctx.font = '500 15px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(brand.district || 'Selçuklu / Konya', W / 2, 876);
  }

  function downloadQrCardPng() {
    const canvas = dom.qrCardCanvas;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = 'ravza-erkek-kuaforu-qr-masa-karti.png';
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function printQrCard() {
    const canvas = dom.qrCardCanvas;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const win = window.open('', '_blank', 'width=820,height=1020');
    if (!win) {
      window.alert('Yazdırma penceresi tarayıcı tarafından engellendi. PNG İndir seçeneğini kullanabilirsiniz.');
      return;
    }
    win.document.write(
      `<!DOCTYPE html><html lang="tr"><head><meta charset="UTF-8"><title>Ravza Erkek Kuaförü QR Kart</title>` +
        `<style>body{margin:0;background:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh}` +
        `img{max-width:92vw;max-height:95vh;display:block}</style></head><body>` +
        `<img src="${dataUrl}" alt="QR Masa Kartı" onload="window.print();setTimeout(()=>window.close(),300);" />` +
        `</body></html>`
    );
    win.document.close();
  }

  /* --------------------------------------------------------------------------
     Status Badge & Toolbar Controls
     -------------------------------------------------------------------------- */
  function setLiveStatus(kind, label) {
    if (!dom.liveStatusBadge) return;
    dom.liveStatusBadge.classList.remove(
      'is-connecting',
      'is-live',
      'is-local',
      'is-reconnecting'
    );
    dom.liveStatusBadge.classList.add(kind);
    const textEl = dom.liveStatusBadge.querySelector('.status-text');
    if (textEl) textEl.textContent = label;
  }

  function updateSoundButtonUI() {
    if (!dom.soundToggleBtn) return;
    dom.soundToggleBtn.classList.toggle('is-active', state.soundEnabled);
    dom.soundToggleBtn.setAttribute('aria-pressed', String(state.soundEnabled));
    const span = dom.soundToggleBtn.querySelector('span');
    if (span) span.textContent = state.soundEnabled ? 'Ses Açık' : 'Ses Kapalı';
  }

  function updateDesktopNotifButtonUI() {
    if (!dom.desktopNotifBtn) return;
    const span = dom.desktopNotifBtn.querySelector('span');
    if (!('Notification' in window)) {
      dom.desktopNotifBtn.disabled = true;
      if (span) span.textContent = 'Desteklenmiyor';
      return;
    }
    dom.desktopNotifBtn.classList.remove('is-active', 'is-denied');
    if (Notification.permission === 'granted') {
      dom.desktopNotifBtn.classList.add('is-active');
      if (span) span.textContent = 'Masaüstü Açık';
    } else if (Notification.permission === 'denied') {
      dom.desktopNotifBtn.classList.add('is-denied');
      if (span) span.textContent = 'Bildirim Engelli';
    } else {
      if (span) span.textContent = 'Bildirim İzni';
    }
  }

  /* --------------------------------------------------------------------------
     API / Local Data Loaders & Mutations
     -------------------------------------------------------------------------- */
  async function loadConfig() {
    if (isStaticHost()) {
      state.mode = 'local';
      state.config = JSON.parse(JSON.stringify(FALLBACK_CONFIG));
      seedLocalDataIfNeeded();
      setLiveStatus('is-local', 'Yerel Demo Modu');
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
      const json = await res.json();
      const data = json && json.data ? json.data : json;
      if (data && Array.isArray(data.barbers)) {
        state.mode = 'api';
        state.config = {
          brand: { ...FALLBACK_CONFIG.brand, ...(data.brand || {}) },
          barbers: data.barbers,
          services: Array.isArray(data.services)
            ? data.services
            : FALLBACK_CONFIG.services,
          defaultDate: data.defaultDate || '',
        };
        setLiveStatus('is-live', 'Canlı Bağlantı Aktif');
        return;
      }
      throw new Error('Geçersiz config');
    } catch {
      state.mode = 'local';
      state.config = JSON.parse(JSON.stringify(FALLBACK_CONFIG));
      seedLocalDataIfNeeded();
      setLiveStatus('is-local', 'Yerel Demo Modu');
    }
  }

  async function loadAppointments() {
    if (state.mode === 'local') {
      state.appointments = readStorageJson(STORAGE_APPOINTMENTS_KEY, []);
      renderAppointmentsAndKpis();
      return;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/appointments',
        { headers: { Accept: 'application/json' } },
        4500
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const data = json && json.data ? json.data : json;
      state.appointments = Array.isArray(data.appointments)
        ? data.appointments
        : Array.isArray(data)
        ? data
        : [];
      renderAppointmentsAndKpis();
    } catch {
      if (dom.appointmentsList) {
        dom.appointmentsList.innerHTML =
          '<div class="empty-state">Randevu listesi şu an alınamadı. Bağlantı yeniden deneniyor.</div>';
      }
    }
  }

  async function loadNotifications() {
    if (state.mode === 'local') {
      state.notifications = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []);
      state.unreadCount = state.notifications.filter((n) => !n.read).length;
      renderNotifications();
      updateUnreadKpi();
      return;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/notifications',
        { headers: { Accept: 'application/json' } },
        4500
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const data = json && json.data ? json.data : json;
      state.notifications = Array.isArray(data.notifications)
        ? data.notifications
        : Array.isArray(data)
        ? data
        : [];
      state.unreadCount =
        typeof data.unreadCount === 'number'
          ? data.unreadCount
          : state.notifications.filter((n) => !n.read).length;
      renderNotifications();
      updateUnreadKpi();
    } catch {
      if (dom.notificationsList) {
        dom.notificationsList.innerHTML =
          '<div class="empty-state">Bildirim akışı şu an alınamadı.</div>';
      }
    }
  }

  async function updateAppointmentStatus(id, newStatus) {
    if (state.mode === 'local') {
      const list = readStorageJson(STORAGE_APPOINTMENTS_KEY, []);
      const idx = list.findIndex((a) => a.id === id);
      if (idx === -1) return;
      list[idx].status = newStatus;
      writeStorageJson(STORAGE_APPOINTMENTS_KEY, list);
      state.appointments = list;
      renderAppointmentsAndKpis();
      broadcastSync({
        type: 'appointment_updated',
        appointment: list[idx],
        unreadCount: state.unreadCount,
      });

      const isBlock = list[idx].type === 'block';
      if (newStatus === 'cancelled') {
        showLiveToast(
          isBlock ? 'Kilit Açıldı' : 'Randevu İptal Edildi',
          `${list[idx].barberName} (${list[idx].time || list[idx].startTime}) saati müşteriye geri açıldı.`
        );
      } else {
        showLiveToast(
          'Durum Güncellendi',
          `${list[idx].customerName} → ${STATUS_LABELS[newStatus] || newStatus}`
        );
      }
      return;
    }

    try {
      const res = await fetchWithTimeout(
        `/api/appointments/${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ status: newStatus }),
        },
        4500
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      await loadAppointments();
      const target = state.appointments.find((a) => a.id === id);
      const tTime = target ? target.time || target.startTime : '';
      const isBlock = target && target.type === 'block';
      if (newStatus === 'cancelled') {
        showLiveToast(
          isBlock ? 'Kilit Açıldı' : 'Randevu İptal Edildi',
          target
            ? `${target.customerName} (${tTime}) saati müşteriye geri açıldı.`
            : 'Seçili saat müşteriye geri açıldı.'
        );
      } else {
        showLiveToast(
          'Durum Güncellendi',
          target
            ? `${target.customerName} → ${STATUS_LABELS[newStatus] || newStatus}`
            : `Yeni durum: ${STATUS_LABELS[newStatus] || newStatus}`
        );
      }
    } catch {
      showLiveToast('İşlem Başarısız', 'Randevu durumu güncellenemedi.');
    }
  }

  async function markAllNotificationsRead() {
    if (state.mode === 'local') {
      const list = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []).map((n) => ({
        ...n,
        read: true,
      }));
      writeStorageJson(STORAGE_NOTIFICATIONS_KEY, list);
      state.notifications = list;
      state.unreadCount = 0;
      renderNotifications();
      updateUnreadKpi();
      broadcastSync({ type: 'notifications_read', unreadCount: 0 });
      return;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/notifications/read-all',
        { method: 'POST', headers: { Accept: 'application/json' } },
        4500
      );
      if (!res.ok) return;
      state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
      state.unreadCount = 0;
      renderNotifications();
      updateUnreadKpi();
    } catch {
      // Yoksay
    }
  }

  async function markSingleNotificationRead(notifId) {
    const target = state.notifications.find((n) => n.id === notifId);
    if (!target || target.read) return;

    if (state.mode === 'local') {
      const list = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []).map((n) =>
        n.id === notifId ? { ...n, read: true } : n
      );
      writeStorageJson(STORAGE_NOTIFICATIONS_KEY, list);
      state.notifications = list;
      state.unreadCount = list.filter((n) => !n.read).length;
      renderNotifications();
      updateUnreadKpi();
      broadcastSync({
        type: 'notifications_read',
        unreadCount: state.unreadCount,
      });
      return;
    }

    target.read = true;
    state.unreadCount = state.notifications.filter((n) => !n.read).length;
    renderNotifications();
    updateUnreadKpi();
  }

  /* --------------------------------------------------------------------------
     Quick Booking & Block Slot Submissions
     -------------------------------------------------------------------------- */
  function showModalError(el, msg) {
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
  }

  function clearModalError(el) {
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  async function handleQuickBookingSubmit(e) {
    e.preventDefault();
    clearModalError(dom.qbError);

    const customerName = (dom.qbName?.value || '').trim();
    const customerPhone = (dom.qbPhone?.value || '').trim();
    const serviceId = dom.qbService?.value || '';
    const barberId = dom.qbBarber?.value || '';
    const date = dom.qbDate?.value || '';
    const time = dom.qbTime?.value || '';
    const customerNotes = (dom.qbNotes?.value || '').trim();

    if (customerName.length < 3) {
      showModalError(dom.qbError, 'Lütfen en az 3 karakterli ad soyad giriniz.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 10) {
      showModalError(dom.qbError, 'Lütfen en az 10 rakamlı telefon giriniz.');
      return;
    }
    if (!serviceId || !barberId || !date || !time) {
      showModalError(dom.qbError, 'Lütfen tüm zorunlu alanları doldurunuz.');
      return;
    }

    if (dom.qbSubmitBtn) {
      dom.qbSubmitBtn.disabled = true;
      dom.qbSubmitBtn.textContent = 'Kaydediliyor...';
    }

    try {
      if (state.mode === 'local') {
        const svc = state.config.services.find((s) => s.id === serviceId);
        const barber = state.config.barbers.find((b) => b.id === barberId);
        const dur = Number(svc?.durationMin) || 30;
        if (hasLocalOverlap(date, barberId, time, dur)) {
          throw Object.assign(new Error('Seçtiğiniz saat dolu. Lütfen başka bir saat seçin.'), {
            status: 409,
          });
        }
        const code = randomCode();
        const apt = {
          id: generateId('apt'),
          bookingCode: code,
          code,
          customerName,
          customerPhone: formatPhoneMask(customerPhone),
          customerNotes,
          barberId,
          barberName: barber?.name || '',
          serviceIds: [serviceId],
          serviceNames: svc?.name || '',
          date,
          time,
          endTime: minToTime(timeToMin(time) + dur),
          totalDurationMin: dur,
          totalPrice: Number(svc?.price) || 0,
          status: 'confirmed',
          createdAt: new Date().toISOString(),
        };
        const notif = {
          id: generateId('notif'),
          type: 'new_appointment',
          title: 'Hızlı Randevu Eklendi',
          message: `${customerName} — ${apt.serviceNames} (${formatDateShort(date)} · ${time})`,
          appointmentId: apt.id,
          bookingCode: code,
          read: false,
          createdAt: apt.createdAt,
        };
        const apts = readStorageJson(STORAGE_APPOINTMENTS_KEY, []);
        apts.unshift(apt);
        writeStorageJson(STORAGE_APPOINTMENTS_KEY, apts);
        const notifs = readStorageJson(STORAGE_NOTIFICATIONS_KEY, []);
        notifs.unshift(notif);
        writeStorageJson(STORAGE_NOTIFICATIONS_KEY, notifs);
        broadcastSync({
          type: 'new_appointment',
          appointment: apt,
          notification: notif,
          unreadCount: notifs.filter((n) => !n.read).length,
        });
      } else {
        const res = await fetchWithTimeout(
          '/api/appointments',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              customerName,
              customerPhone,
              customerNotes,
              barberId,
              serviceIds: [serviceId],
              date,
              time,
            }),
          },
          5500
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw Object.assign(new Error(json.error || 'Randevu eklenemedi.'), {
            status: res.status,
          });
        }
      }

      if (dom.quickBookingForm) dom.quickBookingForm.reset();
      if (dom.qbDate) dom.qbDate.value = date;
      closeModal('quickBookingModal');
      showLiveToast('Hızlı Randevu Eklendi', `${customerName} · ${formatDateShort(date)} ${time}`);
      await Promise.all([loadAppointments(), loadNotifications()]);
    } catch (err) {
      showModalError(dom.qbError, err.message || 'Randevu eklenirken hata oluştu.');
    } finally {
      if (dom.qbSubmitBtn) {
        dom.qbSubmitBtn.disabled = false;
        dom.qbSubmitBtn.textContent = 'Randevuyu Kaydet';
      }
    }
  }

  async function handleBlockSlotSubmit(e) {
    e.preventDefault();
    clearModalError(dom.bkError);

    const barberId = dom.bkBarber?.value || '';
    const date = dom.bkDate?.value || '';
    const time = dom.bkTime?.value || '';
    const durationMin = Number(dom.bkDuration?.value) || 60;
    const reason = (dom.bkReason?.value || '').trim() || 'Mola / Blokaj';

    if (!barberId || !date || !time) {
      showModalError(dom.bkError, 'Lütfen usta, tarih ve saat seçiniz.');
      return;
    }

    if (dom.bkSubmitBtn) {
      dom.bkSubmitBtn.disabled = true;
      dom.bkSubmitBtn.textContent = 'Kilitleniyor...';
    }

    try {
      if (state.mode === 'local') {
        const barber = state.config.barbers.find((b) => b.id === barberId);
        if (hasLocalOverlap(date, barberId, time, durationMin)) {
          throw Object.assign(
            new Error('Bu zaman aralığında zaten bir randevu veya blokaj bulunuyor.'),
            { status: 409 }
          );
        }
        const blockRecord = {
          id: generateId('blk'),
          type: 'block',
          bookingCode: 'BLK',
          status: 'blocked',
          barberId,
          barberName: barber?.name || '',
          customerName: reason,
          customerPhone: '',
          customerNotes: reason,
          serviceNames: 'Mola / Blokaj',
          totalDurationMin: durationMin,
          totalPrice: 0,
          date,
          time,
          endTime: minToTime(timeToMin(time) + durationMin),
          createdAt: new Date().toISOString(),
        };
        const apts = readStorageJson(STORAGE_APPOINTMENTS_KEY, []);
        apts.unshift(blockRecord);
        writeStorageJson(STORAGE_APPOINTMENTS_KEY, apts);
        broadcastSync({
          type: 'appointment_updated',
          appointment: blockRecord,
          unreadCount: state.unreadCount,
        });
      } else {
        const res = await fetchWithTimeout(
          '/api/blocks',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              barberId,
              date,
              time,
              durationMin,
              duration: durationMin,
              reason,
            }),
          },
          5500
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw Object.assign(new Error(json.error || 'Saat bloke edilemedi.'), {
            status: res.status,
          });
        }
      }

      closeModal('blockSlotModal');
      showLiveToast('Saat Kilitlendi', `${reason} · ${formatDateShort(date)} ${time} (${durationMin} dk)`);
      await loadAppointments();
    } catch (err) {
      showModalError(dom.bkError, err.message || 'Saat bloke edilirken hata oluştu.');
    } finally {
      if (dom.bkSubmitBtn) {
        dom.bkSubmitBtn.disabled = false;
        dom.bkSubmitBtn.textContent = 'Saati Kilitle';
      }
    }
  }

  /* --------------------------------------------------------------------------
     Rendering
     -------------------------------------------------------------------------- */
  function populateBarberFilter() {
    if (!dom.filterBarber) return;
    const options = [
      '<option value="all">Tüm Ustalar</option>',
      ...state.config.barbers.map(
        (b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`
      ),
    ];
    dom.filterBarber.innerHTML = options.join('');
    dom.filterBarber.value = state.filterBarber;
  }

  function updateUnreadKpi() {
    if (dom.kpiUnread) dom.kpiUnread.textContent = String(state.unreadCount);
    if (dom.notifHeaderBadge) {
      dom.notifHeaderBadge.textContent = String(state.unreadCount);
      dom.notifHeaderBadge.classList.toggle('is-empty', state.unreadCount === 0);
    }
    if (dom.markAllReadBtn) {
      dom.markAllReadBtn.disabled = state.unreadCount === 0;
    }
  }

  function renderAppointmentsAndKpis() {
    const scopeAppointments = state.allDates
      ? state.appointments
      : state.appointments.filter((a) => a.date === state.filterDate);

    const realActiveScope = scopeAppointments.filter(
      (a) => a.type !== 'block' && a.status !== 'cancelled' && a.status !== 'blocked'
    );
    const pendingCount = scopeAppointments.filter(
      (a) => a.type !== 'block' && a.status === 'pending'
    ).length;
    const estimatedRevenue = realActiveScope.reduce(
      (sum, a) => sum + (Number(a.totalPrice ?? a.price) || 0),
      0
    );

    if (dom.kpiTotalLabel) {
      const todayIso = toIsoDate(new Date());
      dom.kpiTotalLabel.textContent = state.allDates
        ? 'Toplam Randevu'
        : state.filterDate === todayIso
        ? 'Bugünkü Randevu'
        : 'Seçili Gün Randevu';
    }
    if (dom.kpiTotal) dom.kpiTotal.textContent = String(realActiveScope.length);
    if (dom.kpiTotalFoot) {
      dom.kpiTotalFoot.textContent = state.allDates
        ? 'Tüm günler (iptal/blokaj hariç)'
        : `${formatDateShort(state.filterDate)} · aktif`;
    }
    if (dom.kpiPending) dom.kpiPending.textContent = String(pendingCount);
    if (dom.kpiRevenue) dom.kpiRevenue.textContent = formatPrice(estimatedRevenue);

    const filtered = scopeAppointments
      .filter((a) => state.filterBarber === 'all' || a.barberId === state.filterBarber)
      .filter((a) => {
        if (state.filterStatus === 'all') return true;
        if (state.filterStatus === 'blocked') {
          return a.type === 'block' || a.status === 'blocked';
        }
        return a.status === state.filterStatus;
      })
      .slice()
      .sort((a, b) => {
        const keyA = `${a.date || ''} ${a.time || a.startTime || ''}`;
        const keyB = `${b.date || ''} ${b.startTime || b.time || ''}`;
        return keyA.localeCompare(keyB);
      });

    if (dom.appointmentsCountChip) {
      dom.appointmentsCountChip.textContent = `${filtered.length} kayıt`;
    }

    if (!dom.appointmentsList) return;

    if (!filtered.length) {
      dom.appointmentsList.innerHTML =
        '<div class="empty-state">Seçili filtreye uygun randevu veya blokaj bulunamadı.</div>';
      return;
    }

    dom.appointmentsList.innerHTML = filtered
      .map((apt) => {
        const isBlock = apt.type === 'block' || apt.status === 'blocked';
        const isCancelled = apt.status === 'cancelled';
        const start = apt.time || apt.startTime || '--:--';
        const end = apt.endTime || '';
        const range = end ? `${start} – ${end}` : start;
        const isFresh = state.freshAptIds.has(apt.id);

        if (isBlock) {
          const reason = apt.reason || apt.customerName || apt.customerNotes || 'Mola / Blokaj';
          const badgeClass = isCancelled ? 'status-unlocked' : 'status-blocked';
          const badgeText = isCancelled ? 'Kilit Açıldı' : 'Mola / Blokaj';
          return `
            <article class="appointment-card is-block${
              isCancelled ? ' is-cancelled' : ''
            }${isFresh ? ' is-fresh' : ''}" data-apt-id="${escapeHtml(apt.id)}">
              <div class="apt-time-col">
                <div>
                  <div class="apt-time-range">${escapeHtml(range)}</div>
                  <div class="apt-date-label">${escapeHtml(formatDateShort(apt.date))}</div>
                </div>
                <span class="apt-code">BLOKAJ</span>
              </div>
              <div class="apt-body">
                <div class="apt-top-row">
                  <h3 class="apt-customer">${escapeHtml(reason)}</h3>
                  <span class="apt-status-badge ${badgeClass}">${badgeText}</span>
                </div>
                <div class="apt-meta-line">
                  <span>Usta: <strong>${escapeHtml(apt.barberName || '-')}</strong></span>
                  <span>Süre: <strong>${escapeHtml(apt.totalDurationMin || 60)} dk</strong></span>
                </div>
              </div>
              <div class="apt-actions">
                <button
                  type="button"
                  class="action-btn btn-unlock"
                  data-action-status="cancelled"
                  data-apt-id="${escapeHtml(apt.id)}"
                  ${isCancelled ? 'disabled' : ''}
                >
                  ${isCancelled ? 'Kilit Açıldı' : 'Kilidi Aç'}
                </button>
              </div>
            </article>
          `;
        }

        const status = STATUS_LABELS[apt.status] ? apt.status : 'pending';
        const statusLabel = STATUS_LABELS[status];
        const code = apt.bookingCode || apt.code || 'RVZ';
        const notesText = apt.customerNotes ?? apt.notes ?? '';
        const servicesText = Array.isArray(apt.serviceNames)
          ? apt.serviceNames.join(', ')
          : typeof apt.serviceNames === 'string' && apt.serviceNames.trim()
          ? apt.serviceNames
          : Array.isArray(apt.services)
          ? apt.services.map((s) => (typeof s === 'string' ? s : s.name)).join(', ')
          : apt.serviceName || '-';

        const telDigits = normalizePhoneForTel(apt.customerPhone);
        const waDigits = normalizePhoneForWhatsapp(apt.customerPhone);
        const reminderMsg = encodeURIComponent(
          `Merhaba ${apt.customerName}, ${formatDateShort(apt.date)} saat ${start} Ravza Erkek Kuaförü (${apt.barberName || 'Stilist'}) randevunuzu hatırlatmak isteriz. Görüşmek üzere!`
        );

        const noteHtml = notesText ? `<p class="apt-note">${escapeHtml(notesText)}</p>` : '';

        return `
          <article class="appointment-card${isCancelled ? ' is-cancelled' : ''}${
          isFresh ? ' is-fresh' : ''
        }" data-apt-id="${escapeHtml(apt.id)}">
            <div class="apt-time-col">
              <div>
                <div class="apt-time-range">${escapeHtml(range)}</div>
                <div class="apt-date-label">${escapeHtml(formatDateShort(apt.date))}</div>
              </div>
              <span class="apt-code">${escapeHtml(code)}</span>
            </div>

            <div class="apt-body">
              <div class="apt-top-row">
                <h3 class="apt-customer">${escapeHtml(apt.customerName)}</h3>
                <span class="apt-status-badge status-${escapeHtml(status)}">${escapeHtml(
          statusLabel
        )}</span>
              </div>

              <div class="apt-meta-line">
                <span>Usta: <strong>${escapeHtml(apt.barberName || '-')}</strong></span>
                <span>Hizmet: <strong>${escapeHtml(servicesText)}</strong></span>
                <span>Tutar: <strong class="apt-meta-price">${escapeHtml(
                  formatPrice(apt.totalPrice ?? apt.price)
                )}</strong></span>
              </div>

              <div class="apt-contact-row">
                <a class="apt-link" href="tel:${escapeHtml(telDigits)}">
                  ${escapeHtml(apt.customerPhone || 'Telefon')}
                </a>
                ${
                  waDigits && !isCancelled
                    ? `<a class="apt-link is-whatsapp" href="https://wa.me/${escapeHtml(
                        waDigits
                      )}?text=${reminderMsg}" target="_blank" rel="noopener">WhatsApp Hatırlatma</a>`
                    : ''
                }
              </div>

              ${noteHtml}
            </div>

            <div class="apt-actions">
              <button
                type="button"
                class="action-btn btn-confirm"
                data-action-status="confirmed"
                data-apt-id="${escapeHtml(apt.id)}"
                ${status === 'confirmed' || status === 'completed' ? 'disabled' : ''}
              >
                Onayla
              </button>
              <button
                type="button"
                class="action-btn btn-complete"
                data-action-status="completed"
                data-apt-id="${escapeHtml(apt.id)}"
                ${status === 'completed' || isCancelled ? 'disabled' : ''}
              >
                Tamamlandı
              </button>
              <button
                type="button"
                class="action-btn btn-cancel"
                data-action-status="cancelled"
                data-apt-id="${escapeHtml(apt.id)}"
                ${isCancelled ? 'disabled' : ''}
              >
                İptal Et
              </button>
            </div>
          </article>
        `;
      })
      .join('');

    dom.appointmentsList.querySelectorAll('[data-action-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const aptId = btn.dataset.aptId;
        const nextStatus = btn.dataset.actionStatus;
        if (!aptId || !nextStatus) return;
        updateAppointmentStatus(aptId, nextStatus);
      });
    });
  }

  function renderNotifications() {
    if (!dom.notificationsList) return;

    if (!state.notifications.length) {
      dom.notificationsList.innerHTML =
        '<div class="empty-state">Henüz canlı bildirim bulunmuyor. Yeni randevular anında burada görünür.</div>';
      return;
    }

    const sorted = state.notifications
      .slice()
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    dom.notificationsList.innerHTML = sorted
      .map((notif) => {
        const isUnread = !notif.read;
        const isFresh = state.freshNotifIds.has(notif.id);
        return `
          <article
            class="notif-card${isUnread ? ' is-unread' : ''}${isFresh ? ' is-fresh' : ''}"
            data-notif-id="${escapeHtml(notif.id)}"
          >
            <div class="notif-top">
              <span class="notif-title">${escapeHtml(notif.title || 'Yeni Bildirim')}</span>
              ${isUnread ? '<span class="notif-unread-dot" aria-label="Okunmadı"></span>' : ''}
            </div>
            <p class="notif-message">${escapeHtml(notif.message || '')}</p>
            <div class="notif-foot">
              <span class="notif-code">${escapeHtml(
                notif.bookingCode || notif.appointmentCode || ''
              )}</span>
              <span>${escapeHtml(formatRelativeTime(notif.createdAt))}</span>
            </div>
          </article>
        `;
      })
      .join('');

    dom.notificationsList.querySelectorAll('[data-notif-id]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.notifId;
        if (id) markSingleNotificationRead(id);
      });
    });
  }

  /* --------------------------------------------------------------------------
     Live Event Handling (SSE + BroadcastChannel)
     -------------------------------------------------------------------------- */
  function handleIncomingNewAppointment(payload) {
    const apt = payload?.appointment || null;
    const notif = payload?.notification || null;

    if (apt?.id) {
      state.freshAptIds.add(apt.id);
      setTimeout(() => state.freshAptIds.delete(apt.id), 3200);
    }
    if (notif?.id) {
      state.freshNotifIds.add(notif.id);
      setTimeout(() => state.freshNotifIds.delete(notif.id), 3200);
    }

    const title = notif?.title || 'Yeni Randevu Geldi!';
    const aptServices = apt
      ? Array.isArray(apt.serviceNames)
        ? apt.serviceNames.join(', ')
        : typeof apt.serviceNames === 'string'
        ? apt.serviceNames
        : ''
      : '';
    const body = apt
      ? `${apt.customerName} · ${aptServices} (${formatDateShort(apt.date)} · ${
          apt.time || apt.startTime
        })`
      : notif?.message || 'Yeni bir müşteri randevu oluşturdu.';

    playNotificationChime(false);
    showLiveToast(title, body);
    sendDesktopNotification(`Ravza Erkek Kuaförü · ${title}`, body);

    loadAppointments();
    loadNotifications();
  }

  function handleIncomingUpdated(payload) {
    const notif = payload?.notification || null;
    if (notif) {
      if (notif.id) {
        state.freshNotifIds.add(notif.id);
        setTimeout(() => state.freshNotifIds.delete(notif.id), 3200);
      }
      const isCustCancel =
        notif.type === 'customer_cancelled' || payload?.eventType === 'customer_cancelled';
      if (isCustCancel) {
        playNotificationChime(false);
        showLiveToast(notif.title || 'Müşteri İptali', notif.message || 'Bir randevu iptal edildi.');
        sendDesktopNotification(
          `Ravza Erkek Kuaförü · ${notif.title || 'Müşteri İptali'}`,
          notif.message || ''
        );
      }
      loadNotifications();
    }
    loadAppointments();
  }

  function connectRealtime() {
    if ('BroadcastChannel' in window) {
      try {
        state.broadcast = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        state.broadcast.addEventListener('message', (e) => {
          const data = e.data || {};
          if (data.type === 'new_appointment') {
            handleIncomingNewAppointment(data);
          } else if (data.type === 'appointment_updated' || data.type === 'customer_cancelled') {
            handleIncomingUpdated(data);
          } else if (data.type === 'notifications_read') {
            loadNotifications();
          }
        });
      } catch {
        state.broadcast = null;
      }
    }

    window.addEventListener('storage', (e) => {
      if (state.mode !== 'local') return;
      if (e.key === STORAGE_APPOINTMENTS_KEY) loadAppointments();
      else if (e.key === STORAGE_NOTIFICATIONS_KEY) loadNotifications();
    });

    if (state.mode !== 'api' || !('EventSource' in window)) return;

    try {
      const es = new EventSource('/api/notifications/stream');
      state.sse = es;

      const parse = (e) => {
        try {
          return JSON.parse(e.data || '{}');
        } catch {
          return {};
        }
      };

      es.onopen = () => setLiveStatus('is-live', 'Canlı Bağlantı Aktif');
      es.onerror = () => setLiveStatus('is-reconnecting', 'Yeniden Bağlanıyor...');
      es.addEventListener('new_appointment', (e) => handleIncomingNewAppointment(parse(e)));
      es.addEventListener('appointment_updated', (e) => handleIncomingUpdated(parse(e)));
      es.addEventListener('customer_cancelled', (e) => handleIncomingUpdated({ ...parse(e), eventType: 'customer_cancelled' }));
      es.addEventListener('notifications_read', () => loadNotifications());
      es.onmessage = (e) => {
        const data = parse(e);
        if (data.type === 'new_appointment') handleIncomingNewAppointment(data);
        else if (data.type === 'appointment_updated' || data.type === 'customer_cancelled') {
          handleIncomingUpdated(data);
        } else if (data.type === 'notifications_read') {
          loadNotifications();
        }
      };
    } catch {
      setLiveStatus('is-reconnecting', 'Bağlantı Bekleniyor');
    }
  }

  /* --------------------------------------------------------------------------
     UI Event Binding
     -------------------------------------------------------------------------- */
  function bindControls() {
    if (dom.openQuickBookingBtn) {
      dom.openQuickBookingBtn.addEventListener('click', () => {
        clearModalError(dom.qbError);
        populateModalSelects();
        openModal('quickBookingModal');
      });
    }
    if (dom.openBlockSlotBtn) {
      dom.openBlockSlotBtn.addEventListener('click', () => {
        clearModalError(dom.bkError);
        populateModalSelects();
        openModal('blockSlotModal');
      });
    }
    if (dom.openQrModalBtn) {
      dom.openQrModalBtn.addEventListener('click', () => {
        if (dom.qrTargetUrl && !dom.qrTargetUrl.value.trim()) {
          dom.qrTargetUrl.value = getDemoBaseUrl();
        }
        openModal('qrCardModal');
      });
    }

    document.querySelectorAll('[data-close-modal]').forEach((el) => {
      el.addEventListener('click', () => closeModal(el.dataset.closeModal));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ['quickBookingModal', 'blockSlotModal', 'qrCardModal'].forEach(closeModal);
      }
    });

    if (dom.qbPhone) {
      dom.qbPhone.addEventListener('input', (e) => {
        e.target.value = formatPhoneMask(e.target.value);
      });
    }
    if (dom.quickBookingForm) {
      dom.quickBookingForm.addEventListener('submit', handleQuickBookingSubmit);
    }
    if (dom.blockSlotForm) {
      dom.blockSlotForm.addEventListener('submit', handleBlockSlotSubmit);
    }
    if (dom.qrTargetUrl) {
      dom.qrTargetUrl.addEventListener('input', () => renderQrCard());
    }
    if (dom.downloadQrCardBtn) {
      dom.downloadQrCardBtn.addEventListener('click', downloadQrCardPng);
    }
    if (dom.printQrCardBtn) {
      dom.printQrCardBtn.addEventListener('click', printQrCard);
    }

    if (dom.filterDate) {
      dom.filterDate.addEventListener('change', (e) => {
        state.filterDate = e.target.value || getFirstOpenDate();
        state.allDates = false;
        if (dom.filterAllDatesBtn) {
          dom.filterAllDatesBtn.classList.remove('is-active');
          dom.filterAllDatesBtn.setAttribute('aria-pressed', 'false');
        }
        renderAppointmentsAndKpis();
      });
    }

    if (dom.filterAllDatesBtn) {
      dom.filterAllDatesBtn.addEventListener('click', () => {
        state.allDates = !state.allDates;
        dom.filterAllDatesBtn.classList.toggle('is-active', state.allDates);
        dom.filterAllDatesBtn.setAttribute('aria-pressed', String(state.allDates));
        renderAppointmentsAndKpis();
      });
    }

    if (dom.filterBarber) {
      dom.filterBarber.addEventListener('change', (e) => {
        state.filterBarber = e.target.value || 'all';
        renderAppointmentsAndKpis();
      });
    }

    if (dom.filterStatus) {
      dom.filterStatus.addEventListener('change', (e) => {
        state.filterStatus = e.target.value || 'all';
        renderAppointmentsAndKpis();
      });
    }

    if (dom.markAllReadBtn) {
      dom.markAllReadBtn.addEventListener('click', markAllNotificationsRead);
    }

    if (dom.soundToggleBtn) {
      dom.soundToggleBtn.addEventListener('click', () => {
        state.soundEnabled = !state.soundEnabled;
        saveSoundPreference(state.soundEnabled);
        updateSoundButtonUI();
        if (state.soundEnabled) {
          ensureAudioContext();
          playNotificationChime(true);
        }
      });
    }

    if (dom.desktopNotifBtn) {
      dom.desktopNotifBtn.addEventListener('click', async () => {
        if (!('Notification' in window)) return;
        try {
          await Notification.requestPermission();
          updateDesktopNotifButtonUI();
          if (Notification.permission === 'granted') {
            showLiveToast(
              'Masaüstü Bildirimleri Açık',
              'Yeni randevular tarayıcı bildirimi olarak da iletilecek.'
            );
          }
        } catch {
          updateDesktopNotifButtonUI();
        }
      });
    }

    if (dom.panelToastClose) {
      dom.panelToastClose.addEventListener('click', hideLiveToast);
    }
  }

  /* --------------------------------------------------------------------------
     PIN Auth Gate (#panelAuthGate)
     -------------------------------------------------------------------------- */
  function setPanelUnlocked(unlocked) {
    document.body.classList.toggle('auth-locked', !unlocked);
    if (dom.panelAuthGate) {
      dom.panelAuthGate.classList.toggle('is-unlocked', unlocked);
      dom.panelAuthGate.setAttribute('aria-hidden', String(unlocked));
    }
  }

  function updatePinDots(value) {
    if (!dom.pinDots) return;
    const dots = dom.pinDots.querySelectorAll('.pin-dot');
    dots.forEach((dot, idx) => {
      dot.classList.toggle('is-filled', idx < value.length);
    });
  }

  function showPinError(msg) {
    if (dom.pinError) {
      dom.pinError.textContent = msg;
      dom.pinError.hidden = false;
    }
    if (dom.pinDots) {
      dom.pinDots.classList.remove('is-error');
      void dom.pinDots.offsetWidth;
      dom.pinDots.classList.add('is-error');
    }
  }

  function clearPinError() {
    if (dom.pinError) {
      dom.pinError.textContent = '';
      dom.pinError.hidden = true;
    }
  }

  async function verifyPin(pin) {
    const clean = String(pin || '').trim();
    if (clean.length !== 4) {
      showPinError('Lütfen 4 haneli PIN kodunu girin.');
      return false;
    }

    if (state.mode === 'local') {
      if (clean === DEMO_PANEL_PIN) {
        try {
          sessionStorage.setItem(STORAGE_AUTH_KEY, 'ok');
        } catch {
          // Yoksay
        }
        return true;
      }
      showPinError('Hatalı PIN. Demo şifre: 1234');
      return false;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/auth/login',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ pin: clean }),
          credentials: 'same-origin',
        },
        4500
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.authenticated) {
        return true;
      }
      showPinError(data.error || 'Hatalı PIN. Lütfen tekrar deneyin.');
      return false;
    } catch {
      showPinError('Doğrulama sırasında bağlantı hatası oluştu.');
      return false;
    }
  }

  async function checkExistingSession() {
    if (state.mode === 'local') {
      try {
        return sessionStorage.getItem(STORAGE_AUTH_KEY) === 'ok';
      } catch {
        return false;
      }
    }
    try {
      const res = await fetchWithTimeout(
        '/api/auth/status',
        { headers: { Accept: 'application/json' }, credentials: 'same-origin' },
        3500
      );
      if (!res.ok) return false;
      const data = await res.json().catch(() => ({}));
      return Boolean(data.authenticated);
    } catch {
      return false;
    }
  }

  function initPanelAuth(onUnlocked) {
    if (!dom.panelAuthGate) {
      setPanelUnlocked(true);
      onUnlocked();
      return;
    }

    let currentPin = '';
    let checking = false;

    const syncPin = () => {
      if (dom.pinInput) dom.pinInput.value = currentPin;
      updatePinDots(currentPin);
    };

    const attemptSubmit = async () => {
      if (checking) return;
      checking = true;
      if (dom.pinSubmitBtn) {
        dom.pinSubmitBtn.disabled = true;
        dom.pinSubmitBtn.textContent = 'Kontrol ediliyor...';
      }
      const ok = await verifyPin(currentPin);
      checking = false;
      if (dom.pinSubmitBtn) {
        dom.pinSubmitBtn.disabled = false;
        dom.pinSubmitBtn.textContent = 'Giriş Yap';
      }
      if (ok) {
        clearPinError();
        currentPin = '';
        syncPin();
        setPanelUnlocked(true);
        await onUnlocked();
      } else {
        currentPin = '';
        syncPin();
      }
    };

    const pushDigit = (digit) => {
      if (checking || currentPin.length >= 4) return;
      clearPinError();
      currentPin += digit;
      syncPin();
      if (currentPin.length === 4) {
        attemptSubmit();
      }
    };

    dom.panelAuthGate.querySelectorAll('[data-pin-key]').forEach((btn) => {
      btn.addEventListener('click', () => pushDigit(btn.dataset.pinKey));
    });

    dom.panelAuthGate.querySelectorAll('[data-pin-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (checking) return;
        clearPinError();
        if (btn.dataset.pinAction === 'clear') {
          currentPin = '';
        } else if (btn.dataset.pinAction === 'backspace') {
          currentPin = currentPin.slice(0, -1);
        }
        syncPin();
      });
    });

    if (dom.pinLoginForm) {
      dom.pinLoginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        attemptSubmit();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('auth-locked')) return;
      if (checking) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        clearPinError();
        currentPin = currentPin.slice(0, -1);
        syncPin();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        attemptSubmit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearPinError();
        currentPin = '';
        syncPin();
      }
    });

    if (dom.panelLogoutBtn) {
      dom.panelLogoutBtn.addEventListener('click', async () => {
        if (state.mode === 'local') {
          try {
            sessionStorage.removeItem(STORAGE_AUTH_KEY);
          } catch {
            // Yoksay
          }
        } else {
          try {
            await fetchWithTimeout(
              '/api/auth/logout',
              { method: 'POST', credentials: 'same-origin' },
              3000
            );
          } catch {
            // Yoksay
          }
        }
        currentPin = '';
        clearPinError();
        syncPin();
        setPanelUnlocked(false);
      });
    }
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  async function init() {
    cacheDom();
    updateSoundButtonUI();
    updateDesktopNotifButtonUI();
    bindControls();

    await loadConfig();

    state.filterDate = getFirstOpenDate(state.config.defaultDate);
    if (dom.filterDate) dom.filterDate.value = state.filterDate;
    populateBarberFilter();
    populateModalSelects();

    let dataLoaded = false;
    const ensurePanelData = async () => {
      if (dataLoaded) return;
      dataLoaded = true;
      await Promise.all([loadAppointments(), loadNotifications()]);
      connectRealtime();
    };

    initPanelAuth(ensurePanelData);

    const alreadyAuth = await checkExistingSession();
    if (alreadyAuth) {
      setPanelUnlocked(true);
      await ensurePanelData();
    } else {
      setPanelUnlocked(false);
    }

    setInterval(() => {
      if (!document.body.classList.contains('auth-locked') && state.notifications.length) {
        renderNotifications();
      }
    }, 60000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
