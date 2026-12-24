// One small online autoencoder per sender, local to the current conversation.
// No pre-trained weights, identity labels, server requests or persisted text.
export const MIN_MESSAGES = 5;
export const MIN_WORDS = 20;
const groups = [
  'Büyük harfler', 'Büyük harfler', 'Kelime uzunluğu', 'Kelime uzunluğu',
  'Mesaj uzunluğu', 'Noktalama', 'Noktalama', 'Noktalama', 'Noktalama',
  'Noktalama', 'Emoji', 'Harf tekrarı', 'Satır düzeni', 'Soru ekleri',
  'Bağlaçlar', 'Gündelik ifadeler', 'Türkçe karakterler', 'Mesaj sonu'
];
const size = groups.length;
const hidden = 5;
const unit = n => Math.min(1,n);

function features(text) {
  text = text.trim().normalize('NFC');
  const words = text.toLocaleLowerCase('tr').match(/\p{L}+/gu) || [];
  const n = words.length;
  if (!n) return null;
  const letters = words.join('').length;
  const count = pattern => (text.match(pattern) || []).length;
  const ratio = pattern => unit(4*words.filter(w=>pattern.test(w)).length/(n+2));
  const mark = pattern => unit(count(pattern)*4/(n+3));
  return {n, x:[
    count(/\p{Lu}/gu)/letters, +/^\p{Lu}/u.test(text),
    unit(letters/n/9), words.filter(w=>w.length<=3).length/n,
    unit(Math.log1p(n)/4), mark(/[.]/g), mark(/[,;:]/g), mark(/[!]/g), mark(/[?]/g),
    mark(/[!?.]{2,}/g), mark(/\p{Extended_Pictographic}/gu),
    mark(/(\p{L})\1{2,}/giu), mark(/\n/g), ratio(/^(m[ıiuü](s[ıiuü]n)?|neden|nasıl|ne)$/),
    ratio(/^(ve|de|da|ama|ki|çünkü|veya|fakat)$/),
    ratio(/^(ya|abi|kanka|knk|bi|tamam|aynen|valla|şey|yani|falan)$/),
    unit(5*count(/[çğıöşüÇĞİÖŞÜ]/gu)/letters), +/[.!?…]$/u.test(text)
  ]};
}

class Autoencoder {
  constructor() {
    // Reproducible initialization makes reloads deterministic for the same history.
    let seed = 73;
    const weights = () => Float64Array.from({length:size},()=>{
      seed = (seed*16807)%2147483647;
      return (seed/2147483647-0.5)*0.55;
    });
    this.encoder = Array.from({length:hidden},weights);
    this.decoder = Array.from({length:hidden},weights);
    this.bias = new Float64Array(size);
    this.h = new Float64Array(hidden);
    this.errors = new Float64Array(size);
  }

  forward(x) {
    for (let j=0;j<hidden;j++) {
      let sum = 0;
      for (let i=0;i<size;i++) sum += x[i]*this.encoder[j][i];
      this.h[j] = Math.tanh(sum);
    }
    let loss = 0;
    for (let i=0;i<size;i++) {
      let y = this.bias[i];
      for (let j=0;j<hidden;j++) y += this.h[j]*this.decoder[j][i];
      const error = this.errors[i] = y-x[i];
      loss += error*error;
    }
    return Math.sqrt(loss/size);
  }

  train(x) {
    this.forward(x);
    const rate = 0.045;
    for (let j=0;j<hidden;j++) {
      let gradient = 0;
      for (let i=0;i<size;i++) {
        gradient += this.errors[i]*this.decoder[j][i];
        this.decoder[j][i] -= rate*this.h[j]*this.errors[i];
      }
      const step = rate*gradient*(1-this.h[j]**2);
      for (let i=0;i<size;i++) this.encoder[j][i] -= step*x[i];
    }
    for (let i=0;i<size;i++) this.bias[i] -= rate*this.errors[i];
  }
}

class Author {
  model = new Autoencoder();
  recent = [];
  words = 0;
  count = 0;

  observe({n,x}) {
    const result = {status:'waiting', count:this.count, words:this.words, length:n};
    if (this.count>=MIN_MESSAGES && this.words>=MIN_WORDS) {
      // Score before learning. Estimate normal reconstruction error from recent
      // messages. Floors and margins are heuristics, not identity probabilities.
      const baseline = this.recent.map(v=>this.model.forward(v)).sort((a,b)=>a-b);
      const typical = baseline[Math.floor(baseline.length*0.75)];
      const error = this.model.forward(x);
      const limit = Math.max(0.22,typical+0.065);
      result.status = n<3 ? 'uncertain' : error<=limit ? 'similar' : error>limit+0.09 ? 'different' : 'uncertain';
      const ranked = groups.map((label,i)=>({label,delta:Math.abs(this.model.errors[i])}))
        .sort((a,b)=>b.delta-a.delta).filter(item=>item.delta>0.25);
      result.reasons = [...new Set(ranked.map(item=>item.label))].slice(0,2);
    }
    this.count++;
    this.words += n;
    this.recent.push(x);
    if (this.recent.length>24) this.recent.shift();
    // Rehearse earlier samples so that the last message cannot dominate the model.
    for (let pass=0;pass<(this.count<=MIN_MESSAGES ? 4 : 1);pass++)
      for (const sample of this.recent) this.model.train(sample);
    result.ready = this.count>=MIN_MESSAGES && this.words>=MIN_WORDS;
    return result;
  }
}

// Append incrementally. Rebuild after edits, deletion or prepending older history.
export class ConversationAnalysis {
  authors = new Map();
  history = [];
  results = new Map();

  update(ordered) {
    const texts = ordered.filter(m=>m.decrypted && m.encrypted_content && !m.voice);
    if (this.history.some((old,i)=>old !== texts[i])) {
      this.authors.clear();
      this.history = [];
      this.results.clear();
    }
    for (let i=this.history.length;i<texts.length;i++) {
      const m = texts[i];
      this.history.push(m);
      const sample = features(m.content);
      if (!sample) {
        this.results.set(m.id,{status:'short'});
        continue;
      }
      if (!this.authors.has(m.sender_id)) this.authors.set(m.sender_id,new Author());
      this.results.set(m.id,this.authors.get(m.sender_id).observe(sample));
    }
    return this.results;
  }
}
