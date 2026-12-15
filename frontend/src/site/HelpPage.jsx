import { useState } from 'react'
import Icon from './AvatarIcons'
import { Field } from './AuthPages'
import { errorText } from './api'
import { sendFeedback } from './feedback'
import Notice from './Notice'
import NavLink from './NavLink'
import { t } from '../i18n/index.js'

// Yardım ve geri bildirim: header'daki hesap menüsünden açılır. Solda sık sorulan sorular (açılır kapanır),
// sağda geri bildirim formu.
// Geri bildirim POST /api/v1/feedback ile gider (girişli kullanıcı, saatte 5 mesaj). Hata olursa yazılan mesaj
// silinmez; yalnız başarıda form temizlenir.
const HELP_COPY = {
  get title() { return t('Yardım ve geri bildirim') },
  get faq() { return t('Sık sorulan sorular') },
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
    get a() { return t('Sağ üstteki adına gel, menüden Avatarım’ı seç. Yaptığın değişiklik odalarda da görünür.') },
  },
  {
    get q() { return t('Çalışma sürelerim nerede tutuluyor?') },
    get a() { return t('Odak süren, haftalık grafiğin ve hedeflerin bu tarayıcıda saklanır. Başka bir cihazdan girersen orada sıfırdan başlar.') },
  },
  {
    get q() { return t('Koyu ya da açık görünümü nasıl seçerim?') },
    get a() { return t('Sağ üstteki adına gelip menüden Görünüm’ü seç ya da Ayarlar’daki Tema satırını kullan.') },
  },
]

export default function HelpPage({ onGo }) {
  return (
    <div className="account help">
      <div className="page-head">
        <h1>{HELP_COPY.title}</h1>
      </div>
      <div className="account__grid">
        <section className="site-card account__card" aria-labelledby="yardimSss">
          <h2 id="yardimSss">{HELP_COPY.faq}</h2>
          <div className="help__faq">
            {FAQ.map((item) => (
              <details key={item.q} className="help__item">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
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
