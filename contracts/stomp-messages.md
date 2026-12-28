# STOMP mesaj sözleşmesi

Sürüm 15 · Sahip D · Oda sahipliği devri (`ROOM_UPDATED.ownerId`, kişisel `ROOM_OWNER_CHANGED`), Engellenen kişinin metninin istemcide süzülmesi, güncel oda görünürlüğü, kişisel sayaç (pomodoro ve kronometre), heartbeat, yük doğrulaması, oda olayları MEMBER_LEFT, ROOM_DELETED, ROOM_UPDATED, MEMBER_REMOVED, ROOM_TIMER_CHANGED (ortak oda sayacı), kişisel oda kuyruğu (REMOVED_FROM_ROOM, INVITE_CODE_RENEWED), herkese açık oda lobisi `/topic/lobby` (ROOM_OPENED, ROOM_UPDATED, ROOM_CLOSED, ROOM_COUNTS) ve token iptali

## Bağlantı ve yetki

- WebSocket adresi `/ws`. Yayın ortamında WSS kullanılır. Tarayıcı bağlantıları aynı origin veya `CORS_ORIGINS` içindeki açıkça belirtilen origin üzerinden açılır.
- İstemci STOMP 1.2 `CONNECT` çerçevesinde `Authorization: Bearer <accessToken>` başlığını gönderir. Token URL'ye yazılmaz. HTTP el sıkışmasından sonra kimlik doğrulanır.
- REST ve STOMP aynı `JwtDecoder` kullanır. JWT imzası, `iss` ve süre doğrulanır. Kimlik `sub` alanındaki kullanıcı UUID'sidir. Claim ve refresh davranışı [REST sözleşmesinde](openapi.yaml) tanımlanır.
- Oda kanallarını `RoomAccessChecker.canAccess` tarafından erişimi doğrulanan kullanıcı dinleyebilir. PUBLIC odalar giriş yapmış kullanıcılara, PRIVATE odalar yalnızca üyelere açıktır. Oda kimliği küçük harfli UUID olarak yazılır. Her giriş yapmış kullanıcı `/topic/lobby` lobi kanalına abone olabilir (oda üyeliği gerekmez; yalnızca herkese açık odaların herkese zaten görünen bilgisi gider). Kişisel kanal olarak yalnızca `/user/queue/timers` (sayaç), `/user/queue/points` (puan) ve `/user/queue/rooms` (odadan çıkarılma, davet kodu yenileme, sahiplik devri) adresleri açıktır; kimlik JWT'den gelir. Wildcard, ham `/queue/...`, başka kullanıcı kimliği içeren ve diğer abonelik adresleri reddedilir.
- İstemci `CONNECT`, `SUBSCRIBE`, `UNSUBSCRIBE` ve `DISCONNECT` kullanır. Odaya katılma ve oturum heartbeat'i REST üzerinden yapılır. İstemciden `SEND` kabul edilmez.
- Token süresi dolduğunda açık aboneliğe olay teslimi durur. Sonraki abonelik işlemi de reddedilir. İstemci access token'ı REST üzerinden yenileyip tekrar bağlanır ve abone olur. Üyelik teslim anında yeniden kontrol edilir. Bu kontrolün olumlu sonucu (kişi-oda) en çok 10 saniye hatırlanır (`app.websocket.access-cache-seconds`, 0 = her seferinde sorulur); `MEMBER_LEFT`, `MEMBER_REMOVED` ve `ROOM_DELETED` yayınında oda için hemen unutulur. Başka yoldan silinen üyelik (hesap silme) en geç bu süre sonunda teslimi keser. Olumsuz sonuç hiç hatırlanmaz, yani yeni katılan beklemez.
- Token iptali: access token hesabın token sürümünü (`ver`) taşır. "Her yerden çık", şifre değişikliği/sıfırlama ve hesap silme bu sürümü artırır; o cihazdan çıkış (`DELETE /api/v1/auth/sessions/{id}`, diğer cihazlardan çıkış ya da logout) da token'ın oturumunu (`sid`) kapatır ve aynı sonucu doğurur; o andan sonra bağlantıya teslim durur, sonraki `SUBSCRIBE`/`UNSUBSCRIBE` `ERROR` `UNAUTHENTICATED` alır, eski token'la yeni `CONNECT` de reddedilir. İstemci REST'te 401 alıp oturumu kapatır (refresh token'ları da iptal edilmiştir).
- Hatalı işlemde `ERROR` çerçevesinin `message` başlığı `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED` veya `INVALID_FRAME` olur ve bağlantı kapanır.
- Bir bağlantıda en çok 50 abonelik, kişi başına en çok 20 açık bağlantı olabilir; fazlası `FORBIDDEN` alır.
- Kişi başına, bütün bağlantılar toplam dakikada en çok 120 çerçeve (CONNECT, SUBSCRIBE, UNSUBSCRIBE; heartbeat sayılmaz); fazlası `RATE_LIMITED` alır. İstemci `RATE_LIMITED` sonrası hemen değil, en az bir dakika bekleyip yeniden bağlanmalı. Gelen çerçeve en çok 16 KB.

