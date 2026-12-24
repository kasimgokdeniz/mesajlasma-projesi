import { ConversationAnalysis } from '../public/author-model.js';
import { evaluate } from './style-cases.js';

const daily = [
  'akşam geliyosun dimi 😄','ya pazar kahvaltıya gidelim mi',
  'valla bu filmi ben de sevdim','tamam haberleşiriz o zaman',
  'sen eve geçince bana da yaz','bence bugün hava harika ya'
];
const work = [
  'Konuyla ilgili ilk değerlendirmeyi tamamladım.', 'Belgeleri ekte bulabilirsiniz.',
  'Maliyet tahminlerini cuma günü paylaşacağız.', 'Takvim önerisini ekip liderlerine ilettim.',
  'Görüşlerinizi gün içinde paylaşmanızı rica ederim.', 'Desteğiniz için teşekkür ederim.'
];
const additional = [
  [daily,'bu akşam ne yemek yapalım','similar'],
  [daily,'o zaman yarın görüşürüz 😊','similar'],
  [daily,'bir de şu linke baksana https://example.com/deneme','similar'],
  [daily,'Yazılı talebinizi ilgili birime iletmenizi rica ederiz.','different'],
  [daily,'LÜTFEN HEMEN DÖNÜŞ YAPINIZ!!!','different'],
  [work,'Yeni tarihleri hafta içinde duyuracağız.','similar'],
  [work,'Belgelerin tümünü teslim aldınız mı?','similar'],
  [work,'ya knk çok komik olmuş 😂','different'],
  [work,'of ya gelmiyom ben bugün','different'],
  [work,'Çok güzel!','uncertain'],
  [daily,'> bu alıntıdan ibaret','short'],
  [daily,'🎉🎉','short']
];

for (const [name,rows] of [['Geliştirme',evaluate(ConversationAnalysis)],['Ek kontrol',evaluate(ConversationAnalysis,additional)]]) {
  console.log(name,rows.filter(r=>r.actual===r.expected).length,'/',rows.length);
  console.table(rows.filter(r=>r.actual!==r.expected));
}
