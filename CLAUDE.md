# SameDesk

Kamerasız birlikte odaklanma odası. `frontend/` (React 19, R3F, three.js, Vite), `backend/` (Spring Boot).

- Proje dili Türkçe: yorumlar, UI metinleri, README'ler.
- Frontend'de her değişiklikten sonra `npm run lint`, `npm test`, `npm run build` (frontend klasöründen).
- Tasarım: `DESIGN.md` (site), `PRODUCT.md` (ürün).
- Avatar öğesi eklerken ya da değiştirirken önce `frontend/src/avatars/STYLE.md`, sonra `frontend/src/avatars/README.md`.
- Oda sahneleri: `frontend/src/rooms/README.md`. Canvas `frameloop="demand"`; sürekli animasyon `invalidate` ister,
  `prefers-reduced-motion`'da kapanır. Düşük kalitede (`rooms/core/quality.js`) tema efektleri temanın kendi
  10-15 fps'iyle sürer; bloom, huzme, pencere hayatı ve vitrin sahnesi kapanır.
- Kök dizindeki ve `frontend/` altındaki `zz-*` dosyaları kişisel deneme betikleridir; dokunma, commit'e ekleme.
