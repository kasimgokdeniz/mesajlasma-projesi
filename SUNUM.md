# Naber proje sunumu ve teknik savunma

**Süre** 7 dakika anlatım ve canlı gösterim, ardından 3 dakika soru-cevap. Üç kişilik ekipte ilk kişi kullanıcı akışını, ikinci kişi sunucu ile veritabanını, üçüncü kişi modeli ve testleri anlatabilir.

[Canlı uygulama](https://naber-ra24.onrender.com) · [API örnekleri](API.md) · [Test sonuçları](TESLIM.md)

## Sunumdan önce

İki ayrı tarayıcı profilinde iki deneme hesabıyla oturum açın. Grup örneği için üçüncü hesabı hazırlayın. Gerçek yazışmaları kapatın. Ağ panelinde yalnızca yöntem, durum kodu ve ilgili istek adlarını gösterin. Çerezleri, parolaları ve sunucu ayarlarını ekrana yansıtmayın. Canlı bağlantı kesilirse önceden hazırlanmış yerel test hesaplarıyla devam edin.

## 0.00–0.45  Amaç ve kapsam

**Ekranda** Sohbet listesi ve yeni sohbet ekranı.

“Naber’i bir ders ekibinin hem bire bir hem grup halinde konuşabilmesi için geliştirdik. Bir mesajın yazıldığı andan diğer cihazda okunmasına kadar hangi işlemlerden geçtiğini göstereceğiz. Ardından uygulamanın, mesajı sunucuya açık metin olarak göndermeden yazım tarzını nasıl karşılaştırdığını inceleyeceğiz.”

## 0.45–2.00  Bir mesajın yolculuğu

**Ekranda** A hesabında sohbeti açın. B hesabında sohbet listesinde kalın. A mesaj göndersin, sonra B sohbeti açsın. Tepki ekleyip aynı emojiyi tekrar seçin.

“Tarayıcı önce alıcıların açık anahtarlarını kontrol eder. Her mesaj için ayrı bir AES anahtarı üretir ve içeriği AES-GCM ile şifreler. Bu anahtarı da her üyenin RSA açık anahtarıyla ayrı ayrı şifreler. Sunucu oturumu, üyeliği ve paketi denetler. PostgreSQL kaydından sonra Socket.IO paketi açık sohbete iletir. Tek tik kaydın oluştuğunu, çift tik ise tüm alıcıların mesajı görünür sohbet alanında açtığını gösterir. Bu, kişinin içeriği anladığını kanıtlamaz.”

**Kısa demo** Mikrofon izni varsa üç saniyelik bir kayıt alın. Seviyeyi gösterin, dinleyin ve gönderin. Süre kısıtlıysa bu adımı atlayın.

## 2.00–3.20  Düzenleme, silme ve yetki

**Ekranda** Ağ panelini açın. A kendi mesajını düzenlesin. PATCH isteğini ve B ekranında güncellenen metni gösterin. Sonra yalnızca deneme mesajını silin ve DELETE yanıtını gösterin.

“Mesaj oluşturma Socket.IO ile, geçmişi okuma GET ile, düzenleme PATCH ile, tekli silme DELETE ile gerçekleşir. Arayüzde düzenleme düğmesini yalnızca gönderene gösteriyoruz. Sunucu da oturumdaki kimliği kaydın sahibiyle karşılaştırıyor. İki sekme aynı sürümü düzenlerse ilk güncelleme sürümü artırıyor. İkinci istek 409 alıyor. Bu sayede yeni metin yanlışlıkla ezilmiyor. Başarılı silmede 204 dönüyor ve diğer ekranlar bildirim alıyor.”

## 3.20–4.15  Veritabanı

**Ekranda** `migrations/001_accounts.sql`, `002_chat.sql` ve `005_message_features.sql` dosyalarındaki ilgili satırları açın.

“Bir kullanıcının birden çok sohbeti, bir sohbetin de birden çok üyesi var. Bu yüzden conversation_members tablosunun anahtarı sohbet ve kullanıcı kimliğinden oluşuyor. Mesajdaki sohbet ve gönderen ikilisi bu üyeliğe bağlı. Bağlantı kopup aynı gönderim tekrarlandığında sender_id ile client_id üzerindeki benzersiz indeks ikinci bir kayıt açılmasını önlüyor.”

## 4.15–5.55  Yazar analizi

**Ekranda** Yeni bir sohbette aynı hesaptan sırayla şu deneme mesajlarını gönderin. İlk beşini önceden hazırlayabilirsiniz.

1. ben şimdi yoldayım birazdan orada olurum
2. bugün biraz erken çıkalım ya
3. ya sen ne zaman geliyorsun
4. ben de eve yeni geldim
5. tamam yarın yine haberleşelim o zaman
6. ben şimdi evden çıkıyorum birazdan orada olurum
7. DİKKAT!!! NEDEN BÖYLE OLDU??? ÇABUK CEVAP VER!!! 😡😡
8. tamam

Altıncı ve yedinci mesajın altındaki göstergelere dokunun. Son mesajdaki belirsizliği açıklayın.

“Tarayıcı her sohbet ve gönderen için ayrı bir küçük sinir ağı eğitiyor. 18 özelliği beş ara değere sıkıştırıp yeniden üretmeye çalışıyor. Yeni mesajdaki hata geçmişe göre yüksekse ve en az iki ayrı özellik grubunda değişim varsa farklı üslup uyarısı verebiliyor. Tek bir ünlem ya da farklı bir konu tek başına yeterli kanıt sayılmıyor. Mesajı önce değerlendirip sonra öğrenmeye alıyoruz. Kısa yanıtlar, kopyalanan metin ve farklı konuşma bağlamları sonucu etkileyebilir. Model hesabı kimin kullandığını tespit edemez.”

## 5.55–7.00  Testler, sınırlamalar ve yayın

**Ekranda** Test raporundaki iki örnek kümesini, GitHub geçmişini ve canlı adresi gösterin.

“28 otomatik test geçti. Bunlar uygulamanın beklenen davranışlarını sınar. Üslup modelini ayrıca kurmaca metinlerle inceledik. İlk 18 örnekte üç sorun bulduk. Düzenlemeden sonra bu 18 örnek beklenen sonucu verdi. Ardından hazırlanan 12 farklı örnekte 10 sonuç beklentiyle eşleşti. Kalan iki mesajda model kararsız kaldı. Gerçek kişiler için bir doğruluk oranı vermiyoruz. Daha geniş bir değerlendirmede farklı yazarlardan izinli metinler toplamak, eğitim ve sınama örneklerini ayırmak ve yanlış uyarıları ölçmek gerekir.”

## Teknik savunma için kısa yanıtlar

| Hocanın sorusu | Yanıt ve kod konumu |
|---|---|
| Giriş yapan kullanıcı nasıl doğrulanıyor? | `server/accounts.js` kullanıcıyı bulur. `server/passwords.js` tuz ve scrypt ile parolayı sınar. Başarılı girişte oturum kimliği yenilenir. |
| Kimlik doğrulama ve yetkilendirme nerede ayrılıyor? | `server/access.js` önce oturumu, ardından üyeliği denetler. Düzenlemede ayrıca gönderen denetlenir. |
| Neden hem HTTP hem Socket.IO var? | HTTP isteği yapan tarayıcıya durum kodu döndürür. Socket.IO diğer açık ekranları istek beklemeden günceller. |
| Sunucu mesaj içeriğini okuyabilir mi? | Yeni mesajlar tarayıcıda şifrelenir. Sunucu paketleri, üyeleri, zamanları ve tepki bilgilerini görebilir. İstemci koduna ve ilk anahtarın doğru olmasına güvenilir. |
| Anahtar kaybolursa ne olur? | Özel anahtar IndexedDB’de kalır. Kaybolduğunda parola eski mesajları kurtarmaz. Yeni anahtar yalnızca sonraki mesajlarda kullanılabilir. |
| SQL girdileri nasıl denetleniyor? | `server/chat.js` kimlikleri doğrular ve değerleri sorguya ayrı parametreler olarak bağlar. Geçersiz kimlik 400, yetkisiz işlem 403 döndürür. |
| Aynı satıra iki istek gelirse ne olur? | `changeMessage` güncellemenin WHERE koşulunda sahiplik ve revision kontrolü yapar. Aynı sürümle yalnızca bir istek başarılı olur. |
| Sohbet temizleme herkesten siler mi? | Hayır. `cleared_through` yalnızca o üyeye gösterilecek geçmişi sınırlar. Mesajı herkesten silme ayrı bir işlemdir. |
| Ağ neden bazen belirsiz sonuç veriyor? | Kısa metinde yeterli işaret yoktur. Fark kararında hem hata eşiği hem ayrı özellik grupları aranır. `public/author-model.js` içindeki observe fonksiyonunu gösterin. |
| Yapay zekâ nerede kullanıldı? | Uygulama içindeki öğrenen model ile geliştirme sırasında alınan kod ve test desteğini ayrı açıklayın. Hangi parçayı kendiniz tasarladığınızı, neleri araçlarla hazırladığınızı ve nasıl doğruladığınızı somut örneklerle anlatın. |

**Prova** Her ekip üyesi bir SQL sorgusunu, bir tarayıcı olayını ve bir başarısız test senaryosunu kodu açarak anlatabilmeli. Üç fiziksel cihazdaki gecikme ölçümünü ancak gerçekten yapıldıysa sonuç olarak sunun.
