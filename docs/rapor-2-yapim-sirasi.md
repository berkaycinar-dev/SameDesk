# Rapor 2: doğrulama ve yapım sırası

Girdi: `docs/backend-eksikler-raporu-2.md` (bölüm 1-5; bölüm 6 ürün özellikleri, burada kod yok). Taban: `main` 515542f (2026-12-21). Satır numaraları bu tabana göre.

Durum: **Gerçek** = kodda doğrulandı · **Kısmen** = bir kısmı doğru ya da zaten azaltılmış · **Çözülmüş** = kodda zaten var · **Yanlış** = raporun söylediği gibi değil.
Efor: **S** (≤1 saat) · **M** (yarım gün) · **L** (bir gün ve üstü). "Ürün kararı" = Berkay'ın seçmesi gereken davranış var.

## Parti 1: Güvenlik (bu partide uygulandı, ayrıntı `rapor-2-parti-1-notlar.md`)

| # | Durum | Kanıt | Efor | Ürün kararı |
|---|---|---|---|---|
| 1.1 | Gerçek. Record `toString()` `resendApiKey`'i basıyor. Aynı sorun `JwtProperties.secret/previousSecret`, `GithubProperties.clientSecret/webhookSecret/privateKey/tokenKey`, `GoogleProperties.clientSecret`'ta da var. | `mail/MailProperties.java:19`, `auth/JwtProperties.java:15`, `github/GithubProperties.java:26`, `google/GoogleProperties.java:22` | S | Hayır |
| 1.2 | Gerçek. Kayıt 409 `EMAIL_TAKEN` (`auth/AuthService.java:79,92`); gizli kayıt kapısı var ama varsayılan kapalı. E-posta değiştirme de 409 `EMAIL_TAKEN` dönüyor (`account/EmailChangeService.java:73`), üstelik hız sınırından önce. | | S (kod) | Evet: prod'da `REGISTER_PRIVATE=true` mail + frontend adımı ister (Berkay) |
| 1.3 | Gerçek. `DELETE /users/me/google` kanıt istemiyor; bağlama şifre istiyor. | `google/GoogleSignInService.java:205`, `google/GoogleController.java:65` | S (+ frontend şifre alanı) | Hayır |
| 1.4 | Gerçek. Gizli `badges` bloğunda da rozetler dönüyor; `stats` yalnız iki blok birden gizliyse düşüyor. | `user/ProfileService.java:105-110` | S | Hayır |
| 1.5 | Gerçek. `canAccess` herkese açık odada yasak bakmıyor; REST `GET /rooms/{id}/sessions/active` de bakmıyor. | `room/DbRoomAccessChecker.java:30`, `room/RoomSessionService.java:312` | S | Hayır |
| 1.6 | Gerçek. REAUTH yalnız `prompt=select_account`. Not: Google `prompt=login` ve `max_age`'i desteklemiyor (yalnız `none/consent/select_account`); tek yol `claims` ile `auth_time` istemek ve tazeliğini kontrol etmek. | `google/GoogleSignInService.java:239` | M | Evet: tazelik süresi; Google Console'da `auth_time` açılmalı (Berkay) |
| 1.7 | Gerçek. Sınır yalnız e-posta anahtarlı: 15 dk'da 10 yanlış deneme hesabı kilitler. | `common/ratelimit/LoginAttemptLimiter.java`, `auth/AuthService.java:144` | S | Hayır (eşikler ayarlanabilir) |
| 1.8 | Kısmen. Global filtre var (`AuthRateLimitFilter`): kullanıcı başı tüm yazmalar 120/dk; `/auth/google/start` (20) ve webhook (300) zaten IP sınırında. Okumalar (`/leaderboard`, `/rooms/{id}/race`) hiç sınırlı değil; `/focus/solo` yalnız genel yazma sınırında. | `common/ratelimit/AuthRateLimitFilter.java:59`, `application.yml:113-148` | S | Hayır |
| 1.9 | Gerçek. Gelen/giden kanal varsayılan havuzlarda sınırsız kuyruk, çerçeve boyutu varsayılan 64 KB, kullanıcı başı çerçeve hızı yok (bağlantı 20 ve abonelik 50 sınırı var). | `realtime/StompConfig.java:80-98`, `realtime/StompRoomAccess.java:47` | M | Hayır |
| 1.10 | Kısmen. `MEMBER_REMOVED` erişim önbelleğini siliyor (`StompRoomEventPublisher.java:58`), ama o sırada DB'ye sorup "evet" yazan eşzamanlı bir teslimat silmeden sonra 10 sn'lik kaydı geri koyabiliyor (kontrol-sonra-yaz yarışı). | `realtime/StompRoomAccess.java:224-241` | S | Hayır |

## Parti 2: Hile ve puan doğruluğu

