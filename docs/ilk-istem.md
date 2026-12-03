> Bu dosya, projenin başlangıcında Claude Code’a verilen ilk istemdir (o aşamadaki çalışma adı "Odak"). Güncel belge için README.md’ye bakın.

# Claude Code istemi: Yerel, çevrimdışı görev yönetimi uygulaması (Windows)

Aşağıdaki metnin tamamını boş bir klasörde açtığın Claude Code'a yapıştır.

---

Windows için tamamen yerel ve çevrimdışı çalışan bir görev/proje yönetimi masaüstü uygulaması geliştirmeni istiyorum. ClickUp'ın temel özelliklerini örnek al ama marka adını, logosunu ve birebir görünümünü kopyalama; özgün bir isim (ör. "Odak") ve özgün, sade bir tasarım kullan. Hiçbir bulut servisine, hesaba veya internete bağımlı olmasın. Asıl amacım: Claude'un bu uygulamadaki görevleri hiçbir kullanım sınırı olmadan yönetebilmesi (yerel MCP sunucusu ile).

## Teknoloji
- Electron (güncel sürüm) + React + TypeScript + Vite.
- Veritabanı: SQLite. Native derleme sorunlarından kaçınmak için önce Electron'un içindeki Node'da gelen yerleşik `node:sqlite` (`DatabaseSync`) modülünü dene; çalışmazsa `better-sqlite3` kullan ve `electron-builder install-app-deps` ile Electron'a göre yeniden derle.
- WAL modunu aç (`PRAGMA journal_mode=WAL`) ki uygulama ve MCP sunucusu aynı dosyayı aynı anda güvenle kullanabilsin.
- Veritabanı dosyası: `%APPDATA%\Odak\odak.db` (`app.getPath('userData')`). `ODAK_DB` ortam değişkeni ile değiştirilebilsin.
- Kurulum dosyası: `electron-builder` ile Windows NSIS installer (`npm run dist` → `dist\Odak Setup x.y.z.exe`).

## Mimari
- `shared/db` : şema, migration'lar ve tüm veri işlemleri (CRUD) tek bir modülde. Hem Electron ana süreci hem MCP sunucusu bunu kullansın.
- `electron/main` : pencere, IPC handler'ları. Renderer doğrudan veritabanına erişmesin; `preload` + `contextBridge` üzerinden güvenli bir API sun (`contextIsolation: true`, `nodeIntegration: false`).
- Ana süreç her ~1,5 saniyede `PRAGMA data_version` kontrol etsin; dışarıdan (MCP) değişiklik olursa renderer'a bildirip ekranı otomatik yenilesin.
- `mcp/server` : stdio üzerinden çalışan MCP sunucusu (resmi `@modelcontextprotocol/sdk` kullan). Kurulu uygulamanın kendi exe'si ile çalışabilsin, böylece kullanıcının ayrıca Node kurmasına gerek kalmasın:
  `command: "C:\\...\\Odak.exe"`, `args: ["<resources>\\mcp\\server.js"]`, `env: { "ELECTRON_RUN_AS_NODE": "1" }`.
  MCP dosyalarını `extraResources` ile paketin dışına (asar dışına) koy.

## Veri modeli
- Çalışma Alanı (Workspace) → Alan (Space) → Klasör (opsiyonel) → Liste → Görev → Alt görev (sınırsız derinlik değil, en az 1 seviye).
- Her Alan'ın özelleştirilebilir durumları olsun (ad, renk, sıra, "tamamlandı" sayılıyor mu). Varsayılan: Yapılacak, Devam Ediyor, İncelemede, Tamamlandı.
- Görev alanları: başlık, açıklama (Markdown), durum, öncelik (Acil / Yüksek / Normal / Düşük / yok), başlangıç tarihi, bitiş tarihi, atananlar (yerel kişi listesi), etiketler (renkli, Alan bazında), alt görevler, kontrol listesi maddeleri, yorumlar, tahmini süre, oluşturma/güncelleme zamanı, sıra (sürükle-bırak için), arşiv bayrağı.
- Etkinlik geçmişi (activity log): kim/ne zaman/hangi alan değişti ("Claude (MCP)" kaynağı ayrı görünsün).
- Silinenler için çöp kutusu (soft delete) ve geri alma.

