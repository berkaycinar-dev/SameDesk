# Avatarlar

Voxel avatarlar: özelleştirme, odalarda oturma / çalışma / uyuma / mola ve atölye önizlemesi.

```jsx
import AvatarCrowd from './avatars/AvatarCrowd'
import useRoomPeople from './avatars/useRoomPeople'

const { occupants, setMyStatus } = useRoomPeople({ capacity: 6, seed: 42, me: myAvatar })

<LibraryRoom capacity={6} onSpotClick={(spot) => setMyStatus('break', spot.id)}>
  <AvatarCrowd occupants={occupants} theme="library" showNames={false} highlight={hoveredId} />
</LibraryRoom>
```

## Dosyalar

- `options.js`: seçenekler ve renk paletleri.
  - Beden (`body`: erkek | kadın). Kadında ince bel ve geniş kalça, ince kalkık kaş, kirpik, dolgun dudak; erkekte kalın kaş. Sakal ve bıyık yalnızca erkekte.
  - Saç: 21 model, iki beden için ortak (unisex; Çift topuz ve Yarım toplu dahil). Kahkül (`bangs`) her modelin üstüne eklenir (kel, asker, mohikan hariç: `NO_BANGS`).
  - Saç rengi (12, Bakır dahil), ikinci renk (`hairColor2`: parlama şeritleri ve saç uçları, ombre), sakal (8), bıyık (6).
  - Kaş rengi (`brows`): otomatik (doğal saç renginde saça uyumlu; gri, platin ve fantastik renklerde doğal koyu), saçla aynı, doğal koyu ya da ayrı seçim (`browColor`). Kural `browColorOf`.
  - Kıyafet: üst (11; hırka içte tişörtle, süveter gömlek yakası ve manşetiyle, ekoseli oduncu gömleği, polar, askılı bluz, bornoz), alt (5; eşofman altı, çizgili pijama altı dahil), tek parça (`outfit`: elbise, salopet, hayvanlı tulum), renkleri, ayakkabı modeli (`footwear`: spor ayakkabı, panduf, tavşanlı / ayılı terlik, crocs tarzı terlik, yün çorap) ve rengi.
    - Elbise ve tulum üstün ve altın yerine geçer, üst rengini kullanır; salopet altın yerine geçer, üst içinde görünür, alt rengini kullanır (`OUTFIT_REPLACES`). Üst ya da alt seçilince yerine geçen tek parça çıkar.
  - Desen (`PATTERNS`: düz, yatay / dikey çizgili, puantiyeli, ekose, kamuflaj, renk geçişli): üst ve alt için ayrı (`topPattern`, `bottomPattern`) ve ikinci rengi (`topPatternColor`, `bottomPatternColor`). Tek parça, rengini aldığı alanın desenini alır (elbise ve tulum üstün, salopet altın). Eski kayıtlar düz kalır. Desenler uzakta iki rengin ortalamasına söner (`look.js`, `fwidth`); kamuflaj iki adımda: önce 2 cm'lik ince gürültü, blok da 2 pikselden küçülünce bütün desen.
  - Aksesuar, bölgeye göre birer tane: başlık (`HATS`; Şapka: bere, kep, Fransız beresi, fötr, silindir, kovboy, bandana; Fantastik: büyücü, taç, Viking miğferi, kedi kulakları, çiçek tacı) ve başlık rengi, kulaklık (`HEADPHONES`: oyuncu (mikrofonlu), kedi kulaklı RGB, retro süngerli, boyunda, kablosuz kulak içi), gözlük (kare, yuvarlak, çerçevesiz, güneş, piksel, monokl), boyun (atkı, papyon, kravat, kolye), bilek (saat, akıllı saat, bileklik), küpe (taşlı, halka, sallantılı), diğer aksesuar rengi (kulaklık, atkı, papyon, kravat, saat kayışı), metal rengi (taç, küpe, kolye, saat).
  - Kafa üstü kulaklıklar (`OVER_HEAD`) yalnızca bere, kep ya da başlıksızken (`HEADPHONE_HATS`); kulak çıkıntısını tümüyle içine alır. Boyundaki kulaklık atkıyla takılmaz; kulak içi her başlıkla olur. Uzun düz, dalgalı, yarım toplu ve küt saç kulakları örter (`EAR_COVERING`); küpe ve kulak içi kulaklık o zaman görünmez, küpe kafa üstü kulaklıkla da görünmez.
  - `DEFAULT_AVATAR`, `sanitizeAvatar` (adı `cleanName` ile temizler: denetim ve biçim karakterleri (sıfır genişlikli boşluk, bidi yön işaretleri) atılır, emoji birleştiricisi yalnızca emoji dizisinde kalır, görünür karakteri olmayan ad varsayılana düşer; eski `accessories` listesini, bıyıklı eski sakalları ve var/yok kulaklığı (`true` → oyuncu kulaklığı) yeni alanlara çevirir), `resolveConflicts` (son değişen kalır), `randomAvatar` (görünmeyen seçim yapmaz: `hiddenChoices` ikinci saç / desen rengi ana renkle aynı, saç ya da başlık altında kalan küpe ve `TINY_IN_ROOM` seçeneklerini dışarıda bırakır; `rnd()` çağrı sayısı aynı kaldığından simüle oda arkadaşlarının çoğu aynı görünür, yalnızca bu vakalarda değişir), `lockedRoll` / `DICE_LOCKS` (zarda kilitli yüz ya da saç alanları eskisi kalır), `lookKey` (görünüşün alan sırasından bağımsız anahtarı), `sameSecondColors` (ana renkle aynı ikinci renk: atölyede uyarı), `TINY_IN_ROOM` (odada neredeyse görünmeyen seçenekler: atölyede "odada küçük görünür" notu).