| # | Durum | Kanıt | Efor | Ürün kararı |
|---|---|---|---|---|
| 2.1 | Gerçek (bilinçli). Solo süre puana girmez, istatistik/seri/hedefe girer; 240 dk tavan, 15 dk tazelik var; asgari süre yok. Parti 1'de uca 10/dk IP sınırı eklendi. | `stats/SoloFocusService.java:34` | S | Evet: asgari süre, günlük tavan (Y10 kararı zaten onay bekliyor) |
| 2.2 | Gerçek. Hedef 30 dk'ya indirilebiliyor (`GoalService.DAILY_MIN`), "goals" rozeti o günün hedefiyle sayılıyor ve `user_badges` seviyesi hiç düşmüyor. | `stats/FocusStatsService.java:117-137`, `stats/UpdateGoalsRequest.java:9` | M | Evet: gün başına o günkü hedefi saklamak mı, rozet için sabit eşik mi |
| 2.3 | Çözülmüş (risk yok). `creditCommit` bakmıyor ama tek çağıran iki yolda da `isCommitBonusEnabled` kontrol ediyor; bonus açıksa yarış da açık (`RoomService` kuralı). İstenirse savunma amaçlı assert. | `race/RaceService.java:110`, `github/CommitCreditService.java:157,189` | S | Hayır |
| 2.4a | Kısmen. Geç kredi yolu `stillRacing` ile herkese açık odada ziyaretin hâlâ açık olmasını istiyor; ama aynı ziyaret içinde çıkış + 5 dk içinde dönüşte (yeni ziyaret) eski odak aralığı yeni ziyaretten önce başladığı için sayılmaz, risk dar. Davetli odada üyelik bitince skor silinir, `stillRacing` üyeliğe bakıyorsa kapalı. Ayrıntılı test gerekir. | `github/CommitCreditService.java:225` | M | Hayır |
| 2.4b | Büyük ölçüde çözülmüş. `changeStatus` oda satırını kilitliyor (`findByIdForUpdate`), aynı pomodoro iki istekle çift bonus alamaz; test eklenmeli. | `room/RoomSessionService.java:194` | S | Hayır |
| 2.5 | Gerçek. `sourceKey = "timer:" + endedAt.toEpochMilli()`; yeniden denemede farklı `endedAt` çift puan yazar. Anahtar blok kimliğine (oturum + blok sırası) bağlanmalı, DB'de tekil index var mı bakılmalı. | `point/PointService.java:62` | M | Hayır |
| 2.6 | Gerçek. Sıralama sorguları `users` ile birleşiyor ama `deleted_at is null` yok. "Yasaklı kullanıcı" kavramı global olarak yok (yalnız oda yasağı). | `point/PointTotalsRepository.java:85-130` | S | Evet: global yasak/askıya alma istenirse |

## Parti 3: Doğruluk ve hatalar

