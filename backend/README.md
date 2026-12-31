# SameDesk Backend

Spring Boot 4.1 · Java 21 · PostgreSQL 16 · Flyway

Uygulamanın iş kuralları (giriş, oda, sayaç, puan, lig, ödül) burada yaşar.
REST sözleşmesi: [`../contracts/openapi.yaml`](../contracts/openapi.yaml)

---

## Gereksinimler

| Araç | Sürüm | Kontrol |
|---|---|---|
| JDK | 21+ | `java -version` |
| Maven | 3.9+ (ya da IntelliJ'in gömülü Maven'ı) | `mvn -v` |
| Docker Desktop | güncel | `docker -v` |
| Bruno (isteğe bağlı) | güncel | API isteklerini elle denemek için |

## Çalıştırma

```bash
# 1. Veritabanını (ve Redis'i) başlat: depo kökündeki tek Compose dosyasıyla (README.md "İlk kurulum")
docker compose up -d --wait
cd backend

# 2. (Bir kez) Maven Wrapper oluştur, sonra herkes ./mvnw kullanır
mvn -N wrapper:wrapper

# 3. Testleri çalıştır
./mvnw test

# 4. Uygulamayı başlat
./mvnw spring-boot:run
```

Windows'ta `./mvnw` yerine `mvnw.cmd` kullan.

Kontrol:

```bash
curl http://localhost:8080/api/v1/ping
# {"message":"pong","serverTime":"2026-..."}

curl http://localhost:8080/actuator/health
# {"status":"UP"}
```

Bruno ile: Bruno'da **Open Collection** → `backend/bruno` → ortam olarak **local** seç.

## Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DB_URL` | `jdbc:postgresql://localhost:5432/samedesk` | Veritabanı adresi |
| `DB_USER` | `samedesk` | |
| `DB_PASSWORD` | `samedesk` | Sunucuda mutlaka değiştir |
| `PORT` | `8080` | |
| `CORS_ORIGINS` | `http://localhost:5173` | Frontend adresleri (virgülle ayrılır) |
| `JWT_SECRET` | yerel geliştirme değeri | JWT imza anahtarı, **en az 32 bayt**. Sunucuda mutlaka değiştir; kısaysa uygulama açılmaz |
| `JWT_SECRET_PREVIOUS` | boş | `JWT_SECRET` döndürülürken eski değer. Eski anahtarla imzalanmış access token'lar süreleri dolana kadar (15 dk) geçerli kalır; token başlığındaki `kid` hangi anahtarın imzaladığını gösterir. Geçişten sonra silin. **Gizli** |
| `SCHEDULING_POOL_SIZE` | `4` | Zamanlanmış işlerin (oturum temizleyici, presence yayını, temizlik işleri, GitHub olay okuyucu) iş parçacığı sayısı. İşler STOMP broker'ının zamanlayıcısını değil kendi havuzlarını kullanır (`SchedulingConfig`) |
| `API_DOCS_ENABLED` | `true` | `false` olursa `GET /api/v1/docs/openapi.yaml` (API sözleşmesi dosyası) 404 verir |
| `RATE_LIMIT_ENABLED` | `true` | `false` olursa bütün istek sınırları kapanır |
| `RATE_LIMIT_USER_WRITES` | `120` | Giriş yapmış kullanıcı başına dakikada yazan istek sayısı (`0` = kapalı) |
| `RATE_LIMIT_USER_READS` | `300` | Giriş yapmış kullanıcı başına dakikada okuma (`GET`, `HEAD`) sayısı, bütün uçlar toplam (`0` = kapalı) |
| `RATE_LIMIT_LOGIN_PER_EMAIL_ALL_IPS` | `100` | Bir e-postaya 15 dakikada bütün IP'lerden toplam giriş denemesi (aşağıda "Login") |
| `GOOGLE_REAUTH_MAX_AGE_MINUTES` | `0` | Google ile yeniden doğrulama yalnız Google'a en çok bu kadar dakika önce girilmişse sayılır (`auth_time`). `0` = bakılmaz. Açmadan önce Google Cloud'da istemci için `auth_time` açılmalı |
| `MAIL_PROVIDER` | `log` (yerel), `none` (`prod`) | E-posta sağlayıcısı: `resend`, `log` (yalnız yerel; e-postayı loga yazar, `prod`'da açılmaz) ya da `none` (e-posta kapalı). Aşağıda "E-posta" |
| `RESEND_API_KEY` | boş | `MAIL_PROVIDER=resend` iken zorunlu. **Gizli** |
| `MAIL_FROM` | boş | Gönderen, örn. `SameDesk <noreply@alan-adin>`; alan adı Resend'de doğrulanmış olmalı. `resend` iken zorunlu |
| `EMAIL_VERIFICATION_REQUIRED` | `true` | Oda oluşturma ve GitHub bağlama doğrulanmış e-posta ister (yalnız e-posta açıkken). `false` = kural kapalı |
| `APP_URL` | `http://localhost:5173` (yerel), boş (`prod`) | Frontend adresi; e-postadaki bağlantılar buraya gider. E-posta açıkken zorunlu |
| `ADMIN_PANEL_KEY` | boş | Yönetim panelinin şifreleme anahtarı, en az 32 bayt ve `JWT_SECRET`'tan farklı. Boş ya da uygunsuzsa panel kapalıdır (adresleri 404). Ayrıntı: [ADMIN_PANEL.md](ADMIN_PANEL.md). **Gizli** |
| `ADMIN_LAUNCH_DAY` | `2026-12-28` | Paneldeki "Duyurudan beri" döneminin ilk günü |
| `SPRING_PROFILES_ACTIVE` | boş | Sunucuda `prod` (Docker image bunu kendisi ayarlar). Aşağıya bak |

### Sunucu ayarları (`prod` profili)

`application-prod.yml` dosyasında yerel varsayılan değer yoktur. `DB_URL`, `DB_USER`, `DB_PASSWORD`,
`JWT_SECRET` ya da `CORS_ORIGINS` eksikse uygulama hiç açılmaz. Bu bilerek böyle: unutulan bir
değişken yüzünden geliştirme değeri sessizce kullanılmasın. Repodaki geliştirme `JWT_SECRET` değeri
`prod` profilinde reddedilir. Yeni değer üretmek için: `openssl rand -hex 32`.

| Değişken (yalnız `prod`) | Varsayılan | Açıklama |
|---|---|---|
| `DB_POOL_SIZE` | `5` | Veritabanı bağlantı havuzu. Ücretsiz planlarda küçük kalsın |
| `RATE_LIMIT_CLIENT_IP_HEADER` | `X-Forwarded-For` | Proxy arkasında istemci IP'sinin geldiği başlık |
| `RATE_LIMIT_TRUSTED_PROXIES` | `2` | Bu başlığa sondan ekleme yapan güvenilir proxy sayısı (Render: Cloudflare + Render) |

### İstek sınırı (rate limit)

IP başına, uç başına dakikada sınırlı olanlar (hepsi `POST`): `auth/login` 10, `register` 5, `refresh` 30,
`logout` 30, `focus/solo` 10, `auth/password/forgot` 5, `auth/password/reset` 10, `auth/email/verify` 10, `rooms/join-by-code` 10, `rooms/{id}/join` 20 (davet kodu tahmininin ikinci kapısı; oda kimliği
değişse de sayaç ortak), `users/{id}/reports` 10, `integrations/github/authorize` 10, `.../link` 10 ve herkese açık `.../webhook` 300
(GitHub birkaç adresten çağırır, yalnız seli keser). Sınırlar `app.rate-limit.limits` altındadır; anahtarda `*`
tek bir yol parçasının yerini tutar. Ayrıca **giriş yapmış kullanıcı başına** yazan istekler (POST, PUT, PATCH,
DELETE) dakikada 120 ile sınırlıdır, bütün uçlar toplam (`RATE_LIMIT_USER_WRITES`, `0` = kapalı); okumaları
(GET, HEAD) ayrı sayılır, dakikada 300 (`RATE_LIMIT_USER_READS`).
Heartbeat dakikada yaklaşık 4 istektir, normal kullanım bunun çok altında kalır. Kapsam dışı: WebSocket/STOMP
mesajları (kendi sınırları var: "Testler" altındaki STOMP paragrafı). IP başına sınırlı okumalar: herkese açık
`GET users/username-availability` (30), `GET users/me/export` (5), `GET leaderboard` (60) ve `GET rooms/{id}/race` (60),
`app.rate-limit.read-limits`.
E-posta bağlantısı gönderen istekler ayrıca adres başına saatte 3 ile sınırlıdır (`app.account.mails-per-email-per-hour`).
Yollar çözülmüş hâliyle karşılaştırılır (`/auth/%6Cogin` de `login` sayılır) ve `HEAD`, `GET` gibi sayılır; metrik
token'ı denetimi de aynı yolu kullanır (`RequestPaths`).
Sınır aşılırsa cevap `429`, `code: RATE_LIMITED` ve
`Retry-After` başlığıdır.

**Sayaç nerede (R10, R31):** `REDIS_URL` (`app.redis.url`, ör. `redis://:<parola>@host:6379`, TLS için `rediss://`) verilirse
bütün sınırlar (IP, kullanıcı, login e-postası, e-posta gönderimi) Redis'te sayılır: birden çok sunucu tek sayacı
paylaşır, yeniden başlatma sıfırlamaz. Pencereler saate hizalıdır (ör. dakika başı), her sayaç `INCR` + ilk sayımda
`EXPIRE` ile tek atomik adımda artar ve pencere bitince kendiliğinden silinir. Anahtar `samedesk:rl:<kapsam>:<pencere>:<SHA-256>`:
IP ve e-posta Redis'e açık yazılmaz. Redis yoksa ya da cevap vermezse (komut sınırı 250 ms, `app.redis.timeout-ms`)
istek **bellekteki sayaçla** sayılır ve Redis 10 sn (`app.redis.retry-seconds`) sorulmaz: sınır kalkmaz, kimse
beklemez, yalnız o süre sunucu başına sayılır. `REDIS_URL` boşsa (varsayılan) sayaç yalnız bellektedir: tek sunucu
için yeterli, yeniden başlatınca sıfırlanır. Redis'te kalıcı veri yok: puan ve tekilleştirme PostgreSQL'de kalır.
İkinci sunucu açmadan önce istek sınırı dışında kalanlar: STOMP broker bellek içi (`enableSimpleBroker`; bir sunucuya
bağlı kişi diğerinin yayınını almaz, broker relay gerekir), `@Scheduled` işlerin kilidi yok (çoğu idempotent ama
iki kez çalışır; ShedLock gibi), GitHub kurulum/ETag/App token önbellekleri ve STOMP erişim önbelleği sunucu başına.
Proxy arkasında IP `X-Forwarded-For` başlığından **sondan** sayılarak okunur: güvenilir proxy'ler
listenin sonuna ekler, istemcinin yazdığı değerler solda kalır ve okunmaz. Render'da iki proxy var
(Cloudflare istemciyi, Render'ın dengeleyicisi Cloudflare kenar adresini ekler), bu yüzden istemci sondan
ikinci adrestir (`RATE_LIMIT_TRUSTED_PROXIES=2`). Başlıkta bundan az adres varsa TCP adresi kullanılır.
Sahte `X-Forwarded-For` göndermek sınırı aşmaz.

Login'de ayrıca **e-posta başına** iki sınır var: aynı e-posta ve aynı IP'den 15 dakikada 10 deneme
(`RATE_LIMIT_LOGIN_PER_EMAIL`, `0` = kapalı) ve aynı e-postaya bütün IP'lerden toplam 100
(`RATE_LIMIT_LOGIN_PER_EMAIL_ALL_IPS`). Kayıtlı ve kayıtsız e-posta aynı `429 RATE_LIMITED` cevabını
aynı sayıda denemeden sonra alır; e-posta varlığı sızmaz. Biri bilerek yanlış şifre girerse yalnız kendi
adresinden kilitlenir; sahibini kilitlemek için birçok adresten 100 deneme gerekir.

Deploy sonrası doğrulama (Render davranışı değişirse sayı yanlış kalır): login'e 11 kez, her seferinde
farklı sahte `X-Forwarded-For` ile istek at. 11. istek `429` dönmeli. Dönmüyorsa Render başlığa
beklenenden az ekliyor demektir; sayıyı ya da başlığı (`CF-Connecting-IP`, sayı `1`) değiştir.

### Girdi boyutu sınırları

Metin alanlarının üst sınırı var: e-posta 254, giriş şifresi 128 (kayıtta 8-72), refresh token 128, davet kodu 32,
sayaç `preset` 20. Aşılırsa 400 `VALIDATION_ERROR`. GitHub webhook gövdesi en çok 5 MB'tır (`app.github.webhook-max-bytes`);
fazlası imza denetiminden önce 413 alır ve bellekte 5 MB'tan fazlası okunmaz. Diğer bütün `/api`
istek gövdeleri en çok 128 KB'tır (`app.http.max-body-bytes`, `BodyLimitFilter`): uzunluğu bildirilen gövde okunmadan,
parça parça gönderilen gövde sınırı geçtiği anda 413 `PAYLOAD_TOO_LARGE` alır.

### E-posta

Şifre sıfırlama, e-posta doğrulama ve e-posta değiştirme e-posta gönderir (`mail/` paketi). Sağlayıcı `MailSender`
arayüzünün arkasındadır: `ResendMailSender` Resend'in HTTP API'sine (`POST /emails`) Spring'in `RestClient`'ı ile
yazar, ek kütüphane yoktur; `LogMailSender` e-postayı (bağlantısıyla) loga yazar, yalnız yerel geliştirme ve testler
içindir. Servisler `Mailer`'ı kullanır: e-posta veritabanı commit'inden sonra ve arka plandaki tek bir iş
parçacığında gider, istek sağlayıcıyı beklemez (yanıt süresi e-posta gidip gitmemesine göre değişmez). Gönderilemeyen
e-posta loglanır ve düşer, yeniden denenmez (kullanıcı yeniden ister). Bağlantılardaki tek kullanımlık token URL'nin
`#token=` kısmındadır: tarayıcı bu kısmı sunucuya ve `Referer` başlığına koymaz.

| `MAIL_PROVIDER` | Davranış |
|---|---|
| `resend` | Gerçek gönderim. `RESEND_API_KEY`, `MAIL_FROM`, `APP_URL` eksikse uygulama açılmaz |
| `log` | Yerel varsayılan. Gönderim yok, e-posta loga yazılır. `prod` profilinde açılmaz (bağlantılar loga düşerdi) |
| `none` | `prod` varsayılanı. E-posta kapalı: e-posta gönderen uçlar 503 `MAIL_DISABLED` döner, e-posta doğrulaması şart koşulmaz |

Karar: sunucuda anahtar yoksa uygulama yine açılır ama e-posta özellikleri kapalı kalır (`none`); `resend` seçilip
anahtar unutulursa açılmaz. Böylece e-posta kurulmadan deploy bozulmaz, yanlış kurulum da sessiz kalmaz.

### GitHub commit bonusu

İsteğe bağlı. Değişkenler boşsa uygulama yine açılır: bağlama `409 GITHUB_NOT_CONFIGURED`, webhook `403`
döner. Gizli değerler (client secret, webhook secret, private key) **yalnızca ortam değişkeninden** gelir;
repoya, `application*.yml`'ye ya da Bruno ortamına yazılmaz.
Canlı kurulum, doğrulama, izleme ve secret değişimi: [GITHUB_WEBHOOK_OPS.md](GITHUB_WEBHOOK_OPS.md).

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `GITHUB_CLIENT_ID` | boş | GitHub App'in Client ID'si (kullanıcı yetkilendirmesi) |
| `GITHUB_CLIENT_SECRET` | boş | GitHub App'in client secret'ı. **Gizli** |
| `GITHUB_WEBHOOK_SECRET` | boş | App'in webhook secret'ı; `X-Hub-Signature-256` bununla doğrulanır. Boşsa webhook reddedilir. **Gizli** |
| `GITHUB_APP_ID` | boş | App ID (sayı). Private key ile birlikte commit ayrıntısı okunur (merge mi, kaç satır) |
| `GITHUB_APP_PRIVATE_KEY` | boş | App'in private key'i: PEM, tek satırda `\n` kaçışlı PEM ya da PEM'in base64'ü. Hatalıysa uygulama açılmaz. Boşsa yalnızca push gövdesi kontrol edilir (en az bir dosya değişmiş olmalı). **Gizli** |
| `GITHUB_APP_SLUG` | boş | App'in URL adı; "repolarına kur" bağlantısı için |
| `GITHUB_CALLBACK_URL` | `http://localhost:5173/github-baglandi` | Frontend dönüş sayfası; App'teki Callback URL ile aynı olmalı (`prod`'da varsayılan yok) |
| `GITHUB_DEV_MODE` | `true` (yerel) | App olmadan deneme: sahte hesap bağlanır, `POST /api/v1/integrations/github/dev/push` push gibi sayılır. `prod` profilinde her zaman `false` |
| `GITHUB_TOKEN_KEY` | boş (yerel) | Geç kredi için saklanan GitHub kullanıcı token'larını şifreleyen anahtar (AES-GCM). `prod`'da GitHub bağlama açıksa **zorunlu**, en az 32 bayt ve `JWT_SECRET`'tan farklı; yoksa uygulama açılmaz. Yerelde boşsa `JWT_SECRET`'tan türetilir. Ayrıştırmadan önce türetilmiş anahtarla saklanan token'lar okunmaya devam eder. **Gizli** |
| `GITHUB_TOKEN_KEYS_PREVIOUS` | boş | Anahtar döndürmede eski `GITHUB_TOKEN_KEY` değer(ler)i, virgülle. Yalnızca okumak için; yeni değerler hep güncel anahtarla yazılır. Ayrıntı: `GITHUB_WEBHOOK_OPS.md` → "Secret döndürme". **Gizli** |
| `GITHUB_EVENTS_ENABLED` | `true` | Geç commit kredisi (aşağıda). Yalnızca gerçek bağlama (client id/secret) varken çalışır; dev modunda kapalıdır |

**GitHub App kurulumu** (GitHub → Settings → Developer settings → GitHub Apps → New):

1. Callback URL: `https://<frontend>/github-baglandi`. "Request user authorization (OAuth) during installation" kapalı kalabilir.
2. Webhook: aktif, URL `https://<backend>/api/v1/integrations/github/webhook`, content type `application/json`, güçlü bir secret (`openssl rand -hex 32`).
3. İzinler: Repository → **Contents: Read-only** (commit ayrıntısı için). Olaylar: **Push**.
4. Private key üret, `GITHUB_APP_PRIVATE_KEY` olarak ortam değişkenine koy; dosyayı repoya koyma.
5. Kullanıcılar App'i commit attıkları repolara kurar (hesap sayfasındaki "Uygulamayı repolarına kur").

**Kurallar** (`app.github.commit`, hepsi sunucuda): commit yalnızca yarışlı ve commit bonuslu bir odada,
kişi `FOCUS` durumundayken ya da odağı bittikten sonraki 10 dk içinde push edilirse sayılır. Zaman,
webhook'un sunucuya geldiği andır (commit tarihi elle değiştirilebilir); geç kredide GitHub'ın push'u kaydettiği an. Aynı SHA bir kez sayılır
(`github_commit_credits` birincil anahtarı). 5 dk'da en fazla 1, günde en fazla 100 commit; her biri 5
puan. Merge, bot (`[bot]`) ve dosya değiştirmeyen commit sayılmaz; private key varsa birden çok ebeveynli
(merge) ya da 3 satırdan az değişiklikli commit de sayılmaz. Push'u yapan (`sender`) ve commit'in yazarı
bağlı GitHub hesabı olmalı.

**Geç commit kredisi** (`app.github.events`): webhook yalnızca App'in kurulu olduğu repolardan gelir. Ekip
arkadaşının ya da organizasyonun App kurulu olmayan reposuna yapılan push'lar, kullanıcının bağlarken verdiği
GitHub App kullanıcı token'ıyla (`github_tokens`, şifreli; 8 saatte bir refresh token ile yenilenir)
`GET /users/{login}/events` içinden bulunur ve push zamanına göre aynı kurallarla sayılır. Odak zamanı
`focus_spans`'ten (commit bonuslu odalarda sayılan odak dilimleri, 2 gün saklanır) okunur; herkese açık odada
o ziyaret hâlâ açık olmalı (çıkınca puan silinir), davetli odada kişi hâlâ üye olmalı. Okuma: son 6 saatte
commit bonuslu odada odaklanan kişiler, kişi başına GitHub'ın `X-Poll-Interval` süresinde (genelde 60 sn) bir,
ETag ile (değişiklik yoksa 304, rate limit harcamaz). Events API 2025-10-07'den beri push'un commit listesini
vermez; commit'ler compare (`before...head`) ve commit ayrıntısı uçlarıyla okunur. GitHub'ın etkinlik akışı 30 sn
ile birkaç saat arası gecikebilir. **Sınır:** App "Events" hesap iznine sahip olmadığı ve token yalnızca App'in
kurulu olduğu gizli repoları görebildiği için gizli repolardaki push'lar bu yoldan sayılmaz (onlar App
kurulursa webhook'la gelir). Bu özellikten önce bağlanmış hesapların token'ı yoktur: geç kredi için GitHub'ı bir
kez yeniden bağlamaları gerekir. Geç kredi mümkünse (`lateCredit`) commit bonuslu odaya App kurulu olmadan da
girilir.

## Docker image

```bash
docker build -t samedesk-backend backend
docker run --rm -p 8080:8080 \
  -e DB_URL=jdbc:postgresql://host.docker.internal:5433/samedesk -e DB_USER=samedesk -e DB_PASSWORD=samedesk \
  -e JWT_SECRET=$(openssl rand -hex 32) -e CORS_ORIGINS=http://localhost:5173 \
  samedesk-backend
```

- Image `prod` profiliyle açılır. Bu yüzden yukarıdaki değişkenlerin hepsi verilmelidir.
- `PORT` verilirse o porttan dinler (Render bunu kendisi verir).
- JVM ayarları küçük makine için Dockerfile'da hazır. Sunucuda `JAVA_TOOL_OPTIONS` girilirse
  bu ayarların **hepsinin yerine geçer**. Gerek yoksa girme.
- Yerelde `--memory 512m --cpus 0.1` ile ölçüldü: açılış yaklaşık 2 dakika, bellek yaklaşık 250 MB.
- Taban image'lar hem amd64 hem arm64 destekler.

## Paket yapısı

Paketler özelliğe göre ayrılır, her özelliğin içinde katmanlar bulunur:

```
com.samedesk.backend
├── common/
│   ├── config/      Clock, CORS
│   ├── ratelimit/   Auth uçlarına IP başına, login'e e-posta başına istek sınırı (429 RATE_LIMITED)
│   └── error/       GlobalExceptionHandler, NotFoundException, BusinessRuleException, UnauthorizedException (401), ServiceUnavailableException (503)
├── realtime/        oda ve kişisel olay yayıncıları, STOMP yetkisi, presence ve bağlantı heartbeat'i (D)
├── ping/            H1 örneği: Controller → Service → DTO
├── auth/            H2: kayıt, giriş, JWT, refresh token, güvenlik ayarı
├── user/            H2: User entity, UserRepository, UserResponse
├── room/            H3: oda, üyelik ve roller, RoomAccessChecker. H4: oturumlar (room_sessions), ayrılma
├── timer/           H5: kişisel pomodoro sayacı (timer_states), komutlar ve olaylar
├── point/           H6: puan servisi (point_events), toplam ve geçmiş uçları
├── github/          GitHub commit bonusu: hesap bağlama, imzalı push webhook'u, commit kuralları
├── moderation/      kişi engelleme (user_blocks) ve şikâyet (user_reports)
├── mail/            e-posta: MailSender (Resend HTTP API ya da log), Mailer (commit sonrası, arka planda)
├── account/         hesap yaşam döngüsü: e-posta bağlantı token'ları, şifre sıfırlama/değiştirme, e-posta doğrulama ve değiştirme, hesap silme, veri dışa aktarma
└── ...
```

Her özellik paketi aynı kalıbı izler:

| Dosya | Katman | Kural |
|---|---|---|
| `XController` | Controller | HTTP alır, DTO döner. İş kuralı içermez |
| `XService` | Service | **Tüm iş kuralları burada.** HTTP bilmez |
| `XRepository` | Repository | `JpaRepository` arayüzü |
| `X` | Entity | Tabloyu temsil eder. API'den asla dönmez |
| `dto/` | DTO | API giriş/çıkış modelleri (`record`) |

## Kurallar

1. **Önce sözleşme.** Yeni uç önce `contracts/openapi.yaml` dosyasına yazılır ve PR açılır. Sunucu aynı dosyayı `GET /api/v1/docs/openapi.yaml` ile verir (springdoc yok, bağımlılık eklenmedi); jar'a `src/main/resources/openapi/openapi.yaml` kopyası girer çünkü Docker derlemesi yalnız `backend/` klasörünü görür. Sözleşmeyi değiştirince `cp ../contracts/openapi.yaml src/main/resources/openapi/openapi.yaml` çalıştır; unutulursa `OpenApiCopyTest` kırılır.
2. **Zaman için `Clock`.** Servislerde `Instant.now()` kullanılmaz, `Clock` enjekte edilir. Böylece testlerde zaman sabitlenebilir.
3. **Hatalar fırlatılır.** Servis `NotFoundException` (404) ya da `BusinessRuleException("ROOM_FULL", ...)` (409) fırlatır. JSON gövdesini `GlobalExceptionHandler` üretir. Spring MVC'nin kendi hataları (bozuk JSON `MALFORMED_REQUEST`, yanlış tip/eksik parametre `VALIDATION_ERROR`, 405, 415, bilinmeyen yol) ve beklenmeyen hatalar (500 `INTERNAL_ERROR`, ayrıntısız; stack trace logda) da aynı gövdeyle ve `code` alanıyla döner. Kod listesi: `contracts/openapi.yaml` → `ErrorResponse`.
4. **Şema = Flyway.** Tablolar yalnızca `db/migration/V<n>__aciklama.sql` dosyalarıyla değişir. Main'e giren migration dosyası bir daha düzenlenmez.
5. **Gerçek zamanlı yayın:** Oda olayları `RoomEventPublisher`, kişisel sayaç olayları `UserEventPublisher` üzerinden, veritabanı commit'inden sonra gönderilir.
6. **Her servis** birim testi ve bir Bruno isteğiyle gelir.

## Testler

`*IntegrationTest` sınıfları uygulamanın tamamını Testcontainers ile açılan geçici bir PostgreSQL 16.15 üzerinde çalıştırır (Flyway migration'ları dahil). Docker çalışmıyorsa bu sınıflar atlanır, diğer testler yine çalışır; CI'da Docker vardır, orada her zaman koşar. Testler veritabanını temizlemez, her test kendi kullanıcı ve odasını açar.

Canlı ortamda hata takibi için API yanıtlarına `X-Request-ID` eklenir; prod logları JSON formatındadır. Alanlar, kapsam ve doğrulama adımları: [OPERATIONS.md](OPERATIONS.md).

Uygulamanın canlı olması ve veritabanıyla istek karşılamaya hazır olması ayrı sağlık uçlarından izlenir. Yapılandırma ve geçici veritabanıyla kesinti/kurtarma denemesi: [HEALTH_CHECKS.md](HEALTH_CHECKS.md).

Çalışan backend paketinin sürümü ve commit kimliği `/actuator/info` üzerinden okunur. Paketleme, yayın kontrolü ve geri dönüş adımları: [RELEASES.md](RELEASES.md).

50 kişilik gerçek zamanlı bağlantı testi, bellek/CPU sınırları olan geçici Docker ortamını tek komutla kurar ve kaynak kullanım raporu üretir: [CAPACITY_TEST.md](CAPACITY_TEST.md).

STOMP bağlantısında sunucu varsayılan 10 saniyelik heartbeat aralığı ilan eder (`app.websocket.heartbeat-ms`). İstemci de heartbeat desteğini ilan etmelidir; `0,0` kullanan istemcilerde bu kontrol devreye girmez. Bu, REST oda oturumunun heartbeat'inden ayrıdır ve kullanıcının çalışma/puan durumunu değiştirmez. Her giden mesajda alıcının odaya erişimi için veritabanına gidilmez: olumlu sonuç `app.websocket.access-cache-seconds` (10 sn) hatırlanır, üyelik değişince (`MEMBER_LEFT`, `ROOM_DELETED`) oda için silinir (R35). Bir bağlantı en çok 50 abonelik, bir kişi en çok 20 açık bağlantı tutabilir (`StompRoomAccess`); fazlası `FORBIDDEN` alır. Bir kişi bütün bağlantılarından dakikada en çok 120 çerçeve gönderebilir (heartbeat sayılmaz; `app.websocket.frames-per-minute`, `WEBSOCKET_FRAMES_PER_MINUTE`), fazlası `ERROR RATE_LIMITED` alır ve bağlantı kapanır. Gelen mesaj en çok 16 KB; gelen ve giden kanalların kuyrukları sınırlı (1000 / 10000; Spring'in varsayılanı sınırsız), yavaş istemci 512 KB birikince ya da bir gönderim 10 sn sürünce düşer (`StompConfig`, `app.websocket.*`). Bağlantı ayrıntıları ve frontend yeniden bağlantı adımları: [STOMP sözleşmesi](../contracts/stomp-messages.md#bağlantı-sağlığı-ve-yeniden-bağlantı).

| Test | Ne kontrol eder | Gerekenler |
|---|---|---|
| `ContractIntegrationTest` | Sözleşme testi (R33): `contracts/openapi.yaml` ayrıştırılır; her `/api` ucu sözleşmede ve her sözleşme işlemi controller'da var mı, her şema DTO record'unun alanlarıyla (ad olarak) aynı mı. Değer/tip doğrulamaz. Springdoc yok: sözleşme elle yazılır, bu test sapmayı yakalar (Y1'in üretilmiş belge kısmı yapılmadı) | Docker |
| `SecurityMatrixIntegrationTest` | Gerçek güvenlik zinciri: her `/api` ucu tokensız ve sahte tokenla 401, yalnız listedeki uçlar açık; actuator yalnız `health`, `info` ve token korumalı `prometheus` | Docker (Testcontainers, PostgreSQL 16) |
| `RepositoryIntegrationTest` | Native SQL ve kısıtlar: yarış upsert'i (20 eşzamanlı istek), odak aralığı uzatma, `closeStale`, kişi başına tek açık oturum (V14), silinmiş odanın gizlenmesi (V15) | Docker |
| `RoomFlowIntegrationTest` | Uçtan uca: kayıt, özel oda, davet kodu, giriş, heartbeat, FOCUS, çıkış, silme | Docker |
| `AccountDeletionIntegrationTest` | Hesap silme: odalardan çıkış, kendi odasının silinmesi, kişisel satırların silinmesi, anonim satır, token'ların bitmesi, adresin yeniden kullanılması | Docker |
| `ModerationIntegrationTest` | Engelleme (tekrar, kendini, kaldırma, listelerde gizlenen metin, iki yönde kapalı profil, koltuk ve sayı aynı) ve şikâyet (doğrulama, tek açık şikâyet, günlük sınır), dışa aktarma, saklama, hesap silme | Docker |
| `AccountExportIntegrationTest` | Veri dışa aktarma: bölümler dolu, dosya olarak iner, gizli değer yok | Docker |
| `AccountChangesIntegrationTest` | Kullanıcı adı kontrolü (herkese açık) ve değiştirme; e-posta değiştirme yalnız yeni adrese giden bağlantıyla | Docker |
| `EmailVerificationIntegrationTest` | Kayıtta doğrulama bağlantısı, doğrulama tek kullanım, yeniden gönderince eski bağlantı geçersiz | Docker |
| `PasswordIntegrationTest` | Şifre sıfırlama (kayıtlı/kayıtsız aynı yanıt, yalnız özet saklanır, tek kullanım, bütün oturumlar kapanır) ve değiştirme | Docker |
| `AuthSessionsIntegrationTest` | Cihaz listesi (etiket, `current`), tek cihazdan çıkış, diğerlerinden çıkış, refresh'in aynı oturumda kalması, logout'un access token'ı da bitirmesi | Docker |
| `SignOutEverywhereIntegrationTest` | "Her yerden çık" sonrası bütün access ve refresh token'lar 401, başka hesap etkilenmez | Docker |
| `PingServiceTest` | İş kuralı (saf birim testi) | Hiçbir şey |
| `PingControllerTest` | HTTP sözleşmesi (yol, durum kodu, JSON alanları) | Hiçbir şey (`@WebMvcTest`, veritabanı yok) |
| `ApiDocsControllerTest`, `ApiDocsDisabledTest`, `OpenApiCopyTest` | Sözleşme dosyası tokensız servis edilir, kapatılınca 404; jar'daki kopya `contracts/openapi.yaml` ile aynı olmalı | Hiçbir şey |
| `TokenServiceTest` | JWT alanları, refresh token döndürme ve yeniden kullanım algılama | Hiçbir şey (repository sahte) |
| `TokenVersionsTest` | Token sürümü kontrolü: önbellek, `forget` ile anında iptal, silinmiş hesap | Hiçbir şey (repository sahte) |
| `AccountTokenServiceTest`, `PasswordServiceTest` | E-posta bağlantı token'ı (özet, tek kullanım, süre, amaç); şifre sıfırlama/değiştirme kuralları, adres başına e-posta sınırı | Hiçbir şey |
| `EmailChangeServiceTest`, `UserServiceTest` | E-posta değiştirme (şifre, aynı/alınmış adres, iki e-posta, onay) ve kullanıcı adı değiştirme/uygunluk | Hiçbir şey |
| `EmailVerificationServiceTest`, `EmailVerificationGateTest` | Doğrulama bağlantısı, eski adrese giden bağlantının reddi, yeniden gönderme sınırı; doğrulanmamış hesabın engellenmesi ve e-posta kapalıyken serbest kalması | Hiçbir şey |
| `MailConfigTest`, `MailerTest`, `ResendMailSenderTest` | Sağlayıcı seçimi ve eksik ayarda açılmama, `log`'un `prod`'da reddi, arka planda gönderim, Resend isteğinin biçimi | Hiçbir şey (Resend yerine yerel HTTP sunucusu) |
| `AuthServiceTest` | Kayıt/giriş iş kuralları (e-posta küçük harf, tekrar eden kayıt, 72 bayt sınırı) | Hiçbir şey |
| `AuthControllerTest` | Auth uçlarının durum kodu ve JSON alanları | Hiçbir şey (standalone MockMvc) |

## Kimlik doğrulama (H2)

- Korumalı uçlara `Authorization: Bearer <accessToken>` başlığı ile istek atılır. Token URL'ye yazılmaz.
- **Access token:** JWT, HS256, 15 dakika. İçinde `sub` (kullanıcı id), `username`, `jti`, `iss`, `iat`, `exp`, `ver` var. Rol yok; oda rolleri veritabanından okunur.
- **Token iptali (`token_version`, V17):** `ver`, token verildiği andaki `users.token_version` değeridir. `JwtDecoder` imza, süre ve `iss`'ten sonra bu değeri hesabın güncel değeriyle karşılaştırır (`TokenVersions`, 30 sn bellek önbelleği; artıran kod önbelleği hemen ve commit sonrası siler, tek sunucuda iptal anında etkilidir). STOMP bağlantısı her çerçevede ve her teslimde aynı kontrolü yapar. Değeri `POST /auth/logout-all` ("her yerden çık"), çalıntı refresh token algılanması ve sonraki hesap işleri (şifre değişikliği, hesap silme) artırır; refresh token'lar da birlikte iptal edilir (`TokenService.signOutEverywhere`). `ver` taşımayan eski token'lar 0 sayılır.
- **Cihazlar (oturumlar, V21 `auth_sessions`):** Her giriş (register, login) bir oturum açar: bir cihaz. Access token oturum id'sini `sid` claim'inde taşır, refresh aynı oturumla devam eder (`refresh_tokens.session_id`). Cihaz adı User-Agent'tan kısa etiket olarak çıkarılır ("Chrome · Windows", `DeviceLabels`); ham header ve IP saklanmaz. `GET /auth/sessions` canlı oturumları (`current` bu cihaz), `DELETE /auth/sessions/{id}` bir cihazı, `POST /auth/sessions/revoke-others` bu cihaz dışındakileri kapatır: refresh token'ları iptal olur, access token ve STOMP bağlantısı `AuthSessionService.isActive` kontrolüyle hemen durur (30 sn önbellek, kapatan kod önbelleği hemen siler). Logout da oturumunu kapatır. V21 öncesi kullanılabilir her refresh token kendi oturumu olarak taşınır (cihaz "Bilinmeyen cihaz"); `sid` taşımayan eski access token'lar yalnız `ver` ile denetlenir. Süresi dolan ya da kapanan oturumlar refresh token temizliğiyle birlikte silinir.
- **Refresh token:** rastgele, 14 gün, **tek kullanımlık**. Veritabanında yalnızca SHA-256 özeti durur. Kullanılmış bir token tekrar gelirse kullanıcı her yerden çıkarılır (tüm refresh token'ları iptal, token sürümü artar); istisna: ilk kullanımdan sonraki 10 saniye içinde (`app.jwt.refresh-reuse-grace-seconds`, iki sekmenin aynı anda yenilemesi) gelen ikinci istek yalnız 401 alır, hiçbir şey iptal edilmez. Süresi dolalı 24 saatten fazla olan satırları saatlik `RefreshTokenCleanup` siler (`app.jwt.refresh-cleanup-grace-hours`, V16 `expires_at` index'i); süresi dolmamış kullanılmış token'lar yeniden kullanım algılaması için kalır.
- Herkese açık uçlar: `ping`, `docs/openapi.yaml`, `auth/register`, `auth/login`, `auth/refresh`, `auth/logout`, `auth/password/forgot`, `auth/password/reset`, `auth/email/verify`, `GET users/username-availability`, `actuator/health`. `actuator/prometheus` kullanıcı JWT'siyle değil `METRICS_TOKEN` ile açılır (boşsa 404; bkz. [OPERATIONS.md](OPERATIONS.md) "Metrikler ve alarm"). Gerisi token ister.
- `JwtDecoder` bean'i ortaktır. STOMP CONNECT kontrolü (D) aynı bean'i enjekte edip `Authorization` başlığındaki token'ı doğrular.
- Bruno: `bruno/auth/` altında sırayla Register → Login → Me → Refresh → Logout. Token'lar ortam değişkenine otomatik yazılır. `LogoutAll` her yerden çıkarır (sonra yeniden Login gerekir). `ListSessions` → `RevokeSession` bir cihazı, `RevokeOtherSessions` diğerlerini kapatır.
| `RoomServiceTest` | Oda kuralları: varsayılanlar, özel oda gizleme, davet kodu, doluluk, tekrar katılma | Hiçbir şey |
| `RoomControllerTest` | Oda uçlarının durum kodu ve JSON alanları (leave dahil) | Hiçbir şey (standalone MockMvc) |
| `RoomSessionServiceTest` | Oturum kuralları: girme, tekrar girme, heartbeat, çıkma, odadakiler, zaman aşımı | Hiçbir şey |
| `RoomSessionControllerTest` | Oturum uçlarının durum kodu ve JSON alanları | Hiçbir şey (standalone MockMvc) |
| `RoomSessionSweeperTest`, `RoomSessionTest` | Zaman aşımı temizleyicisi ve oturum nesnesinin kuralları | Hiçbir şey |
| `RoomSessionStaleTest` | Bayat oturumun temizleyiciyi beklemeden kapanması (aradaki süre sayılmaz) ve kesintisiz odak üst sınırı | Hiçbir şey |
| `AfterCommitTest` | Olay yalnızca commit'ten sonra çıkar, geri alınırsa çıkmaz | Hiçbir şey |
| `TimerStateTest` | Sayaç kuralları: başlat, duraklat, devam, atla, sıfırla, ön ayar, süre dolunca geçiş | Hiçbir şey |
| `TimerServiceTest` | Tekrar eden komut, eski sürüm, olayın yalnızca açık oturumlu odalara ve commit'ten sonra gitmesi | Hiçbir şey |
| `TimerControllerTest`, `TimerCommandCleanupTest` | Sayaç uçlarının durum kodu ve JSON alanları, eski komut temizliği | Hiçbir şey (standalone MockMvc) |
| `PointRulesTest` | Puan hesabı: dakika başına puan, blok bonusu, ayar boşken davranış | Hiçbir şey |
| `PointServiceTest` | Puan yazma (uygunluk, tekrar, sıfır puan), özet ve "bugün" sınırı, geçmiş sayfalama | Hiçbir şey |
| `PointControllerTest`, `RoomSessionPointEligibilityTest` | Puan uçlarının durum kodu ve JSON alanları, odada olma kontrolü | Hiçbir şey (standalone MockMvc) |

## Hesap (`account/`)

- **E-posta bağlantıları (V18 `account_tokens`):** 32 rastgele bayt, veritabanında yalnız SHA-256 özeti; tek kullanımlık (`used_at`, paralel iki tıklamadan biri kazanır), amaca göre ömür (`app.account.reset-ttl-minutes` 30, `verify-ttl-hours` 24). Aynı amaçla yeni bağlantı istenince eskiler kullanılmış sayılır. Süresi dolalı bir günü geçen satırları saatlik `AccountTokenCleanup` siler. Bağlantı `<APP_URL><sayfa>#token=<token>` biçimindedir; frontend token'ı `#` sonrasından okuyup API'ye gönderir.
- **Şifre sıfırlama:** `POST /auth/password/forgot` kayıtlı ve kayıtsız e-postaya aynı 202'yi döner, e-postayı beklemez. Adres başına saatte en çok 3 bağlantı e-postası (`app.account.mails-per-email-per-hour`); fazlası yine 202 ama e-posta gitmez. `POST /auth/password/reset` token + yeni şifre; token bu arada değişmiş e-posta adresine gönderilmişse geçersizdir (409 `TOKEN_INVALID`). E-posta kapalıysa (`MAIL_PROVIDER=none`) ikisi de 503 `MAIL_DISABLED`. IP başına dakikada 5 ve 10 istek.
- **Şifre değiştirme:** `PUT /users/me/password` mevcut şifreyi ister (yanlış: 409 `WRONG_PASSWORD`); denemeler login'in e-posta başına sınırına sayılır.
- Şifre değişince ya da sıfırlanınca kullanıcı her yerden çıkarılır (`TokenService.signOutEverywhere`: refresh token'lar iptal, token sürümü artar), açık sıfırlama ve e-posta değiştirme bağlantıları kullanılmış sayılır, adresi hesabın e-postasından farklı bir Google hesabı bağlıysa bağ kaldırılır (eski şifreyi bilen biri bağlamış olabilir) ve "şifren değişti" e-postası gider. Değiştirmede yanıt bu cihaz için yeni token çiftidir.
- **E-posta doğrulama (V19 `users.email_verified_at`):** kayıt doğrulama bağlantısı gönderir (`UserRegisteredEvent` → `EmailVerificationService`, 24 saat). `POST /auth/email/verify` token'la adresi doğrular (oturumsuz da çalışır); token gönderildiği adres hâlâ hesabın adresiyse geçerlidir. `POST /users/me/email/verification` yeni bağlantı (doğrulanmışsa 409 `EMAIL_ALREADY_VERIFIED`, adres başına saatte 3'ü geçince 429). Şifreyi e-postadaki bağlantıyla sıfırlamak da adresi doğrular. `UserResponse.emailVerified` durumu gösterir.
- **Doğrulanmamış hesap:** oda oluşturamaz, odaya katılamaz ve giremez, şikâyet gönderemez ve GitHub bağlayamaz (409 `EMAIL_NOT_VERIFIED`, `EmailVerificationGate`). Kural yalnız e-posta açıkken geçerlidir (`MAIL_PROVIDER=none` iken kimse doğrulayamaz, engel yok) ve `EMAIL_VERIFICATION_REQUIRED=false` ile kapanır. Migration öncesi hesaplar doğrulanmamış başlar; bağlantıyı yeniden isteyerek doğrularlar. Yerelde (`log`) de kural açıktır: bağlantı backend logundadır. Entegrasyon testlerinde kapalıdır (`PostgresIntegrationTest`).
- **Profil (Y8, V29):** `GET/PUT /users/me/profile`: görünen ad (`users.display_name`, 40 görünen karakter), hakkımda (160), vurgu rengi, öne çıkan rozetler (en çok 3), blok sırası ve gizli bloklar, "ne üzerinde çalışıyorum" (`users.working_on`, 60) ve görünürlük (`user_profiles`). PUT yalnız gönderilen alanları değiştirir, `""` temizler; kural dışı değer 409 `INVALID_PROFILE` (`field`). Görünen ad ve çalışma satırı oda üye listesinde, presence anlık görüntüsünde ve `MEMBER_JOINED`/`MEMBER_LEFT` olaylarında gelir; `UserResponse.displayName` oturumdaki kullanıcıda. `GET /users/{username}` başkasının profilini sahibinin görünürlüğüne göre verir: `EVERYONE` giriş yapmış herkes, `ROOMMATES` aynı özel odanın üyeleri ya da şu an aynı odada olanlar, `ONLY_ME` kimse; görmeyen 404 `PROFILE_HIDDEN`, olmayan hesap 404 `USER_NOT_FOUND` (oda uçları da görülmeyene 404 der). E-posta ve görünürlük ayarı başkasına gitmez.
- **Odak geçmişi, rozetler, hedefler (Y9, Y11, V30):** sunucu oda ziyaretlerinden saydığı her odak aralığını (yarışın kullandığı aynı aralıklar, her odada) gün gün `focus_days`'e yazar (`stats/FocusDays`, gün `app.points.day-zone`'a göre). Günün pomodoroları `point_period_totals` (DAY) satırlarından. `GET /users/me/stats?from=&to=` (varsayılan son 182 gün, en çok 400 gün): günler, aralık toplamları, en iyi gün, seri ve tüm zamanlar toplamı. Rozetler (seri, odak saati, pomodoro, hedef, GitHub; eşikler sitedekiyle aynı) profil uçlarında hesaplanır, ulaşılan kademe `user_badges`'a yazılır ve geri gitmez. `GET/PUT /users/me/goals` günlük (30-960) ve haftalık (60-6720) dakika hedefi ve sunucunun saydığı bugünkü / bu haftaki ilerleme. Tarayıcının eski geçmişi yüklenmez (sahtelenebilir); V30 öncesi günler yalnız kredilenmiş pomodoro bloklarının odağıyla geri doldurulur, oda dışı (solo) odak sayılmaz (Y10).
- **Engelleme (`moderation/`, V37 `user_blocks`):** `PUT/DELETE /users/me/blocks/{userId}` (tekrarı 204, kendini 409 `CANNOT_BLOCK_SELF`), `GET /users/me/blocks`. Engelleyen, engellediği kişinin görünen adını ve çalışma satırını `sessions/active`, `race` ve `bans` yanıtlarında boş alır; iki taraf birbirinin profilinde 404 `PROFILE_HIDDEN` görür (kapalı profille aynı, engellendiği anlaşılmaz). Kimse odadan çıkmaz, koltuk ve sayılar değişmez. STOMP mesajları odaya ortak gittiği için orada istemci gizler. Yeni bir uç başkasının serbest metnini verecekse `UserBlockService.blockedBy` ile süzmeli.
- **Şikâyet (`moderation/`, V37 `user_reports`):** `POST /users/{userId}/reports`: neden (`INAPPROPRIATE_TEXT`, `HARASSMENT`, `SPAM`, `OTHER`), isteğe bağlı not (500) ve oda. Aynı kişi hakkında tek açık şikâyet (409 `ALREADY_REPORTED`), kişi başına günde 10 (`REPORTS_PER_DAY`, 429). Okuma ve kapatma yönetim panelinde (`admin/`, V40, [ADMIN_PANEL.md](ADMIN_PANEL.md)).
- **Kullanıcı adı:** `PUT /users/me/username` (kayıttaki kural; başkasının adı, harf büyüklüğü fark etmeden, 409 `USERNAME_TAKEN`; yarışı benzersiz index çözer). `GET /users/username-availability?username=` herkese açık (kayıt formu), IP başına dakikada 30 (`app.rate-limit.read-limits`; okuma uçları için ilk sınır).
- **E-posta değiştirme:** `POST /users/me/email` mevcut şifreyi ister, yeni adrese `EMAIL_CHANGE` bağlantısı (24 saat) ve eski adrese bilgi gider. Değişiklik bağlantının token'ı `POST /auth/email/verify`'a gelince olur (`EmailChangeService.confirm`): yeni adres doğrulanmış sayılır, eski adrese giden sıfırlama/doğrulama bağlantıları geçersiz olur, oturumlar açık kalır, eski adrese "değişti" bilgisi gider. Arada adres başkası tarafından alınmışsa 409 `EMAIL_TAKEN`.
- **Hesap silme (KVKK, V20 `users.deleted_at`):** `POST /users/me/delete` şifreyle (`AccountDeletionService`). Sıra: açık ziyaret kapanır (EXIT), başkalarının davetli odalarından çıkılır (`MEMBER_LEFT`, oradaki yarış satırları gider), sahibi olduğu odalar (devraldıkları dahil) her oda silmedeki gibi yumuşak silinir (`ROOM_DELETED`, başkalarının ziyaret ve skorları kalır; R4). Kişisel satırlar silinir: `point_events`, `point_totals`, `point_period_totals`, `focus_spans`, `github_commit_credits`, `timer_commands`, `timer_states`, `refresh_tokens`, `account_tokens`, `user_preferences`, `user_profiles`, `focus_days`, `user_badges`, `user_goals`, iki yönde `user_blocks` ve `user_reports`, GitHub bağlantısı ve şifreli token'ı. Kullanıcı satırı silinmez, **anonimleşir** (e-posta `deleted-<id>@deleted.invalid`, ad `silinmis_<12 hex>`, şifre özeti ve avatar silinir, token sürümü artar): başkalarının oda, ziyaret ve yarış kayıtları bu satıra bağlı, `ON DELETE CASCADE` onları da silerdi. Geçmiş ziyaretler ve yarış skorları anonim adla kalır. GitHub tarafındaki App yetkisi commit'ten sonra en iyi çabayla iptal edilir (`DELETE /applications/{client_id}/grant`; düz unlink da aynısını yapar, R18). E-posta ve ad hemen yeniden kullanılabilir; `silinmis_` ile başlayan adlar ayrılmıştır. Eski adrese bilgi e-postası gider.
- **Gizli kayıt (R17, V25 `users.registration_pending`):** `REGISTER_PRIVATE=true` (`app.account.private-registration`) ve e-posta açıkken `POST /auth/register` yeni ve kayıtlı adrese aynı `202 {"status":"CHECK_EMAIL"}` döner, token vermez; `EMAIL_TAKEN` hiç gelmez. Yeni adres bekleyen hesap + doğrulama bağlantısı alır ve bağlantı açılana (ya da şifre sıfırlanana) kadar giriş yapamaz: doğru şifreye de `INVALID_CREDENTIALS` (girişten de varlık öğrenilmesin). Kayıtlı adresin sahibine "bu adresle kayıt denendi" e-postası gider (bekleyen hesaba yeni doğrulama bağlantısı); ikisi de adres başına saatte 3 e-posta sınırında. Şifre iki yolda da hash'lenir (süre farkı yok). Kullanıcı adı çakışması yine 409 `USERNAME_TAKEN` (adlar zaten herkese açık). 48 saatte doğrulanmayan bekleyen hesap saklama işinde silinir. Varsayılan kapalı: frontend'in "e-postanı kontrol et" adımı gerekir; kapalıyken eski davranış (201 + token, `EMAIL_TAKEN`).
- **GitHub bağlantısını kaldırma (R18):** `DELETE /integrations/github` bağlantıyı ve şifreli token'ı siler, sonra GitHub'daki App yetkisini de kaldırır (`DELETE /applications/{client_id}/grant`; token önce okunur, ağ çağrıları DB işleminin dışında). GitHub hata verirse loglanır, unlink yine olur. Token'ı olmayan (eski ya da dev) bağlantıda yalnız satır silinir.
- **Saklama süreleri (R44, `retention/`, V26 index'leri):** her gece 03:30 (İstanbul, `app.retention.cron`) `RetentionService` süresi dolan geçmişi 5000'lik parçalarla siler. Varsayılanlar (gün, `0` = süresiz, env ile değişir): puan geçmişi `point_events` 730 (`RETENTION_POINT_EVENTS_DAYS`; toplamlar ve haftalık/aylık/tüm zamanlar sıralaması kalır), günlük sıralama satırları 400, kapanmış oda ziyaretleri ve masa yoklukları 365, oda yarış skorları 400, sayılan commit'ler 400, doğrulanmamış gizli kayıtlar 48 saat, geri bildirim mesajları 365, kişi şikâyetleri 365 (`RETENTION_USER_REPORTS_DAYS`; açık olanlar da), profilin günlük odak özeti `focus_days` 0 = süresiz (`RETENTION_FOCUS_DAYS_DAYS`: takvim, seri ve seviye bundan okunur, satır küçük; kısaltılırsa kazanılmış rozetler `user_badges`'ta kalır), oda dışı odak aralıkları `solo_focus` 400 (`RETENTION_SOLO_FOCUS_DAYS`; süreleri `focus_days`'te kalır, satırlar yalnız çift saymayı önlemek için). Gerekçe: sıralama ve özet için toplamlar yeter; tek tek ziyaret ve olay yalnız yakın geçmiş için (geçmiş ekranı, yarış, itiraz) gerekir. `RETENTION_ENABLED=false` hiçbir şey silmez. Zaten kendi temizliği olanlar: refresh token ve cihaz oturumları, e-posta bağlantıları, sayaç komut kimlikleri (24 saat), `focus_spans` (2 gün), herkese açık odaların günlük yarış satırları. Silinmiş hesabın kişisel satırları silme anında gider. Bu süreler aydınlatma metnine de yazılmalı (frontend).
- **Veri dışa aktarma (KVKK):** `GET /users/me/export` hesap hakkında tutulan her şeyi tek JSON dosyası olarak verir (`AccountExportService`, tek salt okuma transaction'ı, `Content-Disposition: attachment`): profil, sahibi olduğu odalar (silinmişler dahil), üyelikler, oda ziyaretleri, odak aralıkları, puanlar, yarış skorları, sayaç, GitHub bağlantısı, kredilenen commit'ler, tercihler, profil ayarları (`profileSettings`), günlük odak (`focusDays`), rozetler, hedefler, engellediği kişiler (`blockedUsers`) ve gönderdiği şikâyetler (`reportsSent`; hakkındaki şikâyetler ve onu engelleyenler yazılmaz, kimin yaptığını ele verirdi). Şifre özeti, token özetleri ve şifreli GitHub token'ı yoktur. Görünen ad ve çalışma satırı `profile` içinde. Kişi başına satır sayısı küçük olduğu için senkron üretilir. IP başına dakikada 5 (`read-limits`). Yeni tablo eklenirse buraya da eklenmeli (`formatVersion` artar).
- Bruno: `auth/ForgotPassword`, `auth/ResetPassword` (token yerelde backend logundaki e-postadan, `resetToken` ortam değişkeni), `users/ChangePassword`, `auth/VerifyEmail` (`verifyToken`), `users/ResendVerification`, `users/CheckUsername`, `users/ChangeUsername`, `users/ChangeEmail`, `users/ExportMyData`, `users/DeleteAccount` (geri alınamaz; ayrı hesapla).

## Kapsam ve bağımlılık güncellemesi (R34)

- **JaCoCo:** `./mvnw verify` testlerin satır ve dal kapsamını `target/site/jacoco/` altına yazar (`index.html`, `jacoco.xml`, `jacoco.csv`); CI'da `jacoco-coverage-report` artifact'i olarak 14 gün saklanır. **Eşik yok:** kapsam yalnız rapor, düşük diye derleme kırılmaz (kural koymak için önce bir taban ölçmek gerekir; ilk CI raporundan sonra karar verilir).
- **Dependabot:** `.github/dependabot.yml` haftalık (pazartesi, İstanbul saati) Maven (`/backend`), npm (`/frontend`), GitHub Actions ve Docker (`/backend`) için güncelleme PR'ı açar; minor ve patch'ler gruplanır, major'lar ayrı PR olur. Action'lar SHA ile sabit, Dependabot SHA ve sürüm yorumunu birlikte günceller. SAST bu işe dahil değil.

## Odalar (H3)

- **Roller:** `OWNER` (odada tek: odayı oluşturan, sahiplik devredilene kadar) ve `MEMBER`. Roller JWT'de değil, `room_members` tablosunda durur ve her denetimde veritabanından okunur.
- **Sahiplik devri:** `PUT /rooms/{id}/owner` `{userId}` (yalnız sahip). Hedef davetli odanın üyesi ya da açık odada içerideki biri olmalı; eski sahip odada üye olarak kalır. `rooms.owner_id` ve davetli odadaki `OWNER` üyeliği tek transaction'da değişir. Reddedilenler: `TRANSFER_TO_SELF`, `TARGET_ACCOUNT_DELETED`, `TARGET_BANNED`, `MEMBER_NOT_FOUND`, `TARGET_ROOM_LIMIT` (hedef 3 oda sahibi), `OWNER_JOIN_LIMIT` (davetli oda: eski sahip zaten 5 davetli odada üye). Kilit sırası: iki hesabın advisory kilidi (hesap silme de aynısını alır), oda satırı, iki kullanıcı satırı. Ortak sayaç komutu oda satırını paylaşımlı kilitler, devirle yarışamaz. Migration yok. Testler: `RoomOwnershipTransferTest`, `RoomOwnershipTransferIntegrationTest`.
- **Görünürlük:** `PUBLIC` odalar listelenir, `PRIVATE` odalar listelenmez ve davet kodu ister. Üye olmayan biri için özel oda "yok" gibi görünür (404 `ROOM_NOT_FOUND`).
- **Liste sayfalama (R36):** `GET /rooms?scope=PUBLIC&page&size` en yeniden eskiye sayfalar (`size` 1-100, varsayılan 100; `page` 0'dan). Gövde düz dizi olarak kalır, böylece mevcut istemci bozulmaz; konum `X-Total-Count`, `X-Page`, `X-Page-Size` başlıklarında (CORS ile açık). 100'den fazla herkese açık oda olunca istemci `X-Total-Count`'a bakıp sonraki sayfaları istemelidir. `scope=MINE` sayfalanmaz.
- **Oda arama ve filtre (Y5):** aynı uçta, yalnız `scope=PUBLIC` için, hepsi isteğe bağlı: `q` (ad içinde geçen metin, büyük/küçük harf fark etmez, `%` ve `_` düz karakterdir), `available=true` (boş koltuğu olan odalar: içerideki kişi < `maxMembers`), `race=true|false` (yarışlı / yarışsız), `sort=NEWEST|POPULAR` (varsayılan en yeni; `POPULAR` içinde en çok kişi olan önce). `X-Total-Count` eşleşen odaları sayar. Ad araması indekssiz `LIKE`; herkese açık oda sayısı küçükken yeterli, binlerce olursa `pg_trgm` indeksi eklenir.
- **Kapasite:** `maxMembers` 2 ile 10 arası, varsayılan 8. Dolu odaya katılmak 409 `ROOM_FULL` verir. Son koltuk iki kişiye birden verilmesin diye oda satırı kilitlenir.
- **Olay:** İlk katılmada `RoomEventPublisher` ile `MEMBER_JOINED` yayınlanır. Gövde: `{roomId, userId, username, role}`.
- **`RoomAccessChecker`:** `isMember(userId, roomId)` ve `roleOf(userId, roomId)`. D'nin STOMP SUBSCRIBE/SEND denetimi bunu çağırır. Üyelik kuralının tek sahibi budur.
- Bruno: `bruno/rooms/` altında. Önce `auth/Login` çalıştır. `JoinRoomByCode` ve `DeleteRoom` da buradadır; `DeleteRoom` en son çalıştırılır. Avatar için `bruno/users/ChangeAvatar`, GitHub için `bruno/github/` altında `UnlinkGithub` ve `Webhook` (ortamda `webhookSecret` doluysa imzalı ping gönderir).

## Oturumlar ve ayrılma (H4)

- **Üyelik ile oturum farklıdır.** Üyelik (`room_members`) odaya ait olmaktır. Oturum (`room_sessions`) şu an odanın içinde olmaktır. Oturuma yalnızca üyeler girebilir.
- **Uçlar:** `POST /rooms/{id}/sessions` (gir), `POST /rooms/{id}/sessions/current/heartbeat` (canlı tut), `DELETE /rooms/{id}/sessions/current` (çık), `GET /rooms/{id}/sessions/active` (odadakiler), `POST /rooms/{id}/leave` (üyelikten ayrıl).
- **Tekrar girme zararsız:** Açık oturumun varsa yeni satır açılmaz, aynı oturum döner. Bir odada en fazla bir açık oturum olur (veritabanı da bunu zorlar).
- **Aynı anda tek oda:** Bir odaya girmek kişinin başka odalardaki açık oturumunu önce kapatır: `MOVED` (son odak süresi yarışa yazılır; çıkıştan farklı olarak herkese açık yarış odasındaki puan silinmez, `app.race.reconnect-grace-seconds` (300) içinde dönen kaldığı yerden devam eder, sonra dönen sıfırdan başlar; uzaktayken sıralamada görünmez), bağlantısı zaten kopmuş olan `TIMEOUT` olarak son heartbeat'te kapanır. Böylece aynı odak süresi birden çok odanın yarışına yazılmaz. Eski odanın heartbeat ve durum değişikliği, kişi yeni odada durdukça (oradaki oturumu açık ve bayat değil) 404 yerine 409 `SESSION_MOVED` döner (`roomId` = şu an içinde olduğu oda): istemci kendiliğinden yeniden girmez, yoksa iki sekme birbirini sırayla çıkarırdı; frontend odada "Başka bir odaya geçtin." notu ve "Buraya dön" düğmesi gösterir. Bilerek çıkış (`DELETE`) herkese açık yarış puanını yine siler. Veritabanı da kişi başına tek açık oturumu zorlar (V14, `room_sessions_one_open_per_user_key`); aynı anda iki farklı odaya giriş yarışırsa ikincisi 409 `SESSION_CONFLICT` alır, istemci tekrar dener.
- **Zaman aşımı:** 60 saniye heartbeat gelmezse arka plan işi oturumu `TIMEOUT` ile kapatır. `ended_at` son heartbeat anı olur, kopuk geçen süre sayılmaz. Değer `app.room-sessions.timeout-seconds` (ortam değişkeni `ROOM_SESSION_TIMEOUT_SECONDS`). Bu değer D'nin gerçek zamanlı tarafıyla ortaktır, yalnızca D ile birlikte değiştir. Temizleyici 15 saniyede bir çalışır.
- **Bayat oturum temizleyiciyi beklemez:** Son heartbeat'i zaman aşımından eski açık bir oturum (sunucu uyurken ya da yeniden başlarken temizleyici çalışamadı) her çağrıda önce aynı kuralla kapanır: `TIMEOUT`, `ended_at` = son heartbeat, odak süresi yalnızca son heartbeat'e kadar sayılır. Heartbeat ve durum değişikliği bu durumda 404 `SESSION_NOT_FOUND` döner (istemci yeniden girer), giriş yeni oturum açar, çıkış bir şey saymaz. Böylece uykudan uyanan sekme aradaki saatleri odak ya da yarış puanı olarak yazamaz.
- **Odak üst sınırı:** Kesintisiz tek bir `FOCUS` en çok `app.room-sessions.max-focus-minutes` (varsayılan 240, ortam değişkeni `ROOM_SESSION_MAX_FOCUS_MINUTES`) sayılır. Unutulan sekme heartbeat göndermeye devam ettiği için sunucu odağı sınır anında kendisi bitirir (`IDLE`, `focus_ended_at` = sınır anı); sonrası sayılmaz. Yeniden `FOCUS` göndermek (kullanıcı kronometreyi durdurup başlatır) yeni bir dönem başlatır. Frontend kronometresi de bir koşuyu aynı süreyle sınırlar.
- **Limitler yarışta aşılmaz:** Oda oluşturma (`ROOM_LIMIT`, 3) ve özel odaya katılma (`JOIN_LIMIT`, 5) sayılırken kullanıcının `users` satırı `FOR UPDATE` ile kilitlenir (`UserRepository.lockById`); aynı kişinin paralel istekleri sırayla sayılır. Kilit sırası hep önce oda, sonra kullanıcıdır. `RoomLimitRaceIntegrationTest` paralel istekle doğrular.
- **Sahip ayrılamaz:** Oda sahibi `leave` çağırırsa 409 `OWNER_CANNOT_LEAVE` (önce sahipliği devreder ya da odayı siler). Ayrılan üyenin açık oturumu `LEFT_ROOM` ile kapanır ve `MEMBER_LEFT` yayınlanır.
- **Olaylar commit'ten sonra çıkar:** `MEMBER_JOINED`, `MEMBER_LEFT` ve `ROOM_DELETED`, veritabanı işlemi başarıyla bittikten sonra `RoomEventPublisher` ile yayınlanır (`realtime/AfterCommit`). İşlem geri alınırsa olay çıkmaz.
- **`RoomAccessChecker.hasActiveSession(userId, roomId)`:** Kullanıcının odada açık oturumu var mı. D'nin gerçek zamanlı tarafı bunu kullanabilir.
- **Süre ve puan:** Hiçbir oturum satırı silinmez. Süre ve puan ileride bu satırlardan hesaplanır.
- **Oda silme (yumuşak):** `DELETE /rooms/{id}` oda satırını silmez, `deleted_at` yazar (V15). `Room` entity'sindeki `@SQLRestriction` silinmiş odayı bütün sorgulardan gizler (404 `ROOM_NOT_FOUND`, listelerde yok, oda sınırına sayılmaz). Üyelikler silinir, açık oturumlar `LEFT_ROOM` ile kapanır; geçmiş oturumlar, yarış skorları, odak aralıkları ve commit kredileri kalır. Davet kodu yalnız canlı odalar arasında tekildir. Native SQL ile `rooms`'a doğrudan bakan yeni sorgular `deleted_at IS NULL` koşulunu kendisi eklemelidir.
- Bruno: `bruno/rooms/` altında `EnterRoom`, `Heartbeat`, `ChangeStatus`, `ListActiveMembers`, `ExitRoom`, `LeaveRoom`.

## Kişisel sayaç (H5)

- **Sayaç tiklemez.** Sunucu yalnızca bitiş anını (`endsAt`) saklar. İstemci kalan süreyi `endsAt` ve `serverTime` farkından kendi çizer. Süre dolduysa sunucu bunu bir sonraki okumada veya komutta işler.
- **Durum:** Kullanıcı başına tek satır (`timer_states`). `phase` (`FOCUS`, `BREAK`) ve `status` (`IDLE`, `RUNNING`, `PAUSED`). Ön ayarlar: `25-5` (varsayılan), `50-10`, `90-15`; ayrıca özel süre `odak-mola` (odak 5-180, mola 1-60 dk, `TimerPreset`, V38).
- **Uçlar:** `GET /api/v1/timer` (durumu oku) ve `POST /api/v1/timer/commands` (komut gönder). Komutlar: `START`, `PAUSE`, `RESUME`, `SKIP`, `RESET`, `SET_PRESET`.
- **Geçişler:** Odak bitince mola, mola bitince yeni odak otomatik başlar. Süre dolarken kimse yoksa sayaç, biten aşamalar hesaplandıktan sonra `IDLE` olur. Biten her odak `completedFocusBlocks` değerini artırır. `SKIP` ile atlanan odak sayılmaz.
- **Komut kimliği (`commandId`):** Her komut yeni bir UUID taşır. Aynı kimlik tekrar gelirse komut yeniden uygulanmaz, ilk sonuç döner. Ağ yeniden denemesi bu yüzden güvenlidir. Kimlikler 24 saat tutulur (`app.timer.command-retention-hours`), temizleme işi saatte bir çalışır.
- **Sürüm (`expectedVersion`):** Her değişiklik `version` değerini bir artırır. İstemcinin bildiği sürüm eskiyse 409 `STALE_VERSION` gelir. Çözüm: `GET /timer` ile oku, sonra yeni kimlikle tekrar dene. Geçersiz geçişte 409 `INVALID_TIMER_TRANSITION`, bilinmeyen ön ayarda 409 `INVALID_PRESET`.
- **Olaylar:** `TIMER_STARTED`, `TIMER_PAUSED`, `TIMER_RESET`, `TIMER_FINISHED`. Commit'ten sonra `UserEventPublisher` ile yalnızca kullanıcının `/user/queue/timers` aboneliklerine gider; odada olma şartı yoktur. Oda kanalına kişisel sayaç gönderilmez. Gövde: `{userId, preset, phase, endsAt, remainingSeconds, version, occurredAt}`. Mesaj zarfı ve yeniden bağlantı akışı: [STOMP sözleşmesi](../contracts/stomp-messages.md).
- **Eşzamanlılık:** Komutlar sayaç satırını kilitler. Aynı kullanıcının iki komutu sırayla işlenir.
- Bruno: `bruno/timer/` altında `GetTimer`, `StartTimer`, `PauseTimer`, `ResumeTimer`, `SkipTimer`, `ResetTimer`, `SetPreset`. `timerVersion` çalışma anı değişkenidir, ortam dosyasını değiştirmez.

## Puanlar (H6)

- **Puanı sayaç verir.** İstemci puan yazamaz. Odak aşaması kendi kendine bitince (`TimerService` bunu okuma veya komut sırasında fark eder) `PointService.awardFocusBlock` çağrılır. Blok ve puanı aynı veritabanı işleminde yazılır: ikisi birden kaydolur ya da hiçbiri (`STALE_VERSION` geri almasında puan da geri alınır).
- **Ne puan getirmez:** `SKIP`, `RESET`, `SET_PRESET` ile yarıda bırakılan blok ve biten mola.
- **Formül (`PointRules`):** blok başına tam odak dakikası x `app.points.per-focus-minute` (1) + ön ayara göre bonus (`app.points.block-bonus`: `25-5` 0, `50-10` 10, `90-15` 25). Yani 25, 60 ve 115 puan. Özel sürede bonus yoktur (yarışta da yok, pomodoro sayılmaz); yalnız dakika puanı. Sayılar `application.yml`'den değişir, sözleşmede sabit değildir.
- **Odada olma şartı:** Blok süresince (bitiş eksi odak süresi → bitiş) kullanıcı odalarda (`room_sessions`, bir ya da birkaç ziyaret, üst üste binen süre bir kez sayılır) en az `app.points.min-block-share` (varsayılan 0.9) oranında bulunduysa puan yazılır; birkaç dakika geç katılmak sorun değil, son dakika girmek puan getirmez. Kontrol "geç fark edilen" bloklarda da bloğun kendi zamanına göre yapılır (`RoomSessionPointEligibility`, `RoomSessionRepository.findOverlapping`). Odada değilse puan yok, ama sayaç yine de `completedFocusBlocks` değerini artırır.
- **Masada mı (H8, R7, V24):** odada olmak yetmez, masada olmak gerekir. Masada = odada ve durumu `IDLE` ya da `FOCUS`; `AWAY` (kendisi "uzaktayım" dedi ya da sekme 10 dk gizli kaldı ve sayaç durmuştu) ve `BREAK` (mola köşesinde) masada değil. Bitmiş her `AWAY`/`BREAK` aralığı ziyaretin `room_session_absences` satırı olur (`RoomSession.changeStatus` / `end`); süren aralık oturumun `status` + `status_since` değeridir. Oran aynı `min-block-share` (%90): 90 dakikalık blokta toplam 9 dakika uzakta olmak sorun değil. `app.points.desk-rule=false` (env `POINTS_DESK_RULE`) eski "odada olmak yeter" kuralına döner. V24'ten önceki ziyaretlerin geçmiş yoklukları bilinmez (masada sayılır).
- **Uygunluk arayüzü:** `PointEligibility`, uygulaması `RoomSessionPointEligibility`; `PointService` ve API değişmeden kural değişebilir.
- **Bir blok bir kez:** `point_events` tablosunda `(user_id, kind, source_key)` benzersizdir. `source_key` = `timer:block:` + kişisel sayacın bitmiş odak bloğu sayısı (`completedFocusBlocks`, bu blok dahil). Bitiş anına bağlı değildir; tekrar denemeler ve geç okumalar çift puan yazmaz. Eski kayıtlar `timer:` + bitiş anı (epoch ms) anahtarıyla kalır.
- **Uçlar:** `GET /api/v1/points/me` (toplam, bugün, blok sayısı, odak süresi) ve `GET /api/v1/points/me/events?page&size` (geçmiş, en yeni üstte; `size` 1 ile 100 arasına sıkıştırılır).
- **"Bugün":** `app.points.day-zone` saat diliminin gece yarısından başlar (varsayılan `Europe/Istanbul`).
- **Toplamlar ayrı tabloda (V23, R37).** Her puan `point_events` satırıyla aynı işlemde `point_totals` (kişi başına tüm zamanlar) ve `point_period_totals` (kişi başına gün, hafta (pazartesi), ay; `app.points.day-zone`) satırlarına eklenir (`PointTotalsRepository.add`, `ON CONFLICT DO UPDATE`). `GET /points/me` iki birincil anahtar okumasıdır, olayları toplamaz. V23 mevcut olayları Europe/Istanbul'a göre geriye doldurdu; `day-zone` değiştirilirse `point_period_totals` bir kez yeniden kurulmalı (tabloyu boşalt, V23'teki ikinci `INSERT`'ü yeni bölgeyle çalıştır).
- **Canlı puan olayı (R8):** puan yazılınca, commit'ten sonra kişinin kendi `/user/queue/points` kanalına `POINTS_AWARDED` (`PointsAwardedEvent`: puan dökümü, bitiş anı, yeni toplam ve bugün). Ayrıntı `contracts/stomp-messages.md` → "Kişisel puan".
- **Genel sıralama (R6, R38):** `GET /api/v1/leaderboard?period=day|week|month|all&page&size` (varsayılan `week`, `size` 1-100). Herkesin `/points/me` ile aynı puanı; oda yarışından ayrı. Sayfa `(period, period_start, points DESC, user_id)` index'inin bir aralığıdır; sıra "benden çok puanı olan kişi sayısı + 1" (eşit puan aynı sıra: 1, 1, 3). `mine` çağıranın kendi satırı (sayfada olmasa da), puanı yoksa `null`.
- **Bu hafta olay yayınlanmaz.** Puan yazıldığında `RoomEventPublisher` ile bir şey gitmez. Canlı "puan kazandı" bildirimi gerekirse yeni olay türü olarak sonra eklenir.
- Bruno: `bruno/points/` altında `GetMyPoints` ve `ListMyPointEvents`. Puanı 25 dakika beklemeden görmek için `GetMyPoints` açıklamasındaki SQL ile süreyi geçmişe çek.

## Yedek geri yükleme denemesi

PostgreSQL yedeğinin ayrı, boş veritabanında uygulama verileriyle açılabildiğini sınayan tek komutluk deneme: [BACKUP_RESTORE.md](BACKUP_RESTORE.md). CI yalnızca test raporunu saklar; yedek arşivi Git'e veya CI artifact'ine yüklenmez.
