import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConversationAnalysis } from '../public/author-model.js';

import {evaluate,casual} from '../evaluation/style-cases.js';

test('18 kurmaca üslup örneği ve bağlantıların dışlanması',()=>{
  for (const row of evaluate(ConversationAnalysis)) assert.equal(row.actual,row.expected,row.candidate);
});

test('Tek sıra dışı mesaj yeni norm olmaz ve alıntılar sonucu değiştirmez',()=>{
  const model=new ConversationAnalysis();
  const history=casual.map((text,i)=>message(i+1,text));
  const anomaly=message(9,'ACİL!!! HEMEN ARAYIN BENİ!!!');
  const clean=message(10,'ben de birazdan eve geçerim');
  const quote=message(11,'> TAMAM!!! NE???\nben de birazdan eve geçerim https://example.org');
  const rows=model.update([...history,anomaly,clean,quote]);
  assert.equal(rows.get('9').status,'different');
  assert.equal(rows.get('10').status,'similar');
  assert.equal(rows.get('11').status,'similar');
  assert.equal(rows.get('11').length,rows.get('10').length);
});

const message = (id,content,sender_id='a')=>({
  id:String(id),content,sender_id,decrypted:true,encrypted_content:{}
});
const normal = [
  'ben şimdi yoldayım birazdan orada olurum',
  'bugün biraz erken çıkalım ya',
  'ya sen ne zaman geliyorsun',
  'ben de eve yeni geldim',
  'tamam yarın yine haberleşelim o zaman',
  'ben şimdi evden çıkıyorum birazdan orada olurum'
].map((text,i)=>message(i+1,text));
const unusual = message(7,'DİKKAT!!! NEDEN BÖYLE OLDU??? ÇABUK CEVAP VER!!! 😡😡');

test('Yazar modeli mesajı öğrenmeden önce değerlendirir ve gönderenleri ayırır',()=>{
  const model = new ConversationAnalysis();
  const results = model.update([...normal,unusual,message(8,'bugün yine görüşürüz','b'),message(9,'tamam')]);
  assert.equal(results.get('1').status,'waiting');
  assert.equal(results.get('5').ready,true);
  assert.equal(results.get('6').status,'similar');
  assert.equal(results.get('7').status,'different');
  assert.ok(results.get('7').reasons.includes('Büyük harfler'));
  assert.equal(results.get('8').count,0);
  assert.equal(results.get('9').status,'uncertain');
});

test('Kısa geçmiş, ses, eski metin ve açılamayan mesajlar',()=>{
  const rows = Array.from({length:7},(_,i)=>message(i,'iyi günler'));
  rows.push({...message(7,'ses'),voice:true},{...message(8,'yok'),decrypted:false},
    {...message(9,'eski'),encrypted_content:null}, message(10,'😄'));
  const results = new ConversationAnalysis().update(rows);
  assert.equal(results.size,8);
  assert.equal(results.get('6').status,'waiting');
  assert.equal(results.get('6').ready,false);
  assert.equal(results.get('10').status,'short');
});

test('Ekleme, düzenleme, silme ve eski mesajları yükleme yeniden hesaplamayla tutarlı',()=>{
  const model = new ConversationAnalysis();
  model.update(normal);
  const edited = [...normal.slice(0,4),message(5,'yeni'),normal[5],unusual];
  for(const history of [[...normal,unusual],edited,edited.slice(3),normal,[]]){
    assert.deepEqual(model.update(history),new ConversationAnalysis().update(history));
  }
});