## Arayüz
- Sol kenar çubuğu: çalışma alanı seçici, Alan/Klasör/Liste ağacı (oluştur, yeniden adlandır, sil, sürükleyerek sırala), "Bana Atananlar", "Bugün / Geciken", arama.
- Görünümler (her liste ve Alan için sekme olarak):
  1. **Liste görünümü**: duruma göre gruplanmış tablo; sütunlar (atanan, bitiş tarihi, öncelik, etiketler), satır içi düzenleme, hızlı görev ekleme, çoklu seçim ve toplu işlem.
  2. **Pano (Kanban)**: durum sütunları, kartları sürükle-bırak ile taşıma ve sıralama.
  3. **Takvim**: ay/hafta görünümü, bitiş tarihine göre görevler, sürükleyerek tarihi değiştirme.
- Filtreleme (durum, öncelik, atanan, etiket, tarih aralığı), sıralama ve gruplama; görünüm ayarları liste bazında kaydedilsin.
- Görev detay paneli (sağdan açılan): tüm alanların düzenlenmesi, alt görevler, kontrol listesi, yorumlar, etkinlik geçmişi.
- Genel arama (Ctrl+K) ve klavye kısayolları (N: yeni görev, Esc: paneli kapat).
- Açık/koyu tema. Arayüz dili Türkçe (metinleri tek bir dosyada topla ki ileride çeviri eklenebilsin).
- Ayarlar ekranı: veritabanı konumu, JSON yedek dışa/içe aktarma, otomatik günlük yedek (son 7 gün), ve Claude Desktop / Claude Code için hazır MCP yapılandırma JSON'unu kopyalama butonu.

## MCP araçları (Claude için)
Tüm araçlar Türkçe/İngilizce açıklamalı ve net JSON şemalı olsun:
- `list_hierarchy` (çalışma alanı/alan/klasör/liste ağacı)
- `create_space`, `create_folder`, `create_list`, `update_list`, `delete_list`
- `search_tasks` (metin, durum, öncelik, atanan, etiket, tarih aralığı, liste filtreleri; sayfalama)
- `get_task` (alt görevler, yorumlar, kontrol listesi dahil)
- `create_task`, `create_tasks_bulk`, `update_task`, `update_tasks_bulk`, `move_task`, `delete_task`
- `add_comment`, `add_checklist_item`, `toggle_checklist_item`
- `add_tag`, `remove_tag`, `list_statuses`, `list_members`
- `get_overdue_and_today` (günlük özet için)
Tarihler ISO 8601 olsun; ID yerine isimle de liste bulunabilsin (belirsizse hata ve öneriler dönsün).

## Kalite ve teslim
- `shared/db` ve MCP araçları için birim testleri (Vitest) yaz ve çalıştır.
- Adım adım ilerle: önce veritabanı + MCP sunucusu (Claude hemen kullanabilsin), sonra arayüz, en son installer. Her aşamadan sonra çalıştığını doğrula ve bana kısaca raporla.
- README.md: kurulum, geliştirme (`npm run dev`), paketleme (`npm run dist`), yedekleme ve MCP'yi Claude Desktop (`%APPDATA%\Claude\claude_desktop_config.json`) ile Claude Code'a (`claude mcp add odak -- ...`) ekleme adımları.
- İsteğe bağlı son adım: mevcut ClickUp verilerimi JSON/CSV dışa aktarımından içe aktaran bir içe aktarma aracı.

Başlamadan önce kısa bir plan ve klasör yapısı göster, sonra onayımı beklemeden uygulamaya geç.
