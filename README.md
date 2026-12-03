# PUSULA

> **EN:** PUSULA is a fully offline, ClickUp-style project & task manager for Windows (Electron + React + SQLite). It ships a local **MCP server** and a CLI so that Claude Desktop can plan work into tasks and Claude Code can pick them up from a queue and execute them automatically. The UI is in Turkish. MIT licensed.

![Genel bakış](docs/screenshots/genel-bakis.png)

PUSULA, Windows için tamamen çevrimdışı çalışan bir proje ve görev yöneticisidir. Bütün veriler bu bilgisayarda, tek bir SQLite dosyasında tutulur. Hesap, sunucu veya internet gerekmez.

Uygulama Claude ile birlikte çalışacak şekilde tasarlandı:

- **Claude Desktop** ile planlarsın. Claude sohbette doküman ve iş planlarını PUSULA'ya kaydeder ve adımları görevlere dönüştürür.
- **Claude Code** ile uygularsın. Terminaldeki Claude Code, "Claude Code"a atanan görevleri kuyruktan sırayla alır, projenin klasöründe yapar ve sonucunu göreve yazar.

---

## Özellikler

**Hiyerarşi:** Çalışma Alanı > Alan > Klasör (isteğe bağlı) > Liste > Görev > Alt görev. Kenar çubuğunda sürükle-bırakla düzenlenir.

**Görev alanları:**
- Başlık ve Markdown açıklama.
- Listeye özel durumlar (tipleri: açık, aktif, inceleme, bitti).
- Öncelik (Acil, Yüksek, Normal, Düşük).
- Başlangıç ve bitiş tarihi (saat verilebilir).
- Atananlar ve etiketler.
- Tahmini ve harcanan süre.
- Kontrol listesi.
- Bağımlılıklar ("bekliyor" ve "engelliyor").
- Ekler (dosyalar yerel klasöre kopyalanır).
- Yorumlar ve aktivite geçmişi.

**Özel alanlar:** metin, sayı, tarih, açılır liste ve onay kutusu.

**Durum düzeni:** her listenin durumları (ad, renk, tip, sıra) düzenlenebilir. Bir listenin düzeni tek tıkla aynı klasördeki veya Alan'daki tüm listelere uygulanır (ClickUp'taki Alan durumları gibi).

**Sprintler:** listelere başlangıç–bitiş tarihi verilir; liste başlığında kalan gün ve ilerleme çubuğu görünür. "Sprint listeleri oluştur" ardışık tarihli listeleri (ör. 8 haftalık plan) tek seferde açar. "Sprinti kapat" bitmeyen görevleri alt görevleriyle sonraki sprinte taşır.

**Kilometre taşları:** önemli teslimler elmas simgeli, tek tarihli görevler olarak işaretlenir; Gantt'ta ve genel bakışta ayrıca listelenir.

**Otomasyonlar:** "bu olunca → şunu yap" kuralları.
- Tetikleyiciler: görev oluşturuldu, durum değişti (eski/yeni durum), kişi atandı, öncelik değişti, bitiş tarihi değişti, listeye taşındı, yorum eklendi, tüm alt görevler bitti.
- Koşullar: öncelik, etiket, atanan kişi, görev tipi.
- Eylemler: durum, öncelik, kişi ata/çıkar, atananları temizle, etiket ekle/kaldır, yorum yaz, listeye taşı, bitiş tarihini N gün sonraya ayarla, alt görev oluştur.
- Uygulama, MCP ve CLI'dan yapılan tüm değişikliklerde çalışır; zincirleme kurallar sonsuz döngüye girmez. Hazır tarifler bulunur.

**Durumda geçen süre:** görev panelinde her durumda ne kadar kalındığı (ClickUp "Time in Status").

**Görünümler:**
- **Liste:** gruplama (durum, öncelik, atanan), sıralama, filtreler, satır içi düzenleme, toplu işlemler ve sürükleyerek sıralama.
- **Pano (Kanban):** sütunlar arasında sürükle-bırak, sütun daraltma ve hızlı ekleme.
- **Takvim:** ay ve hafta görünümü. Görevi bir güne sürükleyince tarihi değişir. Kenarda tarihsiz görevler paneli bulunur.
- **Zaman çizelgesi (Gantt):** gün/hafta/ay ölçeği, sürükleyerek taşıma ve kenarlarından uzatma, bağımlılık okları (çakışanlar kırmızı), kilometre taşları, alt görevleri daraltma.
- **Genel bakış:** liste, klasör veya Alan için açık/biten/geciken sayıları, durum ve öncelik dağılımı, kişi başı iş yükü, son 14 gün grafiği, sprint ilerlemeleri ve kilometre taşları.
- **Görev paneli:** sağdan açılır. Tüm alanları, alt görevleri, kontrol listesini, bağımlılıkları, ekleri, belgeleri, aktiviteyi ve yorumları gösterir.
- **Ana sayfa:** Geciken, Bugün ve Önümüzdeki 7 gün bölümleri, ayrıca Bana atananlar.