## Bağlantı sağlığı ve yeniden bağlantı

Sunucu STOMP `CONNECTED` çerçevesinde varsayılan `heart-beat:10000,10000` ilan eder. Bu süre `app.websocket.heartbeat-ms` ile ayarlanır; en az 100 ms olmalıdır. İstemci de `CONNECT` sırasında örneğin `heart-beat:10000,10000` gönderir. STOMP'un uzlaşmasına göre iki tarafın desteklediği aralıklardan büyük olan kullanılır. Bir yönde 0 varsa o yönde heartbeat beklenmez; mevcut `0,0` istemcileri çalışmaya devam eder.

Sessizken heartbeat bir satır sonudur (`\n`); JSON veya yeni bir olay tipi değildir. Normal STOMP trafiği de bağlantının canlı olduğunu gösterir. Spring, zamanlama gecikmelerine tolerans tanır ve heartbeat göndermeyi kabul ettiği hâlde veri göndermeyen bağlantıyı bir süre sonra kapatır. İstemci de sunucudan trafik kesilmesini izlemelidir. Bu, kullanıcının ekran başında olduğunun veya çalıştığının kanıtı değildir.

| Sinyal | Amaç | Sonuç |
| --- | --- | --- |
| STOMP heartbeat | WebSocket/STOMP bağlantısının canlı olması | Sessiz bağlantının kapatılması ve bellekteki aboneliklerinin temizlenmesi |
| REST `sessions/current/heartbeat` | Mevcut oda oturumunun sürmesi | C'nin oturum timeout'u ve aktif katılımcı listesi |

STOMP heartbeat, REST oturum heartbeat'inin yerine geçmez ve veritabanındaki `lastSeenAt` değerini değiştirmez. Bağlantı kapanması tek başına çalışma oturumunu bitirmez. Sekmenin gizlenmesi de bu sinyallerden doğrudan çalışma/puan kararı üretmez; aktif/pasif iş kuralı ayrı entegrasyondur.

Frontend bağlantı yöneticisinin uygulayacağı akış:

1. Bağlantı veya heartbeat kaybında tek bir yeniden deneme döngüsü kullanın; artan bekleme ve rastgele küçük gecikme ekleyin (örneğin 1, 2, 4, 8, en fazla 30 saniye). Kullanıcı çıkış yaptığında veya bileşen kapandığında döngüyü durdurun.
2. Her bağlantıda güncel access token'ı `CONNECT` başlığında gönderin. Gerekirse mevcut REST yenileme akışını kullanın. Heartbeat, JWT süresini uzatmaz. Yetki reddini kesintisiz tekrar denemeyin.
3. Başarılı bağlantıda abonelikleri yeniden kurun. Presence sıradaki tam listeden, sayaç `GET /api/v1/timer` ile toparlanır. Kaçırılmış olayların tekrar gönderildiğini varsaymayın.
4. Telefon/tarayıcı arka planda zamanlayıcıları yavaşlatabilir. Sekme yeniden görünür olduğunda bağlantıyı ve REST durumunu kontrol edin.

Sunucu heartbeat'ine ek olarak frontend için ortak bağlantı yöneticisi `frontend/src/realtime/` altında hazırdır. Ağ hatalarında tek döngüyle artan ve en fazla 30 saniye bekleyen tekrar denemeleri yapar; her denemede güncel JWT alır, her bağlantıda abonelikleri kurup `onResync` bildirir. REST ve STOMP token yenilemesi aynı mevcut isteği paylaşır. Token süresi yaklaşınca yeniden bağlantı kurulur. Yetki reddinde sınırsız döngüye girilmez; çıkışta zamanlayıcılar ve abonelikler temizlenir. Detaylar ve A'nın ekranına entegrasyon örneği: [istemci kılavuzu](../frontend/src/realtime/README.md).

Bu modül ekranlara bağlanana kadar mevcut UI akışı otomatik WebSocket bağlantısı açmaz. Sekme görünürlüğü sadece bağlantıyı uyandırır; aktif/pasif çalışma bildirimi veya puan kuralı bu teslimin kapsamı dışındadır.

