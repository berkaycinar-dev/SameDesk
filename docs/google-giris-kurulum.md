# Google ile giriş: kurulum

Kod hazır; Google istemcisi tanımlanana kadar özellik kapalıdır. Env yokken uygulama normal açılır,
`GET /api/v1/auth/google` `{"enabled": false}` döner, giriş/kayıt sayfasında Google düğmesi görünmez,
Google uçları `503 GOOGLE_NOT_CONFIGURED` verir.

## Nasıl çalışır (kısa)

1. Frontend `POST /api/v1/auth/google/start` çağırır (bağlama ve doğrulama için oturumlu
   `POST /api/v1/users/me/google/start`). Backend `state`, PKCE `code_verifier` (S256) ve `nonce` üretir;
   `state`'in SHA-256 özetini, verifier ve nonce ile `google_auth_requests` tablosuna 10 dakikalığına yazar.
2. Tarayıcı Google'a gider (`scope=openid email`, `prompt=select_account`), Google
   `GOOGLE_REDIRECT_URI` sayfasına (`/google-giris`) `code` ve `state` ile döner.
3. Frontend `state`'i aynı sekmede başlattığı istekle karşılaştırır, sonra `code` + `state`'i
   `POST /api/v1/auth/google/login` (ya da `/users/me/google`, `/users/me/google/reauth`) ile gönderir.
4. Backend `state` kaydını tek seferlik siler (`DELETE … RETURNING`), `code`'u client secret ve verifier ile
   Google'ın token ucunda id_token'a çevirir, id_token'ı Google JWKS ile doğrular: imza, `iss`
   (`https://accounts.google.com` / `accounts.google.com`), `aud` = client id, `azp`, `exp`/`iat`, `nonce`,
   `email_verified = true`.
5. Hesap önce Google `sub` ile bulunur. Bağlı hesap yoksa ve e-posta başka hesapta kayıtlıysa, hesap
   **yalnızca güvenliyse kendiliğinden bağlanır** ve oturum açılır. Koşulların hepsi gerekir: hesabın e-postası
   SameDesk'te doğrulanmış, Google adresi `@gmail.com` (`googlemail.com` sayılmaz), hesap silinmemiş, hesaba
   başka bir Google hesabı bağlı değil. Şifre, diğer oturumlar ve veriler değişmez. Biri sağlanmazsa
   `409 GOOGLE_EMAIL_IN_USE`; kullanıcı şifresiyle girip Ayarlar › Hesap'tan "Google'ı bağla" der (şifreli
   hesapta şifre istenir). Oturum ve token'lar e-posta/şifre girişiyle aynıdır (access + refresh).
6. Google ile açılan hesabın şifresi yoktur (`password_hash` boş). Şifre değiştirme/belirleme, e-posta
   değiştirme ve hesap silme bu hesapta Google ile yeniden doğrulamadan gelen 5 dakikalık tek kullanımlık
   `reauthToken` ile çalışır. Şifresiz hesapta Google bağlantısı kaldırılamaz (önce şifre belirlenir).

## Ortam değişkenleri (backend, Render)

| Değişken | Değer | Not |
|---|---|---|
| `GOOGLE_CLIENT_ID` | `…apps.googleusercontent.com` | Boşsa özellik kapalı |
| `GOOGLE_CLIENT_SECRET` | Google'ın verdiği secret | Gizli; yalnız Render env'de |
| `GOOGLE_REDIRECT_URI` | `https://<vercel-alan-adı>/google-giris` | Yerelde varsayılan `http://localhost:5173/google-giris` |

İsteğe bağlı: `app.google.request-ttl-minutes` (10), `app.google.reauth-ttl-minutes` (5).
Frontend (Vercel) için yeni env yok; `/google-giris` SPA yeniden yazımıyla (`frontend/vercel.json`) açılır.
Rate limit `application.yml` → `app.rate-limit` altında (start 20, login 10, hesap uçları 10 / pencere).

