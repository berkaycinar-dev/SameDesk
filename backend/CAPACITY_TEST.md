# 50 kullanıcılı gerçek zamanlı kapasite denemesi

Bu çalışma D'nin yayın öncesi 50 kişilik yük kontrolüdür. Mevcut gerçek zamanlı test istemcisini
kullanır; 50 farklı hesap, 50 STOMP bağlantısı ve onar kişilik 5 oda oluşturur (3 PRIVATE,
2 PUBLIC). C'nin oda başına 10 kişi sınırını değiştirmez. UI veya iş kuralı eklemez.

## Tek komutla çalıştırma

Docker Desktop Linux containers modunda açık, Node 24 kurulu ve frontend bağımlılıkları
hazır olmalıdır. Depo kökünde:

```sh
npm ci --prefix frontend
node backend/scripts/realtime-capacity.mjs
```

Java ve Maven kurulumu gerekmez: backend mevcut Dockerfile ile bu checkout'tan paketlenir.
İlk çalıştırmada Docker image ve Maven bağımlılıkları internetten indirilir. Test hiçbir
backend adresi, mevcut veritabanı veya harici image kabul etmez. Kendi PostgreSQL'ini,
ağını ve backend'ini oluşturur; yalnızca rastgele bir `127.0.0.1` portunu dışarı açar.
PostgreSQL host portuna yayınlanmaz. `.env`, Render, Neon veya Vercel ayarları okunmaz.

Sabit yük aşaması varsayılan **60 saniye** sürer. Hazırlık, durum değişiklikleri ve yeniden
bağlantı senaryoları bu sürenin dışındadır. Daha uzun koşu için:

```sh
CAPACITY_SECONDS=300 node backend/scripts/realtime-capacity.mjs
```

PowerShell'de:

```powershell
$env:CAPACITY_SECONDS='300'
node backend/scripts/realtime-capacity.mjs
Remove-Item Env:CAPACITY_SECONDS
```

Süre 60–300 saniye olabilir. Başarısız test sıfırdan farklı çıkış kodu döndürür. İş bitince
başarılı/başarısız olmasına bakılmadan kendi konteynerleri, PostgreSQL'in geçici volume'u,
ağı ve image etiketi kaldırılır. Host'taki raporlar kalır; mevcut Docker ortamına toplu
silme/prune uygulanmaz. Ani makine kapanması veya zorla süreç sonlandırmada kalan test
kaynakları `samedesk-capacity-...` adından tanınır.

## Ölçüm profili

| Ayar | Değer |
| --- | --- |
| Backend | Mevcut Dockerfile, `prod` profili, 512 MiB RAM, en fazla 1 CPU, swap yok |
| PostgreSQL | 16.15-bookworm, 256 MiB RAM, en fazla 1 CPU, swap yok |
| DB bağlantı havuzu | Mevcut prod varsayılanı: 5 |
| Presence / STOMP heartbeat | Mevcut varsayılanlar: 2 saniye / 10 saniye |
| Oda oturumu timeout'u | 60 saniye; deneme istemcisi 20 saniyede bir REST heartbeat gönderir |
| p95 geçiş eşiği | Aşama başına 5000 ms |

Yalnızca bu geçici backend'in kayıt limiti 100/dakika olur; 50 hesap aynı test IP'sinden
açılır. Diğer auth limitleri ve uygulamanın varsayılan yayın süreleri korunur. Sunucuya
verilen rastgele deneme parolası/JWT anahtarı repoya veya rapora yazılmaz.

Bu profil, Render/Neon donanımı ve ağıyla birebir aynı değildir. Host'un Docker'a ayırdığı
kaynaklar, test sürücüsü ve diğer süreçler sonucu etkileyebilir. Özellikle 1 CPU koşusunu,
paylaşımlı ücretsiz sunucuda aynı performansın garantisi olarak yorumlamayın.

## Geçiş koşulları

Mevcut [yük testinin](../frontend/scripts/REALTIME_LOAD.md) tüm kontrolleri uygulanır:
katılımcı listesi, odak/mola değişiklikleri, sabit koltuklar, kişisel sayaç olayları,
10 istemcinin zorla kesilip yeniden bağlanması, çıkış/tekrar giriş ve sabit yükte güncel liste.
Bir kişinin sayaç verisi başka kişiye veya oda verisi farklı odaya ulaşırsa test başarısızdır.

HTTP/istemci hatası olmamalı; her ölçülen aşamada p95 en fazla 5000 ms olmalıdır. 50 bağlantı
sabit yük boyunca açık kalmalı ve veri almaya devam etmelidir. Test sonunda backend ayakta,
OOM (bellek yetersizliği nedeniyle kapatma) olmamış ve readiness `UP` olmalıdır. Docker
kaynak sınırları inspect ile doğrulanır. Kaynak ölçümü veya temizlik başarısızlığı da
raporun başarısız olmasına neden olur.

