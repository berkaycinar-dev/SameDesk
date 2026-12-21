# Backend eksikler raporu 2 (2026-12-21)

Kaynak: Berkay'ın paylaştığı inceleme raporu (ekran görüntülerinden aktarıldı). `[D]` = raporda doğrulanmış işaretli.

## 1. Güvenlik (önce bunlar)
1. [D] Mail ayarları sınıfı (`MailProperties`) record olduğu için `toString()` Resend API anahtarını açık metin basıyor; bir log ya da hata raporu anahtarı sızdırabilir. (MailProperties.java)
2. [D] Kayıtlı bir e-postayla kayıt olunmaya çalışılınca sunucu 409 `EMAIL_TAKEN` dönüyor; bu yanıttan hangi e-postaların kayıtlı olduğu anlaşılabiliyor. `REGISTER_PRIVATE` varsayılanı `false` (AuthService.java:79). Bu kapı zaten var: prod'da açılması yeterli. Aynı sızıntı e-posta değiştirme ucunda da var.
3. [D] Google bağlantısını kaldırma (`DELETE /users/me/google`) şifre ya da yeniden doğrulama istemiyor; bağlama ise istiyor.
4. [D] Kullanıcı rozetlerini gizlese de `GET /users/{username}` rozetleri yine dönüyor; gizleme yalnızca arayüzde yapılıyor (ProfileService.java:105).
5. [D] Herkese açık odadan yasaklanan kullanıcı, odadakileri ve "ne üzerinde çalışıyor" bilgilerini okumaya devam edebiliyor: `canAccess` yasak kontrolü yapmıyor (DbRoomAccessChecker.java:30).
6. Google ile yeniden doğrulama `max_age` ya da `prompt=login` kullanmıyor. Tarayıcıda açık bir Google oturumu varsa, tek tıkla hesap silme veya şifre değiştirme yetkisi alınabiliyor.
7. Giriş deneme sınırı e-posta bazlı tutuluyor. Biri kasıtlı yanlış şifre girerek başkasının hesabını 429'a düşürüp kilitleyebilir.
8. Bazı uçlarda hız sınırı görünmüyor: `POST /focus/solo`, `/rooms/{id}/race`, `/leaderboard`, `/auth/google/start`, GitHub webhook'u. Global bir filtre olabilir; kontrol edilmeli.
9. STOMP için çerçeve hız sınırı yok ve mesaj kuyrukları sınırsız. Bu, hizmeti çökertmeye (DoS) açık bir yüzey.
10. Ajanın bildirdiği yarış koşulu: kullanıcı odadan atıldıktan sonra yaklaşık 10 sn daha oda olaylarını alabiliyor.

## 2. Hile ve puan doğruluğu
1. Solo odak süresi istemcinin bildirimiyle kaydediliyor (geriye dönük 240 dakikaya kadar). Uçta hız sınırı da asgari süre eşiği de yok. Ürün kararı olabilir, ama istatistiği şişirmek mümkün.
2. Rozet hedefi istismar edilebiliyor: hedef geçici olarak 30 dakikaya düşürülerek rozet alınabiliyor, alınan rozet seviyesi de hiç düşmüyor.
3. [D] `creditCommit` odada yarışın ya da commit bonusunun açık olup olmadığını kontrol etmiyor (RaceService.java:110). Tek çağıran `CommitCreditService` bu kontrolü yapıyor olabilir; bakılmalı.
4. Yarış puanları:
   - Odadan çıkınca puan siliniyor ama odak aralıkları kalıyor. Geç gelen bir commit silinen puanı geri yaratabiliyor.
   - Aynı pomodoro için iki eşzamanlı istek gelirse çift bonus yazılabiliyor.
5. Puanın tekrar yazılmasını önleyen anahtar `endedAt` milisaniyesine dayanıyor. Tekrar denemede 1 ms kayma çift puan yazdırabiliyor.
6. Sıralamada silinmiş ya da yasaklanmış kullanıcılar görünmeye devam edebiliyor.

## 3. Doğruluk ve hatalar
1. Odadaki biri odaklanırken oda silinir ya da kişi çıkarılırsa, son heartbeat'ten sonraki odak süresi istatistiğe ve yarışa yazılmıyor.
2. [D] Ayrıntı sıralı ön koşul: bir sayaç fazı bitmişken gönderilen komut (duraklatma vb.) 409 `STALE_VERSION` alıyor (TimerService.java:66). Kullanıcı açısından "bir kez daha bas" deneyimi doğuruyor.
3. Eşzamanlı kayıt:
   - Gizli kayıt açıkken kaybeden istek 202 yerine 500 alıyor.
   - Google ile eşzamanlı kayıtta kullanıcı adı çakışırsa 409 dönüyor.
   - Google'ın kullanıcı adı üreticisi `UsernameRules` yerine kendi kuralını kullanıyor.
