# Veritabanı yedeği geri yükleme doğrulaması

Bu teslim, `pg_dump` ile alınan bir yedeğin boş bir veritabanına `pg_restore` ile yüklenip aynı uygulamada kullanılabildiğini otomatik sınar. CI'da her ilgili değişiklikte çalışır. Canlı veritabanının yedeği ayrı bir iştir; aşağıdaki "Canlı yedek" bölümüne bakın.

## Çalıştırma

Docker çalışmalı, `JAVA_HOME` Java 21'i göstermeli ve backend paketlenmiş olmalıdır. Backend klasöründe `./mvnw verify` (Windows: `.\mvnw.cmd verify`), ardından depo kökünde:

```sh
node backend/scripts/backup-restore-smoke.mjs
```

Betik dış veritabanı adresi, mevcut veritabanı adı veya harici arşiv almaz. Kendi PostgreSQL 16.15 konteynerinde `source` ve `restored` veritabanlarını oluşturur. Mevcut geliştirme veya canlı veritabanı kullanılmaz.

## Kontrol edilen akış

1. Ayrı prod profili uygulaması açılır; Flyway kaynak veritabanını hazırlar.
2. Gerçek API'lerle bir hesap, özel oda, mola konumunda oda oturumu ve duraklatılmış sayaç oluşturulur.
3. Uygulama kapatılır. Kaynak veritabanı `pg_dump --format=custom` ile alınır; dosya host'a kopyalanır. Arşivin başlığı, SHA-256 değeri ve `pg_restore --list` çıktısı kontrol edilir.
4. Kaynaktaki odanın adı özellikle değiştirilir. Böylece sonraki kontrolün mevcut kaynaktan değil eski yedekten geldiği ayırt edilir.
5. Host'taki dosya geri kopyalanır ve yeni, boş hedefe `pg_restore --exit-on-error --single-transaction --no-owner --no-acl` ile yüklenir. `--clean` kullanılmaz; mevcut veritabanı silinmez.
6. Hesap/oda/oturum/sayaç ve Flyway geçmişi satır sayıları karşılaştırılır. Uygulama hedef veritabanıyla açılır; oda adı, sayaç sürümü/kalan süresi, mola konumu ve refresh token akışı API'den doğrulanır.
7. Uygulama, geçici konteyner ve ona ait anonim veri volume'ü kaldırılır.

Sayaç testte duraklatılır; geçen süre veri farkı üretmez. Yalnızca geçici uygulamanın oturum timeout'u on dakikadır; yeniden uygulama açılması sırasında fixture'ın zaman aşımına uğramasını önler. Ürün ayarları değişmez. Global roller/izinler bu tek uygulama veritabanı denemesinin kapsamı dışındadır.

## Çıktılar

- `backend/target/backup-restore-report.json`: başarılı/başarısız sonuç, kontrol adımları, satır sayıları, arşiv boyutu/SHA-256 ve yerel dump/restore süreleri.
- `backend/target/samedesk-backup-*/database.dump`: yalnızca bu denemede üretilmiş sahte verinin arşivi.
- Aynı klasördeki `source.log` ve `restored.log`: geçici uygulamaların logları.

`target/` ve `.dump` dosyaları Git'e alınmaz. CI artifact'ine yalnızca test raporu eklenir; arşiv dosyası yüklenmez. Custom format sıkıştırılmış bir yedektir, şifreleme değildir. Gerçek kullanıcı verisi için şifreli harici depolama, erişim ve saklama düzeni ayrı canlı yedekleme tesliminde kurulmalıdır.

Bu küçük fixture'ın süreleri üretim yedeğinin süresi veya kapasitesi hakkında garanti vermez. Restore doğrulaması; büyük veri, sunucu tamamen kaybı, provider snapshot'ı ve belirli bir zamana geri dönüş testlerinden ayrıdır.

Kaynaklar: [PostgreSQL 16 pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html), [PostgreSQL 16 pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html).

## Canlı yedek

`.github/workflows/db-backup.yml` canlı Neon veritabanının günlük, şifreli ve sunucu dışı yedeğini alır. İki katman vardır:

