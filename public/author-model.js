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
  text = text.normalize('NFC')
    .replace(/^\s*>[^\n]*/gm,' ')
    .replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+|@[\p{L}\p{N}_]+/giu,' ')
    .replace(/\s+$/u,'').trimStart();
  const words = text.toLocaleLowerCase('tr').match(/\p{L}+/gu) || [];
  const n = words.length;
  if (!n) return null;
  const letters = words.join('').length;
  const count = pattern => (text.match(pattern) || []).length;
  const ratio = pattern => unit(4*words.filter(w=>pattern.test(w)).length/(n+2));
  const mark = pattern => unit(count(pattern)*4/(n+3));
  const question = /[?]$/u.test(text);
  return {n, x:[
    count(/\p{Lu}/gu)/letters, +/^\p{Lu}/u.test(text),
    unit(letters/n/9), words.filter(w=>w.length<=3).length/n,
    unit(Math.log1p(n)/4), mark(/[.]/g), mark(/[,;:]/g), mark(/[!]/g), 0.65*mark(/[?]/g),
    mark(/[!?.]{2,}/g), mark(/\p{Extended_Pictographic}/gu),
    mark(/(\p{L})\1{2,}/giu), mark(/\n/g), ratio(/^(m[ıiuü](s[ıiuü]n)?|neden|nasıl|ne)$/),
    ratio(/^(ve|de|da|ama|ki|çünkü|veya|fakat)$/),
    ratio(/^(ya|abi|kanka|knk|bi|tamam|aynen|valla|şey|yani|falan)$/),
    unit(4*count(/[çğıöşüÇĞİÖŞÜ]/gu)/letters), question ? 0.5 : +/[.!…]$/u.test(text)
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

// Combine related measurements so that one punctuation change cannot count
// as several independent signals. Discount features that already vary widely.
function deviations(recent,x,errors) {
  const byGroup = new Map();
  for (let i=0;i<size;i++) {
    const mean = recent.reduce((s,v)=>s+v[i],0)/recent.length;
    const spread = Math.sqrt(recent.reduce((s,v)=>s+(v[i]-mean)**2,0)/recent.length);
    const delta = Math.max(0, Math.min(Math.abs(errors[i]),Math.abs(x[i]-mean))-spread);
    const group = groups[i]==='Mesaj sonu' ? 'Noktalama' : groups[i];
    byGroup.set(group,Math.max(byGroup.get(group)||0,delta));
  }
  return [...byGroup].sort((a,b)=>b[1]-a[1]);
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
      const ranked = deviations(this.recent,x,this.model.errors);
      const changes = ranked.filter(([,delta])=>delta>=0.35);
      const limit = Math.max(0.23,typical+0.07);
      result.status = 'uncertain';
      if (n>=3) {
        if (changes.length>=2 && error>limit+0.06) result.status='different';
        else if (error<=limit && changes.length<2) result.status='similar';
      }
      result.reasons = changes.slice(0,3).map(([label])=>label);
    }
    this.count++;
    this.words += n;
    // Never fit the network to a single abrupt outlier. A sustained shift
    // eventually becomes part of the profile instead of freezing it forever.
    this.streak = result.status==='different' ? (this.streak||0)+1 : 0;
    result.ready = this.count>=MIN_MESSAGES && this.words>=MIN_WORDS;
    if (result.ready && (n<3 || (this.streak>0 && this.streak<3))) return result;
    this.recent.push(x);
    if (this.recent.length>24) this.recent.shift();
    // Rehearse earlier samples so that the last message cannot dominate the model.
    for (let pass=0;pass<(this.count<=MIN_MESSAGES ? 4 : 1);pass++)
      for (const sample of this.recent) this.model.train(sample);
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
