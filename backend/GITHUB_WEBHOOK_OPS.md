# GitHub commit bonusu: canlı kurulum ve işletme

Bu kılavuz commit bonusunun canlı ortamda **kurulması, doğrulanması, izlenmesi ve secret değişimi** içindir.
Puan kuralları, değişkenlerin tam listesi ve App'in temel ayarları `backend/README.md` → "GitHub commit
bonusu" bölümündedir; burada tekrar edilmez. Kurallar (`CommitRules`, `CommitCreditService`) bu kılavuzun
konusu değildir.

Her şey ücretsiz planlarla yürür: Render free web service, Neon free, ücretsiz GitHub App. Ek servis,
ücretli plan veya dış uyandırma servisi gerekmez (gerekçe: "Render'ın uyuması" bölümü).

## 1. Canlıya ilk kurulum

1. GitHub App'i README'deki adımlarla oluşturun. Webhook URL:
   `https://demo-backend-bcns.onrender.com/api/v1/integrations/github/webhook`, content type
   `application/json`. Callback URL: `https://samedesk.vercel.app/github-baglandi`.
2. Webhook secret'ı kendi bilgisayarınızda üretin ve hiçbir dosyaya yazmayın:

   ```sh
   openssl rand -hex 32
   ```

   Aynı değer hem GitHub App'in "Webhook secret" alanına hem Render'daki `GITHUB_WEBHOOK_SECRET`'a girilir.
3. Render → `demo-backend` → Environment ekranına değerleri elle girin: `GITHUB_CLIENT_ID`,
   `GITHUB_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`,
   `GITHUB_APP_PRIVATE_KEY`. `render.yaml` bunları `sync: false` ile tanımlar; değerler repoya girmez.
   - Private key `.pem` dosyasını olduğu gibi yapıştırmak çok satırlı olur. Tek satır isteniyorsa PEM'in
     base64'ünü kullanın (`base64 -w0 app.pem`). Anahtar hatalıysa **uygulama açılmaz**: deploy başarısız
     olur ve Render deploy logunda başlangıç hatası görünür. Değeri düzeltip yeniden kaydedin.
   - İndirilen `.pem` dosyasını değeri girdikten sonra güvenli bir yerde saklayın ya da silin; repo
     klasörüne koymayın.
4. Kaydedince Render yeniden deploy eder. `/actuator/health/readiness` `UP` olunca bir sonraki adıma geçin.
5. `GITHUB_TOKEN_KEY` (**zorunlu**, Blueprint `generateValue` ile üretir; elle: `openssl rand -hex 32`). GitHub
   bağlama açıkken `prod`'da boş, 32 bayttan kısa ya da `JWT_SECRET` ile aynıysa uygulama açılmaz. Ayrı anahtar,
   `JWT_SECRET` sızsa ya da değişse de saklanan GitHub token'larını korur. Anahtar sonradan eklendiğinde, daha önce
   `JWT_SECRET`'tan türetilmiş anahtarla saklanan token'lar okunmaya devam eder; yeniden bağlamak gerekmez.

## 2. Kurulumu doğrulama

GitHub → Settings → Developer settings → GitHub Apps → App → **Advanced** → **Recent Deliveries**.
App oluşturulunca GitHub bir `ping` gönderir. Kayda tıklayıp **Response** sekmesine bakın:

| Yanıt | Anlamı | Yapılacak |
|---|---|---|
| `200` `{"result":"pong"}` | Secret eşleşiyor, webhook çalışıyor | — |
| `200` `{"result":"ok","credited":N}` | Push işlendi; `N` commit puan aldı (0 olabilir, kurala uymadı) | Neden 0 olduğu logda: aşağıda |
| `202` `ignored` / `sender not linked` / `account not linked` | İmza doğru, olay ilgisiz ya da push'u yapan hesap siteye bağlı değil | Normal |
| `401` `bad signature` | GitHub'daki secret ile Render'daki `GITHUB_WEBHOOK_SECRET` farklı | İki tarafa aynı değeri yeniden girin |
| `403` `webhooks are not configured` | Render'da `GITHUB_WEBHOOK_SECRET` boş | Değeri girin, deploy'u bekleyin |
| `400` `bad payload` | Gövde JSON değil; çoğunlukla content type `form` seçilmiş | App'te content type'ı `application/json` yapın |
| Zaman aşımı / `502` / `503` | Backend o an uyanıyordu ya da deploy oluyordu | "Render'ın uyuması" bölümü |

Her kayıtta **Redeliver** düğmesi vardır. Ping'i yeniden göndermek zararsızdır.

