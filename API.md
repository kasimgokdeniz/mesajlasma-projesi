# Naber HTTP ve Socket.IO başvurusu

Canlı kök adres [naber-ra24.onrender.com/api](https://naber-ra24.onrender.com/api/health), yerel kök adres `http://127.0.0.1:3000/api`. Aşağıdaki yollar bu köke eklenir. Kimlikler JSON içinde pozitif ondalık dizelerdir. Sürüm numaraları tam sayıdır.

## Oturum ve istek biçimi

Kayıt veya giriş sonrası tarayıcı `messaging.sid` çerezini aynı kökene iletir. Sunucu kimliği gövdeden almak yerine oturumdan okur. Üretimde HTTPS gerekir. JSON gönderen istekler `Content-Type: application/json` kullanır. Gövdesiz DELETE bu başlığı gerektirmez. HTTP gövdesi en fazla 64 KiB olabilir. Hatalar `{"error":"Açıklama"}` biçimindedir.

| Yöntem ve yol | Girdi | Başarılı yanıt |
|---|---|---|
| GET /health | Oturum gerekmez | 200, uygulama durumu. Veritabanı sorgusu yapmaz |
| POST /auth/register | username, password | 201, user ve yeni oturum |
| POST /auth/login | username, password | 200, user ve yenilenen oturum |
| POST /auth/logout | Boş JSON nesnesi | 200, success. Oturum sonlanır |
| GET /auth/me | Oturum | 200, user |
| GET /users | Oturum | 200, oturum sahibi dışındaki kullanıcılar |

Kullanıcı adı 3–32 İngilizce harf, rakam veya alt çizgi içerir. Parola 12–128 karakterdir. `user` yalnızca id ve username taşır.

## Sohbet, mesaj ve anahtarlar

| Yöntem ve yol | Girdi ve yetki | Yanıt |
|---|---|---|
| GET /conversations | Giriş yapmış kullanıcı | 200, görünür conversations |
| POST /conversations | Özel sohbet için kind=private ve userId. Grup için kind=group, name ve en az iki farklı üyenin memberIds listesi | 201, id |
| GET /conversations/:id/messages | Üye. İsteğe bağlı before sorgu parametresi | 200, en fazla 50 messages ve nextBefore |
| PATCH /conversations/:id/messages/:messageId | Gönderen. revision ve yeniden şifrelenmiş packet | 200, güncel message |
| DELETE /conversations/:id/messages/:messageId | Gönderen. Gövde yok | 204, gövde yok |
| GET /keys/me | Oturum sahibi | 200, userId ve güncel key veya null |
| POST /keys | userId, publicKey, expectedVersion | 201, yeni açık anahtar sürümü |
| GET /conversations/:id/keys | Üye | 200, üyelere ait keys |
| GET /conversations/:id/writing-profiles/:ownerId | Üye | 200, şifreli profil veya null |
| POST /conversations/:id/writing-profiles/:ownerId | Profil sahibi ve sohbet üyesi. packet | 200, updated_at |

### Bir mesajın yaşam döngüsü

1. İstemci sohbet üyesi olarak `join` gönderir. Mesaj oluşturma anlık bağlantıda `message` olayıyla gerçekleşir. Sunucu dönen kimliği PostgreSQL'de üretir.
2. Örneğin `GET /api/conversations/12/messages?before=100` isteği 100'den küçük görünür mesajları eskiden yeniye sıralar. Kişinin temizlediği kayıtlar dönmez.
3. Gönderen düzenlemede özgün client_id ile yeni metni tarayıcıda tekrar şifreler. Sunucu yalnızca güncel sürümü değiştirir. Okuyucu listesi temizlenir.
4. Gönderen silince kayıt herkesten kalkar. Kişisel sohbet temizleme ayrı bir işlemdir.

Aşağıdaki örnek tarayıcıdaki düzenleme ve silme işlemlerini gösterir. `packet` uygulamanın ürettiği gerçek şifreli nesnedir. Silme örneği yalnızca deneme mesajında uygulanmalıdır.

```js
const url = '/api/conversations/12/messages/84';
const changed = await fetch(url, {
  method: 'PATCH',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ revision: 0, packet })
});
if (changed.ok) console.log((await changed.json()).message.revision); // 1

// Yalnızca kullanıcı silmeyi onayladığında
const removed = await fetch(url, { method: 'DELETE' });
if (removed.status === 204) console.log('Silindi');
```

`packet` içinde v=1, iv, ciphertext ve envelopes yer alır. Her alıcı zarfında userId, keyVersion ve wrapped bulunur. Açık metin ve özel anahtar gönderilmez. Ses kaydı da şifrelenir. Emoji ve okundu bilgisi sunucu tarafından görülebilir.

## Socket.IO olayları

Aynı kökende varsayılan `/socket.io/` yolu ve oturum çerezi kullanılır. İstemci her çağrıda sonuç işlevi gönderir. Yanıt `{ok:true,...}` veya `{ok:false,error}` biçimindedir. Her çağrı conversationId içerir.

| İstemcinin olayı | Ek alanlar | Sonuç |
|---|---|---|
| join | Yok | Üyelik denetlenir ve etkin sohbet değişir |
| message | clientId (UUID v4), packet, ses için voice=true | Yeni mesaj kaydedilir ve message yayımlanır |
| read | messageId, revision | İlgili sürümün okuyucularına eklenir |
| reaction | messageId, emoji veya kaldırmak için null | Tepki ve okundu değişimleri messageState ile gelir |
| typing | active | Yazıyor göstergesi başlar veya sonlanır |
| deleteMessages | messageIds, 1–100 farklı kimlik | Tüm kayıtlar gönderene aitse birlikte silinir, messagesDeleted gelir |
| clearConversation | Yok | Yalnızca bu hesabın önceki geçmişi gizlenir, refreshChats gelir |
| editMessage ve deleteMessage | messageId, düzenlemede ayrıca packet ve revision | Eski istemciler için desteklenir. Yeni arayüz PATCH ve DELETE kullanır |

HTTP düzenlemesinden sonra açık sohbetlere `message`, tekli silmeden sonra `messageDeleted` gider. Kullanıcı aynı içeriği iki kez görmesin diye istemci mesaj kimliği ve sürümüyle birleştirir.

## Hata durumları

| HTTP kodu | Örnek | İstemci davranışı |
|---|---|---|
| 400 | Geçersiz kimlik, açık metinle düzenleme veya bozuk paket | İstek alanlarını düzelt |
| 401 | Oturum yok veya geçersiz | Tekrar giriş yap |
| 403 | Sohbet dışı hesap, başka gönderene ait mesaj veya farklı köken | İşlemi durdur |
| 404 | Mesaj silinmiş veya görünmüyor | Geçmişi yenile |
| 409 | Eski revision, kullanıcı adı çakışması veya anahtar sürümü değişmiş | Güncel kaydı al ve değişikliği yeniden değerlendir |
| 413 / 415 | Gövde çok büyük veya JSON türü eksik | Boyutu ve başlığı kontrol et |
| 503 | Sunucu işlemi tamamlayamadı | Bağlantıyı kontrol et |

Uçtan uca örnek için `test/chat.test.js` içindeki HTTP PATCH ve DELETE testini çalıştırın. Test kendi geçici kullanıcılarını ve şifreli paketlerini oluşturur.