1. **Neon geçmişi (PITR):** Neon kendi içinde belirli bir zamana geri dönmeyi destekler. Süre plana bağlıdır ve konsolda (Project settings → Storage / History retention) görülür. Bu projenin süresi **6 saat** (ücretsiz plan, 2026-12-15'te konsoldan okundu); zamanlanmış snapshot ücretli planda. Yani Neon'un kendi geri dönüşü yalnız son 6 saati kurtarır, daha eskisi için harici yedek gerekir. Neon hesabı ya da projesi kaybolursa bu katman da gider.
2. **Harici yedek (bu iş):** Her gün 02:30 UTC'de `pg_dump --format=custom` alınır, [age](https://age-encryption.org) ile açık anahtara şifrelenir ve S3 uyumlu bir depoya (Cloudflare R2, Backblaze B2, AWS S3) yüklenir. Şifrelenmemiş döküm diske yazılmaz. Dosya adındaki tarihe göre 30 günden eski yedekler silinir. Her ayın 1'inde son yedek indirilir, SHA-256 değeri kontrol edilir, çözülür ve boş bir PostgreSQL 17'ye `pg_restore --single-transaction` ile yüklenir; satır sayıları loglanır.

Zamanlanmış çalışma, repo değişkeni `BACKUP_ENABLED` `true` olana kadar atlanır. Elle çalıştırma: Actions → Database backup → Run workflow (`backup` ya da `restore-check`).

### Kurulum

1. Neon'da yalnızca okuma yetkili ayrı bir rol açın (ör. `backup_reader`: `GRANT pg_read_all_data`). Bağlantı adresi doğrudan (`-pooler` olmayan) host'u kullanır: `postgresql://backup_reader:<şifre>@<host>/<db>?sslmode=require`.
2. Yerelde anahtar çifti üretin: `age-keygen -pq=false -o samedesk-backup.key`. Çıktıdaki `public key: age1...` açık anahtardır. Gizli anahtar dosyasını parola yöneticisinde ve ayrıca çevrimdışı saklayın; kaybolursa yedekler açılamaz.
   > Not: yerel `age-keygen` 1.4+ varsayılan olarak post-quantum (`age1pq1...`) anahtar üretir; CI'daki Ubuntu `age` sürümü bunu okuyamaz. Anahtarı `age-keygen -pq=false -o samedesk-backup.key` ile üretin.
3. Depoda bir bucket ve yalnızca o bucket'a yazma/okuma/silme izni olan erişim anahtarı açın.
4. GitHub → Settings → Secrets and variables → Actions:

| Ad | Tür | Değer |
|---|---|---|
| `BACKUP_DATABASE_URL` | secret | 1. adımdaki bağlantı adresi |
| `BACKUP_AGE_RECIPIENT` | secret | `age1...` açık anahtar |
| `BACKUP_AGE_IDENTITY` | secret | `AGE-SECRET-KEY-...` satırı (yalnız aylık geri yükleme denemesi için) |
| `BACKUP_S3_BUCKET` | secret | bucket adı |
| `BACKUP_S3_ENDPOINT` | secret | R2/B2 için uç adresi (ör. `https://<hesap>.r2.cloudflarestorage.com`); AWS S3'te boş |
| `BACKUP_S3_ACCESS_KEY_ID` | secret | erişim anahtarı |
| `BACKUP_S3_SECRET_ACCESS_KEY` | secret | gizli erişim anahtarı |
| `BACKUP_S3_REGION` | variable | AWS bölgesi; R2'de boş bırakılır (`auto`) |
| `BACKUP_ENABLED` | variable | `true` |

5. Workflow'u elle `backup`, ardından `restore-check` ile çalıştırıp ikisinin de geçtiğini görün.

`BACKUP_AGE_IDENTITY` GitHub'da durduğu için yedekleri açabilen ikinci bir yer olur. İstenmezse bu secret eklenmez, aylık deneme kırmızı kalır ve deneme yerelde yapılır.

### Geri yükleme

```sh
aws s3 cp s3://<bucket>/samedesk/daily/<dosya>.dump.age .   # R2/B2: --endpoint-url ekleyin
age --decrypt --identity samedesk-backup.key --output backup.dump <dosya>.dump.age
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname=<boş hedef> backup.dump
```

Canlıya geri dönmeden önce yedeği boş bir veritabanına (ör. yeni bir Neon branch'i) yükleyip uygulamayı ona bağlayarak kontrol edin. Mevcut canlı veritabanının üstüne `--clean` ile yüklemeyin.
