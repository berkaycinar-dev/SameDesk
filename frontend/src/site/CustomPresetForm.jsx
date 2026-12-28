import { useId, useState } from 'react'
import { CUSTOM_LIMITS, customPresetId, loadCustomPreset, saveCustomPreset } from './presets'
import { t } from '../i18n/index.js'

// Özel süre kutuları: odak ve mola dakikası. current: açılışta yazılı süre ({ focus, break }); özel süre
// seçiliyse o, değilse son girilen. Sınır dışı değer uygulanmaz, sınırlar söylenir.
export default function CustomPresetForm({ current, onApply }) {
  const [start] = useState(() => (current?.custom ? current : loadCustomPreset() ?? { focus: 45, break: 10 }))
  const [focus, setFocus] = useState(String(start.focus))
  const [rest, setRest] = useState(String(start.break))
  const [wrong, setWrong] = useState(false)
  const id = useId()

  const submit = (e) => {
    e.preventDefault()
    const preset = customPresetId(focus, rest)
    if (!preset) return setWrong(true)
    saveCustomPreset(preset)
    onApply(preset)
  }
  const field = (name, label, value, set, limits) => (
    <label className="custom-preset__field" htmlFor={`${id}-${name}`}>
      <span>{label}</span>
      <input
        id={`${id}-${name}`}
        type="number"
        inputMode="numeric"
        min={limits.min}
        max={limits.max}
        value={value}
        aria-invalid={wrong || undefined}
        aria-describedby={wrong ? `${id}-err` : undefined}
        onChange={(e) => {
          set(e.target.value)
          setWrong(false)
        }}
      />
    </label>
  )

  return (
    <form className="custom-preset" onSubmit={submit} noValidate>
      {field('focus', t('Odak'), focus, setFocus, CUSTOM_LIMITS.focus)}
      {field('break', t('Mola'), rest, setRest, CUSTOM_LIMITS.break)}
      <span className="custom-preset__unit">{t('dk')}</span>
      <button type="submit" className="site-btn site-btn--primary site-btn--small">
        {t('Uygula')}
      </button>
      {wrong && (
        <span id={`${id}-err`} className="form-error custom-preset__error" role="alert">
          {t('Odak {{focusMin}}-{{focusMax}}, mola {{breakMin}}-{{breakMax}} dk olmalı.', {
            focusMin: CUSTOM_LIMITS.focus.min,
            focusMax: CUSTOM_LIMITS.focus.max,
            breakMin: CUSTOM_LIMITS.break.min,
            breakMax: CUSTOM_LIMITS.break.max,
          })}
        </span>
      )}
    </form>
  )
}
