import { THEMES } from '../rooms/themes'

// Odanın tema adı, temanın vurgu renginde ve önünde küçük kare işaretle: renk tek başına taşımaz,
// kare biçimi de "oda kimliği" der. Renk kapsayan öğedeki data-room-theme'den gelir (theme.css).
export default function ThemeLabel({ theme, className = '' }) {
  return (
    <span className={`theme-label ${className}`.trim()} data-room-theme={theme}>
      <i className="theme-label__mark" aria-hidden="true" />
      {THEMES[theme]?.label}
    </span>
  )
}
