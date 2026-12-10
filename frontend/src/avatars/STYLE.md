# Avatar görsel kuralları

Yeni avatar öğesi (saç, kıyafet, aksesuar, desen, efekt) eklerken bu sayfaya bakılır. Kodun nasıl çalıştığı
`README.md`'de; burada neyin doğru göründüğü ve neden.

## Palet

- Renkler `options.js` paletlerinden gelir; öğe içinde yeni sabit renk yerine `darker` / `lighter` (`model.js`) ile
  ana rengin tonu kullanılır. Sabit renk yalnızca malzemenin kendi rengi olan yerlerde (metal, ekran, kulaklık gövdesi
  `PHONE`, gömlek beyazı `SHIRT`).
- Kumaş renkleri orta doygunlukta; tam doygun renk (neon) yalnızca parlayan parçalarda.
- Desenin ikinci rengi kullanıcı seçimi; kontrast az olursa desen uzakta kaybolur, bu kabul edildi (seçen görür).

## Oranlar

- Tasarım biriminde yazılır, `SCALE` (0.85) ile küçülür. Baş 0.34, gövde 0.38 × 0.42, ayakta boy ~1.2 m.
- Baş büyük, gövde kısa: yüz ve başlık odada 30-40 px'te okunmalı.
- Kaplama parçası altındaki yüzeyden en az 4 mm dışarı taşar (z-fighting; README "Çakışma denetimi").

## Okunabilirlik

- Öğe üç ölçekte denenir: atölye yakın plan, atölye tam boy, oda (gece ve gündüz, yüksek ve düşük kalite).
- Odada 1 cm'den ince ayrıntı görünmez; bir öğeyi tanıtan biçim en az 2 cm olmalı.
- Desen kutunun kendi koordinatında çizilir; uzakta iki rengin ortalamasına söner (titreşme yok).
- Parlama yalnızca küçük yüzeylerde (LED, çerçeve, şerit). Büyük parlayan yüzey bloom'la odayı boğar.

## Öğe kontrol listesi

1. `options.js`: seçenek, `FIELDS`, gerekiyorsa `resolveConflicts`; `randomAvatar`'da yeni alan sona (eski oda
   arkadaşlarının görünüşü değişmesin).
2. `model.js`: kutular; çakışma denetimi (`check_avatar.mjs`) temiz.
3. Atölye: `CharacterMenu.jsx` satırı, ortak renk kullanıyorsa `AvatarPage.jsx` notları.
4. Görsel: `node scripts/render-avatar-thumbs.mjs tür:id`.
5. Portre (`portraitShot.js`) ve oda ekran görüntüsü; `npm run lint`, `npm test`, `npm run build`.
6. Hareketli efektte `prefers-reduced-motion` ve düşük kalite (`rooms/core/quality.js`).

## Onay / ret kayıtları

| Tarih | Öğe | Karar | Neden |
| --- | --- | --- | --- |
| 2026-12-06 | Desenler (çizgili, puantiye, ekose, kamuflaj, gradyan) | onaylandı | Rastgele avatarda seyrek geliyordu (%20 / %8); üstte %45, altta %30 yapıldı. |
| 2026-12-06 | Gözlük sapları | düzeltildi | Saplar x 0.172'de yan saçın (0.19) içinde kalıp görünmüyordu; artık saçın dış sınırından geçiyor. |
| 2026-12-06 | Saç aksesuarları (toka, kurdele, saça takılı kalem) | reddedildi | Kullanıcı fikri beğenmedi; ayrı bir saç aksesuarı bölgesi gereksiz bulundu. |
| 2026-12-06 | Bandana | deneniyor | Saç aksesuarı yerine başlık olarak; rengi başlık rengi. |
| 2026-12-06 | Parlayan parçalar (kedi / oyuncu kulaklık, neon gözlük, ışıklı ayakkabı) | onaylandı | Açık renkli neon HDR'de beyaza dönüyordu; ana aksesuar rengi kullanıldı. |
| 2026-12-07 | Portre stüdyosu (poz, ifade, arka plan, çerçeve, PNG) | deneniyor | Kişi kartı herkes için aynıydı. Şaşkın için küçük `o` ağız, kararlı için 13 mm inik kaş eklendi; mevcut `open` ağız esneme gibi duruyordu. |
| 2026-12-07 | Duruma göre portre ifadesi (odakta kararlı, molada gülen, uzakta uykulu) | reddedildi | Kullanıcı ifadeyi kendisi seçmek istedi. |
| 2026-12-07 | Portrede eldeki eşya, kadraj (yakın / büst / boy) ve açı | deneniyor | Eşya pozdan bağımsız, pozun boş elinde. Odadaki telefon ve ramen kolları ayakta önkolu gövdeye 3 cm sokuyordu, dirsekler öne alındı; raket kafa üstü kulaklığa değiyordu, dışa açıldı. |
| 2026-12-07 | Odaya göre hazır gradyan zeminler | reddedildi | Yerine kullanıcının iki rengini seçtiği tek gradyan seçeneği; düz ve desenli zeminin renkleri de seçilir. |
| 2026-12-07 | Düşünme pozunda sol elin sağ dirseği tutması | reddedildi | Önkol gövdeye 3 cm giriyordu; sol kol yanda. |
| 2026-12-07 | Portrede kalem, tüy kalem, dart, raket, ramen | reddedildi | Kullanıcı çıkardı. Odadaki pozlar bu eşyaları kullanmaya devam eder (yalnızca portrenin sol el kopyaları kalktı). |
| 2026-12-10 | 4 mm altındaki kaplamalar | düzeltildi | Göz parlaması (göz 2 mm geri alındı), kadın kirpiği, ekose kesişimi (şeridin içine çekilip öne taşırıldı), oduncu önkol bandı (kol bandıyla aynı ölçü; yatarken kol yeniyle 1 mm kalıyordu), salopet tokası ve spor ayakkabı tabanı 2-3 mm'den 4 mm'ye çıktı. |
| 2026-12-10 | Kamuflaj uzakta | düzeltildi | Odada 2 cm'lik hücre nefesle kumlanıyordu; ince gürültü, sonra blok ortalamaya söner. |
| 2026-12-10 | Erkek dudak rengi | düzeltildi | Sabit `#7a3a3a` çok koyu tende tenden açık kalıyordu; tenin kızıla çalan koyusu. |
