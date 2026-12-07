# SameDesk

Kamerasız birlikte odaklanma odası. `frontend/` (React 19, R3F, three.js, Vite), `backend/` (Spring Boot).

- Proje dili Türkçe: yorumlar, UI metinleri, README'ler.
- Frontend'de her değişiklikten sonra `npm run lint`, `npm test`, `npm run build` (frontend klasöründen).
- Tasarım: `DESIGN.md` (site), `PRODUCT.md` (ürün).
- Avatar öğesi eklerken ya da değiştirirken önce `frontend/src/avatars/STYLE.md`, sonra `frontend/src/avatars/README.md`.
- Oda sahneleri: `frontend/src/rooms/README.md`. Canvas `frameloop="demand"`; sürekli animasyon `invalidate` ister,
  `prefers-reduced-motion` ve düşük kalitede (`rooms/core/quality.js`) kapanır.
- Kök dizindeki ve `frontend/` altındaki `zz-*` dosyaları kişisel deneme betikleridir; dokunma, commit'e ekleme.
