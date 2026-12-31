import { t } from '../i18n/index.js'
// Kullanım koşulları ve gizlilik politikası metinleri. Sitenin bugün gerçekte yaptığını anlatır: hesaplar, tercihler
// ve oda verileri sunucuda tutulur; tarayıcıda yalnızca oturum ve ayar önbelleği vardır. Saklama süreleri backend'in
// varsayılanlarıdır (backend/src/main/resources/application.yml, app.retention); orada değişirse burası da değişmeli.
// İletişim adresi ve veri sorumlusu legalConfig.js'den gelir. NOT: Yayından önce hukuki inceleme gerekir.
import { CONTACT_EMAIL, DATA_CONTROLLER } from './legalConfig.js'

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
          t('Verilerin sunucularımızda tutulur (ayrıntılar Gizlilik politikasında). Bakım, arıza ya da hesabın kapatılması gibi durumlarda veri kaybı yaşanabilir; bu kayıptan doğan zararlardan sorumlu değiliz.'),
        ] },
      },
      {
        get heading() { return t('Hesabın kapatılması') },
        get body() { return [
          t('Bu koşulları ihlal eden hesapları uyarmadan askıya alabilir ya da kapatabiliriz.'),
          t('Hesabını istediğin zaman Hesap ayarları sayfasından silebilirsin; kişisel verilerin Gizlilik politikasında yazıldığı gibi silinir.'),
        ] },
      },
      {
        get heading() { return t('Değişiklikler') },
        get body() { return [
          t('Bu koşulları güncelleyebiliriz. Önemli değişikliklerde sitede duyururuz; güncellemeden sonra kullanmaya devam etmen yeni koşulları kabul ettiğin anlamına gelir.'),
          CONTACT_EMAIL ? t('Sorular için: {{CONTACT_EMAIL}}', { CONTACT_EMAIL }) : t('İletişim adresi yakında eklenecek.'),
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
          t('Hesap bilgileri: kullanıcı adı, e-posta adresi ve şifren. Şifren düz metin olarak saklanmaz; geri çevrilemeyen bir özeti (BCrypt, kullanıcıya özel tuzla) saklanır.'),
          t('Tercihlerin: avatarın ve kombinlerin, dil, açık/koyu mod, grafik kalitesi, ses ve bildirim ayarların, odam teması ve ortam sesi seçimin. Hesabına bağlı olarak sunucuda saklanır, cihazlar arasında taşınır.'),
          t('Oda ve odak verilerin: girdiğin odalar ve üyeliklerin, oda ziyaretlerin (giriş-çıkış zamanı ve masada olup olmadığın), odak aralıkların, sayaç durumun, kazandığın puanlar ve yarış skorların.'),
          t('Bağlarsan GitHub bilgilerin: GitHub kullanıcı numaran ve adın, sayılan commit’lerin (depo adı ve zamanı) ve erişim anahtarın (şifreli saklanır).'),
          t('Google ile giriş yaparsan ya da Google hesabını bağlarsan: Google hesap numaran ve Google e-posta adresin. Google’dan yalnızca kimliğini ve doğrulanmış e-posta adresini alırız; Google şifreni görmeyiz, Google hesabına başka erişim istemeyiz. Google ile açılan hesabın şifresi olmaz; istersen sonradan belirlersin. Bağlantıyı kaldırınca ya da hesabını silince bu bilgiler silinir.'),
          t('Kaydolurken nereden geldiğin: SameDesk’i açtığın bağlantıdaki reklam etiketleri (utm: kaynak, araç, kampanya) ve seni yönlendiren sitenin yalnızca adı (ör. instagram.com). Hesabına bir kez yazılır; hangi duyurunun işe yaradığını görmek için kullanılır, kimseyle paylaşılmaz.'),
          t('Gönderdiğin geri bildirim mesajları ve giriş yaptığın cihazların kısa adı (ör. “Chrome · Windows”). IP adresin yalnızca kısa süreli istek sınırı sayaçlarında kullanılır, hesabına bağlanıp saklanmaz.'),
          t('Engellediğin kişiler ve gönderdiğin şikâyetler: şikâyet ettiğin kişi, o andaki adı ve çalışma satırı, neden, yazdığın not, oda ve zaman. Karşıdaki kişiye haber verilmez; hakkında gönderilen şikâyetler indirdiğin veri dosyasında yer almaz.'),
          t('Kamera, mikrofon, konum ya da rehber verisi toplamıyoruz. Ortam sesleri cihazında üretilir; ses kaydı yapılmaz.'),
        ] },
      },
      {
        get heading() { return t('Verileri nerede saklıyoruz') },
        get body() { return [
          t('Verilerin SameDesk sunucusunda ve veritabanında (Render ve Neon, Frankfurt bölgesi) saklanır. Tarayıcında yalnızca oturum bilgin, ayarlarının bir önbelleği (localStorage) ve sekmeyi kapatana kadar nereden geldiğin (sessionStorage) bulunur.'),
          t('Saklama süreleri: puan olayları 730 gün, kapanmış oda ziyaretleri 365 gün, günlük sıralama satırları 400 gün, oda yarış skorları ve sayılan commit’ler 400 gün, geri bildirim mesajları ve şikâyetler 365 gün, oda dışı odak aralıkları 400 gün sonra silinir. Toplam puanların ve haftalık, aylık, tüm zamanlar sıralaması silinmez. Odak aralıkları 2 gün, giriş oturumları ve e-posta bağlantıları süreleri dolunca silinir.'),
          t('Hesabını silersen kişisel verilerin (puanlar, odak geçmişi, tercihler, GitHub bağlantısı, geri bildirimler, engellemeler, gönderdiğin ve hakkında gönderilen şikâyetler, kaydolurken nereden geldiğin, oturumlar) hemen silinir; odalardaki geçmiş ziyaretler ve yarış skorları adın olmadan (anonim) kalır. Verilerini Hesap ayarlarından indirebilirsin.'),
        ] },
      },
      {
        get heading() { return t('Neden işliyoruz') },
        get body() { return [
          t('Hesabını oluşturmak ve giriş yapmanı sağlamak, odalarda seni kullanıcı adınla ve avatarınla göstermek, puan ve sıralamayı hesaplamak, ayarlarını cihazlar arasında taşımak ve sana odak istatistiklerini göstermek için.'),
          t('Şikâyetleri yalnızca incelemek ve kullanım kurallarını uygulamak için okuruz.'),
          t('SameDesk ekibi, siteyi geliştirmek ve kullanım kurallarını uygulamak için hesap ve kullanım bilgilerini görebilir (ör. ne zaman kaydolduğun, odaya ilk girişin, toplam odak süren). E-posta adresin ekibe kısaltılmış görünür; tamamını açan kişi kayda geçer.'),
          t('Verilerini reklam, profilleme ya da satış amacıyla kullanmıyoruz. Yalnızca hizmeti çalıştıran altyapı sağlayıcılarla (barındırma, veritabanı, e-posta gönderimi) paylaşılır.'),
        ] },
      },
      {
        get heading() { return t('Üçüncü taraf hizmetler') },
        get body() { return [
          t('Sitenin yazı tipleri Google Fonts üzerinden yüklenir. Bu sırada tarayıcın Google sunucularına bağlanır ve IP adresin gibi teknik bilgiler Google’a iletilebilir. Bunun dışında üçüncü taraf analiz, reklam ya da takip aracı kullanmıyoruz.'),
          t('Doğrulama ve şifre sıfırlama e-postaları bir e-posta hizmeti üzerinden gönderilir; bu sırada e-posta adresin o hizmete iletilir.'),
          t('Google ile giriş seçersen tarayıcın Google’ın giriş sayfasına gider ve Google bu adımda kendi gizlilik politikasına göre veri işler. Bu düğmeyi kullanmazsan Google’a giriş için hiçbir bilgi gitmez.'),
        ] },
      },
      {
        get heading() { return t('Çerezler') },
        get body() { return [t('Çerez kullanmıyoruz. Oturum bilgin ve ayarlarının önbelleği yalnızca tarayıcının yerel depolamasında tutulur.')] },
      },
      {
        get heading() { return t('Hakların') },
        get body() { return [
          t('KVKK’nın 11. maddesi uyarınca verilerinin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltilmesini ya da silinmesini isteme ve itiraz etme hakların vardır.'),
          t('Bilgilerini Hesap ayarları sayfasından kendin düzeltebilir, verilerini indirebilir ve hesabını silebilirsin.'),
          CONTACT_EMAIL ? t('Diğer talepler için: {{CONTACT_EMAIL}}', { CONTACT_EMAIL }) : t('İletişim adresi yakında eklenecek.'),
          t('Veri sorumlusu: {{DATA_CONTROLLER}}', { DATA_CONTROLLER }),
        ] },
      },
    ],
  },
}