## Oda olayları

Odaya erişimi olan kullanıcılar `/topic/rooms/{roomId}/events` adresine abone olur. Sunucu, ilk üyelik kaydı PostgreSQL'e başarıyla yazıldıktan sonra `MEMBER_JOINED` yayınlar. Aynı üyelik için yinelenen katılım isteği yeni olay üretmez.

```json
{
  "schemaVersion": 1,
  "eventId": "e864643e-e35b-4dfb-a5a6-cdf3f491cc18",
  "type": "MEMBER_JOINED",
  "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
  "occurredAt": "2026-11-09T12:00:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "userId": "21711231-00d4-4ffc-bc72-c96190465cf3",
    "username": "arda",
    "role": "MEMBER",
    "displayName": "Arda K."
  }
}
```

`eventId` ve UTC zamanını sunucu üretir. `MEMBER_JOINED` kalıcı oda üyeliği olayıdır. Spring'in bellek içi broker'ı mevcut abonelere yayın yapar. Yeniden bağlanınca güncel üyelik REST'ten okunabilir.

### Engellenen kişiler

Oda kanallarındaki mesajlar (oda olayları ve `PRESENCE_SNAPSHOT`) odadaki herkese aynı gider; sunucu burada engellemeyi uygulamaz. İstemci `GET /api/v1/users/me/blocks` ile kendi engellediklerini okur ve bu kişilerin `displayName` ile `workingOn` alanlarını göstermez (yerine `username`). Kişi listeden çıkarılmaz: koltuk ve kişi sayısı aynı kalır. Engellenen kişiye olay gitmez. REST listelerinde (`sessions/active`, `race`, `bans`) bu alanları sunucu boş verir.

### MEMBER_LEFT ve ROOM_DELETED

Aynı kanal ve aynı zarf (`schemaVersion`, `eventId`, `type`, `roomId`, `occurredAt`, `payload`). Üç olay da veritabanı işlemi başarıyla bittikten sonra yayınlanır.

`MEMBER_LEFT`: özel odanın üyesi odadan ayrıldı (`POST /api/v1/rooms/{roomId}/leave`) ya da hesabını sildi (`POST /api/v1/users/me/delete`; `username` silinmeden önceki addır). Açık oturumu varsa `LEFT_ROOM` ile kapanmıştır. Sahip ayrılamaz (409 `OWNER_CANNOT_LEAVE`), herkese açık odada üyelik olmadığı için olay yayınlanmaz. `payload` `MEMBER_JOINED` ile aynı alanları taşır:

```json
{
  "schemaVersion": 1,
  "eventId": "0b8d5a2e-6c7f-4e43-9d0a-3f1c2b9e7a10",
  "type": "MEMBER_LEFT",
  "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
  "occurredAt": "2026-11-09T12:30:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "userId": "21711231-00d4-4ffc-bc72-c96190465cf3",
    "username": "arda",
    "role": "MEMBER"
  }
}
```

`ROOM_DELETED`: sahip odayı sildi (yumuşak silme) ya da sahibin hesabı silindi. Odadaki açık oturumlar kapanmış, üyelikler silinmiştir. `payload` diğer olaylardan farklı olarak yalnız `roomId` taşır. Odanın içindeki istemci lobiye döner; kanal artık erişilemez olduğundan yeniden abone olunmaz.

```json
{
  "schemaVersion": 1,
  "eventId": "5a9f1c34-8b2d-4d6e-a7c0-9e41d3b6f258",
  "type": "ROOM_DELETED",
  "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
  "occurredAt": "2026-11-09T13:00:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d"
  }
}
```

### ROOM_UPDATED

Sahip odayı düzenledi (`PATCH /api/v1/rooms/{roomId}`) ya da devretti (`PUT /api/v1/rooms/{roomId}/owner`). Aynı kanal ve zarf, işlem bittikten sonra yayınlanır. `payload` yeni değerleri taşır; istemci temayı, adı, kapasiteyi ve yarışı ek istek atmadan günceller. Davet kodu taşınmaz.

```json
{
  "schemaVersion": 1,
  "eventId": "9c3e5f1a-2b4d-4e6f-8a0b-1c2d3e4f5a6b",
  "type": "ROOM_UPDATED",
  "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
  "occurredAt": "2026-12-15T12:00:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "name": "Algoritma gece odası",
    "description": null,
    "theme": "cabin",
    "maxMembers": 6,
    "raceEnabled": true,
    "commitBonusEnabled": false,
    "sharedTimer": false,
    "ownerId": "21711231-00d4-4ffc-bc72-c96190465cf3"
  }
}
```

