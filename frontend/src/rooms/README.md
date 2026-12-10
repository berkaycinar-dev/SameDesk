# Odalar (izometrik 3D sahneler)

Her oda tek başına çalışan bir React bileşenidir: kamera, ışık, sürükle-döndür, +/− yakınlaştırma
ve Otomatik / Gündüz / Akşam / Gece düğmeleri bileşenin içindedir. Sayfaya koymak yeterli.

Temalar: `library` (Kütüphane), `cabin` (Dağ Evi, şömineli), `office` (Yazılım Ofisi, plaza),
`teagarden` (Çay Bahçesi, deniz manzaralı), `camp` (Kamp, göl kenarı), `space` (Uzay İstasyonu),
`underwater` (Sualtı Araştırma Üssü), `bar` (Bar, yağmurlu sokağa bakan), `treehouse` (Ağaç Ev, ormanda), `cyber` (Siber Loft, neon megakent).
Her temada 1-10 kişilik oda var.

```jsx
import { LibraryRoom, LibraryRoom4 } from './rooms/library'
import { CabinRoom } from './rooms/cabin'
import { OfficeRoom } from './rooms/office'
import { TeaGardenRoom } from './rooms/teagarden'
import { CampRoom } from './rooms/camp'
import { SpaceRoom } from './rooms/space'
import { UnderwaterRoom } from './rooms/underwater'
import { BarRoom } from './rooms/bar'
import { TreehouseRoom } from './rooms/treehouse'
import { CyberRoom } from './rooms/cyber'

// kapasiteye göre seçim (1-10)
<div style={{ height: 600 }}>
  <LibraryRoom capacity={room.capacity} onSpotClick={(spot) => console.log(spot.id)} />
</div>

// ya da doğrudan belirli bir oda
<LibraryRoom4 defaultTimeOfDay="night" />
```

Bileşen ebeveyninin boyutunu doldurur; ebeveyne yükseklik verin.

## Prop'lar

| Prop | Açıklama |
| --- | --- |
| `capacity` | Yalnızca `LibraryRoom` / `CabinRoom` / `OfficeRoom` / `TeaGardenRoom` / `CampRoom` / `SpaceRoom` / `UnderwaterRoom` / `BarRoom` / `TreehouseRoom` / `CyberRoom`: 1-10, uygun oda bileşenini seçer |
| `reducedMotion` | Tüm temalar: animasyonu durdurur (varsayılan: işletim sistemi tercihi ya da Ayarlar > Görünüm > Oda animasyonları kapalı; `core/quality.js` `roomMotionReduced`, `samedesk.roomMotion`) |
| `defaultTimeOfDay` | `'auto'` (gerçek saati takip eder), `'day'`, `'evening'`, `'night'`. Verilirse seçim yalnızca o sahnede kalır (vitrin, önizleme). Verilmezse sahne düğmesindeki seçim cihazda hatırlanır ve bütün sahnelerde ortaktır (`core/quality.js` `useTimeMode`, `samedesk.timeOfDay`); tema ya da kapasite değişip sahne yeniden kurulsa da korunur. Otomatik'te düğme saatin seçtiğini de yazar ("Otomatik · Akşam") |
| `label` | Sahnenin ekran okuyucu adı (tema, kapasite, kişi sayısı; site `access.js` `sceneLabel`); verilirse tuval `role="img"` olur |
| `onSpotClick(spot)` | Zemindeki mola halkasına tıklanınca: `{ id, label, position }` |
| `children` | Sahneye eklenecek 3D içerik (avatarlar) |
| `className`, `style` | Dış kapsayıcıya gider |

Avatar bileşenleri sahnenin içinde `useRoom()` ile koltukları ve mola noktalarını okur; `useTimeOfDay()` o anki
ışık ayarını verir.

- Koltuk (`seats`): `{ id, position, yaw, desk?, kind? }`. `desk` önündeki masadaki ana eşya, `kind` koltuk türü.
- Mola noktası (`spots`): `{ id, label, position, stations?, face? }`. `stations` eşyanın oturma, yatma, binme ya da
  durma noktalarıdır. Eşya tanımında, eşyanın çizildiği çerçevede yerel koordinatla verilir (`spot.stations`,
  `core/stations.js`). `face` ayaktakilerin döneceği yön (eşyaya doğru).