Hesap bağlama denemesi: sitede GitHub'ı bağlayın. Render logunda `github linked user=...` görünmeli.
`409 GITHUB_NOT_CONFIGURED` dönüyorsa `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` boştur.

## 3. Render'ın uyuması (ücretsiz plan)

Render free servisi gelen trafik olmadan ~15 dakika kalınca kapanır, ilk istekte 30–60 sn içinde uyanır.
GitHub webhook'a 10 sn bekler, sonra teslimatı başarısız sayar ve **kendiliğinden tekrar denemez**.

Bu, commit bonusu için **küçük bir risktir**, çünkü:

- Commit yalnızca kişi commit bonuslu odada `FOCUS` durumundayken ya da odağı bittikten sonraki 10 dk içinde
  sayılır. Biri odadayken frontend backend'le sürekli konuşur (presence/STOMP), bu yüzden backend zaten
  uyanıktır. 10 dk'lık süre, 15 dk'lık uyku eşiğinden kısadır.
- Uyku sırasında gelen bir push zaten hiçbir kurala uymazdı, yani kaybolan puan yoktur.
- Kaçan `installation` olaylarının etkisi yok: kurulum bilgisi 90 sn önbellekte tutulur, sonra GitHub'dan
  yeniden okunur.
- Herkese açık repolardaki push'ları geç kredi (events poller) zaten push zamanına göre ayrıca bulur.

Bu yüzden 7/24 açık tutma (ücretli plan ya da dışarıdan periyodik ping) **gerekmez**. Dışarıdan ping ile
uyanık tutmak ücretsiz kotanın (ayda 750 instance saati) neredeyse tamamını tek servise harcar; önerilmez.

**Kaçan teslimatları bulmak ve yeniden göndermek:** `node backend/scripts/github-deliveries.mjs` GitHub'ın
başarısız teslimatlarını listeler (`GITHUB_APP_ID` ve `GITHUB_APP_PRIVATE_KEY` ortamdan okunur, Render'dakiyle
aynı değerler; hiçbir yere yazılmaz). `--redeliver` yalnız son `--max-age` (varsayılan 15 dk) içindeki başarısız
`push` teslimatlarını yeniden gönderir. Aynı commit iki kez sayılmaz. Bunu ancak uyku ya da deploy kesintisinden
hemen sonra, kişiler hâlâ odadayken kullanın (aşağıdaki not).

