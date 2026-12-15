import { useEffect, useId, useRef, useState } from 'react'
import Icon from './AvatarIcons'
import useWorkingOn, { WORKING_ON_MAX } from './workingOn'
import { t } from '../i18n/index.js'

// Metinler: sayılar ayrı değişken, çeviride sıra değişebilir.
const WORKING_COPY = {
  get add() { return t('Ne üzerinde çalışıyorsun?') },
  get label() { return t('Üzerinde çalıştığın') },
  get field() { return t('Ne üzerinde çalışıyorsun?') },
  get placeholder() { return t('Örn. sunum taslağı') },
  count: (n, max) => `${n}/${max}`,
  get save() { return t('Kaydet') },
  get cancel() { return t('Vazgeç') },
  get edit() { return t('Düzenle') },
  get remove() { return t('Sil') },
  get saved() { return t('Kaydedildi.') },
  get removed() { return t('Silindi.') },
  get failed() { return t('Kaydedilemedi. Tekrar dene.') },
}

/**
 * "Ne üzerinde çalışıyorum" satırı (lobi başı ve oda paneli). İsteğe bağlı: boşken sessiz bir düğme,
 * yazılmışsa metin + Düzenle / Sil. Düzenlerken Enter kaydeder, Esc vazgeçer; odak açan düğmeye döner.
 */
export default function WorkingOnField({ username, className = '' }) {
  const [text, save] = useWorkingOn(username)
  // null: düzenlenmiyor
  const [draft, setDraft] = useState(null)
  const [said, setSaid] = useState('')
  const inputId = useId()
  const countId = useId()
  const backRef = useRef(null)
  const refocus = useRef(false)
  useEffect(() => {
    if (draft !== null || !refocus.current) return
    refocus.current = false
    backRef.current?.focus()
  }, [draft, text])

  const close = () => {
    refocus.current = true
    setDraft(null)
  }
  // sunucuya yazılır (oda arkadaşları görür); yazılamazsa alan açık kalır ve hata okunur
  const submit = (e) => {
    e.preventDefault()
    const value = draft
    save(value).then(
      () => {
        setSaid(value.trim() ? WORKING_COPY.saved : WORKING_COPY.removed)
        close()
      },
      () => setSaid(WORKING_COPY.failed),
    )
  }
  const remove = () => {
    save('').then(
      () => {
        setSaid(WORKING_COPY.removed)
        refocus.current = true
      },
      () => setSaid(WORKING_COPY.failed),
    )
  }

  let body
  if (draft !== null) {
    body = (
      <form className="working-on__form" onSubmit={submit}>
        <label className="sr-only" htmlFor={inputId}>
          {WORKING_COPY.field}
        </label>
        <input
          id={inputId}
          className="working-on__input"
          type="text"
          value={draft}
          maxLength={WORKING_ON_MAX}
          placeholder={WORKING_COPY.placeholder}
          aria-describedby={countId}
          autoComplete="off"
          // kullanıcı açtı: odak doğrudan alana
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            // odak modundan çıkış gibi sayfa kısayolları tetiklenmesin
            e.stopPropagation()
            close()
          }}
        />
        <span id={countId} className="working-on__count">
          {WORKING_COPY.count(draft.length, WORKING_ON_MAX)}
        </span>
        <span className="working-on__actions">
          <button type="submit" className="site-btn site-btn--small">
            {WORKING_COPY.save}
          </button>
          <button type="button" className="link-btn" onClick={close}>
            {WORKING_COPY.cancel}
          </button>
        </span>
      </form>
    )
  } else if (text) {
    body = (
      <div className="working-on__row">
        <p className="working-on__head">
          <span className="working-on__label">{WORKING_COPY.label}</span>
          <span className="working-on__actions">
            <button ref={backRef} type="button" className="icon-btn" onClick={() => setDraft(text)} aria-label={WORKING_COPY.edit}>
              <Icon name="pencil" size={16} />
              <span className="icon-btn__tip" aria-hidden="true">
                {WORKING_COPY.edit}
              </span>
            </button>
            <button type="button" className="icon-btn" onClick={remove} aria-label={WORKING_COPY.remove}>
              <Icon name="trash" size={16} />
              <span className="icon-btn__tip" aria-hidden="true">
                {WORKING_COPY.remove}
              </span>
            </button>
          </span>
        </p>
        <p className="working-on__text">{text}</p>
      </div>
    )
  } else {
    body = (
      <button ref={backRef} type="button" className="working-on__add" onClick={() => setDraft('')}>
        <Icon name="pencil" size={16} />
        {WORKING_COPY.add}
      </button>
    )
  }

  return (
    <div className={`working-on ${className}`}>
      {body}
      <span className="sr-only" role="status">
        {said}
      </span>
    </div>
  )
}