- Kapı önlerinde mola noktası yok.
- Kamp ayrıca çadırları verir (`beds`: giriş, iç, tepe); uzaktakiler çadıra girip uyur.

Yeni bir eşyaya mola noktası eklerken kişinin orada ne yapacağı `src/avatars/activities.js`'e yazılır.
Hazır avatar sistemi `src/avatars/` içinde (`AvatarCrowd` odanın çocuğu olarak verilir; bkz. `src/avatars/README.md`).
Yürünebilir alan odanın voxel katmanlarından çıkarılır; yeni bir tema ya da düzen eklenince `.claude/room-tools/check_nav.mjs`
ile her koltuğun kalkış noktası ve mola yerlerinin erişilebilirliği denetlenmeli.

## Yapı

- `core/` tema bağımsız: `RoomCanvas` (kabuk), `VoxelMeshes` (instanced çizim), `SpotRings`, gün zamanı ayarları,
  `AnimationTicker` (temanın tüm efektlerine ortak kare zamanlayıcısı; yüksek kalitede saniyede en az 30 kare, düşükte aşağıdaki tema değerleri), `SteamEffect` (semaver, çaydanlık, kahve
  makinesi buharı; tüm temalar paylaşır). `WindowLife` pencereden ara sıra (16 sn'de bir, her seferinde başka bir camda) geçen kuş sürüsü, gece kayan yıldız (`VoxelMeshes` `life`: `'birds'` varsayılan, uzayda `'stars'`, sualtında `'none'`: lombozlarda zaten balık var). Bitişik cam bölmeleri tek pencere sayılır (`windows.js` `mergePanes`). Yalnızca yüksek kalitede ve hareket azaltılmamışken; kendi kare isteği yok, temanın zamanlayıcısıyla çizilir. `Interactives` tıklanabilir eşyalar: parça içinde `f.interactive(kind, x, y, z, yaw, opts)` ile
  açılan çerçeveye çizilen kutular o eşyaya ait olur. `lamp` açılıp kapanır (ampul ve ışık havuzu),
  `screen` bir an söner ve kırpışarak açılır, `plant` sallanır (`bend`: saksı sabit; `each`: sıradaki
  her fide / asılı ot yerinde), `machine` boyuna göre sarsılır (alçak eşya ayrıca zıplar) ve `puff`
  ile buhar, kabarcık, iksir ya da nota çıkarır; `fire` ateşi bir an harlar: alevi temanın ateş efekti çizer, tıklama anını `voxel.js` `flares`'ten
  okur (şömine). Hareket azaltılmışsa ateş harlanmaz. Kural: her temanın 1-10 kişilik her yerleşiminde en
  az üç tıklanabilir eşya bulunur (PRODUCT.md, Development Rules). `RoomCanvas`'ın `lamps` dizisi `[x, y, z]` ya da `{ position, color }` alır;
  renk verilmezse gün zamanı ayarındaki `lampColor` kullanılır. Builder'daki `glow(x, y, z, w, d, color)` ışık havuzunu
  bu renkle boyar (renk `lampColor` ile çarpılır).
- `library/parts.js` kütüphane mobilyaları (kutulardan), `buildLibrary.js` yerleşimi sahneye çevirir
- `library/LibraryRoom1..10.jsx` her kapasitenin kendi yerleşimi (`LAYOUT`). Düzen her odada aynı: arka duvar
  boydan kitaplık (8+ kişide ortada büst nişi), sol-arkada küre, sağ-arkada saksı ve kart kataloğu, sol duvarda
  pencere önü bank ve sol-önde okuma köşesi, sağ kenarda çay köşesi, 8+ kişide sağ-önde el yazması vitrini.
- `cabin/` aynı yapı: `parts.js` (kütük duvar, taş şömine, karlı pencere...), `buildCabin.js`, `CabinRoom1..10.jsx`.
  Şömine arka duvarın ortasında, berjerler iki yanında ateşe dönük; solunda odun askısı, sağında kayaklar ve
  köknar; sol duvarda pencere önü oturma, gitar ve kanepe; sağ kenarda kakao köşesi.
- `office/` aynı yapı: `parts.js` (cam cephe + şehir silüeti, bench masalar, kahve barı...), `buildOffice.js`, `OfficeRoom1..10.jsx`.
  Arka duvarda soldan sağa görev panosu, çıta panel ve dolap, ekran, su sebili, kahve barı; sol-önde lounge
  (kanepe ve karşısında armut koltuklar), 8+ kişide sağ-önde masa tenisi.
- Her temada ön kenar boş kalır (kamerayı kapatmaz); eşyalar duvara ya da kendi köşesine dayalı, yüzü odaya dönük.
- `teagarden/` aynı yapı: `parts.js` (deniz manzaralı korkuluk, semaverli çay ocağı, ince belli bardaklar,
  ampul zincirleri, çınar, simitçi, süs havuzu...), `buildTeaGarden.js`, `TeaGardenRoom1..10.jsx`.
  Tüm odalarda köşeler aynı: çay ocağı sol-arka, deniz kenarı sol-ön, kedi sağ-ön, ağaç sağ-arka;
  oda büyüdükçe menü panosu, simitçi, sedir köşesi, çiçeklik ve havuz eklenir.
- `camp/` aynı yapı: `parts.js` (çimen ada + göl kesiti, çam/huş ormanı, taş çemberli ateş, kütük bank,
  çadırlar, iskele, kano, hamak...), `buildCamp.js`, `CampRoom1..10.jsx`. Düzen her odada aynı:
  solda göl, arkada orman, ortada ateş çemberi (koltuklar ateşe bakar, ön taraf kameraya açık),
  sağda çadırlar; oda büyüdükçe iskele, piknik masası, kano, tabela ve hamak eklenir.
- `space/` aynı yapı: `parts.js` (gezegen manzaralı gözlem penceresi, hava kilidi, uzay giysisi, kontrol paneli,
  hologramlı görev masası, hidroponik bahçe, koşu bandı...), `buildSpace.js`, `SpaceRoom1..10.jsx`. Düzen her odada
  aynı: sol duvar pencere, arka duvarda soldan sağa hava kilidi, giysi, kontrol paneli, ikmal otomatı, kargo rafı,
  hidroponik bahçe (eşit aralıkla), ortada görev masası, sağ kenarda spor köşesi; oda büyüdükçe koşu bandı,
  teleskop, bisiklet, pencere önü bank, kargo rafı ve zemin penceresi eklenir.
- `underwater/` aynı yapı: `parts.js` (pirinç çerçeveli sekizgen lombozlar ve arkalarında deniz, basınç kapısı, dalış
  giysisi, kahve köşesi, numune rafı, yosun bahçesi, lomboz masası, yuvarlak sonar masası, lomboz altı kanepe, denizanası
  tankı, batiskaflı dalış havuzu, tüp kafesi...), `buildUnderwater.js`, `UnderwaterRoom1..10.jsx`. Derin deniz habitatı;
  uzay istasyonundan farklı düzen: arka duvarda soldan sağa lombozlar (altında tek kişilik lomboz masası ya da önünde mola
  halkası), dalış giysisi, kahve köşesi, numune rafı (7+), yosun bahçesi (eşit aralıkla); ortada yuvarlak sonar masası,
  koltuklar çevresinde (2-6 kişi, ilki kameraya dönük); sol duvarda basınç kapısı, lomboz (2-5) ya da lomboz altı kanepe
  (6+), sol önde batiskaflı dalış havuzu (4+); sağda denizanası tankı, sağ önde tüp kafesi (5+). Koltuklar: lomboz masaları
  (1, 7-10) + sonar masası. Her lombozun arkasındaki deniz duvar kalınlığı içinde sığ bir dioramadır (kamera dönünce
  derinlik verir); açıklık dışına taşan balık ve yosunlar duvar gövdesinin içinde kalır.
- `bar/` aynı yapı: `parts.js` (yağmurlu sokağa bakan sürgülü pencereler, giriş kapısı, dart, aynalı ve neon tabelalı
  arka bar, taburelerli tezgâh, deri sedirler, vantilatörlü yuvarlak masa, müzik kutusu, bilardo masası...), `buildBar.js`,
  `BarRoom1..10.jsx`. Düzen her odada aynı: arka duvarda soldan sağa giriş kapısı, dart (4+), arka bar ve önündeki tezgâh,
  müzik kutusu (eşit aralıkla); sol duvarda pencereler ve pencere altında sedirler (6+), ortada yuvarlak masa (4+), sağda
  bilardo masası (8+), bilardo olmayan odalarda müzik kutusunun önünde büyük saksı, orta-önde ayakta masa (7+, mola yeri).
  Koltuklar: tabureler + sedirler + masa.
- `treehouse/` aynı yapı: `parts.js` (tahta kaplama duvarlar, ormana bakan açık pencereler, zemindeki giriş kapağı ve
  merdiven, kasa kitaplık, kakao köşesi, hamak, odayı delip geçen ağaç gövdesi ve dalları, kütük masa ve tabureler, minder
  köşesi, teleskop...), `buildTreehouse.js`, `TreehouseRoom1..10.jsx`. Düzen her odada aynı: arka duvarda soldan sağa giriş
  kapağı, kitaplık (3+), kakao köşesi (5+), gövdeye bağlı hamak ve sağ arka köşede gövde (eşit aralıkla); sol duvarda
  pencereler ve her birinin altında tabureli masa, ortada kilim üstünde kütük masa (3-5, 2 kişi) ya da büyük yuvarlak kütük
  masa (6+, 4 kişi), sağda teleskop, sağ önde minder köşesi (8+), sol önde kütük bank (9+). Koltuklar: pencere masaları +
  kütük masa + minder köşesi (2). Kitaplığın önü de mola yeri.
- `cyber/` aynı yapı: `parts.js` (yerden tavana panoramik pencere ve gece kenti, zırhlı kayar kapı, sunucu kabinleri, veri
  duvarı, veri akışı sütunları, drone yuvası, "ODAK" neonlu ramen otomatı, kapsül masa ve sandalyeler, hologram masası, yumurta
  koltuklu lounge, VR istasyonu, bonsai teraryumu...), `buildCyber.js`, `CyberRoom1..10.jsx`. Düzen her odada aynı: sol duvar
  panoramik pencere ve önünde kapsül masalar; arka duvarda soldan sağa kapı, sunucular (3+), veri duvarı (5+), drone yuvası ve
  otomat (eşit aralıkla, geniş boşluklarda veri akışı sütunu); ortada hologram masası (3-5, 2 kişi) ya da uzun hologram adası
  (6+, 4 kişi), sağda VR istasyonu, sağ önde lounge (8+), lounge olmayan orta odalarda bonsai teraryumu. Koltuklar: kapsül
  masalar + hologram masası / adası + lounge (2). Sunucuların önü ve (yer varsa) sol-önde pencere kenarı mola yeri.
  Neonlar `bulb` katmanında; tema `bulb` ve `lampColor`'ı beyaz tutar, lambalar ve ışık havuzları kendi rengini taşır.
- Tema kendi gün zamanı renklerini `RoomCanvas`'ın `presets` prop'u ile verir (bkz. `CabinScene.jsx`)
- `night` katmanı yalnızca akşam/gece görünür (ofisteki şehir ışıkları, çay bahçesinde karşı kıyı ve ay, kampta yıldızlar, istasyonda zemin yönlendirme LED'leri ve gezegendeki şehir ışıkları, sualtı üssünde parlayan plankton, barda karşı binanın pencereleri ve sokak lambası, ağaç evde pencerelerdeki ay ve yıldızlar, Siber Loft'ta kulelerin ışıklı pencere şeritleri); görünürlüğü `nightLights` ayarından gelir

Yeni tema: `core/`'u kullanan yeni bir klasör, kendi `parts.js` + `buildX.js` + `XRoom1..N.jsx`; `themes.js`'e
`lazyRoom(() => import('./x').then(...))` satırı (oda sayısı `ROOM_MAX` ile aynı olmalı, `test/themes.test.mjs` denetler).

## Performans

- `frameloop="demand"`: sahne yalnızca sürükleme, zoom veya gün zamanı değişince çizilir; boştayken 0 GPU işi.
- Tüm oda 4 `InstancedMesh` (solid, cam, ampul, ışık havuzu) + halkalar: kare başına 5 draw call.
- Kenar koyuluğu (`core/edgeShade.js`): solid katmanın Lambert malzemesine shader yaması; her kutu yüzü kenarına 2.5 cm kala %20 kararır (köşe gölgesi hissi), en dış kenarda ~1.5 piksellik açık çizgi (%25, pahlı kenar; ekranda küçük kutularda yok), aynı renkli bitişik ya da biraz iç içe kutuların ortak kenarı (`aJoin`, odanın açılışında bir kez hesaplanır, en büyük odada ~15 ms) kararmaz. 80 cm'den küçük kutulara ±%4 parlaklık farkı. Draw call artmaz. Avatarlar ve atölye sahnesi aynı yamayı (bitişiklik olmadan) kullanır.
- Ton eşleme: `NeutralToneMapping` (RoomCanvas ve atölye). Ana renkler korunur; lamba, şömine, akvaryum gibi parlak yüzler beyaza patlamak yerine doyar. Pozlama gün zamanı ayarında (`exposure`: gündüz 1.15, akşam 1.2, gece 1.4); eğrinin dibi koyu tonları kıstığı için gece daha çok açılır. Portre görüntüleri (`portraitShot`) ton eşlemesiz kalır.
- Görsel kalite (`core/quality.js`, Ayarlar > Görünüm > Oda görüntüsü; cihaz başına `samedesk.quality`, seçilmemişse dokunmatik ya da ≤4 çekirdekte Düşük). Yüksekte:
  - `core/PostFx.jsx`: bloom (eşik 1.6: yalnızca yüksek kalitede HDR yapılan ampuller taşar; güç `preset.bloom`: gündüz 0.25, akşam 0.5, gece 0.7), Neutral ton eşleme ve FXAA (kompozitörde MSAA yok, kareyi yarıya indirir) (kompozitör renderer'ın ton eşlemesini kapatır; pozlama yine `gl.toneMappingExposure`). Ayrı parça olarak indirilir; indirilemezse (yeni sürüm yayını, ağ kesintisi) `PostFxGuard` hatayı yutar, oda bloom'suz çizilir.
  - `core/SunShafts.jsx` (VoxelMeshes çizer; ayrıca Ayarlar > Güneş huzmesi açık olmalı, varsayılan kapalı, `samedesk.sunShafts`): glass katmanından pencere huzmesi. Pencere: zemin dikdörtgeninin (üstü y≈0 geniş solid kutular) kenarına 45 cm içindeki dikey cam; y çevresinde 90° dönük camlar da sayılır. Güneş camın dışından geliyorsa camın iç yüzünden güneş yönünde zemine (en fazla 3.5 m) uzanan, camda parlak sonunda sönen toplamalı prizma; opaklık `preset.shaft` (gündüz 0.018, akşam 0.025, gece 0 = yok). İçinde en fazla 40 soluk toz zerresi shader'da süzülür; hareket azaltılmışsa durur, yoksa sürekli kare ister.
  - Düşükte bunların hiçbiri yok; ton eşleme renderer'da kalır. Ayar canlı değişir (sayfa yenilenmez).
  - `core/SeasonWindows.jsx`: pencere camlarında mevsim (`core/season.js`, tarihe göre): Aralık-Şubat kar, Mart-Mayıs çiçek yaprağı, Eylül-Kasım düşen yaprak, yazın yok. Parçacıklar camın iç yüzünün 6 mm önünde, bölme içinde düşer (voxel diline uygun dünya ölçüsünde kare piksel, m² başına 8, en fazla 120). Pencereler `core/windows.js` (`findWindows`, huzmeyle ortak). Uzay, sualtı ve kendi karı olan dağ evi kapatır (`VoxelMeshes season={false}`). Önizlemede `?season=winter`.
  En büyük oda (10 kişi) ~1200 kutu / ~15k üçgen.
- Kutular kameraya yakından uzağa sıralı yüklenir (`VoxelMeshes`): arkadaki zemin/duvar pikselleri
  derinlik testinde elenir. Büyük odada yakınlaşınca GPU süresi ~%40–55 düşer; yeni kutu katmanları
  da `InstancedLayer` üzerinden çizilirse sıralamayı otomatik alır.
- Çözünürlük `dpr` yüksek kalitede en fazla 2 (2x ekranda tam çözünürlük), düşükte 1.25 (maliyet piksel sayısıyla büyür).
- Gölge haritası yüksekte 2048, düşükte 1024 piksel; kalite canlı değişince yeniden kurulur. Yalnızca ışık değişince
  yeniden çizilir (`shadowMap.autoUpdate = false`).
- Düşük kalitede tema efektleri (ateş, buhar, manzara...) durmaz: `AnimationTicker` temanın kendi 10-15 fps'iyle sürer.
  Kapananlar bloom, güneş huzmesi, pencere hayatı ve anasayfa vitrininin canlı sahnesi (yerinde görsel kalır).
- Vitrin salınımı (`showcase`) kendi kare istemez; temanın zamanlayıcısının karelerinde kamerayı döndürür (yüksekte 30 fps,
  ekranın tazeleme hızında değil).
  Avatarlar gibi hareketli gölge atan nesneler eklenince `gl.shadowMap.needsUpdate = true` yapılmalı.
- Işık sayısı sabit (en fazla 4 lamba ışığı), gün zamanı geçişinde shader yeniden derlenmez.
- Avatarlarda sürekli animasyon olacaksa animasyon karelerinde `invalidate()` çağrılmalı.
- Kütüphanede çay buharı ve gerçek saati gösteren duvar saati (`library/ClockEffect.jsx`, saniye ibresi işler)
  tek zamanlayıcıyla saniyede 10 kare ister (~8 draw call/kare). `reducedMotion` prop'u ya da işletim
  sistemindeki "hareketi azalt" ayarı animasyonu durdurur; o zaman boşta yine 0 kare çizilir.
- Dağ evinde şömine ateşi (`cabin/FireEffect.jsx`), pencerelerde yağan kar (`cabin/SnowEffect.jsx`) ve kakao
  buharı tek zamanlayıcıyla saniyede 15 kare ister (~10 draw call/kare, gölge yeniden çizilmez). `reducedMotion` ile durur.
- Ofiste monitör imleçleri, gökdelen ikaz lambaları (`office/BlinkEffect.jsx`) ve espresso buharı tek
  zamanlayıcıyla saniyede 10 kare ister (~8 draw call/kare). `reducedMotion` ile durur.
- Çay bahçesinde semaver buharı ve manzaradaki hareketler
  (`teagarden/SeaViewEffect.jsx`: vapur, yelkenli, martı, yanıp sönen kıyı ışıkları) tek bir
  zamanlayıcıyla saniyede 12 kare ister (~8-9 draw call/kare). `reducedMotion` ile durur.
  Her ampul zinciri bir nokta ışık; en büyük oda ~2050 kutu / ~25k üçgen.
- Kampta ateş (`camp/CampfireEffect.jsx`: alev, kıvılcım, titreyen ışık) ile ateş böcekleri ve parlayan
  yıldızlar (`camp/NightLifeEffect.jsx`, yalnızca akşam/gece) tek zamanlayıcıyla saniyede 15 kare ister
  (~9 draw call/kare). `reducedMotion` ile durur. En büyük oda ~1250 kutu, en fazla 3 nokta ışık.
- Uzay istasyonunda dönen hologram, pencerede süzülen uydu, ekrandaki tarama çizgisi ve yanıp sönen tuş /
  durum ışıkları / yıldızlar (`space/StationEffect.jsx`) tek zamanlayıcıyla saniyede 12 kare ister (~9 draw call/kare,
  efektin tamamı 2 instanced mesh). `reducedMotion` ile durur. En büyük oda ~1150 kutu, en fazla 3 nokta ışık.
- Sualtı üssünde lombozların ardında geçen balık sürüleri ve kaplumbağa, salınan yosunlar, yükselen kabarcıklar ve
  denizanaları; içeride denizanası tankı, sonar masasında dönen tarama çizgisi, yanıp sönen hedefler ve masanın üstünde
  daire çizen balina hologramı, batiskafın pervanesi ve havuzdaki parıltılar (`underwater/ReefEffect.jsx`) ile kahve buharı
  tek zamanlayıcıyla saniyede 12 kare ister (~11-12 draw call/kare, efektin tamamı 2 instanced mesh; deniz tarafı suyun gün
  zamanı rengini alır). `reducedMotion` ile durur. En büyük oda ~1290 kutu, en fazla 2 nokta ışık.
- Barda pencerelerde yağan yağmur ve camdan süzülen damlalar, titreyen "BAR" neonu, müzik kutusunda yürüyen ışıklar, mum
  alevi, dönen tavan vantilatörü (`bar/BarEffect.jsx`) ve kahve fincanlarının buharı tek zamanlayıcıyla saniyede 12 kare
  ister (~10 draw call/kare, efektin tamamı 3 instanced mesh). `reducedMotion` ile durur. En büyük oda ~1170 kutu, en fazla
  3 nokta ışık.
- Ağaç evde pencerelerden düşen yapraklar, gece ateş böcekleri, kavanozdaki ateş böcekleri, yanıp sönen süs ampulleri,
  fener alevleri, salınan hamak ve rüzgâr çanı, başını sallayan kuş, gövde boyunca süzülen yapraklar
  (`treehouse/TreehouseEffect.jsx`) ve kakao buharı tek zamanlayıcıyla saniyede 12 kare ister (~10 draw call/kare, efektin
  tamamı 4 instanced mesh; ateş böcekleri yalnızca akşam/gece çizilir). `reducedMotion` ile durur. En büyük oda ~1450 kutu,
  en fazla 3 nokta ışık.
- Siber Loft'ta pencerede iki şeritte akan uçan araçlar, ikaz lambaları ve iki renkli reklam panoları, sunucu LED'leri, veri
  duvarında çubuk grafik / radar taraması / kayan satırlar, veri akışı sütunları, holo ekranlar, dönen hologram küreler ve tarama
  halkaları, titreyen "ODAK" neonu, süzülen drone (`cyber/CyberEffect.jsx`) ve kahve / erişte buharı tek zamanlayıcıyla saniyede
  12 kare ister (~10 draw call/kare, efektin tamamı 3 instanced mesh). `reducedMotion` ile durur. En büyük oda ~850 kutu, en
  fazla 3 renkli nokta ışık (eflatun, kehribar, camgöbeği).
- three.js paketi büyük (~190 kB gzip) ve ilk açılışta inmez: 3B sayfalar `site/Site.jsx`'te `React.lazy`, her tema
  `themes.js`'te `core/lazyRoom.jsx` ile ayrı parça (oda ilk çizilince iner; oda sayfasında `Room.preload()` sayfa parçasıyla
  aynı anda ister), üst menü portresi çiziciyi (`avatars/portraitShot.js`) ilk portrede indirir. Parça inmezse
  `core/LoadGuard.jsx` yalnız o bölümde yenileme önerir. Temayı `themes.js` dışından statik içe aktarmayın: tema ana pakete döner.

Önizleme: `npm run dev`, adres çubuğunda `?theme=office&c=4&t=night` ile tema (`library`, `cabin`, `office`, `teagarden`, `camp`, `space`, `underwater`, `bar`, `treehouse`, `cyber`), kapasite ve gün zamanı seçilebilir.
Parametresiz adres sitenin sade test arayüzünü açar (`src/site/`): Lobi, Odam, Oda oluştur (tema ve kapasite seçimi, canlı
3D önizleme), Avatarım (avatar atölyesi). `&people=mix` odayı avatarlarla açar (bkz. `src/avatars/README.md`). Temaların listesi (ad, kısa açıklama, oda bileşeni, en büyük kapasite) `themes.js` içinde; iki taraf da onu okur.
