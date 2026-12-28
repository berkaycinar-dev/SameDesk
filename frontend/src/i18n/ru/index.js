// Rusça sözlük: anahtarlar en/ ile aynı (Türkçe cümlenin kendisi); test/i18n.test.mjs eksik ya da fazla
// anahtarı yakalar. Sayılı cümlelerde dilin çoğul biçimleri (_one / _few / _many / _other).
import account2 from './account2.js'
import avatars from './avatars.js'
import google from './google.js'
import legal from './legal.js'
import profile from './profile.js'
import quotes from './quotes.js'
import roomAdmin from './roomAdmin.js'
import rooms from './rooms.js'
import safety from './safety.js'
import site1 from './site1.js'
import site2 from './site2.js'
import site3 from './site3.js'

export const PARTS = { account2, avatars, google, legal, profile, quotes, roomAdmin, rooms, safety, site1, site2, site3 }
export default Object.assign({}, ...Object.values(PARTS))