**Sunucu tarafında zaten yapılanlar:** webhook yanıtı hızlı döner (yalnız imza, ön kontrol ve en çok birkaç
GitHub çağrısı; GitHub çağrıları 3 sn bağlantı, 5 sn okuma zaman aşımlı, bir commit sayılınca döngü biter), aynı
SHA ikinci kez gelirse zararsızdır (`github_commit_credits` birincil anahtarı), kapanışta (SIGTERM) çalışan istekler
bitirilir (`server.shutdown: graceful`), frontend site açılınca `GET /api/v1/ping` ile sunucuyu uyandırır ve uyanma
bandı gösterir. `GET /api/v1/ping` veritabanına dokunmaz: dışarıdan uyandırma/ping kullanılırsa bu adres seçilmeli
(sağlık ucu `/actuator/health/readiness` veritabanını da uyandırır ve Neon'un ücretsiz hesaplama süresini harcar).

**Elle yeniden gönderme (Redeliver) hakkında:** Puan zamanı, webhook'un sunucuya *geldiği* andır. Saatler
sonra yeniden gönderilen bir push o anki odak durumuna göre değerlendirilir; çoğu zaman sayılmaz. Redeliver
yalnızca secret düzeltildikten hemen sonra, kişi hâlâ odaktayken anlamlıdır. Aynı commit iki kez gelirse bir
kez sayılır (`github_commit_credits` birincil anahtarı), yani yeniden göndermek puanı ikilemez.

## 4. İzleme (ücretsiz, mevcut araçlarla)

Ek alarm servisi yok. Prod logları JSON'dur ve Render → Logs ekranında aranır (`backend/OPERATIONS.md`).

| Aranacak | Anlamı |
|---|---|
| `github push user=` | Webhook'tan gelen push; `credited=` kaç commit sayıldı |
| `reason=NOT_FOCUSING` / `NOT_IN_COMMIT_ROOM` / `TOO_SOON` / `DAILY_LIMIT` | Commit sayılmadı, nedeni (beklenen davranış) |
| `commit credited user=` | Puan yazıldı; `late=true` ise geç krediden geldi |
| `github events user=` | Geç kredi poller'ı bir kişiyi okudu |
| `[github] events poll failed` | Poller hata verdi (ERROR). Tekrar ediyorsa incele |
| `github events unavailable` / `compare unavailable` / `commit unavailable` | GitHub API'ye ulaşılamadı ya da rate limit; geçiciyse sorun değil |
| `github token exchange refused` / `token refresh refused` | OAuth tarafı reddetti; client secret yanlış ya da değişmiş olabilir |
| `github user token dropped` | Kişinin token'ı silindi; geç kredi için yeniden bağlaması gerekir |
| `"http_route":"/api/v1/integrations/github/webhook"` ve `"http_status":401` | Secret uyuşmuyor ya da biri imzasız istek gönderiyor |

Haftalık kısa kontrol: GitHub → App → Recent Deliveries listesinde kırmızı (başarısız) kayıt var mı; Render
logunda `events poll failed` sayısı artıyor mu.

## 5. Secret değiştirme (rotation)

Bir secret sızdıysa ya da emin değilseniz hemen değiştirin. Sıra önemlidir:

- **Webhook secret:** Yeni değeri üretin → Render'da `GITHUB_WEBHOOK_SECRET`'ı güncelleyin → deploy bitince
  GitHub App'teki secret'ı aynı değere çevirin. Arada gelen teslimatlar `401` döner; GitHub ekranından
  gerekirse Redeliver edin.
- **Client secret:** GitHub aynı anda iki client secret'a izin verir. Yenisini üretin → Render'a girin →
  deploy bitince eskisini GitHub'dan silin. Kesinti olmaz.
- **Private key:** GitHub bir App'e birden çok anahtar tanımlamaya izin verir. Yenisini üretin → Render'a girin
  → deploy bitince eskisini GitHub'dan silin.
- **`JWT_SECRET`:** Eski değeri `JWT_SECRET_PREVIOUS`'a, yenisini `JWT_SECRET`'a girin; açık oturumlar kapanmaz (refresh token'lar anahtardan bağımsız, eski access token'lar 15 dk içinde biter). 15 dakika sonra `JWT_SECRET_PREVIOUS`'u silin. `JWT_SECRET_PREVIOUS` olmadan döndürmede herkesin access token'ı hemen geçersiz olur, istemci refresh ile yenisini alır. Saklanan GitHub token'ları etkilenmez (`GITHUB_TOKEN_KEY` ayrı). Ancak
  ayrıştırmadan önce saklanmış ve henüz yeni anahtarla yeniden yazılmamış token'lar eski `JWT_SECRET`'tan türetilmiş
  anahtarla okunur; o token'lar geçersiz olur (kullanıcı GitHub'ı yeniden bağlar).
- **`GITHUB_TOKEN_KEY`:** Eski değeri `GITHUB_TOKEN_KEYS_PREVIOUS`'a taşıyın, yenisini `GITHUB_TOKEN_KEY`'e girin.
  Eski anahtarla saklanan token'lar okunmaya devam eder, yeni yazılanlar yeni anahtarla şifrelenir. Uygulama her
  açılışta eski anahtarla ya da eski biçimde (`v1:`) kalan token'ları güncel anahtarla yeniden yazar (log:
  `github user tokens re-encrypted`). Bu satır göründükten sonra eski anahtar listeden çıkarılabilir. Eski anahtarı listeden çıkarmak, onunla kalan token'ları geçersiz kılar; puanlar
  ve bağlantılar silinmez, yalnızca geç kredi için yeniden bağlamak gerekir.

Hiçbir secret repoya, issue'ya, PR açıklamasına, sohbet mesajına veya CI loguna yazılmaz.

## 6. Bilinen sınırlar

- Webhook ucu herkese açıktır ve gövdeyi imzayı kontrol etmeden önce okur. Gövde en çok 5 MB'tır
  (`app.github.webhook-max-bytes`); fazlası 413 alır, bellekte 5 MB'tan fazlası tutulmaz. GitHub'ın gövdeleri
  en fazla 25 MB olabilir; 5 MB'ı aşan bir push (binlerce commit) bu yüzden sayılmaz. IP başına dakikada 300
  istek sınırı da vardır (`app.rate-limit.limits`).
- Geç kredi poller'ının durumu (ETag, okunan push'lar) bellektedir. Yeniden başlatmada push'lar tekrar okunur;
  benzersiz SHA tekrar puanı engeller. Tek sunucu varsayılır; çok sunuculu kurulumda her sunucu ayrı okur.
- Gizli repolardaki push'lar yalnızca App o repoya kuruluysa webhook'la gelir.
- Bu kılavuz canlı ayarı değiştirmez. Değerleri Render ve GitHub ekranlarına yetkili ekip üyesi elle girer.
