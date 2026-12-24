// Fictional messages only. Labels describe writing style, not a person's identity.
export const casual = [
  'ya ben de birazdan çıkarım',
  'bugün okuldan sonra buluşalım mı',
  'knk otobüs yine çok geç geldi',
  'tamam eve varınca sana haber veririm',
  'ben de şimdi evden çıktım',
  'ya sen de oraya gelsene',
  'bence yarın sabah beraber gidelim',
  'bu akşam maça da gideriz ya'
];
export const formal = [
  'Bugün saat dörtte toplantı salonunda buluşalım.',
  'Dosyayı kontrol edip size dönüş yapacağım.',
  'Listeyi gün içinde tamamlayabiliriz.',
  'Evrakları incelemeniz için size iletiyorum.',
  'Uygun olduğunuzda benimle iletişime geçebilirsiniz.',
  'Yeni kayıtları sisteme ekledim.',
  'Değişiklikleri onayınıza sunuyorum.',
  'Toplantı saatini daha sonra bildireceğim.'
];
export const cases = [
  [casual,'ben de birazdan eve geçerim','similar'],
  [casual,'ya bunları nereden buldun sen','similar'],
  [casual,'tamam ben de alırım ya 😊','similar'],
  [casual,'yarın projeyi teslim edelim mi?','similar'],
  [formal,'Başvuru formunu yarın göndereceğim.','similar'],
  [formal,'Toplantı için uygun musunuz?','similar'],
  [formal,'Listeyi kontrol ettim, bir eksik göremedim.','similar'],
  [formal,'Yarın öğleden sonra sizi arayabilirim.','similar'],
  [casual,'Lütfen ilgili belgeleri inceleyerek tarafıma iletiniz.','different'],
  [casual,'BAK BURAYA!!! SANA NE DİYORUM???','different'],
  [casual,'Bilgilendirmeniz için teşekkür eder, iyi çalışmalar dilerim.','different'],
  [formal,'knk yarın da takılırız ya 😂😂','different'],
  [formal,'yok yaaa ben de gelmicemmm','different'],
  [formal,'OF YETER ARTIK!!! BU NE???','different'],
  [formal,'tamam','uncertain'],
  [casual,'nasıl yani','uncertain'],
  [casual,'https://example.org/haber/bugun-ne-oldu','short'],
  [formal,'@ayse @veli https://example.org','short']
];

export function evaluate(Model,examples=cases) {
  return examples.map(([history,candidate,expected])=>{
    const messages = [...history,candidate].map((content,index)=>({
      content,id:String(index+1),sender_id:'1',decrypted:true,encrypted_content:{}
    }));
    const actual = new Model().update(messages).get(messages.at(-1).id).status;
    return {candidate,expected,actual};
  });
}