`sharedTimer` (sürüm 12): oda kişisel sayaçtan ortak sayaca (ya da tersine) geçti. `true` olunca istemci `GET /api/v1/rooms/{roomId}/timer` ile ortak sayacı okur ve `ROOM_TIMER_CHANGED` olaylarını izler; `false` olunca herkes kendi sayacına döner.

`ownerId` (sürüm 15): odanın şu anki sahibi. Elindekinden farklıysa oda devredilmiştir: istemci kendi rolünü yeniden hesaplar (`ownerId` kendisiyse `OWNER`, değilse davetli odada `MEMBER`, açık odada rol yok), eski sahip davet kodunu ve sahip düğmelerini hemen bırakır, yeni sahip kodu `GET /api/v1/rooms/{roomId}` ile okur. Herkese açık odada aynı değişiklik lobiye de `ROOM_UPDATED` olarak gider.

### ROOM_TIMER_CHANGED

Ortak sayaçlı odanın (`sharedTimer: true`) sayacı değişti. Aynı oda kanalı ve zarf; işlem bittikten sonra yayınlanır. Sayacı yalnız sahip yönetir (`POST /api/v1/rooms/{roomId}/timer/commands`); odayı görebilen herkes `GET /api/v1/rooms/{roomId}/timer` ile okur. `payload` tam bir anlık görüntüdür (`TimerStateResponse` alanları + `roomId` ve `change`): istemci `version` değeri elindekinden büyükse doğrudan uygular, küçük ya da eşitse atlar. Sürüm boşluğu ya da yeniden bağlantıda REST'ten okur.

`change`: `STARTED`, `PAUSED`, `RESET` (sahibin komutu; RESET, SET_PRESET ve SET_MODE de `RESET` olur) ya da `SETTLED` (pomodoro aşaması kendiliğinden bitti ya da kronometre koşusu 240 dakika sınırında durdu; bunu sunucu ilk okumada ya da komutta fark eder). Sunucu her saniye yayın yapmaz: pomodoro aşaması `endsAt` anında bitince istemci `GET .../timer` çağırır, gelen `SETTLED` olayı odadaki herkese gider.

```json
{
  "schemaVersion": 1,
  "eventId": "2f6e1a9c-3b7d-4c8e-9f0a-1b2c3d4e5f60",
  "type": "ROOM_TIMER_CHANGED",
  "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
  "occurredAt": "2026-12-15T12:00:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "change": "STARTED",
    "mode": "POMODORO",
    "preset": "25-5",
    "phase": "FOCUS",
    "status": "RUNNING",
    "endsAt": "2026-12-15T12:25:00Z",
    "remainingSeconds": 1500,
    "totalSeconds": 1500,
    "startedAt": null,
    "elapsedSeconds": 0,
    "version": 3,
    "completedFocusBlocks": 0,
    "serverTime": "2026-12-15T12:00:00Z"
  }
}
```

Kronometre (`mode` `STOPWATCH`): `endsAt` boş, çalışırken `startedAt` dolu, `elapsedSeconds` `serverTime` anındaki saniye. Mola `phase` `BREAK` + `status` `PAUSED` ile görünür (süre korunur). Ortak sayaç kendisi puan vermez: herkesin odak süresi kendi oda oturumundan sayılır; site durumunu (Odakta/Molada/Masada) ortak sayaçtan türetip her zamanki gibi yazar.

### MEMBER_REMOVED ve REMOVED_FROM_ROOM

`MEMBER_REMOVED`: sahip birini odadan attı (`DELETE /api/v1/rooms/{roomId}/members/{userId}`) ya da banladı (`PUT /api/v1/rooms/{roomId}/bans/{userId}`): özel odanın bir üyesini ya da herkese açık odada içerideki birini. Aynı kanal ve zarf; `payload` `MEMBER_LEFT` ile aynı alanları taşır (`roomId`, `userId`, `username`, `role`; herkese açık odada `role` boş). Çıkarılanın açık oturumu `KICKED` ile kapanmıştır.

