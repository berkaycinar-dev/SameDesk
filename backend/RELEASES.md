# Backend yayını ve geri dönüş

## Hangi sürüm çalışıyor?

Herkese açık `GET /actuator/info`, yalnızca uygulama paketine yazılmış kimliği döndürür:

```json
{
  "release": {
    "service": "samedesk-backend",
    "version": "0.1.0-SNAPSHOT",
    "revision": "0123456789abcdef0123456789abcdef01234567",
    "revisionShort": "0123456789ab",
    "builtAt": "2026-11-28T10:00:00Z"
  }
}
```

`revision` tam Git commit kimliğidir; örnek değer gerçek bir yayın değildir. `builtAt` paketin
hazırlandığı zamandır, sunucunun son açılış zamanı değildir. Veritabanı adresi, parola, JWT,
kullanıcı bilgileri veya tüm ortam değişkenleri bu yanıta eklenmez.

Kimlik Maven'ın `META-INF/build-info.properties` dosyasından gelir. Çalışma anında
`RENDER_GIT_COMMIT`, `SOURCE_REVISION` veya `BUILD_REVISION` değiştirerek paketin kimliği
değiştirilemez. Eski image'a dönünce eski paketin kimliği görülür. Bu bilgi bir imza veya
kaynak kodun temiz olduğuna dair kanıt değildir; doğru commit'in temiz checkout'undan
paketlemek, CI ve yayın sürecinin sorumluluğudur.

## Paketleme ve yerel kontrol

Depo kökünden, temiz bir checkout'ta:

```sh
git status --short
docker build --build-arg SOURCE_REVISION="$(git rev-parse HEAD)" -t samedesk-backend backend
```

PowerShell'de `$(git rev-parse HEAD)` aynı şekilde kullanılabilir. Maven ile `backend/` içinden:

```sh
./mvnw --batch-mode --no-transfer-progress "-Dbuild.revision=$(git rev-parse HEAD)" verify
```

Windows'ta `./mvnw` yerine `./mvnw.cmd` kullanın. Yalnızca yerel, deneme veritabanına bağlı
paketlenmiş uygulamada, paketlerken verdiğiniz tam commit kimliğiyle:

```sh
node scripts/release-smoke.mjs http://127.0.0.1:8080 <tam-commit-kimliği>
```

Kimlik verilmeden paketlenirse `revision` ve `revisionShort` dürüstçe `unknown` olur;
smoke betiğinde beklenen değer olarak `unknown` kullanılır. Maven build-info dosyası olmayan
IDE açılışında sürüm de `unknown` olur ve `builtAt` alanı bulunmaz. Smoke betiği paketlenmiş
jar'ı kontrol ettiği için bu IDE durumunu başarılı saymaz.

GitHub Actions paketleme adımı `GITHUB_SHA` değerini kullanır. PR testinde bu, GitHub'ın
oluşturduğu deneme merge commit'i olabilir; Render'ın gerçek main yayınıyla aynı olması
beklenmez. Render Docker build'inde `RENDER_GIT_COMMIT`, `SOURCE_REVISION` değerine göre
önceliklidir ve otomatik sağlanır; Dashboard'a elle commit değişkeni eklemek gerekmez.
Build arg'larına parola veya token eklemeyin.

## Yayın öncesi

1. Yayınlanacak tam commit'i ve başarılı CI sonuçlarını kaydedin. Main'de değişiklik varsa
   aynı commit'in backend kontrollerini doğrulayın.
2. Mevcut çalışan sürümün `/actuator/info` çıktısını, Render deploy kimliğini ve tarihini
   kaydedin. Sorun halinde dönülecek başarılı deploy'u seçin. Bu özellikten önce hazırlanmış
   paketlerde kimlik bulunmayabilir; eski deploy'u Render kaydından belirleyin.
