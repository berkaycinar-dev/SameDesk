# Yönetim paneli

Adres: `https://<site>/yonetim`. Kurucu ekip içindir; sitede bağlantısı yoktur, yetkisi olmayan herkes (oturumsuz ziyaretçi dahil) sıradan "Sayfa bulunamadı" görür ve API bilinmeyen adresle aynı 404'ü verir. Sitenin JavaScript dosyalarını inceleyen biri `yonetim` adresini bulabilir; bu gizlilik bir güvenlik sınırı değildir, veri ve işlemler sunucuda korunur. Kod: `admin/` (backend), `frontend/src/admin/`; tablolar: `V40__admin_panel.sql`.

## Kim ne yapabilir

| | Yönetici (`ADMIN`) | İzleyici (`VIEWER`) |
|---|---|---|
| Yeni kullanıcılar, kişi ayrıntısı, şikâyetler, geri bildirim, işlem kaydı | görür | görür |
| Ad ve çalışma satırını temizlemek, şikâyeti kapatmak | yapar | yapamaz |
| Hesabı askıya almak ve geri açmak, e-postanın tamamını görmek | kodla yapar | yapamaz |

Askıya alınan kişinin bütün oturumları ve oda bağlantıları biter, yeniden giremez; verisi silinmez. Panel yetkisi olan hesap panelden askıya alınamaz (önce yetkisi alınır). Şikâyet edenin kimliği panelde görünmez.

## Güvenlik

- **Giriş:** site hesabı + telefondaki doğrulama uygulamasının 6 haneli kodu (TOTP). Her kod bir kez geçer. 10 yedek kod vardır, her biri bir kez çalışır.
- **Yetki** her istekte veritabanından okunur; yetkisi alınan kişi bir sonraki istekte düşer.
- **Süre:** 30 dakika işlemsizlikte, en geç 12 saatte panel oturumu biter; kod yeniden istenir. Site oturumu kapanınca panel oturumu da biter.
- **Kilit:** art arda 5 yanlış koddan sonra 15 dakika kod kabul edilmez; süre her yeni kilitte iki katına çıkar (en çok bir gün). Üyenin site şifresini bilen biri yanlış kod girerek onu kilitli tutabilir; `admin_grant` kilidi kaldırır, kişi şifresini de değiştirmelidir.
- **Saklama:** telefon anahtarı `ADMIN_PANEL_KEY` ile şifreli (AES-GCM), yedek kodlar ve oturumlar yalnız özet olarak durur.
- **İşlem kaydı** (`admin_audit`) değiştirilemez ve silinemez (veritabanı tetikleyicisi). Kişi adı ya da e-posta değil yalnız kimlik numarası tutar.

## Yetki vermek ve almak

Tek yol veritabanıdır (Neon → SQL Editor ya da `psql`); sitede ve API'de bunu yapan bir uç yoktur. Kişinin e-postası doğrulanmış bir site hesabı olmalı.

```sql
select admin_grant('kisi@ornek.com', 'VIEWER');   -- ya da 'ADMIN'
select admin_revoke('kisi@ornek.com');
```

`admin_grant` bir **kurulum kodu** döndürür: bir kez görünür, 24 saat geçerlidir, bir kez çalışır. Kodu kişiye site dışından (yüz yüze, telefon) ilet; e-postayla gönderme. Hesabın şifresini ele geçiren biri bu kod olmadan kendi telefonunu bağlayamaz. Kişi `/yonetim` adresinde kodu yazar, çıkan kareyi telefonuyla okutur ve yedek kodlarını saklar.

Telefon kaybolursa, yedek kod biterse ya da kilit beklenmek istenmezse `admin_grant` yeniden çalıştırılır: eski eşleştirme, yedek kodlar ve açık panel oturumları silinir, yeni kurulum kodu gelir.

## Canlıya almak

1. Render → backend → Environment: `ADMIN_PANEL_KEY` ekle. Değer: `openssl rand -hex 32` çıktısı (en az 32 karakter, `JWT_SECRET`'tan farklı). Boşken panel kapalıdır.
2. Deploy bitince Neon SQL Editor'de, herkesin kendi site hesabının e-postasıyla:
   - Berkay, Servet, Enes ve Arda, dördü de yönetici (her biri ayrı): `select admin_grant('<e-posta>', 'ADMIN');`
3. Her kurulum kodunu sahibine site dışından ilet; 24 saat içinde `https://samedesk.app/yonetim` adresinde eşleştirsin.
4. Denetim: `select u.username, m.role, m.paired_at from admin_members m join users u on u.id = m.user_id;`

`ADMIN_PANEL_KEY` değişirse saklanan telefon anahtarları okunamaz: herkese `admin_grant` yeniden çalıştırılır. Anahtarı silmek paneli hemen kapatır.

Birleştirme sırası: önce kayıt kaynağı (V39, `feat/signup-source`), sonra panel (V40). Ters sırada Flyway V39'u geç kalmış sayar ve uygulama açılmaz. Kaynak yokken panel "toplanmıyor" gösterir.

## Yerelde denemek

Docker Desktop açıkken depo kökünde:

```sh
node backend/scripts/panel-local.mjs
```

Kendi veritabanını (Docker, port 5433), backend'i (8080) ve siteyi (5173) açar; örnek yönetici, izleyici ve sıradan kullanıcı hesaplarını kurulum kodlarıyla yazar. `--yeni` baştan hazırlar, `--sil` veritabanını kaldırır. Yalnız kendi Docker kabına ve başlattığı sunucuya yazar; canlı bir adres almaz.

## Uçlar

Hepsi `/api/v1/admin` altında, `Authorization: Bearer <site token'ı>` ve (ilk üçü dışında) `X-Panel-Session: <panel token'ı>` ister. Herkese açık `contracts/openapi.yaml` dosyasında bilerek yoktur.

| Uç | İş |
|---|---|
| `GET /session` | Rol ve adım: `PAIR`, `CODE`, `OPEN` |
| `POST /pairing`, `POST /pairing/confirm` | Kurulum koduyla telefon eşleştirme, yedek kodlar |
| `POST /session`, `DELETE /session` | Kodla açma, kilitleme |
| `GET /users?period=TODAY\|LAUNCH\|DAYS14`, `GET /users/{id}` | Yeni kullanıcılar, ayrıntı |
| `POST /users/{id}/email`, `/suspend`, `/reopen` | Kod ister (`{code}`), yalnız yönetici |
| `POST /users/{id}/clear-name`, `/clear-working-on` | Yalnız yönetici |
| `GET /reports?open=true\|false`, `POST /reports/{id}/close` | `{outcome, code}`; kod yalnız `SUSPENDED` sonucunda |
| `GET /feedback`, `GET /audit` | Geri bildirim, işlem kaydı |

Retler: 404 (yetki yok ya da panel kapalı), 403 `ADMIN_CODE_REQUIRED`, 403 `ADMIN_ONLY`, 409 `ADMIN_CODE_INVALID`, 429 `ADMIN_LOCKED` (`Retry-After`), 409 `ADMIN_TARGET_IS_MEMBER`, 409 `ADMIN_REPORT_CLOSED`.