Çıkarılan kişi artık oda kanalını alamaz (teslim anında üyelik yeniden sorulur). Bu yüzden ona kişisel kuyrukta `/user/queue/rooms` ayrıca `REMOVED_FROM_ROOM` gider. Zarf kişisel sayaçla aynıdır (`schemaVersion`, `eventId`, `type`, `userId`, `occurredAt`, `payload`); `payload` `{ "roomId", "roomName", "banned" }` (`banned`: sahip banladıysa true, yalnız attıysa false). İstemci odadaysa lobiye döner, kişiye söyler ve kendiliğinden geri girmez. Bağlı değilse olay kaybolur; sonraki heartbeat 409 `REMOVED_FROM_ROOM` (`banned` ile) alır, istemci yine durur. Atılan kişi isterse yeniden katılabilir/girebilir; banlı kişi sahip banı kaldırana kadar 409 `BANNED_FROM_ROOM` alır.

```json
{
  "schemaVersion": 1,
  "eventId": "3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9",
  "type": "REMOVED_FROM_ROOM",
  "userId": "21711231-00d4-4ffc-bc72-c96190465cf3",
  "occurredAt": "2026-12-15T12:05:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "roomName": "Algoritma gece odası",
    "banned": false
  }
}
```

### INVITE_CODE_RENEWED

Sahip davetli odanın davet kodunu yeniledi (`POST /api/v1/rooms/{roomId}/invite-code`). Kod yalnızca sahibe görünür; bu yüzden olay oda kanalına değil, yalnız sahibin kişisel kuyruğuna `/user/queue/rooms` gider (sahibin öbür sekmeleri ve cihazları yeni kodu gösterir). Zarf `REMOVED_FROM_ROOM` ile aynıdır; `payload` `{ "roomId", "inviteCode" }`. İşlem bittikten sonra yayınlanır. Eski kod o andan itibaren katılma ve önizlemede 404 `ROOM_NOT_FOUND` alır; üyeler üye kalır.

```json
{
  "schemaVersion": 1,
  "eventId": "7b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e",
  "type": "INVITE_CODE_RENEWED",
  "userId": "0b9e8d7c-6a5b-4c3d-9e2f-1a0b9c8d7e6f",
  "occurredAt": "2026-12-15T12:10:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "inviteCode": "K7MP3QXA"
  }
}
```

### ROOM_OWNER_CHANGED

Oda devredildi. Yalnız eski ve yeni sahibin kişisel kuyruğuna `/user/queue/rooms` gider (odanın dışındaki sekmeleri ve cihazları için; odadakiler `ROOM_UPDATED` alır). Zarf `REMOVED_FROM_ROOM` ile aynıdır; `payload` `{ "roomId", "roomName", "ownerId" }`. Davet kodu taşınmaz. İşlem bittikten sonra yayınlanır.

```json
{
  "schemaVersion": 1,
  "eventId": "1d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a",
  "type": "ROOM_OWNER_CHANGED",
  "userId": "0b9e8d7c-6a5b-4c3d-9e2f-1a0b9c8d7e6f",
  "occurredAt": "2026-12-28T12:10:00Z",
  "payload": {
    "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d",
    "roomName": "Algoritma gece odası",
    "ownerId": "21711231-00d4-4ffc-bc72-c96190465cf3"
  }
}
```

## Sayaç süresi (`preset`)

Bütün sayaç olaylarında `preset` `"odak-mola"` dakikasıdır: hazır `25-5`, `50-10`, `90-15` ya da kişinin girdiği özel süre (odak 5-180, mola 1-60, ör. `45-15`). İstemci listede olmayan bir değeri ayrıştırarak kullanır.

## Lobi

Giriş yapmış her kullanıcı `/topic/lobby` adresine abone olur (oda üyeliği gerekmez; token süresi ve iptali diğer kanallar gibi teslim anında da kontrol edilir). Kanalda yalnızca **herkese açık** odalar bulunur; davetli odalar, davet kodu ve üyelik bilgisi hiçbir zaman gitmez. Zarf oda olaylarıyla aynıdır ama `roomId` yoktur: `schemaVersion`, `eventId`, `type`, `occurredAt`, `payload`.

| Tip | Ne zaman | `payload` |
| --- | --- | --- |
| `ROOM_OPENED` | Herkese açık oda kuruldu (işlem bittikten sonra) | REST `RoomResponse` (`myRole` ve `inviteCode` null, `insideCount` 0) |
| `ROOM_UPDATED` | Sahip herkese açık odayı düzenledi | REST `RoomResponse`, güncel değerlerle |
| `ROOM_CLOSED` | Herkese açık oda silindi (sahip ya da hesap silme) | `{ "roomId" }` |
| `ROOM_COUNTS` | Her `app.lobby.publish-interval-ms` (5 sn) içinde, odadaki kişi sayısı değişen odalar | `{ "rooms": [{ "roomId", "insideCount" }] }` |

