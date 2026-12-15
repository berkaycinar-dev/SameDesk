import Icon from './AvatarIcons'
import { GithubIcon } from './RoomDialogs'
import { MIN_MEMBERS } from './roomStore'
import { t } from '../i18n/index.js'

// Oda kurma sayfası (CreateRoomPage) ile oda ayarları penceresinin (RoomDialogs) ortak parçaları: seçenek
// kartlarının simgeleri ve kapasite adım seçici.

const ICON = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }

// Puan yarışı seçeneğinin simgesi: kupa (açık; seçilince bir kez parlar) / çizgi (kapalı)
export function RaceIcon({ on }) {
  if (!on)
    return (
      <svg {...ICON}>
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12h8" />
      </svg>
    )
  return (
    <svg {...ICON} overflow="visible">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
      {/* seçilince bir kez parlayan ışınlar (site.css .race-spark) */}
      <path className="race-spark" d="M12 -3v2.5M3 0l1.8 1.8M21 0l-1.8 1.8M-1 11h2.5M25 11h-2.5" />
    </svg>
  )
}

// Oda sayacı simgesi: tek saat (herkes kendi sayacıyla) / saat ve kişiler (ortak sayaç). Ortak sayaçlı oda
// Lobi kartında ve oda başlığında da bununla ayırt edilir. size: kart ve başlıkta küçük.
export function SharedTimerIcon({ on, size = 20 }) {
  const common = { ...ICON, width: size, height: size }
  if (!on)
    return (
      <svg {...common}>
        <circle cx="12" cy="13" r="8" />
        <path d="M12 9v4l2.5 2.5M10 2h4" />
      </svg>
    )
  return (
    <svg {...common}>
      <circle cx="12" cy="9" r="6" />
      <path d="M12 6v3l2 2M3 21a4 4 0 0 1 4-4M21 21a4 4 0 0 0-4-4M9 21a3 3 0 0 1 6 0" />
    </svg>
  )
}

// Commit bonusu seçeneğinin simgesi: GitHub (açık) / çizgi (kapalı)
export function CommitIcon({ on }) {
  if (on) return <GithubIcon size={20} />
  return (
    <svg {...ICON}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </svg>
  )
}

// Kapasite adım seçici: − / + ve kişi ikonları (dolu: oda kapasitesi, soluk: üst sınıra kadar).
// min: kurarken MIN_MEMBERS, ayarlarda odadaki kişi sayısı. describedBy: sınır notu (neden basılamadığı).
export function CapacityStepper({ value, min = MIN_MEMBERS, max, onChange, labelledBy = 'capacity-label', describedBy }) {
  return (
    <div className="stepper" role="group" aria-labelledby={labelledBy} aria-describedby={describedBy}>
      <button type="button" className="stepper__btn" onClick={() => onChange(value - 1)} disabled={value <= min} aria-label={t('Bir kişi azalt')}>
        <Icon name="minus" size={20} />
      </button>
      <div className="stepper__value">
        <output className="stepper__count" aria-live="polite">
          {value} <span>{t('kişilik')}</span>
        </output>
        <span className="stepper__people" aria-hidden="true">
          {Array.from({ length: max }, (_, i) => (
            <span key={i} className={i < value ? 'stepper__person stepper__person--on' : 'stepper__person'}>
              <Icon name="body" size={15} />
            </span>
          ))}
        </span>
      </div>
      <button type="button" className="stepper__btn" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={t('Bir kişi artır')}>
        <Icon name="plus" size={20} />
      </button>
    </div>
  )
}

const SHARED_COPY = {
  get badge() { return t('Ortak sayaç') },
  get badgeTitle() { return t('Ortak sayaç: oda sahibi yönetir, odadaki herkes aynı sayacı görür.') },
  get mine() { return t('Herkes bu sayacı görüyor') },
  runs: (name) => t('Sayacı {{name}} yönetir', { name }),
  get runsOwner() { return t('Sayacı oda sahibi yönetir') },
  away: (name) => t('{{name}} şu an odada değil; sayaç kaldığı yerden sürüyor.', { name }),
  get awayOwner() { return t('Oda sahibi şu an odada değil; sayaç kaldığı yerden sürüyor.') },
}

/** Ortak sayaçlı odanın rozeti: Lobi kartında ve oda başlığında (yarış ve GitHub rozetleriyle aynı görünüm). */
export function SharedTimerBadge() {
  return (
    <span className="gh-badge shared-badge" title={SHARED_COPY.badgeTitle}>
      <SharedTimerIcon on size={12} />
      <span>{SHARED_COPY.badge}</span>
    </span>
  )
}

/**
 * Ortak sayaç kartının satırı. mine: sahip sensin (düğmelerin altında "Herkes bu sayacı görüyor"); değilsen
 * düğmelerin yerinde kimin yönettiği ve sayacın durumu (status: "Odakta", "Molada", "Duraklatıldı"...).
 * owner: { name, here } (oda kişilerinden; bilinmiyorsa null). Sahip odada değilse altına kısa not.
 */
export function SharedTimerLine({ mine, owner, status }) {
  if (mine)
    return (
      <p className="timer-card__shared timer-card__shared--mine">
        <SharedTimerIcon on size={16} />
        <span>{SHARED_COPY.mine}</span>
      </p>
    )
  const away = owner && !owner.here
  return (
    <div className="timer-card__shared-wrap">
      <p className="timer-card__shared">
        <SharedTimerIcon on size={16} />
        <span>
          {owner?.name ? SHARED_COPY.runs(owner.name) : SHARED_COPY.runsOwner}
          {status && <span className="timer-card__shared-state">{status}</span>}
        </span>
      </p>
      {away && <p className="timer-card__shared-note">{owner.name ? SHARED_COPY.away(owner.name) : SHARED_COPY.awayOwner}</p>}
    </div>
  )
}