**Belgeler:** Markdown editörüyle yazılır ve alt sayfalar eklenebilir. Bir göreve, listeye veya alana bağlanabilir. Tam metin araması desteklenir.

**Komut paleti (`Ctrl+K`):**
- Görev, belge ve konum araması; `#12` yazınca doğrudan o göreve gider.
- Komutları ve şablonları buradan çalıştırabilirsin.

**Hızlı görev (`N`):** Örnek: `Rapor yaz !yüksek @yarın #müşteri +claude`.

**Zaman takibi:**
- Zamanlayıcı başlatıp durdurabilir ya da süreyi elle girebilirsin.
- Çalışan zamanlayıcı kenar çubuğunda görünür.

**Yinelenen görevler:**
- Günlük, haftalık (seçili günlerde), aylık ve yıllık.
- Sonraki tekrar, bitiş tarihinden ya da görevin tamamlandığı günden itibaren sayılabilir.

**Hatırlatıcılar ve Windows bildirimleri:**
- Sabah özeti alırsın.
- Claude Code bir işi bitirdiğinde, takıldığında ya da durdurulduğunda bildirim gelir.

**Sistem tepsisi:** Pencereyi kapatınca uygulama arka planda çalışmaya devam eder. İstersen Windows açılışında başlatabilirsin.

**Şablonlar:** görev şablonları ve liste şablonları (görevleriyle birlikte).

**Veri:**
- JSON olarak dışa ve içe aktarma.
- ClickUp CSV içe aktarma sihirbazı.
- Günlük otomatik yedek (son 7 gün saklanır).

**Diğer:**
- Açık, koyu ve sistem teması.
- Çöp kutusu: geri alma ve kalıcı silme.

| Liste | Zaman çizelgesi |
|---|---|
| ![Liste](docs/screenshots/liste.png) | ![Zaman çizelgesi](docs/screenshots/zaman-cizelgesi.png) |
| **Durum düzeni** | **Otomasyon** |
| ![Durumlar](docs/screenshots/durumlar.png) | ![Otomasyon](docs/screenshots/otomasyon.png) |

### ClickUp ile karşılaştırma

PUSULA tek kişilik, yerel kullanım için tasarlandı. İş takibiyle ilgili ClickUp özelliklerinin çoğu var; bulut ve ekip özellikleri bilerek yok.

| Var | Yok (kapsam dışı) |
|---|---|
| Alan / Klasör / Liste hiyerarşisi, alt görevler, kontrol listeleri | Bulut senkronizasyonu, çok kullanıcılı eş zamanlı çalışma |
| Liste, Pano, Takvim, Gantt, Genel bakış görünümleri | Sohbet, beyaz tahta, zihin haritası, formlar |
| Özel durumlar ve durum tipleri, Alan geneline uygulama | Hedefler (Goals), iş yükü kapasite planlaması |
| Sprint tarihleri, sprint oluşturma ve devretme | E-posta ve üçüncü parti entegrasyonları |
| Kilometre taşları, bağımlılıklar, yinelenen görevler | Mobil uygulama |
| Otomasyonlar, şablonlar, özel alanlar, etiketler | |
| Zaman takibi, tahminler, durumda geçen süre | |
| Belgeler, yorumlar, ekler, hatırlatıcılar | |
| ClickUp CSV içe aktarma | |

---

## Kurulum

