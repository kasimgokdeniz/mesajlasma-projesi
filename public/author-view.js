import { ConversationAnalysis, MIN_MESSAGES, MIN_WORDS } from './author-model.js';

const info = document.querySelector('#analysis-info');
const summary = document.querySelector('#author-progress');
const names = {
  waiting:'Yeterli mesaj yok', short:'Metin yetersiz',
  similar:'Benzer üslup', different:'Farklı üslup', uncertain:'Belirsiz'
};
let analysis = new ConversationAnalysis();

export function resetAnalysis() {
  analysis = new ConversationAnalysis();
  summary.replaceChildren();
  info.close();
  info.querySelector('#analysis-result').textContent = '';
  info.querySelector('#analysis-detail').textContent = '';
}

function progress(count,words) {
  const missing = [];
  if (count<MIN_MESSAGES) missing.push((MIN_MESSAGES-count)+' mesaj');
  if (words<MIN_WORDS) missing.push((MIN_WORDS-words)+' kelime');
  return missing.length ? 'En az '+missing.join(' ve ')+' daha gerekiyor.' : 'Sonraki mesaj için model hazır.';
}

export function updateAnalysis(ordered) {
  const results = analysis.update(ordered);
  const authors = new Map();
  for (const m of ordered) {
    const result = results.get(m.id);
    if (result?.length) authors.set(m.sender_id,{name:m.username,result});
  }
  summary.replaceChildren();
  if (!authors.size) summary.textContent = 'Henüz analiz edilebilecek metin yok.';
  for (const {name,result} of authors.values()) {
    const count = result.count+1, words = result.words+result.length;
    const row = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = name;
    const note = document.createElement('span');
    const latest = result.status==='waiting' ? progress(count,words) : 'Son mesaj · '+names[result.status];
    note.textContent = count+' mesaj · '+words+' kelime — '+latest;
    row.append(title,note);
    summary.append(row);
  }
  if (info.open && results.get(info.dataset.id)!==info.currentResult) info.close();
  return results;
}

export function analysisBadge(m,result) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'style-badge';
  button.dataset.status = result.status;
  const label = names[result.status];
  const count = result.count+1;
  const words = result.words+result.length;
  const waiting = result.status==='waiting';
  const counter = count<MIN_MESSAGES ? count+'/'+MIN_MESSAGES : words<MIN_WORDS ? words+'/'+MIN_WORDS+' kelime' : 'Hazır';
  button.textContent = waiting ? (result.ready ? 'Yazım profili hazır' : label+' · '+counter) : label;
  button.title = 'Yazar analizi · Ayrıntıları göster';
  button.setAttribute('aria-label','Yazar analizi · '+button.textContent);
  button.setAttribute('aria-haspopup','dialog');
  button.onclick = () => {
    info.dataset.id = m.id;
    info.currentResult = result;
    info.querySelector('#analysis-result').textContent = m.username+' · '+button.textContent;
    let detail;
    if (result.status==='short') detail = 'Bağlantılar, kullanıcı etiketleri ve > ile başlayan alıntılar çıkarıldığında değerlendirilecek sözcük kalmadı.';
    else if (waiting) detail = count+' mesaj ve '+words+' kelime toplandı. '+progress(count,words);
    else {
      detail = 'Bu sohbette aynı kişinin önceki '+result.count+' mesajından öğrenilen yazım tarzıyla karşılaştırıldı.';
      detail += ' Bu mesajda '+result.length+' kelime değerlendirildi.';
      if (result.length<3) detail += ' Üç kelimeden kısa mesajlarda güvenilir bir karşılaştırma yapılamıyor.';
      else if (result.status==='similar') detail += ' Belirgin bir üslup farkı bulunmadı.';
      else if (result.reasons.length) detail += ' Belirgin değişim görülen özellikler arasında '+result.reasons.join(' ve ').toLocaleLowerCase('tr')+' var.';
      if (result.status==='uncertain' && result.length>=3) detail += ' Üslup farkı için yeterli sayıda bağımsız işaret yok veya sonuç karar eşiğine yakın.';
    }
    info.querySelector('#analysis-detail').textContent = detail;
    info.showModal();
  };
  return button;
}
