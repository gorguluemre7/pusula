# PUSULA

Windows için tamamen yerel (çevrimdışı) çalışan proje ve görev yönetimi uygulaması.
Veriler yalnızca bu bilgisayarda, SQLite veritabanında tutulur.

> Geliştirme sürüyor. Aşama durumu: **(a) iskelet + veritabanı ✅**

## Geliştirme

```bash
npm install
npm run dev        # uygulamayı geliştirme modunda açar
npm test           # birim testleri (Vitest)
npm run typecheck  # TypeScript denetimi
npm run build      # üretim derlemesi (out/)
```

## Veri konumu

| Ne | Varsayılan | Değiştirmek için |
|---|---|---|
| Veri klasörü | `%APPDATA%\PUSULA` | `PUSULA_DATA` ortam değişkeni |
| Veritabanı | `%APPDATA%\PUSULA\data.db` | `PUSULA_DB` ortam değişkeni |

Veritabanı WAL modunda açılır; uygulama, MCP sunucusu ve CLI aynı dosyayı aynı anda kullanabilir.
Başka bir süreç (ör. Claude, MCP üzerinden) değişiklik yaptığında uygulama ekranı ~1,5 sn içinde kendiliğinden yenilenir.

## Mimari

```
src/core      Electron'dan bağımsız çekirdek: şema, migration'lar, tüm veri işlemleri (uygulama, MCP ve CLI ortak kullanır)
src/main      Electron ana süreci: pencere, IPC, dış değişiklik izleyici
src/preload   Güvenli köprü (contextIsolation + sandbox); renderer veritabanına doğrudan erişemez
src/renderer  React + Tailwind arayüz (metinler: src/renderer/src/i18n/tr.ts)
tests         Vitest birim testleri
```

Şema değişiklikleri `src/core/db/migrations/` altına yeni dosya olarak eklenir; sürüm `PRAGMA user_version` ile izlenir.