`ROOM_COUNTS` yalnız fark varsa gönderilir; değişmeyen oda ve değişim olmayan turda mesaj yoktur. Sayısı 0'a düşen oda `insideCount: 0` ile bir kez bildirilir. Lobiyi dinleyen kimse yokken sayım sorgulanmaz; bir dinleyici gelince ilk turda içinde kişi olan her oda gönderilir. Mesajlar kalıcı değildir: istemci abone olduktan sonra `GET /api/v1/rooms` ile listeyi okur ve yeniden bağlanınca bunu tekrarlar.

```json
{
  "schemaVersion": 1,
  "eventId": "c4d5e6f7-0a1b-4c2d-8e3f-4a5b6c7d8e9f",
  "type": "ROOM_COUNTS",
  "occurredAt": "2026-12-15T12:15:00Z",
  "payload": {
    "rooms": [
      { "roomId": "d7aa307f-34e1-4435-bc7f-7338520b552d", "insideCount": 3 },
      { "roomId": "5a9f1c34-8b2d-4d6e-a7c0-9e41d3b6f258", "insideCount": 0 }
    ]
  }
}
```

## Aktif katılımcı listesi

Odaya erişimi olan kullanıcılar `/topic/rooms/{roomId}/presence` kanalına abone olur. Odayı dinleyen en az bir abonelik varsa sunucu varsayılan olarak iki saniyede bir tam liste yayınlar. Süre `app.presence.publish-interval-ms` ile ayarlanır. Aynı odayı çok kişi dinlerken liste bir kez okunup odaya yayınlanır. Abone olmayan odalar için liste sorgulanmaz.

Mesaj, oda olaylarıyla aynı zarfı kullanır. `type` alanı `PRESENCE_SNAPSHOT`, `payload` alanı `{ "members": [...] }` olur. Her katılımcıda REST `ActiveMemberResponse` ile aynı alanlar bulunur: `userId`, `username`, `role`, `startedAt`, `avatar`, `seat` (masadaki koltuk, herkeste aynı), `status` (IDLE, FOCUS, BREAK, AWAY), `spot` ve `slot` (moladaki köşe ve köşedeki yer, yalnızca BREAK iken), `statusSince`, `online`, `displayName` (kullanıcı adı yerine görünen ad, yoksa null) ve `workingOn` ("ne üzerinde çalışıyorum" satırı, yoksa null).

PUBLIC odada yalnızca açık oturumu olan kişiler listelenir; son kişi çıktığında `members` boş dizi olur. PRIVATE odada tüm kalıcı üyeler listelenir. Oturumu olmayan üye listeden silinmez: `online=false`, `status=AWAY`, `startedAt=null`, `spot=null`, `slot=null` olur ve koltuğu korunur. `online=true` olup `status=AWAY` olan biri ise odadaki açık oturumunda manuel olarak uzakta durumunu seçmiştir. Bu yüzden bağlantıda bulunma kararı yalnızca `status` alanından çıkarılmaz.

`status=FOCUS` en çok 240 dakika kesintisiz sürer (`app.room-sessions.max-focus-minutes`). Unutulan sekme heartbeat göndermeye devam etse de sunucu odağı sınır anında kendisi bitirir: sonraki snapshot'ta kişi `status=IDLE` görünür ve `statusSince` sınır anı olur. Son heartbeat'i 60 saniyeden eski oturum, temizleyiciyi beklemeden ilk çağrıda kapanır; kişi PUBLIC odada listeden çıkar, PRIVATE odada `online=false` olur.

İstemci her snapshot geldiğinde mevcut listeyi yenisiyle değiştirir. Tam liste kullanıldığı için delta tamponu gerekmiyor. Bir bağlantıda yayın sırası korunur.

Bu sürümün veri kaynağı C'nin mevcut oda üyelikleri ve `room_sessions` modelidir. REST üzerinden `POST /api/v1/rooms/{roomId}/sessions` ile girilir, 15–20 saniyede bir `POST .../sessions/current/heartbeat` gönderilir ve `DELETE .../sessions/current` ile çıkılır. Giriş/çıkış bir sonraki snapshot'ta görünür. Ağ kesilince heartbeat durur. Varsayılan 60 saniyelik timeout ve 15 saniyelik temizleme aralığından sonra açık oturum kapatılır: kişi PUBLIC listeden çıkar, PRIVATE listede offline/uzakta kalır. WebSocket aboneliğinin kapanması tek başına çalışma oturumunu bitirmez, böylece diğer sekmelerde devam eden oturum korunur.

