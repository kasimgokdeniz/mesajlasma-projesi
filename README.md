# Naber

[Canlı uygulamayı aç](https://naber-ra24.onrender.com) · [API](docs/API.md) · [Test sonuçları](docs/TESLIM.md) · [Sunum](docs/SUNUM.md) · [Gereksinim analizi](docs/Gereksinim-Analizi-Raporu.docx)

Naber, tarayıcı üzerinden birebir ve grup sohbetleri yapabileceğiniz uçtan uca şifreli bir mesajlaşma uygulamasıdır.

Bu projede, mesajlaşmanın yanında bir soruya odaklandım. **Bir kişinin yazım tarzındaki değişikliği sohbet sırasında fark etmek mümkün mü?** Naber, yeni mesajları aynı kişinin o sohbetteki önceki mesajlarıyla karşılaştırır. Bu işlem tarayıcıda gerçekleşir.

## Sohbette neler yapabilirsiniz?

- Birebir konuşabilir veya 100 kişiye kadar grup kurabilirsiniz.
- Metin ve sesli mesaj gönderebilir, mesajlara emojiyle tepki verebilirsiniz.
- Kendi metinlerinizi düzenleyebilir, gönderdiğiniz mesajları tek tek veya topluca silebilirsiniz.
- Karşı tarafın yazdığını ve mesajınızın okunduğunu görebilirsiniz.
- Sohbet geçmişini yalnızca kendi hesabınız için temizleyebilirsiniz.

## Yazım analizi nasıl çalışıyor?

**Otomatik analiz** her sohbet ve her gönderen için ayrı çalışır. Örneğin bir arkadaşınızın sohbette yüklü 5 mesajı toplam 20 kelimeye ulaştığında, bir sonraki mesajının altında değerlendirmeyi görebilirsiniz. Ayrıntılar için göstergeye dokunun. Üç kelimeden kısa mesajlarda sonuç belirsiz kalır.

Tarayıcı, yazım özelliklerini küçük bir sinir ağıyla öğrenir. Sohbeti değiştirdiğinizde model bellekten silinir ve sohbeti yeniden açtığınızda yüklenen mesajlardan tekrar oluşturulur. Bu yüzden eski mesajları yüklemek veya düzenlemek sonucu değiştirebilir.

**Elle karşılaştırma** için **Yazar analizi → Elle karşılaştırma** bölümünü açın. Kendi mesajlarınızdan toplam en az 40 kelime içeren 2–8 örnek seçip profili kaydedin. Ardından tek bir kişinin bu örneklerden sonra gönderdiği 2–8 mesajı seçin. Uygulama sonucu **Uyum**, **Farklılık** veya **Yetersiz metin** olarak gösterir.

> Yazım tarzı konuya ve konuşmanın akışına göre değişebilir. Analiz, mesajı kimin yazdığını kanıtlamaz. Gerçek kullanıcı verileriyle doğruluk ölçümü yapılmadı. Sonuçlar oturumu veya mesaj gönderimini etkilemez.

## Yerel kurulum

Node.js 22.9 veya üzeri, PostgreSQL ve masaüstü Chrome ya da Edge gerekir. Aşağıdaki komutları proje klasöründe PowerShell ile çalıştırın.

### 1. Bağımlılıkları kurun

```powershell
npm.cmd ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

### 2. Veritabanını ve oturumu ayarlayın

PostgreSQL'de uygulama için `mesajlasma`, testler için `mesajlasma_test` adlı iki ayrı veritabanı oluşturun. Uygulama kullanıcısına ilgili veritabanlarında `CONNECT`, hedef şemalarda `USAGE` ve `CREATE` yetkilerini verin.

`.env` dosyasındaki `PGHOST`, `PGPORT`, `PGUSER` ve `PGPASSWORD` değerlerini kendi PostgreSQL ayarlarınıza göre düzenleyin. `PGDATABASE` ve `TEST_PGDATABASE` farklı veritabanlarını göstermelidir.

`SESSION_SECRET` için en az 32 karakterlik rastgele bir değer kullanın. Aşağıdaki komutla bir değer üretip çıktıyı `.env` dosyasındaki `SESSION_SECRET=` satırına ekleyebilirsiniz.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### 3. Uygulamayı başlatın

```powershell
npm.cmd run migrate
npm.cmd start
```

Tarayıcıda [Naber’i açın](http://127.0.0.1:3000). Sunucunun yanıt verdiğini [sağlık kontrolünden](http://127.0.0.1:3000/api/health) doğrulayabilirsiniz. Geliştirme sırasında otomatik yeniden başlatma için `npm.cmd run dev` kullanın.

### 4. İlk sohbeti deneyin

Aynı bilgisayarda iki ayrı tarayıcı profili açın. Her profilde farklı bir hesap oluşturup giriş yapın. Böylece iki hesabın da açık anahtarı yayımlanır. Kullanıcı listesinden diğer hesabı seçip ilk mesajınızı gönderin. Grup kurmak için en az iki başka kullanıcı seçin.

## Gizlilik ve anahtarlar

**Tarayıcı verilerini silerseniz eski mesajlarınıza erişimi kaybedebilirsiniz.** Özel anahtarınız o tarayıcı profilinde, IndexedDB içinde saklanır. Çıkış yapmak anahtarı silmez. Parolanız anahtarı geri getiremez. Cihazlar arasında anahtar aktarımı ve yedekleme desteği yoktur.

- Mesajlar ve elle kaydedilen profil örnekleri tarayıcıda AES-256-GCM ile şifrelenir. Şifreleme anahtarları her sohbet üyesi için RSA-OAEP ile ayrı ayrı korunur.
- Otomatik analiz modeli tarayıcıda kalır. Elle kaydettiğiniz profili ise sohbet üyeleri açabilir.
- Sunucu grup adını, üyeleri, göndereni, mesaj zamanını ve yazıyor bilgisini görebilir.
- İlk bağlantıda açık anahtarlar otomatik kaydedilir. **Parmak izlerini göster** seçeneğiyle değerleri başka bir güvenilir kanaldan karşılaştırabilirsiniz. Bir üyenin anahtarı değişirse yeni anahtarı doğrulayana kadar mesaj gönderimi ve profil kaydı durur.

İlk anahtar kaydı tek başına kimliği doğrulamaz. Uygulama ileri gizlilik, bağımsız gönderen imzası veya anahtar şeffaflığı sağlamaz. Farklı cihazlardan deneme yaparken tüm cihazların güvendiği aynı HTTPS adresini kullanın.

## Testler

`TEST_PGDATABASE` değerinin ayrı bir test veritabanını gösterdiğini kontrol ettikten sonra çalıştırın.

```powershell
npm.cmd run migrate:test
npm.cmd test
```

Tarayıcı testleri geçici profiller kullanır. Chrome veya Edge otomatik bulunamazsa `CHROME_PATH` değişkenine tarayıcının çalıştırılabilir dosya yolunu yazın.

## Proje yapısı

| Klasör | İçerik |
| --- | --- |
| [public/](public/) | HTML, CSS ve JavaScript arayüzü, Web Crypto işlemleri ve yazım analizi |
| [server/](server/) | Node.js, Express ve Socket.IO ile oturum yönetimi ve mesajlaşma |
| [migrations/](migrations/) | PostgreSQL tablolarını oluşturan ve güncelleyen SQL dosyaları |
| [test/](test/) | Sunucu, tarayıcı ve yazım analizi testleri |
| [evaluation/](evaluation/) | Yazım analizini denemek için hazırlanan örnekler |
| [docs/](docs/) | API, gereksinim analizi, test sonuçları ve sunum |

Render yapılandırması [render.yaml](render.yaml) dosyasındadır. Yayında `DATABASE_URL` ve `SESSION_SECRET` ortam değişkenlerinden okunur. Üretim ortamında Node.js sunucusunu HTTPS sağlayan güvenilir bir ters vekilin arkasında çalıştırın.