- `model.js`: kemik hiyerarşisi (`BONES`) ve yapılandırmadan kutu parçaları (`buildAvatarParts`).
  - Ölçüler tasarım biriminde yazılır, `SCALE` (0.85) ile küçültülür. Avatar ayakta ~1.2 m, +z yönüne bakar.
  - Etek, elbise ve bornoz eteği kalçada bel bandı + her uylukta bir panel (`skirt`): oturunca paneller uylukla dönüp kucağa yatar; uyluğun arkasında 4 mm'den fazla taşmaz (oturağa girmez).
  - Saçlar `hairParts`, başlıklar `HAT_KINDS` içinde; kutular min/max aralıklarıyla (`box`). Örten başlıklar saçın tepe parçalarını gizler; taç, çiçek tacı ve kedi kulağı saçın üstüne oturur ve saçın dış sınırına göre boyutlanır (`fit`). Bandana saçı örtmez, saç kabuğunu (`shell`: topuz, kuyruk bağı gibi dar parçalar hariç) alın hizasında sarar. Gözlük sapları yandaki saçın dış sınırından (`sideX`) 4 mm dışarıdan geçer. Gözlük sapının menteşesi yüzün önüne inen saç perdesinin iç kenarında biter.
  - `parts.crown`: başın (şapka dahil) en üstü; etiket ve zZz bunun üstünde durur.
  - Göz kapakları ve kirpik çizgisi `lid` parçalarıdır (`'l'` sol, `'r'` sağ göz): `writeParts(..., closed)` ile yalnızca göz kırpınca ve uykuda görünür; `closed` `'r'` ise yalnızca sağ göz kapanır (portrede göz kırpma).
  - Ağız (`mouth`: neutral, smile, open, o) ve kaş (`brow`: rest, up, down) biçimlerinin hepsi kurulur; `writeParts(..., closed, mouth, brow)` yalnızca istenenini gösterir. `o` (şaşkın) ve `down` (kararlı) yalnızca portrede kullanılır. Sakallıda ağız sakalın önünde, gülümsemenin köşeleri bıyığın altında kalır.
  - Eşyalar da parça olarak durur, yalnızca o pozda görünür (`PROPS`): açık kitap, tablet, kalem, tüy kalem, kupa, çay bardağı, karton bardak, simit, ramen, telefon, dart, ıstaka, raket, kepçe, iksir şişesi, VR gözlüğü, sulama kabı, olta, taş, gazete, başparmak (portre).
  - Kitap ve kupa rengi kişiye göre değişir (`seed`). `props` verilirse yalnızca o odada kullanılan eşyalar kurulur.
