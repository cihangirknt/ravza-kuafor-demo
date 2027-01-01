# Ravza Erkek Kuaförü · Konya — Web Sitesi & Randevu Sistemi Demosu

Konya Selçuklu merkezli **Ravza Erkek Kuaförü** (`@ravzakuaforkonya`) için hazırlanmış interaktif web sitesi, çakışma engelli online randevu sistemi ve PIN korumalı yönetim paneli demosu.

## Canlı Önizleme (GitHub Pages)
- **Müşteri Sitesi:** https://cihangirknt.github.io/ravza-kuafor-demo/
- **Kuaför Yönetim Paneli:** https://cihangirknt.github.io/ravza-kuafor-demo/panel.html
- **Demo Panel PIN:** `1234`

> GitHub Pages üzerinde backend olmadığı için otomatik olarak `localStorage` + `BroadcastChannel` **Yerel Demo Modu** çalışır (aynı tarayıcıda alınan randevular anında panele düşer ve dolu saatler kilitlenir). Gerçek yayında Node.js API + SSE canlı bildirim + veritabanı + isteğe bağlı Telegram Bot bildirimi aktif olur.

## Özellikler
- **Sinematik Açılış Perdesi:** Siyah ekranda 3D altın Ravza logosu ve çift perde geçişi
- **Kaydırdıkça Değişen Arka Planlar:** Saç kesimi ve Power Hair Fest 2 ödül sahneleriyle yumuşak crossfade & paralaks
- **Koyu Tema Google Maps:** Selçuklu konumu, tek tıkla adres kopyalama ve yol tarifi
- **Canlı Açık/Kapalı & En Yakın Müsait Saat:** Anlık durum ve tek tıkla en erken boş saate atlama
- **Çakışma Engelli Randevu Motoru:** Çoklu hizmet, usta, 14 günlük tarih şeridi, `DOLU` kilitli slotlar (`409` koruması), `RVZ-XXXX` kodu, `.ics` takvim ve WhatsApp ön-doldurulmuş mesaj
- **Randevumu Sorgula / İptal Et:** Kod veya telefonla sorgulama ve anlık slot serbest bırakma
- **PIN Korumalı Kuaför Paneli:** `+ Hızlı Randevu`, `Saat Bloke Et (Mola)`, `WhatsApp Hatırlatma`, sesli uyarı, KPI özeti ve sıfır-CDN gerçek **`QR Masa Kartı`** (PNG indir + yazdır)

## Yerel Çalıştırma & Test
```bash
npm start   # http://localhost:3456 ve http://localhost:3456/panel
npm test    # Uçtan uca API, çakışma ve PIN auth testleri
```

## Müşteri Onayında Özelleştirme
Tüm marka bilgileri, ustalar, hizmetler, fiyatlar, yorumlar ve konum tek dosyadan güncellenir: `data/salonConfig.js`.
Panel şifresi canlıda `PANEL_PIN` ortam değişkeniyle tanımlanır.
