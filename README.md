# Web Tabanlı Anlık Mesajlaşma Uygulaması

Naber, uçtan uca şifreli özel ve grup sohbetlerini destekler. Metin, sesli mesaj, emoji tepkisi, düzenleme, silme ve okundu bilgisi sunar. Tarayıcı her gönderenin yazım tarzını otomatik olarak değerlendirir.

[Canlı uygulama](https://naber-ra24.onrender.com) · [HTTP ve Socket.IO](API.md) · [Test sonuçları](TESLIM.md) · [Sunum ve savunma](SUNUM.md)

## Mimari ve yayın

- HTML, CSS ve JavaScript ile hazırlanan arayüzde şifreleme Web Crypto, yerel anahtar saklama IndexedDB üzerinden yapılır.
- Node.js ve Express oturum, kayıt, geçmiş ve anahtar uçlarını sunar. Tek mesaj düzenlemesi PATCH, tekli silme DELETE kullanır. Yeni mesajlar, toplu silme ve anlık bildirimler Socket.IO üzerinden iletilir.
- PostgreSQL üyelikleri, oturumları, şifreli mesajları ve alıcı anahtarlarını tutar. Mesaj sahibi kendi metnini düzenleyebilir ve kendi mesajlarını silebilir. Sohbeti temizleme sadece işlemi yapan hesabı etkiler.
- Render üzerinde `main` dalı yayımlanır. Derleme `npm ci --omit=dev`, başlangıç `npm run migrate && npm start` komutunu kullanır. `DATABASE_URL` ve `SESSION_SECRET` ortamdan alınır. `/api/health` uygulamanın yanıt verdiğini gösterir.

## Kurulum ve çalıştırma

Node.js 22.9+, PostgreSQL ve masaüstü Chrome veya Edge gerekir. PostgreSQL'de uygulama ve test için iki ayrı veritabanı önceden oluşturun. Bağlantı kullanıcısına ilgili veritabanında CONNECT ve hedef şemada USAGE/CREATE yetkisi verin. Yeni kurulumda `.env.example` dosyasını `.env` olarak kopyalayın ve `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `TEST_PGDATABASE` ve en az 32 karakterli rastgele bir `SESSION_SECRET` ayarlayın.

```powershell
npm.cmd ci
npm.cmd run migrate
npm.cmd start
```

Varsayılan adres `http://127.0.0.1:3000`. Geliştirmede otomatik yeniden başlatma için `npm.cmd run dev` kullanın. Migration şemayı hazırlar ve mevcut kayıtları korur. Yazım profili ilk migration'da oluşturulan `writing_profiles` tablosunu kullanır. `/api/health` HTTP erişimini gösterir.

```powershell
npm.cmd run migrate:test
npm.cmd test
```

Test bağlantısı için `TEST_PGDATABASE` zorunludur ve `PGDATABASE` değerinden farklı olmalıdır. Temizlik testin oluşturduğu hesap ve sohbet kimlikleriyle sınırlıdır. Tarayıcı testi geçici profiller kullanır. Chrome/Edge otomatik bulunamazsa `CHROME_PATH` ayarlayın. Projede ayrı lint veya build komutu yoktur.

## Mesajlaşma ve yazar analizi

1. Her üye bir kez kendi tarayıcısında giriş yaparak açık anahtarını yayımlar. Kullanıcı listesinden özel sohbet başlatın veya en az iki başka üye seçerek grup kurun. Grup en fazla 100 üye alır.
2. Sohbet açıldığında tarayıcı ilk kez gördüğü anahtarları otomatik kaydeder (TOFU). İlk kayıt kişinin kimliğini kanıtlamaz. Güvenlik ekranında **Parmak izlerini göster** ile değerleri güvenilir başka bir kanaldan karşılaştırabilirsiniz. Başka bir üyenin kayıtlı anahtarı değişirse **Yeni anahtarları doğrula** ile onaylanana kadar gönderim ve profil kaydı durur.
3. Her sohbet açıldığında otomatik analiz tarayıcıda başlar. Aynı kişinin yüklenmiş 5 metin mesajı ve toplam 20 kelimesi olduğunda sonraki mesajın altında değerlendirme görünür. Ayrıntılar için göstergeye dokunun. Üç kelimeden kısa mesajlar için sonuç belirsizdir. Ses, sözcüksüz mesajlar, eski açık metinler ve çözülemeyen kayıtlar eğitime katılmaz.
4. İsteğe bağlı olarak **Yazar analizi → Elle karşılaştırma → Kendi bilinen örneklerimi seç** bölümünde kendi şifresi açılmış 2–8 mesajınızı seçin. Toplam en az 40 kelime gerekir. **Profili kaydet** seçimi o sohbetteki örnek kümesinin tamamı olarak kaydeder. Gerekirse **Önceki mesajlar** ile eski örnekleri yükleyin.
5. **Sonraki iletileri değerlendir** bölümünde tek bir gönderenin örnek kümesindeki son mesajdan daha sonra gönderdiği 2–8 mesajı seçin. Sonuç **Uyum**, **Farklılık** veya **Yetersiz metin** olabilir. Örnek yoksa veya gerekli yerel anahtar eksikse durum ekranda gösterilir.

Otomatik analiz, kişi ve sohbet başına ayrı bir küçük sinir ağı (18 giriş, 5 gizli birim, 18 çıkışlı otomatik kodlayıcı) kullanır. Model, yazım özelliklerini yeniden üretmeyi öğrenir. Yeni mesajın yeniden oluşturma hatasını geçmiş örneklerle karşılaştırır. Farklı üslup için en az iki ayrı özellik grubunda belirgin değişim ve yüksek hata gerekir. Bağlantı, e-posta, kullanıcı etiketi ve > ile başlayan alıntılar ayıklanır. Model hazır olduktan sonra çok kısa mesajlarla eğitilmez. İlk iki ardışık sıra dışı metin öğrenmeye katılmaz. Son 24 eğitim örneği tekrar kullanılır. Eşikler deneysel olup gerçek kullanıcı verileriyle doğruluk ölçümü yapılmamıştır. Konu ve üslup değişimleri sonucu etkileyebilir. Model bellekte kalır, sohbet değişince temizlenir ve yüklenen geçmişten tekrar oluşturulur. Eski mesajlar yüklenince, silinince veya düzenlenince sonuçlar değişebilir. Otomatik analiz için sunucuya profil gönderilmez.

Elle karşılaştırma önceki istatistiksel yöntemi kullanır. Seçilen değerlendirme mesajları elle oluşturulan profile otomatik eklenmez. Sonuç yazım benzerliğini gösterir ve kesin kimlik kanıtı değildir. Mesajlaşma ve oturum analiz sonucundan bağımsızdır. Yöntem, deneme sonuçları ve kabul tablosu [Teslim ve kabul testleri](TESLIM.md) belgesindedir.

## Şifreleme ve anahtar kaybı

Mesajlar ve profil örnekleri ayrı AES-256-GCM anahtarlarıyla şifrelenir. Her anahtar, gönderen veya profil sahibi dahil sohbet üyelerinin RSA-OAEP-2048/SHA-256 açık anahtarlarına ayrı ayrı zarflanır. Paketler ilgili sohbete ve hesaba bağlıdır. Profil ve mesaj paketleri farklı doğrulama bağlamları kullanır. Profil örneklerinin metni ve mesaj kimlikleri şifreli paketin içindedir. Sunucu oturumu, üyeliği, paket yapısını ve alıcı anahtar sürümlerini denetler. Profil okuma sohbet üyelerine, kayıt profil sahibine açıktır.

Özel anahtarlar IndexedDB'de hesap bazında dışa aktarılamayan CryptoKey olarak saklanır. Çıkış anahtarları silmez. Tarayıcı verisinin silinmesi, farklı cihaz veya tarayıcı profili ve adres/köken değişikliği anahtarı erişilemez kılabilir. Parola anahtarı geri getirmez. **Anahtarı yenile** açık onay alır. Diğer üyeler yeni parmak izini doğrulamalıdır. Kayıp anahtarla şifrelenmiş geçmiş ve profil sürümü açılamaz. Profil sahibi erişebildiği örneklerle profili açıkça yeniden kaydedebilir. Cihazlar arası aktarım ve yedekleme desteği yoktur.

Mesaj başına 1–1000 JavaScript karakter birimi desteklenir. Geçmiş 50'şer kayıt yüklenir. Kesintiden sonra geçmiş mesaj kimliğiyle birleştirilir. Eski açık metin kayıtları etiketlenir ve analiz örneği olarak seçilemez. Grup adı, üyelik, gönderen, zaman ve yazıyor metaverisi sunucu tarafından görülebilir. İleri gizlilik, bağımsız gönderen imzası ve anahtar şeffaflığı yoktur. Güvenlik, sunulan istemci koduna ve üyelerin parmak izi doğrulamasına bağlıdır.

Web Crypto, IndexedDB ve tarayıcı kilitleri için güvenli bağlam gerekir. Loopback geliştirmede HTTP kullanılabilir. Üç cihazlı kabul testi, her cihazın güvendiği aynı yerel HTTPS kökenini gerektirir. Üretim modu güvenilen bir HTTPS ters vekili ve Secure oturum çerezi kullanır. Node dinleyicisini vekilin arkasında tutun.