Bağlantı yenilendiğinde kanal aboneliği yeniden kurulur ve sıradaki tam listeyle durum toparlanır. Kanalın hem abonelik hem teslim aşamasında güncel oda erişimi ve JWT süresi kontrol edilir. Bu teslim tek Spring uygulaması için mevcut PostgreSQL üyelik/oturum kayıtlarını kullanır. Redis üzerinden geçici durum ve çoklu sunucu dağıtımı ilerleyen aşamalarda değerlendirilir.

## Kişisel sayaç

Kimliği doğrulanmış istemci `/user/queue/timers` adresine abone olur. Kullanıcı kimliği adrese eklenmez; Spring JWT kimliğiyle aynı kullanıcının bağlı ve abone olan tüm sekmelerine yayın yapar. Odada aktif oturum gerekmiyor. Başka kullanıcılar ve oda kanalları kişisel sayaç olayını almaz. Oda içindeki ortak çalışma/mola göstergesi bu kanalın kapsamı dışındadır.

Komutlar mevcut REST `POST /api/v1/timer/commands` üzerinden gider. `UserEventPublisher`, başarılı veritabanı commit'inden sonra tek kişisel olay yayınlar. Sayaç, puan, ön ayar, `commandId` ve `expectedVersion` kuralları C'nin mevcut servisindedir. Tekrarlanan komut ve reddedilen eski sürüm yeni olay üretmez. JWT süresi teslim sırasında da kontrol edilir; token yenilendikten sonra yeni bağlantı kurulur.

```json
{
  "schemaVersion": 1,
  "eventId": "31e92432-286c-43f9-a0f2-63c7f1b31a77",
  "type": "TIMER_STARTED",
  "userId": "21711231-00d4-4ffc-bc72-c96190465cf3",
  "occurredAt": "2026-11-26T12:00:00Z",
  "payload": {
    "userId": "21711231-00d4-4ffc-bc72-c96190465cf3",
    "preset": "25-5",
    "phase": "FOCUS",
    "endsAt": "2026-11-26T12:25:00Z",
    "remainingSeconds": 1500,
    "version": 1,
    "occurredAt": "2026-11-26T12:00:00Z",
    "mode": "POMODORO"
  }
}
```

Kişisel zarfta `roomId` yerine `userId` bulunur. `mode` (sürüm 12): `POMODORO` ya da `STOPWATCH`; kronometrede `endsAt` boştur ve `TIMER_FINISHED` gelmez. Olay tipleri:

| Tip | Tetikleyen işlem |
| --- | --- |
| `TIMER_STARTED` | START, RESUME, SKIP; `phase` başlayan fazdır |
| `TIMER_PAUSED` | PAUSE |
| `TIMER_RESET` | RESET, SET_PRESET |
| `TIMER_FINISHED` | Süresi dolan fazın REST okuması veya komut sırasında işlenmesi; `phase` biten faz, `endsAt` bitiş anı, kalan süre 0 |

Frontend entegrasyonu:

1. Bağlanıp kişisel kanala abone olun, ardından `GET /api/v1/timer` ile tam durumu okuyun. Her yeniden bağlantıda bu adımı tekrarlayın. Bellek içi broker kaçırılan olayları saklamaz.
2. Komutun REST yanıtındaki güncel durumu kullanın. Diğer sekmeler gelen olayı güncel durumu tekrar okuma sinyali olarak kullanır. Bu olay bir snapshot değildir: `status`, `totalSeconds` ve tamamlanan blok sayısı tam REST yanıtındadır. Özellikle `TIMER_FINISHED`, sıradaki fazın tam durumunu taşımaz.
3. `eventId` aynı olayı tanımlar; birden çok olay aynı `version` değerini taşıyabilir. Tam REST yanıtında daha düşük bir sürümü mevcut duruma uygulamayın. Bir sürüm boşluğu veya yeniden bağlantı olduğunda REST'ten toparlayın.
4. Saniyeleri tarayıcıda `endsAt` ve REST `serverTime` değerlerinden hesaplayın. Sunucu her saniye yayın yapmaz. Süre bittiğinde `GET /timer` çağırın; mevcut servis ancak okuma veya komut geldiğinde faz geçişini işler. Bu teslim otomatik arka plan faz geçişi eklemez.

Bu sürümle `TIMER_*` olayları oda `/events` kanalından kişisel kanala taşındı. REST uçları ve DTO'lar aynı kaldı. Eski oda kanalı tüketicileri kişisel sayaç için bu aboneliğe geçmelidir.

## Kişisel puan