3. Flyway değişikliği varsa C ile eski uygulamanın yeni şemada çalışabildiğini kontrol edin.
   Main'e girmiş migration dosyalarını değiştirmeyin. Kolon silme/yeniden adlandırma gibi
   uyumsuz işlemlerde önce geçiş planı gereklidir.
4. Gerçek veriye dokunan yayında mevcut yedeğin ve geri yükleme yolunun kullanılabilirliğini
   kontrol edin. Günlük harici yedek ve geri yükleme yolu: `BACKUP_RESTORE.md` → "Canlı yedek".

## Yayın sonrası kontrol

1. Render deploy'unun başarılı olduğunu doğrulayın. `/actuator/health/liveness` ile
   uygulamanın ayakta olduğunu, `/actuator/health/readiness` ile veritabanı dahil istek
   karşılamaya hazır olduğunu kontrol edin; her ikisinin durumu da `UP` olmalıdır.
2. Gerçek backend adresinde `/actuator/info` değerinin hedef **tam commit** ile eşleştiğini
   doğrulayın. `unknown` veya başka commit varsa yayını doğrulanmış saymayın.
3. Bir deneme hesabıyla giriş, oda ve sayaç bağlantısını kontrol edin. Frontend ayrı
   yayınlanır; bu kimlik yalnızca backend'e aittir.
4. Hata varsa zaman, `X-Request-ID` ve `release.revision` bilgilerini birlikte kaydedin.
   Parola, erişim token'ı veya kullanıcı verilerini hata notlarına kopyalamayın.

## Sorunlu yayından geri dönüş

Bu adımları yayın yetkisi olan kişi uygular; otomatik rollback eklenmemiştir.

1. Hatanın kod kaynaklı olup olmadığını loglar ve sağlık kontrolleriyle değerlendirin.
   Veritabanı kesintisinde yalnızca eski koda dönmek sorunu çözmeyebilir.
2. Hedef eski paketin **mevcut veritabanı şemasıyla** uyumunu C ile doğrulayın. Uyumsuzsa
   körlemesine rollback yerine düzeltme yayını planlayın.
3. Render Dashboard → servis → **Deploys** → seçilen başarılı deploy → **Rollback** →
   **Rollback to this deploy**. Render eski build'i saklamıyorsa bu seçenek kullanılamaz;
   hedef commit'ten yeniden paketlemek ayrı bir yayın olarak değerlendirilir.
4. Sağlık, `/actuator/info` kimliği ve deneme hesabıyla temel akışları yeniden doğrulayın.
   Eski pakette bu özellik yoksa kimliği Render deploy kaydından kontrol edin.
5. Dashboard rollback'i otomatik yayınları kapatır. Sorun giderilip düzeltme commit'inin
   CI'ı geçtikten sonra otomatik yayın ayarını bilinçli olarak yeniden açın. API ile
   rollback aynı davranışı sağlamaz; otomatik yayın durumu ayrıca kontrol edilmelidir.
6. Hatalı ve geri dönülen commit'leri, sebebi ve kontrol sonuçlarını ekip notuna yazın.

**Uygulama rollback'i veritabanını geri almaz.** Flyway geçmişini silmeyin, migration'ları
elle geri çevirmeyin ve otomatik veri geri yükleme çalıştırmayın. Veri kaybı veya bozulması
ayrı bir kurtarma işlemidir; yedeğin zamanı ve sonraki kayıtların kaybı ayrıca değerlendirilir.
Bu çalışma sırasında canlı yayın, rollback veya gerçek veriye erişim yapılmaz.

## Kaynaklar

- [Spring Boot build-info](https://docs.spring.io/spring-boot/maven-plugin/build-info.html)
- [Render Docker build arg'ları](https://render.com/docs/docker-secrets#environment-variables-in-docker-builds)
- [Render varsayılan commit değişkeni](https://render.com/docs/environment-variables#render_git_commit)
- [Render rollback davranışı ve build saklama](https://render.com/docs/rollbacks)