4. Refresh token akışı:
   - Biri bir cihaz oturumunu kapatırken, o cihaz o anda token yeniliyorsa sistem bunu yanlışlıkla tekrar kullanım sanıp bütün cihazları kapatabiliyor.
   - Çok sunuculu kurulumda token iptali yaklaşık 30 sn gecikiyor, çünkü önbellek her sunucuda ayrı tutuluyor.
5. Hesap silme iki ayrı işleme (transaction) bölünmüş. İkincisi hata verirse doğrulama token'ı boşa harcanıyor.
6. Kullanıcı adı ve avatar değişikliğinde `deletedAt` kontrolü yok: silinmekte olan bir hesaba yazılabiliyor.
7. Görünen ad ve avatar için yalnızca karakter sayısına bakılıyor, veritabanı kolon sınırı kontrol edilmiyor. Uzun emoji dizileri 500 hatası verebiliyor.
8. Lobi canlı kanalı: lobiye sonradan abone olan biri, oda sayıları değişene kadar ilk sayımı (`ROOM_COUNTS`) hiç almıyor.
9. Global hata yakalayıcı bazı istisnaları ayrı ele almıyor (`OptimisticLockingFailureException`, `ConstraintViolationException`); bunlar 500 olarak dönüyor. `GoalService` ise bütün bütünlük hatalarını 401 olarak döndürüyor.

## 4. Ölçek ve operasyon
1. Zamanlanmış işlerde (`@Scheduled`) dağıtık kilit yok: süpürücü, retention, yarış temizliği, GitHub yoklayıcı, komut temizliği. Birden çok sunucu örneği aynı işi aynı anda çalıştırır. Şu an tek örnek çalışıyorsa sorun değil; yatay ölçeklenmeden önce çözülmeli.
2. Süpürücü bütün eski oturumları tek işlemde, limitsiz kilitliyor ve her satırda ayrı sorgu (N+1) yapıyor. Oda varlık yayıncısı da her 2 sn'de bütün odalar için sırayla sorgu atıyor.
3. Lobi araması baştaki joker karakterli `LIKE` sorgusu ve 3 alt sayım sorgusu kullanıyor; `q` parametresine uzunluk sınırı yok.
4. Mail gönderimi:
   - Tek iş parçacığı ve 200 öğelik kuyrukla çalışıyor.
   - Tekrar deneme ya da outbox yok, 429 ayrı ele alınmıyor.
   - Resend yavaşlarsa doğrulama ve şifre sıfırlama mailleri sessizce düşebilir.
5. Diğer operasyon eksikleri:
   - Google JWKS isteğinde zaman aşımı yok.
   - GitHub hız sınırı başlıkları okunmuyor.
   - Davetli odaların yarış kayıtları hiç temizlenmiyor.
   - Retention işinde tablo bazında hata izolasyonu yok.
6. Sayaç servislerinde log ve metrik yok.

## 5. Test eksikleri
- Hiç testi olmayanlar: `GoogleSignInService` (giriş/bağlama/yeniden doğrulama/bağlantı kaldırma), `AccountDeletionService`, `AccountExportService`, `PointTotalsRepository` (ham SQL), `LeaderboardController`, `RoomTimerController`, mail kuyruk davranışı.
- Paralellik testleri: aynı odaya paralel katılımda kapasite aşımı (`maxMembers`) ve oturum varken oda silme.

## 6. Eksik özellikler (frontend'in beklediği ya da ürünün istediği)
1. Lobide tema ve ortak sayaç filtresi. Frontend bunu bekliyor; arkadaşına verilecek prompt hazır.
2. Oda erişimini sonradan değiştirme ve sahiplik devri. `owner_id` güncellenemez tanımlı (`updatable=false`).
3. Özel pomodoro süresi ve uzun mola. Sunucu yalnızca 3 sabit ön ayar kabul ediyor; puan tablosundaki `preset` kolonu 10 karakter.
4. Hesap güvenliği: 2FA/TOTP yok; hesap silmede bekleme ve geri alma süresi yok; kullanıcı adı değişiminde bekleme süresi ve eski adı rezerve etme yok (eski profil bağlantıları başkasının eline geçebilir).
5. Puan düzeltme ve yeniden hesaplama. Hile ya da çift yazım sonrası puanı güvenle düşürmenin yolu yok.
6. Geçen haftanın yarış sonucu. Pazartesi sıfırlanınca görülemiyor; geçmiş dönem için uç yok.
7. PRODUCT.md'de planlananlar: Web Push, oda içi sohbet, sessiz tepkiler, bekleme listesi, şikâyet ve raporlama.
