import { t, tk } from '../i18n/index.js'
// Ana sayfadaki söz: her açılışta değişir, aynı söz art arda gelmez; ziyaretçi değiştiremez.
// [söz, kaynak, odakla bağı]
export const QUOTES = [
  [tk('Bin millik bir yolculuk tek bir adımla başlar.'), tk('Lao Tzu'), tk('Senin adımın 25 dakika. İlk pomodoronu başlattığın an yolculuk da başlamış olur.')],
  [tk('Damlaya damlaya göl olur.'), tk('Türk atasözü'), tk('Her 25 dakikalık blok bir damla. Tek başına küçük görünür; haftanın sonunda göl olur.')],
  [tk('Bugünün işini yarına bırakma.'), tk('Türk atasözü'), tk('Ertelemenin ilacı küçük başlamaktır: bütün işi değil, sadece sıradaki 25 dakikayı düşün.')],
  [tk('Sabırla koruk helva olur.'), tk('Türk atasözü'), tk('Odak bir günde gelmez; her gün biraz, düzenli bloklarla büyür.')],
  [tk('Az olsun, öz olsun.'), tk('Türk atasözü'), tk('Dağınık geçen üç saat yerine, gerçekten odaklandığın bir pomodoro.')],
  [tk('Emek olmadan yemek olmaz.'), tk('Türk atasözü'), tk('Puanın, serin ve bahçen; hepsi masada geçirdiğin emeğin karşılığı.')],
  [tk('Hayatta en hakiki mürşit ilimdir.'), tk('Mustafa Kemal Atatürk'), tk('Bugünkü çalışman, yarın yolunu aydınlatacak bilginin bir parçası.')],
  [tk('Odaklanmak, hayır demek demektir.'), tk('Steve Jobs'), tk('Sayaç çalışırken bildirimlere, sekmelere ve "bir bakayım"lara hayır de.')],
  [tk('Zaman en kıt kaynaktır; o yönetilemezse başka hiçbir şey yönetilemez.'), tk('Peter Drucker'), tk('Pomodoro zamanı küçük, yönetilebilir parçalara böler.')],
  [tk('İyi başlamak, işin yarısıdır.'), tk('Aristoteles’e atfedilir'), tk('Masana otur, sayacını başlat. Gerisi kendiliğinden gelir.')],
  [tk('İşleyen demir ışıldar.'), tk('Türk atasözü'), tk('Her gün birkaç blok; zihnin pas tutmaz, gitgide keskinleşir.')],
  [tk('Bir elin nesi var, iki elin sesi var.'), tk('Türk atasözü'), tk('Yalnız çalışmak zor gelir; aynı odada başkaları da çalışınca iş kolaylaşır.')],
  [tk('İlim ilim bilmektir, ilim kendin bilmektir.'), tk('Yunus Emre'), tk('Hangi saatte, ne kadar sürede en iyi odaklandığını da zamanla öğrenirsin.')],
  [tk('Bilmek yetmez, uygulamak gerekir; istemek yetmez, yapmak gerekir.'), tk('Johann Wolfgang von Goethe'), tk('Plan yapmak güzel; ama işi asıl başlattığın sayaç bitirir.')],
  [tk('Mükemmel, iyinin düşmanıdır.'), tk('Voltaire'), tk('Kusursuz anı bekleme; şimdiki 25 dakika yeterince iyi.')],
  [tk('Dahi, yüzde bir ilham ve yüzde doksan dokuz terdir.'), tk('Thomas Edison’a atfedilir'), tk('İlham gelmeyebilir; masada geçirdiğin blok yine de sayılır.')],
  [tk('Ne kadar yavaş gittiğin önemli değil, yeter ki durma.'), tk('Konfüçyüs’e atfedilir'), tk('Kısa bir blok bile seriyi korur; önemli olan her gün masaya oturmak.')],
  [tk('Başlamanın yolu, konuşmayı bırakıp yapmaya başlamaktır.'), tk('Walt Disney’e atfedilir'), tk('Listeyi bir kenara bırak ve sadece Başlat’a bas.')],
  [tk('Bitirilene kadar her şey imkânsız görünür.'), tk('Nelson Mandela’ya atfedilir'), tk('Büyük işi blok blok böl; her biten pomodoro imkânsızı biraz küçültür.')],
  [tk('Bilgi güçtür.'), tk('Francis Bacon'), tk('Bugün biriktirdiğin her odak dakikası, yarın kullanacağın bilgiye dönüşür.')],
]

const KEY = 'samedesk-quote'
let visitQuote = null

/** Bu sayfa açılışının sözü: açılış başına bir kez seçilir, bir önceki açılıştakiyle aynı olmaz. */
export function quoteForVisit() {
  if (visitQuote !== null) return visitQuote
  let last = -1
  try {
    last = parseInt(localStorage.getItem(KEY), 10)
  } catch {
    /* depolama kapalı olabilir */
  }
  let i = Math.floor(Math.random() * QUOTES.length)
  if (i === last) i = (i + 1 + Math.floor(Math.random() * (QUOTES.length - 1))) % QUOTES.length
  try {
    localStorage.setItem(KEY, String(i))
  } catch {
    /* yok say */
  }
  visitQuote = i
  return i
}

/** i. söz seçili dilde: [söz, kaynak, odakla bağı] */
export const quoteAt = (i) => QUOTES[i].map((s) => t(s))

/** Günün sözü (Sayfam): gün boyunca aynı kalır, ertesi gün sıradakine geçer. Yerel takvim gününe göre. */
export function quoteForDay(d = new Date()) {
  const dayNumber = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
  return dayNumber % QUOTES.length
}