- `poses.js`: procedural pozlar.
  - Oturuşlar `sit` nesnesiyle verilir: `{ y, low?, slope?, rise?, edge?, near?, far?, item?, front? }`. Sandalye, eğik oturak (kütük, kanepe) ve minderde bağdaş.
  - Masadaki eller iki kemikli ters kinematikle (`reach`) yerleşir: klavyede eller tuşların, kitapta sayfa köşelerinin üstünde. Önkol masaya giriyorsa dirsek dışa ve yukarı açılır (`deskPole`). Yetişmezse önce biraz eğilir, sonra oturakta öne kayar (`leanToward`). Masaya eğilen başta çene ve sakal masanın üstünde kalır (`chinUp`); masada uyurken baş kolların üstünde. Bu eşikli kararlar (eğilme, kayma, çene, dirsek yönü) pozun durağan hâlinde verilir; nefes, tuşa vuruş, kaydırma ve sayfa çevirme sonra eklenir. Yoksa eşikte kare kare karar değişip kol ve gövde ileri geri çırpınıyordu.
  - Derin oturakta (sedir, kanepe, koltuk) dizler oturağın ön kenarına (`front`) taşacak kadar öne oturulur; baldırlar tabana girmez.
  - Çalışma: klavye, masadaki ekrana dokunma, masadaki açık kitabı okuma, not alma, elde kitap ya da tablet, düşünme (çene elde).
  - Uyuma: masaya kapanma, arkaya yaslanma (eller kucakta), yüzde gazete, göğüste kitap, hamakta yatma.
  - Mola (`STAND_POSES`): etrafa bakınma, gerinme, içecek, yemek, manzara, cama uzanma, eğilip bakma, çömelme, panel, pano, katalog, el ısıtma, telefon, dans, dart, bilardo, masa tenisi, teleskop, kazan karıştırma, kristal küre, iksir, VR, sulama, olta, taş sektirme, çeşmeden içme, koşu.
  - Pozlar arası geçiş `blendPose` ile yumuşar: kemikler dördeyle en kısa yaydan karışır (Euler açıları ±π'yi geçince kol uzun yoldan savrulmasın). Kalabalıkta hedef poz kesik değişince (mod, durum, esneme, yeni jest) son pozdan 0.5 sn'lik yavaş başlayıp yavaş biten geçiş yapılır (`POSE_FADE`); masada ana ve ara hareket arasında 0.8 sn (`FOCUS_FADE`). `pulse` nabızları (sayfa çevirme, yudum) sin² ile başta ve sonda hızsız.
  - Masada boşta hareketler (`fidgetAt`, `fidgetPose`): kişiye göre 20-40 sn'de bir boyun esnetme, etrafa bakınma, kıpırdanma ya da esneme (ağız açık, gözler ortada kapalı). Yalnızca baş ve gövde oynar, eller yerinde kalır. Odada kendi koltuğunda odakta ya da masada olanlarda ve atölyede Odakta pozunda; hareket azaltılmışsa yok. `check_desk.mjs` `FIDGET=shift@0.25` ile uç noktaları ölçer.
  - Yüz ifadesi `faceOf(durum, uyuyor, jest)`: el sallarken ve sevinirken gülüp kaşlar kalkar, uyurken ağız açık, molada gülümser, çalışırken düz. Portrede kullanıcının seçtiği ifade (`portrait.js`). Lab'de `?face=smile,up` ile seçilir.
  - Göz kırpma `blinking(t, seed)`: kişiye göre 0.6–7 sn arayla ~0.16 sn. Odada uyuyanın, önizlemede Uzakta pozunun gözü kapalı; hareket azaltılmışsa kırpmaz.
- `activities.js`: oda ve yere göre davranış.
  - `THEME_STYLES`: temanın elde tuttuğu (kitap | tablet), yazı aracı (kalem | tüy kalem) ve uyuma biçimi (`desk`, `lean`, `newspaper`, `tent`).
  - `SPOT_ACTIVITIES`: mola yeri kimliği → ayaktaki hareket, elde tutulan, varsa oturulan / yatılan / binilen yerdeki hareket. Temaya özel farklar `THEME_SPOTS`'ta.
  - `seatBehavior`: koltuğun önündeki masada ne olduğuna (`seat.desk`) ve koltuk türüne (`seat.kind`) göre çalışma ve uyuma.
- `look.js`: kıyafet deseni ve parlayan parçalar. Avatar meshine özel geometride parça başına `aLook` (desen, parlama) ve `aPatColor` öznitelikleri (`lookGeometry`, `writeLooks`); malzemeye `onBeforeCompile={shadeLook(glow)}` (kenar gölgesini de ekler).
  - Desen kumaşın ana rengindeki kutulara çizilir (`model.js` `fabric`); yaka, manşet, şerit gibi tonlu parçalar düz kalır. Desen kutunun kendi koordinatından, uzakta iki rengin ortalamasına söner.
  - Parlayan parçalar (`glow`): kedi kulaklık LED'leri, oyuncu kulaklığın mavi şeridi, neon gözlük çerçevesi, ışıklı ayakkabı şeridi (aksesuar renginde). Odada yüksek kalitede bloom eşiğini geçer (`GLOW_BLOOM`), düşük kalitede ve atölyede yalnızca doymuş renk (`GLOW_FLAT`).
- `portrait.js`: kişi kartı portresinin ayarları (three.js'siz; options.js ve testler de okur). Poz (ayakta, el sallama, düşünme, çene ellerde, müzik, başparmak, selam, sevinç, eller belde, kollar bağlı), ifade (gülümseme, nötr, şaşkın, göz kırpma, kararlı), arka plan türü (yok, düz, gradyan, puantiye, ızgara, yıldız) ve renkleri, çerçeve (yok, polaroid, voxel, neon, rozet) ve rengi, eldeki eşya (kupa, çay, karton bardak, simit, telefon tek elle; kitap, tablet iki elle; kalem, tüy kalem, dart, raket ve ramen çıkarıldı, kayıtta eşyasız olur), kadraj (yakın, büst, boy) ve açı (önden, hafif yan, yandan, yukarıdan). Renkler `PORTRAIT_COLORS`'tan (20 renk).
  - Eşya pozun boş elinde durur (`POSE_FREE_HANDS`; sağ el öncelikli, sağ doluysa sol ele aynalanır). İki elli eşya yalnızca iki eli boş pozda (ayakta); sığmayan eşya portrede görünmez, seçimi kalır (menü satırı not düşer, iki el de doluysa kapanır). İlk sürümün eşyalı pozları (kupa, çay, kitap, tablet) okunurken ayakta duruş ve aynı eşya olur.
  - Hepsi avatarın tek `portrait` alanında noktayla paketli (`"wave.wink.grad.polaroid.5c0.phone.bt"`; beşinci parça arka planın iki rengi ve çerçeve rengi, her biri paletteki sıra, 36 tabanlı tek karakter; altıncı eşya; yedinci kadraj ve açı): sunucu en çok 64 alan ve değer başına 40 karakter saklar. Palete yeni renk yalnızca sona eklenir. `sanitizeAvatar` bozuk parçayı tek tek düzeltir; alanı olmayan eski kayıt ve simüle oda arkadaşları bugünkü portreyi (`DEFAULT_PORTRAIT`: ayakta, gülümseyen, zeminsiz, çerçevesiz, eşyasız, büst, hafif yandan) görür.
  - İfadeyi kullanıcı seçer; kişinin durumu portreyi değiştirmez.
  - Atölyede menünün Portre bölümü (`site/PortraitStudio.jsx`): kartta görünecek portre, büyüteçle yakından bakma (512 px portre küçük portrenin yerinden büyüyerek ekranın ortasına gelir, kapanınca yerine döner; hareket azaltılmışsa animasyonsuz. Pencere modal `<dialog>` değil popover: `showModal` arka planı inert yapıp ~1500 öğenin stilini yeniden hesaplatıyordu, açılışta ilk kare 90-125 ms donuyordu; odak hapsi, Esc, `aria-modal` ve odağın geri dönüşü elle. Arka plan kilidi yalnızca menü kökünde (`.cmenu` inert) ve büyüme bitince konur; pencere bu yüzden `document.body`'ye taşınır. Perdede bulanıklık yok) ve PNG indirme (`portraitFileName`: `samedesk-portre-<ad>-<yyyy-aa-gg>.png`; çerçeve PNG'ye de çizilir: `portraitShot.framedPortraitBlob`, kartın CSS çerçevesinin resimdeki karşılığı, polaroid düz). Portre çizimi ve PNG kodlaması eşzamansız (`drawPortrait` Promise döner, `toBlob`; aynı anahtar iki kez istenirse tek iş): 4× yavaş işlemcide en uzun görev 167-367 → < 50 ms. Çerçeve seçeneklerinde ad yerine çerçevenin kendisi görünür: kartın CSS çerçevesi (`PersonCard.css` `data-frame`) 30 px kutuda, içi boş; seçili olan şu anki renginde, ötekiler seçilince gelecek renklerinde; ad erişilebilir ad ve ipucu (`title`); neon parıltısı durağandır. Çerçeve seçilince kendi rengi gelir (polaroid beyaz, voxel ahşap, neon camgöbeği, rozet mercan), sonra değiştirilebilir. Zar ve "Varsayılana dön" kıyafeti değiştirir, portre ayarı kalır; kombinler de portreyi taşımaz; kombin yuvasında kombinin kendi portresi sabit duruşla (`DEFAULT_PORTRAIT`: ayakta, büst, hafif yan, zeminsiz) görünür, boş yuva şu anki avatarın soluk SVG silüetini taşır. Menüdeki portre ve düğmeleri Portre bölümünde aşağı kayınca üstte kalır (yapışkan, dar ekranda 64 px); 3B önizleme değişmez. Poz ve İfade satırlarının görselleri sabit dosya değil, kullanıcının kendi avatarıyla çalışma anında çizilir (`CharacterMenu.jsx` `PortraitThumb`, 96 px; zemin, çerçeve ve eşya yok): poz büst kadrajda kullanıcının avatarı; ifade yalnızca yüz, önden, saçsız ve aksesuarsız, yüz kareyi doldurur (`drawPortrait` `zoom` 0.45), ten, göz ve kaş rengi kullanıcınınki. Tarayıcı boşta kalınca sırayla, en geç 50 ms'de bir (`idleQueue.js`; görünüş değişince eski işler kuyruktan hemen çıkar, boşta turu harcamaz). Kıyafet değişince 10 poz görseli, ten ya da göz değişince 15 görsel yeniden çizilir (GPU'lu Chrome'da toplam 0,4-1,6 sn). Eldeki eşya satırının görselleri sabit dosya: avatarsız, yalnızca eşyanın parçaları, portredeki tutuşuyla döndürülüp ortalanmış (`node scripts/render-avatar-thumbs.mjs item` → `public/avatar-thumbs/item-<id>.webp`, bedensiz; kaplar yandan, telefon, kitap ve tablet tutanın gözünden, simit önden).
- `portraitShot.js`: avatar portresi (kişi kartı; çerçevesiz küçük hâli `PortraitShot framed={false}` ile lobideki kişi kutusunda, odanın kişi ve yarış listesinde, header'daki kullanıcı yuvarlağında). Tek paylaşılan WebGL çizici, 64'lük LRU önbellek; anahtar görünüş (`lookKey`, alan sırasından bağımsız) + poz + yüz + eşya + kadraj + açı + zemin ve renkleri + boyut (çerçeve ve rengi kartın CSS'inde, `PersonCard.css` `data-frame` ve `--frame-color`; ölçüler `--u` biriminde, büyük önizlemede büyür). Duruş `poses.js` `portraitPose` (pozlar `PORTRAIT_SHOTS`, `pose(avatar)`: müzikte eller kafa üstü kulaklığın dışında; eşya tutuşları `PORTRAIT_HOLDS`: bardaklar dik göğüs önünde, telefon ekranı yüze dönük, kitap / tablet iki elde). Kadraj kamera düzleminde görünen parçaların sınırından: yakın baş kemiği (şapka, kulaklık dahil), boy bütün beden; büst baş ve omuzlar, el ya da eşya gösteren pozda o önkolların parçalarına (eşya dahil) kadar genişler. Zemin ayrı 2B tuvalde avatarın altına çizilir.
  - Pozlarda kol ve önkol (el ve eldeki eşya dahil) başka kemiğin kutusuna en çok 16 mm girer; poz × eşya bileşimlerinde en çok 10 mm (12 avatarla ölçüldü; odadaki kupa ve el ısıtma pozlarında 21-30 mm). Sakallıda çene ellerde pozunda el sakala değer.
- `render.js`: kemik matrisleri ve parçaların tek `InstancedMesh`'e yazılması.
- `nav.js`: odanın voxel katmanlarından yürünebilir alan ızgarası (10 cm hücre) ve A* yol bulma.
  - Zemin: üstü -8..+7 cm arası ince kutular. Engel: üstü 7 cm'den yüksek, altı 1.5 m'den alçak kutular. Engeller avatar yarıçapı (24 cm) kadar şişirilir.
  - Yalnızca y ekseninde dönmüş kutular gerçek taban iziyle işaretlenir.
  - Kalkış ve duruş yerleri yalnızca en büyük bağlı bölgeden seçilir (eşya arkasındaki ceplere düşmez).
  - `seatExit`: koltuktan kalkış noktası.
  - `deskInfo`: koltuğun önündeki masanın yüzeyi, ön kenarı ve üstündeki eşyanın (klavye, kitap, defter) yakın / uzak kenarı. `seatFront`: oturak tabanının ön kenarı. Eğik (x/z ekseninde dönmüş) kutular `tilt` ile işaretlenir.
  - `spotSlots`: mola yerinin en fazla iki yeri.
    - Önce eşyanın kullanım noktaları (`spot.stations`), sonra ayakta duruş yerleri. Ayaktakiler `spot.face` yönüne (eşyaya) döner; yoksa en yakın engele.
    - Kullanım noktası birkaç santimle yürünemez alana düşerse 30 cm içindeki en yakın yürünebilir yere kayar.
    - Kullanılan eşyalarda ayaktakiler eşyaya yaklaşır. Göl ve denizde manzaraya dönülür.
    - İki yerden biri doluyken öbürüne de dışarıdan ulaşılabilmelidir. Ulaşılamıyorsa yer tek kişiliktir (kamp 7–8 hamak).
  - `findRefuge`: karşıdan gelene yol vermek için kenara çekilinecek boş yer.
- `AvatarCrowd.jsx`: odadaki avatarlar. Odanın çocuğu olarak kullanılır; koltukları, mola noktalarını ve katmanları `useRoom()` ile okur.
  - Odakta olan, koltuğa ve masaya göre çalışır (kütüphanede masadaki açık kitabı okur, ofiste klavyede yazar, kampta elde kitap okur).
  - Uzakta olan temaya göre uyur, başının üstünde zZz çıkar. Koltukta göğüste açık kitapla (tabletli temalarda yalnızca
    arkaya yaslanarak) uyur. Kampta çadıra girip uyur; zZz ve etiket çadırın üstündedir.
  - Molada olan kalkıp en yakın boş mola yerine (ya da tıklanan halkaya) yürür ve oradaki eşyaya göre davranır. Her yerde en fazla iki kişi olur; dolu yerin yerine sıradakine gidilir.
    - Kanepe, bank, sedir, piknik masası, dağ evinde şöminenin önündeki koltuklar, kütüphane ve dağ evinde pencere minderi,
      sualtında lomboz altı kanepe, ağaç evde kütük bank: oturur, içer, kitap okur ya da telefona bakar.
    - Barda ayakta masa: masanın iki yanında durup içer.
    - Her odada mola yerlerinin toplam kişi yeri kapasiteye yeter (herkes molaya kalksa da yerinde kalan olmaz).
    - Oturulan, yatılan ve binilen yerler ayakta duruş yerlerinden önce dolar.
    - Hamak: kumaşın kavisine uyarak yatar (kalça altta, gövde ve bacaklar yukarı). Ağaç evde hamakla birlikte salınır.
    - Koşu bandı ve VR platformu: üstüne çıkar.
    - Bilardo: ıstaka elde, masanın üstünden göğüs hizasında. Masa tenisi: masanın iki ucunda, raket masa üstü hizasında.
  - Yürürken çakışma önleme:
    - Yürüyen biriyle 0.5 m, duran biriyle 0.42 m arada kalır.
    - Aynı yöne gidenden geride olan bekler.
    - Karşı karşıya gelindiğinde sırası sonra olan kenara çekilip yol verir.
    - Duran birinin etrafından yeni yol aranır. Sırası sonra olan bekleyenler, öndekinin yolundan çekilir.
  - Bakış (`glanceAt`): oturan ya da duran, 2.5 m içinden yürüyerek geçen birine 1-2 sn başını çevirir (en fazla ~50°, arkasındakine dönmez), sonra 3-7 sn kimseye bakmaz. Kişiye göre 0-0.6 sn geç fark eder (herkes aynı anda dönmez). Baş masaya eğikse dönerken kalkar; boşta `look` hareketiyle toplam dönüş ±1 rad. Uyurken, sevinirken, gerinirken ve hareket azaltılmışsa bakmaz.
  - Aynı mola yerine giden iki kişi birbirinin önünden geçecekse yerler değişir.
  - Öbür yerde duran kişi gelenin yolunu kapatıyorsa içerideki yere kayar.
  - 6 sn ilerleyemeyen başka bir mola yerine gider. 15 sn'den uzun takılan (denemelerde hiç olmadı) diğerlerini yok sayar.
  - Kalkışlar kişiye göre 0.2–1.8 sn gecikmeli. Kalkış noktasında ayakta biri varsa kalkış ertelenir.
  - Jestler (`a.gesture = { kind, start }`, `gesturePose`): odaktan molaya geçen kendi koltuğunda kalkmadan gerinir (`stretch`, 2.4 sn; o an sevinmiyorsa), uzağa geçen önce esner (2.4 sn, sonra uyur), sonradan gelen oturunca el sallar ve uyanık en yakın kişi 1 sn sonra karşılık verir (ilk karede odada olanlar ve koltuk değiştirenler sallamaz). El sallarken baş masadan kalkıp ileri bakar ve ikisi el sallama bitene dek birbirine döner (bakış sistemiyle). Pomodoro bitince sevinme (`cheer`) aynı kayıtla oynar; uyuyan sevinmez. Jest bitene dek kalkış bekler (`holdUntil`).
  - Efektler (`bursts.js`, iki InstancedMesh; boşken çizilmez): sevinince baştan konfeti fırlar (pomodoro 26 parça; günlük hedef dolunca `party` sayacı artar, 70 parça). Durum değişince ayak altında durum renginde halka büyüyüp söner (0.9 sn; saydamlık örnek başına, halkanın y ölçeğinde, `ringFade`). Hareket azaltılmışsa ikisi de yok. Önizlemede `?party=1` 8 sn'de bir herkesi sevindirir.
  - Yürüyüş (`walkPose`): her adımda kalça sekerek kalkar, gövde basan bacağa yatar, baş adımla hafifçe sallanır. Sarkan parçalar (`sway` etiketi: at kuyruğu, örgü, örgülü iki tutam, atkı ucu) kendi pivotları çevresinde döner (`writeParts`'ın sway'i). Odada yaylı (`swayStep`): yürürken geriye savrulur, durunca bir iki kez sallanıp durulur, dönüşte yana savrulur. Geri salınım 0..0.55, yana ±0.4 radyanla sınırlı; tutamlar yalnız öne-arkaya döner (yana dönen iç tutam başa girer). Hareket azaltılmışsa salınım yok.
  - Etiketler tuvalin üstünde DOM katmanıdır. Varsayılan olarak yalnızca durum noktası görünür; durum hem renkle hem biçimle ayrılır:
    - odakta: yeşil, dolu yuvarlak
    - molada: sarı baklava
    - uzakta: gri, içi boş halka

    Kendi adın ("Sen") hep görünür. Avatarın ya da noktanın üstüne gelince, `highlight` verilince ve `showNames` açıkken ad açılır. Üst üste binenler yukarı itilir.
- `useRoomPeople.js`: kendin ve koltukları dolduran simüle edilmiş oda arkadaşları. Arkadaşların durumu kendi kendine değişir; `forced` ile herkes sabit bir durumda tutulur.
- `AvatarPreview.jsx`: atölyedeki 3D önizleme.
  - Hareket açıkken her ekran karesinde (rAF) çizer; düşük kalitede (`rooms/core/quality.js`) saniyede 30 kare ve dpr en fazla 1.5. Hareket azaltılmışsa yalnızca değişiklikte çizer.
  - Platformda, masa başında ya da ayakta duran karakter; sürükleyerek döndürülür.
  - Profil kartı (`site/ProfilePage.jsx` `ProfileStage`, tembel yüklenir): kutusuz, `stage={false}` ve `focus="podium"` (kare kadraj, ayaklar tuvalin %84.7'sinde; kartın CSS podyumu (yere yatmış portre çerçevesi) buraya hizalı). Poz `stand` (ayakta bekler); kendi profilinde sayaç odaktaysa `focus`, moladaysa `break`. `greet`: açılışta bir kez el sallar (başkasının profili). `paused`: ekran dışındayken sürekli kare isteği durur (IntersectionObserver). Düşük kalitede de 3B; WebGL yokken ve yüklenirken yerine tam boy statik portre.
  - Pozlar: Odakta (masadaki kitabı okuma ya da bilgisayar), Molada (içecek, telefon, gerinme, dans, manzara sırayla), Uzakta, Yürüyüş.
  - Kamera odağı (`focus`): tam boy, yüz, başlık (uzun şapka sığar), boyun, sol bilek, üst gövde, alt (uyluklar) ya da ayak. Açı ve yakınlık poza göre (`VIEWS`): odakta / uzakta masa başında, alt ve ayak alçaktan masanın altından, bilek yukarıdan; yakın odaklarda masaya eğilen baş kalkıp kameraya bakar (uyurken yarı kalkar, baş yatık kalır). Molada / yürüyüşte ayakta, alt ve ayak yukarıdan; yürürken daha geniş. Bakılan nokta, yükseklik ve yakınlık yumuşak geçer; hareket azaltılmışsa anında.
- Atölye (`site/AvatarPage.jsx`): sekme açılınca (Beden ve Kıyafet tam boy, Saç ve yüz yüz, Aksesuar üst gövde) ve seçeneğe dokununca (`Zone`) kamera o bölgeye gider: üst ve rengi gövdeye, alt uyluklara, ayakkabı ayaklara; başlık başlığa, kulaklık / gözlük / küpe yüze (boyundaki kulaklık boyna), boyun boyna, bilek bileğe. Önizlemenin köşesinde Geri al / İleri al (Ctrl+Z, Ctrl+Y ya da Ctrl+Shift+Z; en fazla 50 adım, art arda yazılan ad tek adım; geçmiş boşken `aria-disabled`, odak düğmede kalır). Geri al, ileri al, zar ve "Varsayılana dön" ekran okuyucuya duyurulur ("Geri alındı: Saç modeli", üçten çok satırda sayı). Zar sürerken (~640 ms) menü ve kombinler `inert`, geçmiş kilitli. Zarın yanındaki "Yüz" ve "Saç" kilitleri (`aria-pressed`, oturum boyunca `sessionStorage` `samedesk.diceLocks`) o alanları zardan korur; kilit açılıp kapanınca duyurulur. Satır başlığının altında seçili seçeneğin adı yazmaz (görselde belli; ekran okuyucu radyonun erişilebilir adını ve `aria-checked`'i okur); yalnızca uyarı ve açıklama notu (`note`: odada küçük görünür, ikinci renk ana renkle aynı...) kalır. Menü satırları `memo` (yalnızca değeri değişen satır yeniden çizilir); şeritlerin taşma ve görünür bölüm takibi tek `ResizeObserver` ile. Altında üç kombin slotu: tıklayınca kayıtlı kombin giyilir, "Kaydet" mevcut görünümü seçili slota yazar, çöp ikonu yuvayı boşaltır (üstüne yazma gibi 5 sn geri alınabilir) (`site/avatarStore.js`, `samedesk.avatar.presets`; ad saklanmaz, nesne olmayan kayıt boş yuva sayılır).
- `AvatarLab.jsx`: geliştirme sayfası (`?lab=avatars`). Bütün hareketler bir arada.
  - `?lab=avatars&only=sip,pool&zoom=1.5` yalnızca seçilenleri yakından gösterir.

## Odaların sağladığı veri

- Koltuk: `{ position, yaw, desk?, kind? }`.
  - `desk`: önündeki masadaki ana eşya (`book`, `notebook`, `laptop`, `keyboard`, `screen`, `tea`).
  - `kind`: koltuk türü (`chair`, `stool`, `bench`, `armchair`, `cushion`, `log`, `stump`).
- Mola noktası: `{ id, label, position, stations? }`. `stations` eşyanın kullanım noktalarıdır: `{ position, yaw, kind: 'sit' | 'lie' | 'mount' | 'stand', swing? }`.
  - Odalar bunları eşya tanımında yerel koordinatla verir (`spot.stations`, `rooms/core/stations.js`).
- Kamp: `beds`. Her çadırın girişi, içi ve tepesi.

## Performans

- Bir odadaki tüm avatarlar tek instanced mesh. Yalnızca o odada kullanılan eşyalar kurulur.
- zZz ve gölgeler ayrı birer mesh; toplam 3 draw call.
- 10 kişilik odada GPU süresi avatarsız odayla aynı aralıkta (p50 2.6–3.5 ms, ölçüm gürültüsü içinde).
- Yüksek kalitede yürüyen, jest yapan, beliren ya da oturup kalkan avatar varken her ekran karesinde (rAF) kare istenir;
  sakin odada ve düşük kalitede saniyede 30 kare (`CALM_FPS`, son çizilen kareden ölçülür: temanın zamanlayıcısıyla üst üste
  binip kare sayısını katlamaz). Ölçüm (1×, 10 kişi): boşta 144 → 30 kare, ana iş 896 → 295 ms/sn.
- `reducedMotion` (ya da sistemdeki "hareketi azalt"): avatarlar yürümeden yerlerine geçer, hareketler durur. Kimsenin durumu değişmiyorsa boşta 0 kare çizilir.
- Yol bulma yalnızca hedef değişince ya da önü kapanınca çalışır.
- Gölge, bulunduğu yerdeki zeminin (halı, kilim dahil) 5 mm üstüne çizilir; yüzeyle aynı düzleme düşmez.

## Çakışma denetimi

`.claude/room-tools/check_avatar.mjs` (frontend klasörüne kopyalanıp çalıştırılır) avatarda z-fighting arar. Aynı yöne bakan, aynı düzlemde (1 mm içinde) üst üste binen ve farklı renkli yüzleri bulur.

- 10654 yapılandırma, iki beden için bölge bölge: saç × başlık × kulaklık × kahkül, saç × ombre × kahkül × başlık, saç × sakal × bıyık, saç × gözlük × küpe × (kulak içi, kahkül), sakal × bıyık × gözlük × (başlık, mikrofonlu kulaklık), üst × alt × boyun, tek parça × üst × boyun, boyundaki kulaklık × üst × boyun, üst × bilek, alt × ayakkabı.
- 735 poz denetimi: kemikler arası, eşyalarla birlikte, 15 örnek avatarla.

`.claude/room-tools/check_desk.mjs [tema]` (frontend'e kopyalanır; `AVATAR='{"hat":"wizard"}'` ile başka avatar) her odadaki her koltukta ve mola oturağında çalışma / uyku / oturma pozlarında avatar parçalarının odadaki kutulara girip girmediğini ölçer (koltuğun kendisi ve eğik kutular sayılmaz).

Başka bir kutunun içinde kalan yüzler sayılmaz. Şu an çakışma yok.

`BAND=1` ile 1-3.5 mm arası (STYLE'daki 4 mm kuralının altı) çiftleri uyarı olarak listeler. Göz parlaması, kirpik, ekose kesişimi, önkol bandı, salopet tokası ve spor ayakkabı tabanı 4 mm'ye çıktı; kalan 246 çift çoğunlukla yüzdeki dar yığın (göz, kapak, kirpik çizgisi, gözlük camı 0.17-0.18 arasında) ve eşyalar; gözlük düzlemleri yer bırakmadığı için kapalı göz kapağı parlamanın 2.5 mm önünde.

## Önizleme

`?theme=library&c=8&people=mix` adresi odayı avatarlarla açar. `people` değerleri:

- `mix`: durumlar kendi kendine değişir.
- `focus`, `break`, `away`: herkes o durumda sabit kalır.
- `wave`: herkes 12 saniyede bir birlikte molaya kalkıp geri oturur (kalabalık testi).

`names=1` herkesin adını gösterir.
