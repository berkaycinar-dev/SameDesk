# `.app` alan adına geçiş

Site bugün `https://samedesk.vercel.app`, backend `https://demo-backend-bcns.onrender.com` adresinde. Bu liste
yalnızca **sitenin** adresini değiştirir; backend adresi aynı kalır. `<alan-adı>` yerine alınan adı yaz (ör. `ornek.app`).

## 1. Alan adını alırken

- [ ] Kayıt firması hesabında iki adımlı doğrulama (2FA) açık. Alan adını ele geçiren, siteyi ve e-postaları da ele geçirir.
- [ ] Otomatik yenileme, transfer kilidi (registrar lock) ve WHOIS gizliliği açık.
- [ ] Yıllık **yenileme** fiyatına bakıldı; ilk yıl indirimi yanıltabilir.
- [ ] Vercel, Render, Neon, GitHub ve Google hesaplarında da 2FA açık.

`.app` adresleri tarayıcılarda yalnızca HTTPS ile açılır (uzantının tamamı HSTS ön yükleme listesinde). Sertifikayı
Vercel ücretsiz verir ve yeniler; ayrıca sertifika alınmaz.

## 2. Geçiş sırası

Sıra önemli: önce backend yeni adresi tanır, sonra site yeni adrese taşınır. Yoksa yeni adreste giriş, API ve
WebSocket çalışmaz (backend tanımadığı adresi `403` ile reddeder).

1. **Vercel** → proje → Settings → Domains: `<alan-adı>` ve `www.<alan-adı>` ekle; `www`, ana adrese yönlensin.
   Vercel'in gösterdiği DNS kayıtlarını kayıt firmasına gir. Henüz kimseye duyurma.
2. **`render.yaml`** (PR ile). Bu dosyada değeri yazılı olanlar Blueprint eşitlemesinde Render ekranındaki değerin
   üzerine yazılır; o yüzden yalnızca ekrandan değiştirmek kalıcı olmaz.

   | Değişken | Geçiş süresince | Bitince |
   |---|---|---|
   | `CORS_ORIGINS` (API ve WebSocket) | `https://<alan-adı>,https://samedesk.vercel.app` | `https://<alan-adı>` |
   | `APP_URL` (e-postadaki bağlantılar) | `https://<alan-adı>` | aynı |
   | `GITHUB_CALLBACK_URL` | `https://<alan-adı>/github-baglandi` | aynı |
   | `GOOGLE_REDIRECT_URI` | `https://<alan-adı>/google-giris` | aynı |

   `CORS_ORIGINS`'e `*` ya da `*.vercel.app` yazma.
3. **GitHub App** ayarları (adım 2 yayına girmeden): Callback URL'lere `https://<alan-adı>/github-baglandi` ekle,
   Setup URL'i `https://<alan-adı>/github-kuruldu` yap. Webhook URL'i backend'i gösterir, **değişmez**.
4. **Google girişi** açıksa ya da açılacaksa: Authorized redirect URIs'e `https://<alan-adı>/google-giris`, Branding'e
   yeni alan adı, gizlilik ve koşullar adresleri (`docs/google-giris-kurulum.md`).
5. **`frontend/index.html`**: `canonical`, `og:url`, `og:image`, `twitter:image` (dört adres).
6. Yeni adreste dene (bölüm 3). Sonra Vercel'de `samedesk.vercel.app`'i yeni adrese yönlendir; eski davet bağlantıları
   çalışmaya devam eder.
7. Birkaç hafta sonra eski adresi `CORS_ORIGINS`'ten ve GitHub/Google listelerinden çıkar.

Bilinmesi gereken: tarayıcı oturumu adrese bağlı saklar. Geçişte **herkes bir kez yeniden giriş yapar**; hesap, puan ve
sunucuya eşitlenen ayarlar kaybolmaz, yalnızca o tarayıcıda duran yerel kayıtlar (ör. avatar kombinleri) taşınmayabilir.

## 3. Doğrulama

```sh
curl -sI https://<alan-adı>/ | grep -iE "content-security-policy|x-frame-options|strict-transport"
curl -s -o /dev/null -D - -X OPTIONS -H "Origin: https://<alan-adı>" -H "Access-Control-Request-Method: GET" \
  https://demo-backend-bcns.onrender.com/api/v1/ping
```

- [ ] İlk komut üç başlığı da gösterir; ikincisi `200` ve `access-control-allow-origin: https://<alan-adı>` döner.
- [ ] Yabancı bir `Origin` ile ikinci komut `403` döner.
- [ ] Kayıt, giriş, iki tarayıcıyla aynı odada canlı durum (WebSocket) çalışır.
- [ ] GitHub bağlama ve (açıksa) Google girişi yeni adrese geri döner.
- [ ] Tarayıcı konsolunda `Content Security Policy` hatası yok.

## 4. E-posta (açılacaksa)

- [ ] Resend'de alan adını doğrula: verdiği SPF ve DKIM kayıtlarını DNS'e gir.
- [ ] DMARC kaydı ekle: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:<okunan-adres>`. Raporlar temizse `p=quarantine` yap.
- [ ] Render'a `MAIL_PROVIDER=resend`, `RESEND_API_KEY`, `MAIL_FROM` gir.
- [ ] E-posta hiç kullanılmayacaksa adına sahte posta gönderilmesin diye: TXT `v=spf1 -all` ve `_dmarc` TXT `v=DMARC1; p=reject`.

## Güvenlik başlıkları

Sitenin başlıkları `frontend/vercel.json` içindedir. CSP yalnızca listedeki kaynaklara izin verir:

- `index.html`'deki satır içi betik değişirse `script-src` içindeki hash de değişmeli.
- Dışarıdan bir kaynak (analitik, yazı tipi, görsel) eklenirse ilgili satıra yazılmalı; yoksa tarayıcı engeller.
- Backend `api.<alan-adı>` gibi bir adrese taşınırsa `connect-src`'de hem `https://` hem `wss://` hali değişmeli;
  `frontend/src/site/api.js` ve GitHub App'in webhook URL'i de. Vercel'deki `VITE_API_URL` farklı bir backend'i
  gösterirse CSP onu da engeller.

`frontend/test/securityHeaders.test.mjs` hash ve backend adresi uyuşmazsa CI'da hata verir (`VITE_API_URL` hariç).

## Sonraya kalan

- Yenileme (refresh) token'ı tarayıcı deposunda duruyor; sayfaya sızan bir betik okuyabilir. CSP bu riski azaltır, kaldırmaz.
  Backend `api.<alan-adı>` adresine alınırsa `HttpOnly` çereze geçilebilir. Giriş akışını değiştirdiği için backend ve
  frontend sahipleriyle ayrı bir iş.
