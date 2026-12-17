import { useState } from 'react'
import Icon from './AvatarIcons'
import { Field } from './AuthPages'
import { errorText } from './api'
import { sendFeedback } from './feedback'
import { matches, normalize } from './formKit'
import Notice from './Notice'
import NavLink from './NavLink'
import { KEYS_COPY } from './shortcuts'
import { t } from '../i18n/index.js'

// Yardım ve geri bildirim: header'daki hesap menüsünden açılır. Solda sık sorulan sorular (açılır kapanır, üstte
// arama), sağda geri bildirim formu. Cevaplar koddan doğrulanır; özellik değişince buradaki cevap da değişmeli.
// Geri bildirim POST /api/v1/feedback ile gider (girişli kullanıcı, saatte 5 mesaj). Hata olursa yazılan mesaj
// silinmez; yalnız başarıda form temizlenir.
const HELP_COPY = {
  get title() { return t('Yardım ve geri bildirim') },
  get faq() { return t('Sık sorulan sorular') },
  get search() { return t('Sorularda ara') },
  get noHits() { return t('Aramana uyan soru yok.') },
  get feedback() { return t('Geri bildirim gönder') },
  get kind() { return t('Konu') },
  get message() { return t('Mesajın') },
  get messagePlaceholder() { return t('Ne oldu, ne bekliyordun? Hangi sayfadaydın?') },
  tooShort: (min) => t('Biraz daha anlat: en az {{count}} karakter.', { count: min }),
  get submit() { return t('Gönder') },
  get sending() { return t('Gönderiliyor…') },
  get sent() { return t('Teşekkürler, mesajın bize ulaştı.') },
  get failed() { return t('Mesaj gönderilemedi. Yazdığın burada duruyor, tekrar dene.') },
  get legal() { return t('Kullanım koşulları') },
  get privacy() { return t('Gizlilik politikası') },
}

const KINDS = [
  { id: 'idea', get label() { return t('Öneri') }, icon: 'bulb' },
  { id: 'bug', get label() { return t('Hata') }, icon: 'bug' },
  { id: 'other', get label() { return t('Diğer') }, icon: 'message' },
]

const MIN_LENGTH = 10
const MAX_LENGTH = 1000

