/** Tüm arayüz metinleri. İleride başka dil eklemek için aynı anahtarlarla yeni dosya yeterli. */
export const tr = {
  appName: 'PUSULA',
  nav: {
    home: 'Ana sayfa',
    myTasks: 'Bana atananlar',
    today: 'Bugün ve geciken',
    search: 'Ara',
    trash: 'Çöp kutusu',
    settings: 'Ayarlar',
    spaces: 'Alanlar'
  },
  theme: {
    light: 'Açık tema',
    dark: 'Koyu tema',
    system: 'Sistem teması'
  },
  status: {
    open: 'Yapılacak',
    active: 'Devam ediyor',
    review: 'İncelemede',
    done: 'Tamamlandı'
  },
  priority: {
    1: 'Acil',
    2: 'Yüksek',
    3: 'Normal',
    4: 'Düşük',
    none: 'Öncelik yok'
  },
  home: {
    welcome: 'PUSULA’ya hoş geldin',
    subtitle: 'Tamamen yerel çalışan görev yöneticin. Verilerin yalnızca bu bilgisayarda.',
    database: 'Veritabanı',
    version: 'Sürüm',
    stats: { spaces: 'Alan', lists: 'Liste', openTasks: 'Açık görev' }
  },
  errors: {
    generic: 'Bir hata oluştu'
  }
} as const
