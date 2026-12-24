// This module is also exercised with Node's implementation of Web Crypto.
const encoder = new TextEncoder();
export function b64(bytes) {
  const view = new Uint8Array(bytes);
  let binary = '';
  for(let i=0;i<view.length;i+=8192) binary += String.fromCharCode(...view.subarray(i,i+8192));
  return btoa(binary);
}
export const unb64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export async function fingerprint(publicKey) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify({ e: publicKey.e, kty: 'RSA', n: publicKey.n })));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,'0')).join('');
}
export async function identity() {
  const pair = await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['encrypt','decrypt']);
  const {kty,n,e} = await crypto.subtle.exportKey('jwk',pair.publicKey);
  return {privateKey:pair.privateKey,publicKey:{kty,n,e}};
}
const aad = (conversationId,senderId,clientId) => encoder.encode(JSON.stringify([1,conversationId,senderId,clientId]));
export async function encryptMessage(content, conversationId, senderId, clientId, recipients) {
  if(typeof content!=='string' || !content.trim() || content.length>1000) throw new Error('Mesaj 1–1000 karakter olmalı.');
  return encryptContent(content,aad(conversationId,senderId,clientId),recipients);
}
const formats = ['audio/webm','audio/ogg','audio/mp4'];
const voiceAad = (chat,sender,client) => encoder.encode(JSON.stringify(['voice',1,chat,sender,client]));
export async function encryptVoice(blob, chat, sender, client, recipients) {
  const format = formats.indexOf(blob.type.split(';')[0]);
  if (format < 0 || !blob.size || blob.size >= 524288) throw new Error('Kayıt boş, desteklenmiyor veya 512 KB sınırını aşıyor.');
  const data = new Uint8Array(blob.size+1);
  data[0] = format;
  data.set(new Uint8Array(await blob.arrayBuffer()),1);
  return encryptContent(data,voiceAad(chat,sender,client),recipients);
}
export async function decryptVoice(m,userId,identities) {
  const data = await decryptContent(m.encrypted_content,userId,identities,voiceAad(m.conversation_id,m.sender_id,m.client_id),'Sesli mesaj',true);
  if (!formats[data[0]] || data.length < 2) throw new Error('Geçersiz ses kaydı.');
  return new Blob([data.subarray(1)],{type:formats[data[0]]});
}
const profileAad = (conversationId,userId) => encoder.encode(JSON.stringify(['writing-profile',1,conversationId,userId]));
export async function encryptProfile(samples, conversationId, userId, recipients) {
  const content=JSON.stringify(samples);
  if(encoder.encode(content).length>12000) throw new Error('Örnekler çok uzun. Daha az mesaj seçin.');
  return encryptContent(content,profileAad(conversationId,userId),recipients);
}
async function encryptContent(content,additionalData,recipients) {
  if(recipients.some(r=>!r.public_key || !r.key_version)) throw new Error('Bir üyenin anahtarı eksik. Önce kendi tarayıcısında giriş yapmalı.');
  // Each AES key is used for exactly one encryption. Retries reuse the whole packet.
  const raw=crypto.getRandomValues(new Uint8Array(32));
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  try {
    const ciphertext=b64(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,typeof content === "string" ? encoder.encode(content) : content));
    const envelopes=await Promise.all(recipients.map(async r=>{
      const publicKey=await crypto.subtle.importKey('jwk',r.public_key,{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt']);
      return {userId:r.user_id,keyVersion:r.key_version,wrapped:b64(await crypto.subtle.encrypt({name:'RSA-OAEP',label:additionalData},publicKey,raw))};
    }));
    return {v:1,iv:b64(iv),ciphertext,envelopes};
  } finally {raw.fill(0);}
}
export async function decryptMessage(message, userId, identities) {
  if(!message.encrypted_content) return `Eski açık metin kaydı (E2EE değil): ${message.content ?? '[boş]'}`;
  const content=await decryptContent(message.encrypted_content,userId,identities,aad(message.conversation_id,message.sender_id,message.client_id),'Mesaj');
  if(!content.trim() || content.length>1000) throw new Error('Mesaj açılamadı: geçersiz metin.');
  return content;
}
export async function decryptProfile(packet, conversationId, ownerId, userId, identities) {
  const content=await decryptContent(packet,userId,identities,profileAad(conversationId,ownerId),'Yazım profili');
  try { return JSON.parse(content); }
  catch { throw new Error('Yazım profili geçersiz.'); }
}
async function decryptContent(p,userId,identities,additionalData,label,binary=false) {
  try {
    const envelope=p.envelopes.find(e=>e.userId===userId);
    if(p.v!==1 || !envelope) throw new Error();
    const local=identities.find(k=>k.version===envelope.keyVersion);
    if(!local) throw new Error();
    const raw=await crypto.subtle.decrypt({name:'RSA-OAEP',label:additionalData},local.privateKey,unb64(envelope.wrapped));
    let key;
    try { key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']); }
    finally { new Uint8Array(raw).fill(0); }
    const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(p.iv),additionalData,tagLength:128},key,unb64(p.ciphertext));
    if (binary) return new Uint8Array(plaintext);
    return new TextDecoder('utf-8',{fatal:true}).decode(plaintext);
  } catch {throw new Error(label+' açılamadı: bu tarayıcıda gerekli anahtar yok veya paket doğrulanamadı. Eski tarayıcı profilinizi kullanın.');}
}