1. GitHub **Releases** sayfasından `PUSULA-Setup-<sürüm>.exe` dosyasını indirip çalıştır. Ya da kaynaktan derle: `npm install`, ardından `npm run dist` (çıktı `dist\` klasörüne yazılır). Kurulum yalnız senin kullanıcı hesabına yapılır ve yönetici izni gerekmez.
2. PUSULA'yı aç.
3. Komut satırını kullanmak için **Ayarlar → Claude entegrasyonu → PATH'e ekle** düğmesine bas. Bundan sonra açılan terminallerde `pusula` komutu çalışır.

**Veri konumu:** `%APPDATA%\PUSULA\`

| Dosya / klasör | İçerik |
|---|---|
| `data.db` | Tüm veriler (SQLite, WAL kipinde) |
| `attachments\` | Görev ekleri |
| `backups\` | Günlük yedekler (`pusula-YYYY-MM-DD.db`) |

**Yedekten geri yükleme:** PUSULA'yı tepsiden tamamen kapat. Sonra istediğin yedek dosyasını `data.db` adıyla veri klasörüne kopyala.

---

## Claude entegrasyonu

PUSULA, yerel bir **MCP sunucusu** içerir. Sunucu kurulu `PUSULA.exe` ile Node kipinde (`ELECTRON_RUN_AS_NODE=1`) çalışır, bu yüzden ayrıca Node.js kurman gerekmez.

**Ayarlar → Claude entegrasyonu** ekranı, bilgisayarına özel hazır yapılandırmayı gösterir ve tek tıkla kopyalar. Aşağıdaki yollar varsayılan kurulum konumuna göredir:

```
%LOCALAPPDATA%\Programs\PUSULA\PUSULA.exe
%LOCALAPPDATA%\Programs\PUSULA\resources\node\mcp.js
```

### Claude Desktop (planlama)

1. **Ayarlar → Geliştirici → Yapılandırmayı düzenle** ile `claude_desktop_config.json` dosyasını aç.
2. Aşağıdaki bloğu ekle (kullanıcı adını kendi adınla değiştir):

   ```json
   {
     "mcpServers": {
       "pusula": {
         "command": "C:\\Users\\KULLANICI\\AppData\\Local\\Programs\\PUSULA\\PUSULA.exe",
         "args": ["C:\\Users\\KULLANICI\\AppData\\Local\\Programs\\PUSULA\\resources\\node\\mcp.js"],
         "env": { "ELECTRON_RUN_AS_NODE": "1" }
       }
     }
   }
   ```

3. Claude Desktop'u yeniden başlat.

Örnek istek:

> "Müşteri X web sitesi için iş planı çıkar. Planı PUSULA'da *Müşteri X / Sprint 1* listesine belge olarak kaydet. Uygulanabilir adımları Claude Code'a atanmış, sıralı görevler olarak oluştur. Proje klasörü `D:\kod\musteri-x`."

### Claude Code (uygulama)

Terminalde bir kez çalıştır:

```powershell
claude mcp add pusula --scope user -e ELECTRON_RUN_AS_NODE=1 -- "C:\Users\KULLANICI\AppData\Local\Programs\PUSULA\PUSULA.exe" "C:\Users\KULLANICI\AppData\Local\Programs\PUSULA\resources\node\mcp.js"
```

Bundan sonra Claude Code'a "PUSULA kuyruğundaki sıradaki görevi al ve yap" demen yeterli. Claude Code işi şu sırayla yürütür:

1. `claim_agent_task` ile görevi alır.
2. Çalışırken `report_agent_progress` ile ilerlemeyi bildirir.
3. Bitince `complete_agent_task` ile sonucu kaydeder.

### Otomatik ajan döngüsü

Kuyruğu insan müdahalesi olmadan işletmek için:

```powershell
pusula agent run            # kuyruğu sürekli işler, yeni görevleri bekler
pusula agent run --once     # yalnız sıradaki işi yapar
pusula agent run --list "Sprint 1" --timeout 90
pusula agent run --dry-run  # komutu çalıştırmaz, hazırlanan talimatı gösterir
```

Döngü her görev için şunları yapar:

1. Görevi alır ve "Devam ediyor" durumuna taşır.
2. Görevin **çalışma klasörüne** geçer. Klasör listede tanımlı değilse alanınki kullanılır.
3. Ajan komutunu çalıştırır. Varsayılan komut `claude -p --permission-mode acceptEdits` ve **Ayarlar**'dan değiştirilebilir. Görevin tam talimatı komuta stdin üzerinden verilir. Talimatta açıklama, kontrol listesi, bağlı belgeler, önceki denemeler ve yorumlar bulunur.
4. Komut başarıyla biterse çıktının özeti görev yorumu olarak eklenir ve görev **İncelemede** durumuna geçer.
5. Komut başarısız olursa nedeni yazılır ve görev sana geri atanır.
6. Masaüstünde bildirim alırsın.

**Kuyruk kuralları:** Bir görev ancak aşağıdaki koşulların hepsi sağlanınca kuyruğa girer:
- "Claude Code"a atanmış ve durumu açık tipte.
- Başlangıç tarihi gelmiş.
- Bağımlılıkları bitmiş.
- Tamamlanmamış alt görevi yok (önce adımlar yapılır).
- Üst görevi bir başka görevi beklemiyor.

**Sıra:** önce öncelik, sonra bitiş tarihi, sonra listedeki sıra.

**Durdurma:** Uygulamadaki **Claude Code ajanı** ekranından ya da görev panelinden **Durdur**'a basınca çalışan süreç sonlandırılır.

**Çalışma klasörünü ayarlamak için** şu yollardan birini kullan:
- **Ayarlar → Çalışma klasörleri** ekranı.
- `pusula workdir D:\kod\proje --list "Sprint 1"` komutu.
- MCP aracı `set_workdir`.

> Tam otomatik çalışma için ajan komutuna `--dangerously-skip-permissions` eklenebilir. Bunu yalnız güvendiğin klasörlerde kullan.

### MCP araçları

| Araç | İşlev |
|---|---|
| `list_hierarchy`, `list_spaces`, `list_lists`, `list_statuses`, `list_members` | Yapıyı okur |
| `search_tasks`, `get_task`, `get_overdue_and_today` | Görevleri arar ve getirir |
| `create_task`, `create_tasks_bulk`, `update_task`, `move_task`, `delete_task` | Görev yazma işlemleri |
| `add_comment`, `log_time` | Yorum ekler, süre kaydeder |
| `create_list`, `update_list`, `set_workdir` | Liste oluşturur/günceller (sprint tarihleri dahil), çalışma klasörü ayarlar |
| `create_sprints`, `rollover_sprint` | Tarihli sprint listeleri oluşturur, bitmeyenleri sonrakine taşır |
| `set_statuses` | Listenin durum düzenini kurar, isterse klasöre/Alan'a uygular |
| `get_overview` | İlerleme özeti (durum, iş yükü, geciken, sprint, kilometre taşı) |
| `list_automations`, `create_automation`, `delete_automation` | Otomasyon kuralları |
| `create_doc`, `update_doc`, `get_doc`, `list_docs` | Belgeler (planlar, dokümanlar) |
| `list_agent_queue`, `claim_agent_task`, `report_agent_progress`, `complete_agent_task`, `fail_agent_task` | Ajan kuyruğu |

Kolaylıklar:
- Liste, alan ve kişi parametrelerine kimlik yerine **ad** yazılabilir (`"Görevler"`, `"Müşteri X / Sprint 1"`, `"ben"`, `"Claude Code"`).
- Tarih olarak `bugün`, `yarın`, `+3`, `cuma`, `2026-12-31` ve `"2026-12-31 14:00"` kullanılabilir.
- Görevler `milestone: true` ile kilometre taşı yapılabilir.
- `create_tasks_bulk` alt görevleri, kontrol listelerini, `blocked_by` / `sequential` bağımlılıklarını ve plan belgesini **tek işlemde** oluşturur.

---

## Komut satırı (`pusula`)

```text
pusula task add "Başlık" [-l liste] [-p #üst] [-d açıklama] [--due yarın] [--priority yüksek]
                         [-a kişi]... [-t etiket]... [-c madde]... [--agent]
pusula task ls [-l liste] [-s alan] [-a kişi] [--status durum] [-q metin] [--all] [--json]
pusula task show 12
pusula task done 12 13
pusula task update 12 --status "Devam ediyor" --due +2 -a ben --blocked-by 10
pusula task comment 12 "not"
pusula task move 12 -l Arşiv
pusula task rm 12
pusula log 12 1s30dk
pusula today
pusula overview [-l liste | -s alan]          # ilerleme özeti
pusula sprint new -s Genel -f "Demo" -n 8 --start 2027-01-04 --prefix Hafta
pusula sprint close "Hafta 1"               # bitmeyenleri sonraki sprinte taşı
pusula spaces
pusula list-add "Sprint 2" -s Genel -w D:\kod\proje
pusula workdir D:\kod\proje -l "Sprint 2"
pusula doc add "Plan" -f plan.md --task 12
pusula doc show D3
pusula doc ls -q mimari
pusula agent queue
pusula agent run [--once]
pusula agent claim
pusula agent complete <run> "özet"
pusula agent fail <run> "neden" [--retry]
pusula backup
pusula export yedek.json
pusula import yedek.json
pusula import-clickup export.csv [-l liste]
pusula mcp                                # MCP sunucusunu stdio'da başlatır
```

CLI ile MCP sunucusu uygulamayla aynı veritabanını kullanır. Uygulama açıkken yapılan değişiklikler 1,5 saniye içinde arayüze yansır.

---

## Klavye kısayolları

| Kısayol | İşlev |
|---|---|
| `Ctrl+K` veya `/` | Arama ve komut paleti |
| `N` | Hızlı görev ekle |
| `Tab` (palette) | Arama ile yeni görev arasında geçiş |
| `Esc` | Paneli veya pencereyi kapat |
| `Ctrl+,` | Ayarlar |
| `g h` / `g m` / `g d` / `g a` / `g t` | Ana sayfa / Bana atananlar / Belgeler / Ajan / Çöp |
| `Ctrl+Enter` | Açıklamayı veya yorumu kaydet |
| `?` | Kısayol listesi |

---

## ClickUp'tan geçiş

1. ClickUp'ta **Settings → Import/Export → Export** ile CSV al.
2. PUSULA'da **Ayarlar → Veri ve yedekler → ClickUp CSV içe aktar** sihirbazını aç. Sütunlar otomatik eşleştirilir; istersen elle değiştirebilirsin.
3. **Yapıyı koru** seçeneği alan, klasör ve listeleri oluşturur. Durumlar adlarından tiplerine eşlenir (ör. "complete" bitti, "in progress" aktif olur).

Sihirbaz şunları da aktarır: kişiler, etiketler, alt görevler (Parent ID ile), kontrol listeleri, yorumlar ve harcanan süre.

---

## Geliştirme

Gerekenler: Node.js 22+ ve npm.

```powershell
npm install
npm run dev          # uygulamayı geliştirme kipinde açar
npm test             # veritabanı katmanı, içe aktarma, MCP ve ajan testleri (vitest)
npm run typecheck
npm run build        # out/ (main, preload, renderer + out/node: mcp.js, cli.js)
npm run cli -- task ls
npm run dist         # dist\PUSULA-Setup-<sürüm>.exe
npm run icons        # resources/ altındaki simgeleri yeniden üretir
```

Veri yolu ortam değişkenleriyle değiştirilebilir: `PUSULA_DATA` veri klasörünü, `PUSULA_DB` veritabanı dosyasını belirler.

### Mimari

```
src/
  core/        Electron'dan bağımsız çekirdek: SQLite (better-sqlite3), göçler, depolar,
               zod şemaları, FTS5 arama, yineleme, ajan kuyruğu, içe/dışa aktarma, yedek
  main/        Electron ana süreci: pencere, IPC (izin listeli tek kanal), tepsi,
               bildirim zamanlayıcısı, yedek, dış değişiklik izleyici
  preload/     contextBridge ile güvenli API (window.pusula)
  renderer/    React 19 + TanStack Query + zustand + Tailwind v4 arayüzü
  mcp/         MCP sunucusu (@modelcontextprotocol/sdk, stdio)
  cli/         commander tabanlı CLI ve ajan döngüsü
tests/         vitest birim testleri (bellek içi SQLite)
```

**Veri modeli:**
- Kimlikler UUID'dir.
- Görevlerin `#12`, belgelerin `D3` biçiminde okunabilir numarası vardır.
- Sıralama `position REAL` alanıyla yapılır.
- Silme yumuşaktır: `deleted_at` alanı doldurulur ve çöp kutusundan geri alınabilir.
- Her değişiklik aktivite günlüğüne kaynağıyla birlikte yazılır (`app` / `mcp` / `cli`).

**Otomasyon motoru:** depolar her değişikliği aktivite günlüğüne yazar; en dıştaki işlem (transaction) başarıyla bitince bu olaylar otomasyon kurallarıyla eşleştirilir. Kuralın eylemleri ayrı bir işlemde, kaynak "automation" olarak çalışır.

**Güvenlik:**
- Arayüz `sandbox`, `contextIsolation` ve sıkı bir CSP ile çalışır.
- Arayüz yalnız izin listesindeki çekirdek yöntemlerini çağırabilir.
- Ekler yalnız ek klasöründen açılabilir.

---

## Lisans

MIT. Ayrıntılar için [LICENSE](LICENSE). PUSULA bağımsız bir projedir; ClickUp ile bağlantısı yoktur.