| # | Durum | Kanıt | Efor | Ürün kararı |
|---|---|---|---|---|
| 3.1 | Gerçek (raporla uyumlu). Oda silmede oturumlar `s.end(...)` ile kapanıyor, `close()`'daki odak sayımı (`takeFocus`) çalışmıyor; çıkarma `kickOut` ise `close` kullanıyor, kontrol edilmeli. | `room/RoomService.java:431` | M | Hayır |
| 3.2 | Gerçek. Bitmiş faz `settle` ile sürüm artırıyor, sonra `expectedVersion` uyuşmuyor. | `timer/TimerService.java:66-67` | M | Evet: hangi komutlar sürüm farkında yeniden uygulanabilir |
| 3.3a | Gerçek (muhtemel). `registerPrivately` `saveAndFlush` hatasını yakalayıp `return` ediyor; Hibernate oturumu bozuk/rollback-only kaldığı için commit 500 verebilir. Test ile doğrulanmalı. | `auth/AuthService.java:128-134` | S | Hayır |
| 3.3b | Gerçek. Google kayıtta `DataIntegrityViolationException` tek tip `GOOGLE_FAILED` (409) oluyor, kullanıcı adı çakışmasında yeniden denemiyor. | `google/GoogleSignInService.java:150` | S | Hayır |
| 3.3c | Gerçek. `freeUsername` kendi düzenini kullanıyor, `user/UsernameRules` değil. | `google/GoogleSignInService.java:279` | S | Hayır |
| 3.4a | İncelenmeli. Yeniden kullanım için 10 sn tolerans var (`refreshReuseGraceSeconds`); oturum kapatma + yenileme yarışı ayrıca test edilmeli. | `auth/TokenService.java:137-154` | M | Hayır |
| 3.4b | Gerçek, tek sunucuda etkisiz. `AuthSessionService` önbelleği sunucu başına (TTL). | `auth/AuthSessionService.java:31-56` | M | Hayır (çok sunucu öncesi) |
| 3.5 | Gerçek. Kanıt ve silme iki ayrı `tx` (doğrulama token'ı ilkinde harcanıyor). | `account/AccountDeletionService.java:100-102` | S | Hayır |
| 3.6 | İncelenmeli. Kullanıcı adı/avatar uçları `deletedAt` kontrolü yapmıyor olabilir (servis adı farklı, `UserService` yok). | `user/` | S | Hayır |
| 3.7 | Gerçek (muhtemel). İstek kayıtlarında kolon uzunluğu (bayt/kod birimi) denetimi bulunamadı. | `user/*Request.java` | S | Hayır |
| 3.8 | Gerçek (raporla uyumlu). `LobbyPublisher` yalnız değişimde `ROOM_COUNTS` yolluyor; aboneye ilk anlık görüntü yok. | `realtime/LobbyPublisher.java:20-27` | S | Hayır |
| 3.9 | Gerçek. `GlobalExceptionHandler`'da `OptimisticLockingFailureException`/`ConstraintViolationException` yok; `GoalService` bütünlük hatasını 401 yapıyor. | `common/error/GlobalExceptionHandler.java:40-99`, `stats/GoalService.java:63-64` | S | Hayır |

## Parti 4: Ölçek ve operasyon

| # | Durum | Kanıt | Efor | Ürün kararı |
|---|---|---|---|---|
| 4.1 | Gerçek. 9 `@Scheduled` sınıf, ShedLock yok. Render tek örnek: acil değil. | `room/RoomSessionSweeper`, `retention/RetentionJob`, `race/RaceCleanup`, `github/GithubEventsPoller`, `timer/TimerCommandCleanup` vb. | M | Evet: çok sunucuya geçiş zamanı |
| 4.2 | Gerçek. `findStaleForUpdate` limitsiz; oda varlık yayıncısı 2 sn'de bir oda başına sorgu. | `room/RoomSessionRepository.java:141`, `realtime/RoomPresencePublisher` | M | Hayır |
| 4.3 | Gerçek. `%text%` LIKE (index kullanmaz), `q` için uzunluk sınırı bulunamadı. | `room/RoomQuery.java:21`, `room/RoomRepository.java:19` | S (sınır) / M (trigram index) | Hayır |
| 4.4 | Gerçek. 1 thread, 200 kuyruk, yeniden deneme/outbox yok. | `mail/Mailer.java:25-38` | M-L | Hayır |
| 4.5 | Kısmen. Google token isteğinde zaman aşımı var (5/10 sn) ama JWKS (`NimbusJwtDecoder.withJwkSetUri`) varsayılan istemciyle; GitHub hız başlıkları okunmuyor; davetli oda yarış skorları temizlenmiyor (yalnız `PUBLIC`); retention tablo bazında izole değil (incelenmeli). | `google/GoogleIdTokenVerifier.java:47`, `race/RaceScoreRepository.java:58` | M | Davetli oda skor saklama süresi: Evet |
| 4.6 | Gerçek. `TimerService` ve `RoomTimerService`'te hiç log yok. | | S | Hayır |

## Parti 5: Test

| Madde | Durum | Efor |
|---|---|---|
| GoogleSignInService | Kısmen yanlış: birim testi yok ama `GoogleSignInIntegrationTest` var. Bağlantı kaldırma (1.3) ve REAUTH tazeliği (1.6) testleri Parti 1'de eklendi. | S |
| AccountDeletionService / AccountExportService | Kısmen yanlış: `AccountDeletionIntegrationTest`, `AccountExportIntegrationTest` var; birim testi yok. | S |
| PointTotalsRepository, LeaderboardController | `LeaderboardIntegrationTest` ham SQL'i uçtan uca çalıştırıyor; silinmiş kullanıcı (2.6) senaryosu yok. | S |
| RoomTimerController | `SharedTimerIntegrationTest` ve `RoomTimerServiceTest` var; controller birim testi yok. | S |
| Mail kuyruğu | `MailerTest` var; kuyruk dolma davranışı kontrol edilmeli. | S |
| Paralellik: kapasite aşımı, oturum varken oda silme | `RoomLimitRaceIntegrationTest` katılım limitini deniyor; `maxMembers` paralel katılım ve silme+oturum yok. | M |

## Önerilen sıra

1. Parti 1 (bitti, PR).
2. Parti 2: 2.5 ve 2.6 (kararsız, hızlı), 2.4b testi, 2.4a; 2.1 ve 2.2 ürün kararından sonra.
3. Parti 3: 3.9, 3.3a-c, 3.5, 3.6, 3.7, 3.8 hızlı; 3.1, 3.4; 3.2 ürün kararıyla.
4. Parti 4: 4.3 sınır, 4.6, 4.5, 4.2, 4.4; 4.1 çok sunucu kararıyla.
5. Parti 5 testleri ilgili partilerle birlikte, kalanlar en sonda.