`p95`, bu denemedeki ölçümlerin en az %95'inin altında kaldığı süredir. Presence süreleri
REST işlem grubunun başlangıcından abonelerin beklenen tam listeyi almasına kadar ölçülür;
REST kuyruğu ve 2 saniyelik yayın aralığı dahildir. Bu bir internet ping ölçümü veya hizmet
taahhüdü değildir.

## Raporu okuma

Her koşu `backend/target/samedesk-capacity-<kimlik>/` altında ayrı dosyalar üretir:

- `report.json`: sonuç, test edilen commit, image kimliği, kaynak profili, açılış süresi,
  yük sonuçları, zaman damgalı kaynak örnekleri, son konteyner durumu ve temizlik sonucu.
- `load-report.json`: aşama başına p50/p95/en yüksek süreler, HTTP ve mesaj doğrulama sonucu.
- `load.log`: test istemcisinin aşama ve hata kayıtları.
- `app.log`: yalnızca bu geçici backend'in prod logları.
- `build.log`: image paketleme kaydı.

`sourceDirty=true`, koşunun commit'e girmemiş değişiklikler içeren checkout'ta çalıştığını
belirtir; raporu temiz commit'in birebir kanıtı olarak sunmayın. `/actuator/info` kimliği
paketleme sırasında kullanılan commit ile eşleştirilir.

Kaynak örnekleri açılış (`startup`) ve yük (`workload`) olarak ayrılır. `backendResources`
ve `databaseResources` özetleri yalnızca yük aşamasını içerir. Yaklaşık 5 saniye beklenerek
Docker stats alınır; komutun süresi de örnek aralığına eklenir. `sampledPeak...` yalnızca
alınan örneklerin en yüksek değeridir, gerçek anlık tepeyi garanti etmez. Bellek değeri
Docker CLI'ın Linux cache düzeltmesi uygulanmış konteyner ölçümüdür, Java heap'i değildir.
CPU yüzdesi Docker ölçümüdür; yaklaşık %100 bir CPU kullanımını ifade eder. OOM kontrolü
örneklerden bağımsız olarak konteyner durumundan yapılır.

## GitHub Actions

`Realtime capacity (50 users)` workflow'u bu testin/istemcinin veya kendi workflow dosyasının
değiştiği PR ve main push'larında 60 saniyelik koşu yapar. Mevcut backend CI'daki 20 kişilik
kontrol de devam eder. Ayrıca Actions → **Realtime capacity (50 users)** → **Run
workflow** ile 60, 120 veya 300 saniye seçilebilir; workflow'un seçili dalda bulunması gerekir.

Workflow canlı servis anahtarı istemez; runner içinde kendi Docker ortamını kurar. Çıktı
dizini `realtime-capacity-report` artifact'i olarak 7 gün saklanır. Dosyalar yalnızca sentetik
test verisi içindir; gerçek yedek veya uygulama kullanıcı verisi içermez. Bu çalışma canlıda
yük üretmez, otomatik ölçeklendirme veya yeni izleme servisi kurmaz.

## İlk yerel ölçüm — 29 Kasım 2026

Son betik Docker Desktop 29.5.3 üzerinde, backend `3cc9b79df93d` kaynaklarıyla doğrulandı.
Test araçları henüz commit'e girmediğinden raporda `sourceDirty=true` bulunur. Yukarıdaki
512 MiB / 1 CPU profili ve 60 saniyelik sabit yük aşaması kullanıldı.

| Aşama | Örnek | p95 (ms) |
| --- | ---: | ---: |
| İlk katılımcı listesi | 50 | 1389,31 |
| Odak durumu | 50 | 2163,24 |
| Kişisel sayaç olayı | 50 | 104,82 |
| Mola köşesi | 50 | 1255,34 |
| Yeniden bağlantı | 10 | 1992,60 |
| Çıkış | 50 | 1958,94 |
| Tekrar giriş | 50 | 1975,80 |

457 HTTP isteğinde hata ve istemci hatası görülmedi; kullanıcı/oda mesajları karışmadı.
Sabit yük aşamasında her istemci 29 snapshot aldı. Yük sırasında alınan 12 kaynak örneğinde
backend'in en yüksek belleği yaklaşık 316,3 MiB, CPU'su %98,4; PostgreSQL'in belleği yaklaşık
53,4 MiB, CPU'su %11,16 oldu. Backend OOM yaşamadan ayakta kaldı ve son readiness kontrolü
başarılıydı. Testin konteyner, ağ ve image temizliği doğrulandı. Bu kısa yerel koşu,
uzun süreli kararlılık veya Render/Neon kapasitesi garantisi vermez.

## Kaynaklar

- [Docker bellek, swap ve CPU sınırları](https://docs.docker.com/engine/containers/resource_constraints/)
- [Docker stats ölçümlerinin anlamı](https://docs.docker.com/reference/cli/docker/container/stats/)