const FAQ = [
  {
    get q() { return t('Pomodoro ile Kronometre arasındaki fark ne?') },
    get a() { return t('Pomodoro seçtiğin süre kadar odaklanıp sonra mola verdirir (ör. 25 dk odak, 5 dk mola). Kronometre ise sen durdurana kadar sayar. İkisinde de çalıştığın süre bugünkü odağına eklenir. Seçimini odadaki kutulardan ya da Ayarlar’dan değiştirebilirsin.') },
  },
  {
    get q() { return t('Bir odaya nasıl katılırım?') },
    get a() { return t('Lobi’de bir odaya bas, önizlemesi açılsın; “odasına gir” ile içeri geç. Herkese açık odalara doğrudan girilir.') },
  },
  {
    get q() { return t('Davet kodum var, nereye yazacağım?') },
    get a() { return t('Lobi’deki “Anahtarın var mı?” kutusuna kodu yaz ve gir. Kilitli bir odayı seçtiğinde önizlemedeki düğmeyle de kodla girebilirsin.') },
  },
  {
    get q() { return t('Günlük ve haftalık hedefimi nasıl değiştiririm?') },
    get a() { return t('Odam’daki hedef kartından ya da Ayarlar’daki “Çalışma hedefleri” bölümünden değiştirebilirsin. Sayfam ilerlemeni bu hedeflere göre gösterir.') },
  },
  {
    get q() { return t('Avatarımı nasıl değiştiririm?') },
    get a() { return t('Üstteki Avatarım sekmesine geç. Yaptığın değişiklik odalarda da görünür.') },
  },
  {
    get q() { return t('Çalışma sürelerim nerede tutuluyor?') },
    get a() { return t('Hedeflerin, profilindeki odak geçmişi ve serin hesabında, sunucuda tutulur: odalarda geçen odak da oda dışında kişisel sayaçla geçen odak da sayılır, başka cihazdan girince aynısını görürsün. Sayfam’daki bugünkü süre ve haftalık grafik ise bu tarayıcıdaki sayaçtan gelir.') },
  },
  {
    get q() { return t('Koyu ya da açık görünümü nasıl seçerim?') },
    get a() { return t('Üst çubuktaki güneş / ay düğmesine bas ya da Ayarlar’daki Tema satırını kullan.') },
  },
  {
    get q() { return t('Ayarlarım başka cihazda da geçerli mi?') },
    get a() { return t('Evet. Giriş yaptıysan dil, tema, oda görüntüsü, ses ve zil, bildirim ve otomatik Uzakta tercihleri, sayaç türü, Odam, kombinlerin ve Lobi’de sabitlediğin odalar hesabına kaydedilir; başka cihazdan girince oraya da gelir. Bildirim izni ise her tarayıcıda ayrıca verilir.') },
  },
  {
    get q() { return t('Google ile nasıl giriş yaparım ya da hesabıma bağlarım?') },
    get a() { return t('Giriş ve kayıt sayfasındaki Google düğmesine bas; Google ile ilk girişte hesabın açılır. Var olan hesabına bağlamak için Ayarlar’da “Giriş ve bağlantılar” kartındaki “Google’ı bağla”yı kullan; hesabının şifresi varsa önce onu yazarsın. Bağlantıyı kaldırmak için hesabında bir şifre olmalı, yoksa hesabına giremezsin.') },
  },
  {
    get q() { return t('GitHub’ı neden ve nasıl bağlarım?') },
    get a() { return t('GitHub bağlantısı commit bonuslu odalar içindir. Ayarlar’da “Giriş ve bağlantılar” kartındaki “GitHub’ı bağla”ya bas; önce e-posta adresini doğrulamış olmalısın. Commit’lerinin sayılması için SameDesk GitHub uygulaması push ettiğin repolarda kurulu olmalı; kurulu değilse kart seni uyarır.') },
  },
  {
    get q() { return t('E-posta doğrulama bağlantısı gelmedi, ne yapayım?') },
    get a() { return t('Doğrulama oda kurmak ve GitHub bağlamak için gerekli. Önce gereksiz (spam) klasörüne bak. Gelmediyse sayfanın üstündeki uyarıdan ya da Ayarlar’daki e-posta satırının altındaki “Doğrulama bağlantısını yeniden gönder”den yenisini iste. Aynı adrese saatte en çok 3 bağlantı gönderilir.') },
  },
  {
    get q() { return t('Verilerimi nasıl indiririm?') },
    get a() { return `${t('Ayarlar’da “Gizlilik ve veri” kartındaki “Verilerimi indir” satırında İndir’e bas.')} ${t('Sunucudaki hesap bilgilerin, odaların ve puanların; bu tarayıcıdaki odak geçmişin, hedeflerin ve Odam ayarların tek bir JSON dosyasında.')}` },
  },
  {
    get q() { return t('Klavye kısayolları neler?') },
    get a() { return t('Odadayken çalışır; yazı yazarken kapalıdır.') },
    keys: true,
  },
]

// Kısayol listesi shortcuts.js'ten (odadaki "?" kutusu ve Ayarlar da oradan okur); elle kopyalanmaz.
const keyRows = () =>
  KEYS_COPY.list.map((row) => ({
    keys: row.keys,
    what: row.keys[0] === '?' ? t('Odada bu listeyi aç') : row.away ? t('{{what}} (ortak oda)', { what: row.what }) : row.what,
  }))

const faqText = (item) => normalize([item.q, item.a, ...(item.keys ? keyRows().flatMap((r) => [...r.keys, r.what]) : [])].join(' '))

