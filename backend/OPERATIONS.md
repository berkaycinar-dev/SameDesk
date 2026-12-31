# API logları ve istek takibi

Prod profilinde Spring Boot'un yerleşik Logstash JSON çıktısı kullanılır. Her log olayı tek JSON satırıdır; uygulama banner'ı kapalıdır. Loglar konsola çıkar ve yayın sağlayıcısının mevcut log ekranından okunur. Yerel geliştirmede mevcut metin formatı korunur; HTTP tamamlanma satırı aynı takip numarasını okunabilir biçimde içerir. Yeni bir log sunucusu veya paket gerekmez.

## Bir isteği bulma

`/api/*` isteklerinin yanıtında sunucunun ürettiği UUID `X-Request-ID` başlığında bulunur. Gelen istekteki aynı başlık kullanılmaz; her istek yeni kimlik alır. Tarayıcı geliştirici araçlarının Network bölümünde ilgili yanıtın başlığı okunabilir. İzin verilen frontend origin'lerinde JavaScript'in de okuyabilmesi için CORS expose listesine eklenmiştir. Arayüzde kullanıcıya gösterme işi ayrı entegrasyondur.

Bu numarayı Render log ekranında aratarak ilgili HTTP kaydına ulaşın. Dışarı alınmış JSON log dosyasında örnek:

```sh
jq 'select(.requestId == "00000000-0000-4000-8000-000000000000")' application.log
```

Örnek tamamlanma kaydının ilgili alanları:

```json
{
  "event": "http.request.completed",
  "requestId": "00000000-0000-4000-8000-000000000000",
  "http_method": "GET",
  "http_route": "/api/v1/rooms/{roomId}",
  "http_status": 404,
  "duration_ms": 12,
  "completion": "completed",
  "level": "WARN"
}
```

- `http_route` gerçek yolun yerine Spring'in eşleşen şablonudur. Controller'a ulaşmadan reddedilen isteklerde `unmapped` yazılır.
- `duration_ms`, senkron API zincirinin başlangıcından tamamlanmasına kadar geçen süredir; sunucunun monoton saatiyle ölçülür.
- 2xx/3xx kayıtları INFO, 4xx kayıtları WARN, 5xx kayıtları ERROR düzeyindedir.
- `completion=exception`, zincirden yakalanmamış hata çıktığını gösterir. Bu durumda yanıt henüz hata durumuna geçmemişse logdaki durum 500 olarak tahmin edilir; filtre hata yanıtını yazmaz ve hatayı yutmaz.
- Filtre güvenlik zincirinden önce çalışır; 401 ve hız sınırı yanıtları da kimlik alır. Thread'in önceki log bağlamı istek sonunda geri yüklenir.

Bu HTTP kaydı parola, JWT, cookie, istek/yanıt gövdesi, query string, gerçek yol parametreleri veya IP içermez. Kimlik/yetki kuralları ve hata DTO'ları aynı kalır. Başka logger'ların çıktısı bu filtrenin alanlarından ayrı değerlendirilir.

`/actuator/health` ve WebSocket mesajları bu HTTP tamamlanma filtresinin kapsamı dışındadır. Sağlık yoklamaları logu doldurmaz. STOMP olaylarındaki mevcut `eventId` ayrı bir olay kimliğidir; bu teslim dağıtık tracing, kalıcı log saklama, alarm veya WebSocket başına izleme eklemez.

## Kapanma (deploy ve yeniden başlatma)

`server.shutdown: graceful` ve `spring.lifecycle.timeout-per-shutdown-phase: 20s` açıkça yazılıdır. SIGTERM gelince uygulama yeni istek almaz, süren istekler en çok 20 saniye içinde biter; Render süreci 30 saniye sonra öldürür. Bellek içi STOMP bağlantıları kapanışta düşer, istemci yeniden bağlanır.

## Metrikler ve alarm

`GET /actuator/prometheus` Prometheus biçiminde metrik verir. Açık değildir: `METRICS_TOKEN` (en az 32 rastgele karakter, yalnız ortam değişkeni) boşsa yol 404 döner; doluysa `Authorization: Bearer <METRICS_TOKEN>` ister (yoksa ya da yanlışsa 401). Kullanıcı JWT'si geçmez. Render'da tek port açık olduğu için ayrı yönetim portu yerine bu yol seçildi. Token üretmek: `openssl rand -hex 32`, Render'da `METRICS_TOKEN` olarak gir (`render.yaml`'da `sync: false`).

Hazır gelenler (Micrometer): `http_server_requests_seconds_*` (durum ve şablon yola göre; 5xx oranı ve webhook 4xx/5xx buradan, `uri="/api/v1/integrations/github/webhook"`), `hikaricp_connections_*` (`pending`, `acquire`, `timeout`: havuz bekleme süresi ve tükenme), JVM ve işlem metrikleri. Bu çalışmada eklenenler:

| Metrik | Anlamı |
|---|---|
| `samedesk_rooms_active` | İçinde en az bir kişi olan oda sayısı (her taramada tek sayım sorgusu) |
| `samedesk_stomp_connections` | CONNECT'ten geçmiş açık STOMP bağlantısı |
| `samedesk_auth_login_failures_total` | Yanlış e-posta ya da parola ile reddedilen giriş |
| `samedesk_ratelimit_rejected_total{scope}` | 429 sayısı; `scope` = `ip`, `user`, `login_email` |

Etiketlerde e-posta, IP ya da yol yoktur; her metrikte `application="samedesk-backend"` etiketi vardır.

Önerilen alarm kuralları (kurulumu bir kez elle yapılır; kod tarafı hazır):

- 5xx oranı: `sum(rate(http_server_requests_seconds_count{status=~"5.."}[5m])) / sum(rate(http_server_requests_seconds_count[5m])) > 0.05` 5 dk boyunca.
- Havuz tükenmesi: `hikaricp_connections_pending > 0` 2 dk boyunca ya da `increase(hikaricp_connections_timeout_total[5m]) > 0`.
- Webhook hatası: `sum(rate(http_server_requests_seconds_count{uri="/api/v1/integrations/github/webhook",status=~"[45].."}[10m])) > 0`.
- Giriş saldırısı: `rate(samedesk_auth_login_failures_total[5m]) > 1` ya da `rate(samedesk_ratelimit_rejected_total{scope="login_email"}[5m]) > 0.2`.
- Bağlantı sayısı: `samedesk_stomp_connections` beklenmedik düşüş (deploy dışında) ve `up == 0`.

Bağlanacak dış hesap Berkay'ındır: Grafana Cloud (ücretsiz katman; Alloy/Agent ya da `remote_write`) ya da herhangi bir Prometheus, hedef `https://<backend>/actuator/prometheus` + bearer token. Render ücretsiz planı uyuduğunda hedef de yanıt vermez; `up == 0` alarmı bu yüzden uyku saatlerinde gürültü yapabilir. Hata takibi (Sentry vb.) bu işe dahil değildir.

## Kullanıcı şikâyetleri

Şikâyetler yönetim panelinden okunur ve kapatılır ([ADMIN_PANEL.md](ADMIN_PANEL.md)). Panel kapalıysa SQL ile (`user_reports`); açık olanlar, en eskisi başta:

```sql
select r.id, r.created_at, r.reason, r.note, reporter.username as sikayet_eden,
       reported.id as kisi_id, reported.username as kisi, reported.display_name, reported.working_on,
       room.name as oda, count(*) over (partition by r.reported_id) as kisi_hakkinda_acik
from user_reports r
join users reporter on reporter.id = r.reporter_id
join users reported on reported.id = r.reported_id
left join rooms room on room.id = r.room_id
where r.resolved_at is null
order by r.created_at;
```

`display_name` ve `working_on` kişinin şu anki metnidir; şikâyet anındaki hâli `reported_name` ve `reported_working_on` sütunlarındadır (V40'tan önceki şikâyetlerde boş). İncelenen şikâyeti kapatmak (sonra aynı kişi yeniden şikâyet edilebilir):

```sql
update user_reports set resolved_at = now() where id = '<id>' and resolved_at is null;
```

Not kişisel veridir: dışarı kopyalanmaz. Satırlar 365 gün sonra ya da iki hesaptan biri silinince gider.

## Doğrulama

`./mvnw verify` takip numarasının üretimini, aynı thread'de kimlik karışmamasını, hata durumlarını ve filtre kaydının hassas verileri içermemesini sınar.

Geçici PostgreSQL ile, prod profilinin gerekli DB/JWT/origin ayarlarını vererek uygulamayı açın. Test origin'i `https://observability.example.test` olmalıdır. Uygulamanın stdout çıktısını dosyaya yönlendirin:

```sh
java -jar backend/target/backend-0.1.0-SNAPSHOT.jar --spring.profiles.active=prod > backend/target/backend-observability.log 2>&1
```

Ayrı terminalde depo kökünde:

```sh
node backend/scripts/observability-smoke.mjs http://127.0.0.1:8080 backend/target/backend-observability.log
```

Bu betik yalnızca yerel backend'i kabul eder ve tek bir deneme hesabı oluşturur. Gerçek 200/201/401/404 yanıtları, CORS, yanıt/log kimliği eşleşmesi, JSON çıktısı ve deneme token/parola değerlerinin logda bulunmaması doğrulanır. Backend CI aynı denemeyi ayrı prod sürecinde, rastgele geçici JWT anahtarıyla çalıştırır. Başarısızlıkta prod uygulama logu mevcut hata raporuna eklenir.

Bu PR yayınlandığında Render'ın mevcut prod profili JSON formatını kullanır. Bu çalışmada canlı ortam ayarı veya harici servis hesabı değiştirilmez.

GitHub commit bonusu loglarını okuma ve webhook teslimatlarını izleme: [GITHUB_WEBHOOK_OPS.md](GITHUB_WEBHOOK_OPS.md).
