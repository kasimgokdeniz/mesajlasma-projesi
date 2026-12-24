import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { io as client } from 'socket.io-client';
import { createPool } from '../server/db.js';
import { migrate } from '../server/migrate.js';
import { createChatServer } from '../server/realtime.js';
import { identity, encryptVoice, decryptVoice, encryptMessage, decryptMessage, encryptProfile, decryptProfile } from '../public/crypto.js';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('Gerçek PostgreSQL ve Socket.IO sohbet kabul kontrolleri', {timeout:40000}, async t=>{
 const pool=createPool({test:true});const users=[],sockets=[],conversations=[];
 const {server,io}=createChatServer({pool,secret:randomBytes(48).toString('hex')});
 t.after(async()=>{sockets.forEach(s=>s.disconnect());await new Promise(resolve=>io.close(resolve));
  for(const id of conversations){await pool.query('DELETE FROM writing_profiles WHERE conversation_id=$1',[id]);await pool.query('DELETE FROM messages WHERE conversation_id=$1',[id]);await pool.query('DELETE FROM conversation_members WHERE conversation_id=$1',[id]);await pool.query('DELETE FROM conversations WHERE id=$1',[id]);}
  for(const u of users){await pool.query('DELETE FROM user_public_keys WHERE user_id=$1',[u.id]);await pool.query("DELETE FROM sessions WHERE sess->>'userId'=$1",[u.id]);await pool.query('DELETE FROM users WHERE id=$1',[u.id]);}await pool.end();
 });
 await migrate(pool);server.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${server.address().port}`;
 const request=(path,body,cookie)=>fetch(base+'/api'+path,{headers:{'Content-Type':'application/json',...(cookie?{cookie}:{})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});
 for(let i=0;i<4;i++){const r=await request('/auth/register',{username:'chat_'+randomBytes(8).toString('hex'),password:randomBytes(24).toString('hex')});assert.equal(r.status,201);users.push({...((await r.json()).user),cookie:r.headers.get('set-cookie').split(';')[0]});}
 for(const u of users){u.local=await identity();const r=await request('/keys',{userId:u.id,publicKey:u.local.publicKey,expectedVersion:0},u.cookie);assert.equal(r.status,201);u.local.version=(await r.json()).key.key_version;assert.equal(u.local.privateKey.extractable,false);}
 const encrypted=async(conversationId,content,sender=users[0])=>{const clientId=randomUUID();const directory=await(await request(`/conversations/${conversationId}/keys`,undefined,sender.cookie)).json();return {conversationId,clientId,packet:await encryptMessage(content,conversationId,sender.id,clientId,directory.keys)};};
 const connect=async(cookie,extra={})=>{const s=client(base,{autoConnect:false,reconnection:false,extraHeaders:cookie?{cookie}: {},...extra});sockets.push(s);const p=new Promise((resolve,reject)=>{s.once('connect',()=>resolve(s));s.once('connect_error',reject);});s.connect();return p;};
 const emit=(s,event,body)=>new Promise((resolve,reject)=>s.timeout(5000).emit(event,body,(e,r)=>e?reject(e):resolve(r)));
 const [a,b,c,d]=await Promise.all(users.map((u,i)=>connect(u.cookie,i===2?{transports:['websocket']}:{})));
 assert.equal(c.io.engine.transport.name,'websocket');
 let privateId,groupId;
 await t.test('Özel sohbet eşzamanlı/ters yönde benzersiz, grup kurucusu ve üyeleri doğru',async()=>{
  const replies=await Promise.all(Array.from({length:6},(_,i)=>request('/conversations',{kind:'private',userId:users[i%2?0:1].id},users[i%2?1:0].cookie)));
  const ids=await Promise.all(replies.map(async r=>{assert.equal(r.status,201);return(await r.json()).id;}));assert.equal(new Set(ids).size,1);privateId=ids[0];conversations.push(privateId);
  for(const body of [{kind:'group',name:'',memberIds:users.slice(1,3).map(u=>u.id)},{kind:'group',name:'test',memberIds:[users[1].id]},{kind:'group',name:'test',memberIds:[users[1].id,'999999999999']},{kind:'private',userId:users[0].id}])assert.equal((await request('/conversations',body,users[0].cookie)).status,400);
  const r=await request('/conversations',{kind:'group',name:'Yerel test',memberIds:[users[1].id,users[2].id]},users[0].cookie);assert.equal(r.status,201);groupId=(await r.json()).id;conversations.push(groupId);
  const members=await pool.query('SELECT user_id FROM conversation_members WHERE conversation_id=$1',[groupId]);assert.deepEqual(members.rows.map(x=>x.user_id).sort(),users.slice(0,3).map(u=>u.id).sort());
  assert.equal((await(await request('/conversations',undefined,users[2].cookie)).json()).conversations.some(x=>x.id===groupId),true);
 });
 await t.test('Oturumsuz, sahte ve çapraz kaynak socket; yetkisiz geçmiş/join/send/typing reddi',async()=>{
  await assert.rejects(connect());await assert.rejects(connect('messaging.sid=forged'));await assert.rejects(connect(users[0].cookie,{extraHeaders:{cookie:users[0].cookie,origin:'http://evil.example'}}));
  assert.equal((await request(`/conversations/${privateId}/messages`)).status,401);
  assert.equal((await request(`/conversations/${privateId}/messages`,undefined,users[2].cookie)).status,403);
  for(const [event,body]of [['join',{conversationId:privateId}],['message',{conversationId:privateId,content:'no',clientId:randomUUID()}],['typing',{conversationId:privateId,active:true}]])assert.equal((await emit(c,event,body)).ok,false);
  assert.equal((await emit(a,'join',null)).ok,false);assert.equal((await emit(a,'join',{conversationId:'9223372036854775808'})).ok,false);
  assert.equal((await request(`/conversations/${groupId}/messages`,undefined,users[3].cookie)).status,403);
  for (const event of ['join','message','typing']) {
   assert.equal((await emit(d,event,{conversationId:groupId,content:'denied',clientId:randomUUID(),active:true})).ok,false);
  }
  assert.equal((await emit(a,'typing',{conversationId:privateId,active:'yes'})).ok,false);
  assert.equal((await request(`/conversations/${privateId}/messages?before=invalid`,undefined,users[0].cookie)).status,400);
  assert.equal((await request('/keys/me')).status,401);
  assert.equal((await request(`/conversations/${privateId}/keys`,undefined,users[2].cookie)).status,403);
  for(const publicKey of [{...users[0].local.publicKey,d:'private'},{kty:'EC'},null])assert.equal((await request('/keys',{userId:users[0].id,publicKey,expectedVersion:1},users[0].cookie)).status,400);
  assert.equal((await request('/keys',{userId:users[0].id,publicKey:users[0].local.publicKey,expectedVersion:0},users[0].cookie)).status,409);
  assert.equal((await request('/keys',{userId:users[0].id,publicKey:users[0].local.publicKey,expectedVersion:1,privateKey:'forbidden'},users[0].cookie)).status,400);
  assert.equal((await request('/keys',{userId:users[1].id,publicKey:users[0].local.publicKey,expectedVersion:1},users[0].cookie)).status,400);
 });
 await t.test('Yazım profili sahipliği, şifreli saklama ve güncelleme',async()=>{
  const owner=users[0], reader=users[1], outsider=users[2];
  const root='/conversations/'+privateId+'/writing-profiles/';
  const path=root+owner.id;
  const get=async(cookie)=>(await(await request(path,undefined,cookie)).json()).profile;
  assert.equal(await get(reader.cookie),null);
  const {keys}=await(await request('/conversations/'+privateId+'/keys',undefined,owner.cookie)).json();
  const samples=[{id:'1',text:'Bilinen örnek: '+randomUUID()}];
  const packet=await encryptProfile(samples,privateId,owner.id,keys);
  assert.equal((await request(path)).status,401);
  assert.equal((await request(path,undefined,outsider.cookie)).status,403);
  assert.equal((await request(root+outsider.id,{packet},outsider.cookie)).status,403);
  assert.equal((await request(path,{packet},reader.cookie)).status,403);
  assert.equal((await request(root+encodeURIComponent("1' OR '1'='1"),undefined,owner.cookie)).status,400);
  for(const body of [{samples},{packet,privateKey:'forbidden'},{packet:{...packet,privateKey:'forbidden'}},{packet:{...packet,envelopes:packet.envelopes.slice(0,1)}}]){
   assert.equal((await request(path,body,owner.cookie)).status,400);
  }
  assert.equal((await request(path,{packet},owner.cookie)).status,200);
  const stored=await get(reader.cookie);
  assert.deepEqual(stored.encrypted_profile,packet);
  assert.ok(!JSON.stringify(stored).includes(samples[0].text));
  assert.deepEqual(await decryptProfile(stored.encrypted_profile,privateId,owner.id,reader.id,[reader.local]),samples);
  await assert.rejects(decryptProfile(packet,groupId,owner.id,reader.id,[reader.local]),/doğrulanamadı/);
  await assert.rejects(decryptProfile(packet,privateId,reader.id,reader.id,[reader.local]),/doğrulanamadı/);
  await assert.rejects(decryptProfile(packet,privateId,owner.id,reader.id,[]),/anahtar/);
  const replacement=[{id:'2',text:'Güncel örnek: '+randomUUID()}];
  const next=await encryptProfile(replacement,privateId,owner.id,keys);
  assert.equal((await request(path,{packet:next},owner.cookie)).status,200);
  const rows=(await pool.query('SELECT encrypted_profile FROM writing_profiles WHERE conversation_id=$1 AND user_id=$2',[privateId,owner.id])).rows;
  assert.deepEqual(rows,[{encrypted_profile:next}]);
  assert.ok(!JSON.stringify(rows).includes(replacement[0].text));
  assert.deepEqual(await decryptProfile(rows[0].encrypted_profile,privateId,owner.id,reader.id,[reader.local]),replacement);
 });
 await t.test('Özel mesaj yayınlanır, gönderen sunucudan; tekrar kayıt ve boş/uzun mesaj engeli',async()=>{
  await emit(a,'join',{conversationId:privateId});await emit(b,'join',{conversationId:privateId});
  const plaintext='<img src=x onerror=alert(1)>';const received=once(b,'message');const payload=await encrypted(privateId,plaintext);
  assert.equal((await emit(a,'message',{...payload,senderId:users[2].id})).ok,false);
  const first=await emit(a,'message',payload);assert.equal(first.ok,true);const delivered=(await received)[0];assert.equal(delivered.sender_id,users[0].id);assert.equal(await decryptMessage(delivered,users[1].id,[users[1].local]),plaintext);assert.equal(await decryptMessage(first.message,users[0].id,[users[0].local]),plaintext);assert.ok(first.message.created_at);
  assert.ok(!JSON.stringify(payload).includes(plaintext));assert.ok(!JSON.stringify(delivered).includes(plaintext));assert.equal(first.message.content,undefined);
  const retry=await emit(a,'message',payload);assert.equal(first.message.id,retry.message.id);
  assert.equal((await pool.query('SELECT 1 FROM messages WHERE conversation_id=$1',[privateId])).rowCount,1);
  for(const content of ['', '   ', 'x'.repeat(1001), null, {}])assert.equal((await emit(a,'message',{...payload,clientId:randomUUID(),content})).ok,false);
  await assert.rejects(encrypted(privateId,'x'.repeat(1001)));
  for(const packet of [null,{...payload.packet,v:2},{...payload.packet,iv:'bad'},{...payload.packet,envelopes:payload.packet.envelopes.slice(0,1)},{...payload.packet,privateKey:'forbidden'}])assert.equal((await emit(a,'message',{...payload,packet,clientId:randomUUID()})).ok,false);
  const stored=(await pool.query('SELECT * FROM messages WHERE id=$1',[first.message.id])).rows[0];assert.equal(stored.content,null);assert.ok(!JSON.stringify(stored).includes(plaintext));assert.ok(!JSON.stringify(stored).includes('privateKey'));
  await assert.rejects(decryptMessage(delivered,users[1].id,[]),/anahtar/);
  await assert.rejects(decryptMessage({...delivered,client_id:randomUUID()},users[1].id,[users[1].local]),/doğrulanamadı/);
  assert.equal((await emit(a,'message',{...payload,clientId:'bad'})).ok,false);
 });
 await t.test('HTTP PATCH ve DELETE sahiplik, sürüm, oturum ve canlı bildirim',async()=>{
  const original=await encrypted(privateId,'ilk metin');
  const {message}=await emit(a,'message',original);
  const path=base+'/api/conversations/'+privateId+'/messages/'+message.id;
  const {keys}=await(await request('/conversations/'+privateId+'/keys',undefined,users[0].cookie)).json();
  const packet=await encryptMessage('güncel',privateId,users[0].id,original.clientId,keys);
  const call=(user,method,body,headers={})=>fetch(path,{method,
    headers:{...(user?{cookie:user.cookie}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},
    body:body && JSON.stringify(body)});
  const patch={revision:0,packet};
  for (const method of ['PATCH','DELETE']) {
    const body=method==='PATCH'?patch:undefined;
    for(const [user,status] of [[null,401],[users[1],403],[users[2],403]])
      assert.equal((await call(user,method,body)).status,status);
    assert.equal((await call(users[0],method,body,{origin:'https://other.example'})).status,403);
  }
  assert.equal((await call(users[0],'PATCH',{...patch,content:'açık'})).status,400);
  assert.equal((await call(users[0],'PATCH',patch,{'Content-Type':'text/plain'})).status,415);
  const update=once(b,'message',{signal:AbortSignal.timeout(5000)});
  const response=await call(users[0],'PATCH',patch);
  assert.equal(response.status,200);
  const result=(await response.json()).message;
  assert.equal(result.revision,1);
  assert.equal((await update)[0].id,message.id);
  assert.equal(await decryptMessage(result,users[1].id,[users[1].local]),'güncel');
  assert.equal((await call(users[0],'PATCH',patch)).status,409);
  const deleted=once(b,'messageDeleted',{signal:AbortSignal.timeout(5000)});
  assert.equal((await call(users[0],'DELETE')).status,204);
  assert.equal((await deleted)[0].messageId,message.id);
  assert.equal((await call(users[0],'DELETE')).status,404);
  assert.equal((await call(users[0],'PATCH',patch)).status,404);
 });
 await t.test('Tepki, sürüme bağlı okundu bilgisi, düzenleme ve şifreli ses',async()=>{
  const conversationId=privateId;
  const {keys}=await(await request('/conversations/'+privateId+'/keys',undefined,users[0].cookie)).json();
  const original=await encrypted(privateId,'ilk');
  const {message}=await emit(a,'message',original);
  const target={conversationId,messageId:message.id,revision:0};
  assert.equal((await emit(c,'reaction',{...target,emoji:'👍'})).ok,false);
  assert.equal((await emit(b,'reaction',{...target,emoji:'bad'})).ok,false);
  const reaction=await emit(b,'reaction',{...target,emoji:'👍'});
  assert.equal(reaction.ok,true,reaction.error);
  assert.equal(reaction.message.reactions[users[1].id],'👍');
  assert.deepEqual((await emit(b,'reaction',{...target,emoji:null})).message.reactions,{});
  assert.deepEqual((await emit(b,'read',target)).message.readers,[users[1].id]);
  const packet=await encryptMessage('yeni',conversationId,users[0].id,original.clientId,keys);
  assert.equal((await emit(b,'editMessage',{...target,packet})).ok,false);
  const edit=await emit(a,'editMessage',{...target,packet});
  assert.equal(edit.ok,true,edit.error);
  assert.deepEqual(edit.message.readers,[]);
  assert.equal(await decryptMessage(edit.message,users[1].id,[users[1].local]),'yeni');
  assert.equal((await emit(b,'read',target)).message,undefined);
  assert.equal((await emit(a,'editMessage',{...target,packet})).ok,false);
  const bytes=randomBytes(120000),clientId=randomUUID();
  const voice=await encryptVoice(new Blob([bytes],{type:'audio/webm'}),conversationId,users[0].id,clientId,keys);
  const result=await emit(a,'message',{conversationId,clientId,packet:voice,voice:true});
  assert.equal(result.ok,true,result.error);
  const page=await(await request('/conversations/'+privateId+'/messages',undefined,users[1].cookie)).json();
  const audio=await decryptVoice(page.messages.at(-1),users[1].id,[users[1].local]);
  assert.deepEqual(Buffer.from(await audio.arrayBuffer()),bytes);
  assert.equal((await emit(a,'editMessage',{...target,messageId:result.message.id,packet})).ok,false);
  await emit(a,'deleteMessages',{conversationId,messageIds:[message.id,result.message.id]});
 });
 await t.test('Eksik üye anahtarı, yanlış zarf, değiştirilmiş paket ve eski açık metin kayıtları',async()=>{
  const response=await request('/conversations',{kind:'private',userId:users[3].id},users[0].cookie);const conversationId=(await response.json()).id;conversations.push(conversationId);
  const valid=await encrypted(conversationId,'membership test');
  const key=users[3].local;
  await pool.query('DELETE FROM user_public_keys WHERE user_id=$1',[users[3].id]);
  assert.equal((await emit(a,'message',valid)).ok,false);await assert.rejects(encrypted(conversationId,'missing key'),/eksik/);
  assert.equal((await request('/keys',{userId:users[3].id,publicKey:key.publicKey,expectedVersion:0},users[3].cookie)).status,201);
  const wrong=structuredClone(valid);wrong.packet.envelopes[1].userId=users[2].id;assert.equal((await emit(a,'message',wrong)).ok,false);
  const result=await emit(a,'message',valid);assert.equal(result.ok,true);
  const changed=structuredClone(valid);changed.packet.iv=Buffer.alloc(12).toString('base64');assert.equal((await emit(a,'message',changed)).ok,false);
  const corrupted=structuredClone(result.message);const bytes=Buffer.from(corrupted.encrypted_content.ciphertext,'base64');bytes[0]^=1;corrupted.encrypted_content.ciphertext=bytes.toString('base64');await assert.rejects(decryptMessage(corrupted,users[3].id,[key]),/doğrulanamadı/);
  const legacy=await pool.query('INSERT INTO messages(conversation_id,sender_id,content,client_id) VALUES ($1,$2,$3,$4) RETURNING id',[conversationId,users[0].id,'legacy development record',randomUUID()]);
  const page=await(await request(`/conversations/${conversationId}/messages`,undefined,users[3].cookie)).json();const old=page.messages.find(m=>m.id===legacy.rows[0].id);assert.equal(old.encrypted_content,null);assert.match(await decryptMessage(old,users[3].id,[]),/^Eski açık metin kaydı \(E2EE değil\):/);
 });
 await t.test('Yalnızca gönderen silebilir ve silme tüm üyelere iletilir',async()=>{
  const sent=await emit(a,'message',await encrypted(privateId,'Silinecek ileti'));
  const body={conversationId:privateId,messageId:sent.message.id};
  assert.equal((await emit(b,'deleteMessage',body)).ok,false);
  assert.equal((await emit(a,'deleteMessage',{...body,conversationId:groupId})).ok,false);
  const notification=once(b,'messageDeleted',{signal:AbortSignal.timeout(5000)});
  assert.equal((await emit(a,'deleteMessage',body)).ok,true);
  assert.deepEqual((await notification)[0],body);
  assert.equal((await pool.query('SELECT id FROM messages WHERE id=$1',[body.messageId])).rowCount,0);
 });
 await t.test('Sayfalama, yenileme ve yeniden bağlantıda kalıcı geçmiş',async()=>{
  for(let i=0;i<54;i++)assert.equal((await emit(a,'message',await encrypted(privateId,'history '+i))).ok,true);
  const page=await(await request(`/conversations/${privateId}/messages`,undefined,users[1].cookie)).json();assert.equal(page.messages.length,50);assert.ok(page.nextBefore);
  const previous=await(await request(`/conversations/${privateId}/messages?before=${page.nextBefore}`,undefined,users[1].cookie)).json();assert.equal(previous.messages.length,5);assert.equal(previous.nextBefore,null);assert.equal(new Set([...page.messages,...previous.messages].map(m=>m.id)).size,55);
  b.disconnect();const reconnected=await connect(users[1].cookie);await emit(reconnected,'join',{conversationId:privateId});
  assert.deepEqual((await(await request(`/conversations/${privateId}/messages`,undefined,users[1].cookie)).json()).messages.map(m=>m.id),page.messages.map(m=>m.id));
  const restored=structuredClone(users[1].local);assert.equal(await decryptMessage(page.messages.at(-1),users[1].id,[restored]),'history 53');assert.ok(page.messages.every(m=>m.content===null && m.encrypted_content));
 });
 await t.test('Grup iletimi ve yazıyor yalnızca ilgili üyelerde, üç saniye/gönderim/kopmada temizlenir',async()=>{
  const bb=await connect(users[1].cookie);for(const s of [a,bb,c])await emit(s,'join',{conversationId:groupId});
  let leaked=0;d.on('typing',()=>leaked++);d.on('message',()=>leaked++);
  let incoming=once(c,'message');assert.equal((await emit(a,'message',await encrypted(groupId,'group'))).ok,true);const delivered=(await incoming)[0];assert.equal(delivered.conversation_id,groupId);for(const u of users.slice(0,3))assert.equal(await decryptMessage(delivered,u.id,[u.local]),'group');
  for(const [s,u] of [[bb,users[1]],[c,users[2]]]){const response=await emit(s,'message',await encrypted(groupId,'reply',u));assert.equal(response.ok,true);for(const reader of users.slice(0,3))assert.equal(await decryptMessage(response.message,reader.id,[reader.local]),'reply');}
  const waitTyping=active=>new Promise(resolve=>{const handler=data=>{if(data.active===active){c.off('typing',handler);resolve(data);}};c.on('typing',handler);});
  const started=Date.now();
  let on=waitTyping(true),off=waitTyping(false);await emit(a,'typing',{conversationId:groupId,active:true});assert.equal((await on).userId,users[0].id);await off;assert.ok(Date.now()-started>=2900);
  on=waitTyping(true);await emit(a,'typing',{conversationId:groupId,active:true});await on;off=waitTyping(false);await emit(a,'message',await encrypted(groupId,'clears'));await off;
  on=waitTyping(true);await emit(a,'typing',{conversationId:groupId,active:true});await on;off=waitTyping(false);a.disconnect();await off;assert.equal(leaked,0);
 });
 await t.test('Toplu silme kısmi işlem yapmaz, kişisel silme yalnızca kendi geçmişini temizler',async()=>{
  const aa=await connect(users[0].cookie);
  const conversationId=groupId;
  const historyFor=async user=>(await(await request(`/conversations/${groupId}/messages`,undefined,user.cookie)).json()).messages;
  const listed=async user=>(await(await request('/conversations',undefined,user.cookie)).json()).conversations.some(chat=>chat.id===groupId);
  const history=await historyFor(users[0]);
  const mine=history.filter(m=>m.sender_id===users[0].id).map(m=>m.id);
  const other=history.find(m=>m.sender_id!==users[0].id);
  assert.equal(mine.length,2);
  for (const messageIds of [[],[mine[0],mine[0]],[mine[0],other.id],['0'],Array(101).fill(mine[0])]) {
    assert.equal((await emit(aa,'deleteMessages',{conversationId,messageIds})).ok,false);
  }
  assert.equal((await historyFor(users[0])).length,history.length);
  const event=once(c,'messagesDeleted',{signal:AbortSignal.timeout(5000)});
  const body={conversationId,messageIds:mine};
  assert.equal((await emit(aa,'deleteMessages',body)).ok,true);
  assert.deepEqual((await event)[0],body);
  assert.equal((await emit(d,'clearConversation',{conversationId})).ok,false);
  assert.equal((await emit(aa,'clearConversation',{conversationId})).ok,true);
  assert.equal(await listed(users[0]),false);
  assert.equal(await listed(users[1]),true);
  assert.equal((await historyFor(users[0])).length,0);
  assert.equal((await historyFor(users[1])).length,2);
  const fresh=await emit(c,'message',await encrypted(groupId,'new',users[2]));
  assert.equal(await listed(users[0]),true);
  assert.deepEqual((await historyFor(users[0])).map(m=>m.id),[fresh.message.id]);
  aa.disconnect();
 });
 await t.test('Çıkış, iptal ve süresi dolmuş oturum açık bağlantıda işlemi durdurur',async()=>{
  const aa=await connect(users[0].cookie);assert.equal((await request('/auth/logout',{},users[0].cookie)).status,200);
  assert.equal((await emit(aa,'message',{conversationId:groupId,content:'after logout',clientId:randomUUID()})).ok,false);
  assert.equal((await request(`/conversations/${groupId}/messages`,undefined,users[0].cookie)).status,401);await assert.rejects(connect(users[0].cookie));
  await pool.query("UPDATE sessions SET expire=now()-interval '1 minute' WHERE sess->>'userId'=$1",[users[3].id]);
  assert.equal((await emit(d,'join',{conversationId:groupId})).ok,false);
  await sleep(30);
 });
});