export default function HelpPage({ onGo }) {
  const [query, setQuery] = useState('')
  const shown = FAQ.filter((item) => matches(faqText(item), query))
  return (
    <div className="account help">
      <div className="page-head">
        <h1>{HELP_COPY.title}</h1>
      </div>
      <div className="account__grid">
        <section className="site-card account__card" aria-labelledby="yardimSss">
          <h2 id="yardimSss">{HELP_COPY.faq}</h2>
          <div className="lobby-search help__search" role="search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-4-4" />
            </svg>
            <label className="sr-only" htmlFor="helpSearch">
              {HELP_COPY.search}
            </label>
            <input id="helpSearch" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={HELP_COPY.search} autoComplete="off" />
          </div>
          <p className="help__empty" role="status">
            {shown.length ? '' : HELP_COPY.noHits}
          </p>
          <div className="help__faq">
            {shown.map((item) => (
              <details key={item.q} className="help__item">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
                {item.keys && (
                  <dl className="keys-help__list settings__keys">
                    {keyRows().map((row) => (
                      <div key={row.what} className="keys-help__row">
                        <dt>
                          {row.keys.map((k) => (
                            <kbd key={k}>{k}</kbd>
                          ))}
                        </dt>
                        <dd>{row.what}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </details>
            ))}
          </div>
          <p className="site-muted help__legal">
            <NavLink to="kosullar" onGo={onGo} className="link-btn">
              {HELP_COPY.legal}
            </NavLink>
            <NavLink to="gizlilik" onGo={onGo} className="link-btn">
              {HELP_COPY.privacy}
            </NavLink>
          </p>
        </section>
        <FeedbackCard />
      </div>
    </div>
  )
}

function FeedbackCard() {
  const [kind, setKind] = useState('idea')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  // sonuç: null | { busy } | { kind: 'success' | 'error', text }
  const [result, setResult] = useState(null)

  const submit = async (e) => {
    e.preventDefault()
    if (result?.busy) return
    if (message.trim().length < MIN_LENGTH) {
      setError(HELP_COPY.tooShort(MIN_LENGTH))
      setResult(null)
      document.getElementById('help-message')?.focus()
      return
    }
    setError('')
    setResult({ busy: true })
    try {
      await sendFeedback({ message, category: kind })
      setMessage('')
      setResult({ kind: 'success', text: HELP_COPY.sent })
    } catch (err) {
      setResult({ kind: 'error', text: errorText(err, HELP_COPY.failed) })
    }
  }

  return (
    <section className="site-card account__card" aria-labelledby="yardimGeri">
      <h2 id="yardimGeri">{HELP_COPY.feedback}</h2>
      <form className="auth__form" onSubmit={submit} noValidate>
        <fieldset className="help__kinds">
          <legend>{HELP_COPY.kind}</legend>
          <div className="mode-choice">
            {KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-pressed={kind === k.id}
                onClick={() => {
                  setKind(k.id)
                  setResult(null)
                }}
              >
                <Icon name={k.icon} size={16} />
                {k.label}
              </button>
            ))}
          </div>
        </fieldset>
        <Field id="help-message" label={HELP_COPY.message} error={error} hint={`${message.length} / ${MAX_LENGTH}`}>
          <textarea
            id="help-message"
            className="help__message"
            rows={6}
            maxLength={MAX_LENGTH}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value)
              setError('')
              setResult(null)
            }}
            placeholder={HELP_COPY.messagePlaceholder}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'help-message-err' : undefined}
          />
        </Field>
        <Notice kind={result?.kind ?? 'info'} busy={result?.busy} hidden={!result}>
          {result?.busy ? HELP_COPY.sending : result?.text}
        </Notice>
        <div className="account__actions">
          <button type="submit" className="site-btn site-btn--primary" disabled={!message.trim() || result?.busy}>
            {HELP_COPY.submit}
          </button>
        </div>
      </form>
    </section>
  )
}