## Google Cloud adımları

1. https://console.cloud.google.com → proje seç ya da oluştur (ör. `samedesk`).
2. **Google Auth Platform › Branding** (eski adı OAuth consent screen): uygulama adı SameDesk, destek
   e-postası, ana sayfa, gizlilik politikası (`https://<vercel-alan-adı>/gizlilik`) ve kullanım koşulları
   (`https://<vercel-alan-adı>/kosullar`) bağlantıları, yetkili alan adı (Vercel alan adı).
3. **Audience**: User type **External**. Test aşamasında yalnız "Test users" listesindekiler girebilir;
   herkese açmak için **Publish app**. `openid` ve `email` hassas kapsam olmadığından Google doğrulaması
   gerekmez (logo eklenirse marka doğrulaması istenebilir).
4. **Data Access**: kapsamlar `openid`, `.../auth/userinfo.email` (profil kapsamı gerekmez).
5. **Clients › Create client** → Application type **Web application**, ad: `SameDesk web`.
   - **Authorized JavaScript origins**: `https://<vercel-alan-adı>` ve yerel için `http://localhost:5173`
     (akış yönlendirmeli olduğu için zorunlu değil, eklemek zararsız).
   - **Authorized redirect URIs** (birebir, sonda `/` yok):
     - `https://<vercel-alan-adı>/google-giris`
     - `http://localhost:5173/google-giris` (yerel geliştirme)
   - Önizleme (preview) alan adları değişken olduğundan eklenmez; Google girişi yalnız kayıtlı adreslerde çalışır.
6. Client ID ve Client secret'ı kopyala (secret bir kez gösterilir; kaybolursa yenisi eklenir).

## Render adımları

1. Backend servisi › **Environment** › `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
   `GOOGLE_REDIRECT_URI=https://<vercel-alan-adı>/google-giris` ekle.
2. Kaydet ve yeniden deploy et. Flyway `V35__google_signin.sql`'i uygular (`password_hash` boş olabilir,
   `users.google_sub` / `google_email`, `google_auth_requests` tablosu, `GOOGLE_REAUTH` token amacı).
3. Backend'in Google'a (`oauth2.googleapis.com`, `www.googleapis.com/oauth2/v3/certs`) çıkışı olmalı;
   Render'da varsayılan olarak açık.

## Doğrulama (canlıda, elle)

1. `GET https://<backend>/api/v1/auth/google` → `{"enabled": true}`.
2. Gizli pencerede giriş sayfası → "Google ile devam et" → hesap seç → `/google-giris` → oturum açık, ana sayfa.
3. Hesap ayarlarında Google satırı "<adres> olarak bağlı", şifre satırı "Şifre belirle" gösterir.
4. E-postası doğrulanmış, şifreli bir `@gmail.com` hesabında "Google ile devam et" o hesabı bağlayıp açar;
   şifreyle giriş de çalışmaya devam eder. E-postası doğrulanmamış ya da `@gmail.com` olmayan hesapta "Bu
   e-postayla zaten bir SameDesk hesabı var" hatası çıkar (birleştirme olmaz); o hesapla girip
   Ayarlar › Hesap › "Google'ı bağla" (şifreyle) çalışır.
5. Şifresiz hesapta hesap silme / e-posta değiştirme "Google ile doğrula" ister ve dönüşte form açık gelir.

## Bilinen sınırlar

- Testler sahte sağlayıcıyla (yerel RSA anahtarı, sahte token ucu) yapıldı; gerçek Google ile uçtan uca
  deneme istemci tanımlanınca yapılmalı.
- Google'da e-postası değişen kullanıcı `sub` ile tanınır; SameDesk e-postası kendiliğinden değişmez
  (`google_email` bağlama/girişte güncellenir).
- Google bağlantısı kaldırılınca Google tarafındaki izin kalır; kullanıcı isterse
  https://myaccount.google.com/permissions adresinden kaldırır.