`/user/queue/points` aynı kurallarla açılır (kimlik JWT'den, odada olmak gerekmez, başka kullanıcı almaz). Odak bloğu puan kazandırınca, puanı yazan veritabanı işlemi commit olduktan sonra tek `POINTS_AWARDED` olayı gelir. İşlem geri alınırsa (`STALE_VERSION`) olay gönderilmez. Uygun olmayan blok (odada ya da masada değil) ve aynı bloğun tekrarı olay üretmez.

```json
{
  "schemaVersion": 1,
  "eventId": "8b1f0f5e-2a43-4d1e-9a51-0c0b8d1f6b2e",
  "type": "POINTS_AWARDED",
  "userId": "21711231-00d4-4ffc-bc72-c96190465cf3",
  "occurredAt": "2026-11-26T12:25:03Z",
  "payload": {
    "pointEventId": "5f0c3e62-7d0b-4c51-a7a4-3f7e3e0f2d11",
    "kind": "FOCUS_BLOCK",
    "points": 25,
    "basePoints": 25,
    "bonusPoints": 0,
    "focusSeconds": 1500,
    "preset": "25-5",
    "earnedAt": "2026-11-26T12:25:00Z",
    "totalPoints": 170,
    "todayPoints": 60
  }
}
```

`earnedAt` bloğun bittiği an, `occurredAt` sunucunun fark ettiği an (blok geç okunduysa farklıdır). `totalPoints` ve `todayPoints` bu puan dahil `GET /api/v1/points/me` ile aynı değerlerdir. Bellek içi broker kaçırılan olayı saklamaz: yeniden bağlanınca `GET /points/me` okuyun.

## Yerel doğrulama

Java backend'i ayrı bir yerel deneme veritabanıyla başlatıp depo kökünde çalıştırın:

```sh
node backend/scripts/stomp-smoke.mjs http://127.0.0.1:8080
```

Node 24 ile çalışan bu istemci, deneme hesapları ve özel bir oda oluşturur. İki oda üyesinin aynı `MEMBER_JOINED` olayını aldığını ve üye olmayan birinin abone olamadığını kontrol eder. Eksik ve geçersiz JWT ile bağlantı, jokerli abonelik ve istemcinin oda kanalına yayın yapma denemesi de sınanır. Kişisel sayaçta iki sekmeye aynı olay, odasız kullanım, başlat/duraklat/devam/faz değişimi/sıfırla/ön ayar, tekrarlanan komut, eski sürüm, kullanıcılar arası ayrım ve yeniden bağlantı doğrulanır. Presence kanalında ilk boş liste, giriş, heartbeat, yeniden bağlantı, çıkış ve heartbeat kesilince timeout doğrulanır. Varsayılan timeout ile deneme yaklaşık 1–2 dakika sürer.

İstemci ayrıca STOMP heartbeat aralığının ilanını, heartbeat gönderen bağlantının açık kalmasını, göndermeyen bağlantının kapanmasını ve aynı JWT ile yeniden bağlanmayı doğrular. Varsayılan STOMP aralığıyla bu aşama yaklaşık 30–50 saniye daha sürer.

Backend CI bu istemciyi PostgreSQL üzerinde otomatik çalıştırır. Yalnızca geçici CI sürecinde oturum timeout'u 4 saniye; STOMP heartbeat, presence ve temizleme aralıkları 200 ms olarak kısaltılır. Yerel ve yayın varsayılanları aynı kalır.

Frontend bağlantı yöneticisi ayrıca `node frontend/scripts/realtime-smoke.mjs http://127.0.0.1:8080` ile denenir. Bu istemci bağlantıyı zorla keser; aboneliklerin otomatik geri kurulmasını ve kesintide kaçırılan sayaç değişikliğinin REST'ten okunmasını doğrular. Backend CI bu ikinci denemeyi de çalıştırır. Frontend CI `npm test` ile bağlantı/token yaşam döngüsünü sınar.

20 kullanıcılı yük doğrulaması `frontend/scripts/realtime-load.mjs` ile yapılır. Varsayılan iki saniyelik presence yayınıyla özel ve herkese açık odalar, odak/mola durumu, koltuk sürekliliği, kişisel sayaç ayrımı, dört bağlantının yeniden kurulması ve çıkış/giriş ölçülür. JSON raporu CI artifact'i olarak saklanır. Kurulum, ölçümün anlamı ve sınırları: [yük testi kılavuzu](../frontend/scripts/REALTIME_LOAD.md).

## Sonraki teslimler

- A'nın ekranlarını ortak bağlantı yöneticisine bağlama, sekme aktif/pasif bildirimi, hareket, sohbet ve kalıcı olay teslimi kendi aşamalarında ele alınır.
