import { t } from '../i18n/index.js'
// Kullanım koşulları ve gizlilik politikası metinleri. Sitenin bugün gerçekte yaptığını anlatır:
// hesaplar ve ayarlar bu tarayıcıda tutulur, sunucuya veri gönderilmez (backend henüz yok).
// Backend devreye girince "Verileri nerede saklıyoruz" bölümleri güncellenmeli.
// NOT: Yayından önce hukuki inceleme gerekir; aşağıdaki boş sabitler doldurulmalı.

// TODO(iletişim): gerçek iletişim adresi ve veri sorumlusu gelince bu sabitleri doldur. Uydurulmaz;
// kişisel e-posta kullanılmaz. Boşken ilgili satır sayfada hiç gösterilmez (yer tutucu yayına
// sızmaz). Yayına çıkmadan önce doldurulmalı.
const CONTACT_EMAIL = ''
// veri sorumlusunun adı ve adresi (şirket ya da kişi)
const DATA_CONTROLLER = ''

export const LEGAL_DOCS = {
  kosullar: {
    get title() { return t('Kullanım koşulları') },
    get intro() { return t('SameDesk’i kullanarak aşağıdaki koşulları kabul etmiş olursun. Kısa ve anlaşılır tutmaya çalıştık.') },
    sections: [
      {
        get heading() { return t('Hizmet') },
        get body() { return [
          t('SameDesk, kamera ve mikrofon olmadan başkalarıyla aynı sanal odada çalışma hissi veren bir odaklanma aracıdır. Pomodoro sayacı, kişisel oda, ortak odalar ve avatar özellikleri sunar.'),
          t('Hizmet geliştirme aşamasındadır; özellikler önceden haber verilmeden değişebilir, eklenebilir ya da kaldırılabilir.'),
        ] },
      },
      {
        get heading() { return t('Hesabın') },
        get body() { return [
          t('Kayıt olurken verdiğin bilgilerin doğru olmasından ve şifreni gizli tutmaktan sen sorumlusun.'),
          t('Başkasının adına hesap açmak, başkasının hesabını kullanmak ya da kullanıcı adını başkasını taklit edecek şekilde seçmek yasaktır.'),
        ] },
      },
      {
        get heading() { return t('Kullanım kuralları') },
        get body() { return [
          t('Oda adlarında, görünen adlarda ve paylaştığın her şeyde hakaret, nefret söylemi, taciz, yasa dışı ya da müstehcen içerik kullanmamalısın.'),
          t('Hizmeti bozmaya, başkalarının hesaplarına erişmeye ya da sıralamayı hileyle değiştirmeye çalışmamalısın.'),
          t('Davet koduyla girilen gizli odaların kodlarını, oda sahibinin izni olmadan paylaşmamalısın.'),
        ] },
      },
      {
        get heading() { return t('Sorumluluğun sınırı') },
        get body() { return [
          t('SameDesk olduğu gibi sunulur. Kesintisiz ya da hatasız çalışacağını garanti etmiyoruz.'),
          t('Bu sürümde verilerin yalnızca kendi tarayıcında tutulur; tarayıcı verilerini silersen hesabın ve ayarların da silinir. Bu kayıptan doğan zararlardan sorumlu değiliz.'),
        ] },
      },
      {
        get heading() { return t('Hesabın kapatılması') },
        get body() { return [
          t('Bu koşulları ihlal eden hesapları uyarmadan askıya alabilir ya da kapatabiliriz.'),
          t('Hesabını istediğin zaman kullanmayı bırakabilirsin; bu sürümde tarayıcı verilerini silmen hesabını da siler.'),
        ] },
      },
      {
        get heading() { return t('Değişiklikler') },
        get body() { return [
          t('Bu koşulları güncelleyebiliriz. Önemli değişikliklerde sitede duyururuz; güncellemeden sonra kullanmaya devam etmen yeni koşulları kabul ettiğin anlamına gelir.'),
          CONTACT_EMAIL && t('Sorular için: {{CONTACT_EMAIL}}', { CONTACT_EMAIL }),
        ] },
      },
    ],
  },

  gizlilik: {
    get title() { return t('Gizlilik politikası') },
    get intro() { return t('Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında hangi verileri neden işlediğimizi ve haklarını anlatır.') },
    sections: [
      {
        get heading() { return t('Hangi verileri topluyoruz') },
        get body() { return [
          t('Hesap bilgileri: görünen ad, kullanıcı adı, e-posta adresi ve şifren. Şifren düz metin olarak saklanmaz; geri çevrilemeyen bir özeti (PBKDF2-SHA256, kullanıcıya özel tuzla) saklanır.'),
          t('Kullanım tercihleri: avatarın, kişisel odanın tasarımı ve ortam sesi ayarı, açık/koyu mod seçimi, bugünkü pomodoro sayın ve odak süren.'),
          t('Kamera, mikrofon, konum ya da rehber verisi toplamıyoruz. Ortam sesleri cihazında üretilir; ses kaydı yapılmaz.'),
        ] },
      },
      {
        get heading() { return t('Verileri nerede saklıyoruz') },
        get body() { return [
          t('Bu sürümde bütün veriler yalnızca kullandığın tarayıcının yerel depolamasında (localStorage) tutulur; bizim sunucularımıza gönderilmez.'),
          t('Bu yüzden başka bir cihazdan ya da tarayıcıdan hesabına erişemezsin; tarayıcı verilerini silersen verilerin de silinir.'),
        ] },
      },
      {
        get heading() { return t('Neden işliyoruz') },
        get body() { return [
          t('Hesabını oluşturmak ve giriş yapmanı sağlamak, odalarda seni görünen adınla ve avatarınla göstermek, ayarlarını hatırlamak ve sana odak istatistiklerini göstermek için.'),
          t('Verilerini reklam, profilleme ya da satış amacıyla kullanmıyoruz ve üçüncü kişilerle paylaşmıyoruz.'),
        ] },
      },
      {
        get heading() { return t('Üçüncü taraf hizmetler') },
        get body() { return [
          t('Sitenin yazı tipleri Google Fonts üzerinden yüklenir. Bu sırada tarayıcın Google sunucularına bağlanır ve IP adresin gibi teknik bilgiler Google’a iletilebilir. Bunun dışında analiz, reklam ya da takip aracı kullanmıyoruz.'),
        ] },
      },
      {
        get heading() { return t('Çerezler') },
        get body() { return [t('Çerez kullanmıyoruz. Tercihlerin yalnızca tarayıcının yerel depolamasında tutulur.')] },
      },
      {
        get heading() { return t('Hakların') },
        get body() { return [
          t('KVKK’nın 11. maddesi uyarınca verilerinin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltilmesini ya da silinmesini isteme ve itiraz etme hakların vardır.'),
          CONTACT_EMAIL
            ? t('Bilgilerini Hesap ayarları sayfasından kendin düzeltebilirsin. Diğer talepler için: {{CONTACT_EMAIL}}', { CONTACT_EMAIL })
            : t('Bilgilerini Hesap ayarları sayfasından kendin düzeltebilirsin.'),
          DATA_CONTROLLER && t('Veri sorumlusu: {{DATA_CONTROLLER}}', { DATA_CONTROLLER }),
        ] },
      },
    ],
  },
}
