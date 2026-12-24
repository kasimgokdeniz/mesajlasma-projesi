import { Router } from 'express';
import { requireAuth, isConversationMember } from './access.js';
import { ownKey, publishKey, conversationKeys } from './keys.js';
export class ChatError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export function id(value) { if (typeof value !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) throw new ChatError('Geçersiz kimlik.'); return value; }
export async function member(pool, conversationId, userId) { id(conversationId); if (!await isConversationMember(pool, conversationId, userId)) throw new ChatError('Bu sohbete erişiminiz yok.', 403); }
export async function createConversation(pool, userId, body) {
  if (!body || !['private', 'group'].includes(body.kind)) throw new ChatError('Geçersiz sohbet türü.');
  let members, name = null, pair = null;
  if (body.kind === 'private') { const other = id(body.userId); if (other === userId) throw new ChatError('Başka bir kullanıcı seçin.'); members = [userId, other]; pair = members.slice().sort((a,b) => BigInt(a) < BigInt(b) ? -1 : 1).join(':'); }
  else { if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100 || !Array.isArray(body.memberIds) || body.memberIds.length > 99) throw new ChatError('Grup adı 1–100 karakter, grup en fazla 100 üye olmalı.'); members = [...new Set([userId, ...body.memberIds.map(id)])]; if (members.length < 3) throw new ChatError('En az iki başka kullanıcı seçin.'); name = body.name.trim(); }
  const client = await pool.connect();
  try { await client.query('BEGIN');
    if ((await client.query('SELECT id FROM users WHERE id = ANY($1::bigint[])', [members])).rowCount !== members.length) throw new ChatError('Kullanıcı bulunamadı.');
    const result = await client.query('INSERT INTO conversations(kind,name,created_by,private_pair) VALUES ($1,$2,$3,$4) ON CONFLICT(private_pair) DO UPDATE SET private_pair=EXCLUDED.private_pair RETURNING id', [body.kind,name,userId,pair]);
    const conversationId = result.rows[0].id;
    await client.query('INSERT INTO conversation_members(conversation_id,user_id) SELECT $1, unnest($2::bigint[]) ON CONFLICT DO NOTHING', [conversationId,members]);
    await client.query('UPDATE conversation_members SET hidden=false WHERE conversation_id=$1 AND user_id=$2 AND hidden', [conversationId,userId]);
    await client.query('COMMIT'); return { id: conversationId };
  } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
export async function history(pool, userId, conversationId, before) {
  await member(pool, conversationId, userId); if (before !== undefined) id(before);
  const rows = (await pool.query(`SELECT m.id,m.conversation_id,m.sender_id,u.username,m.content,m.encrypted_content,m.created_at,m.client_id,m.voice,m.edited_at,m.revision,m.reactions,m.readers,m.state_version
    FROM messages m JOIN users u ON u.id=m.sender_id
    JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=$3
    WHERE m.conversation_id=$1 AND m.id>cm.cleared_through AND ($2::bigint IS NULL OR m.id<$2)
    ORDER BY m.id DESC LIMIT 51`, [conversationId,before ?? null,userId])).rows;
  const hasMore = rows.length > 50; const messages = rows.slice(0,50).reverse(); return { messages, nextBefore: hasMore ? messages[0].id : null };
}
export async function saveMessage(pool, userId, body) {
  if (!body || Object.keys(body).sort().join(',')!==(body.voice===true?'clientId,conversationId,packet,voice':'clientId,conversationId,packet') || typeof body.clientId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.clientId)) throw new ChatError('Yalnızca şifreli mesaj ve geçerli gönderim kimliği kabul edilir.');
  await member(pool,body.conversationId,userId);
  const packet=body.packet;
  const voice = body.voice === true;
  validatePacket(packet,voice ? 524304 : 4016);
  if (Buffer.byteLength(JSON.stringify(body))>(voice ? 750000 : 65536)) throw new ChatError('Şifreli mesaj paketi çok büyük.');
  // An exact retry remains valid after key rotation, but never alters its packet.
  const existing=(await pool.query('SELECT m.*,u.username FROM messages m JOIN users u ON u.id=m.sender_id WHERE sender_id=$1 AND client_id=$2',[userId,body.clientId])).rows[0];
  const same=p=>JSON.stringify(canonical(p))===JSON.stringify(canonical(packet));
  if(existing){if(existing.voice!==voice || existing.conversation_id!==body.conversationId || !same(existing.encrypted_content)) throw new ChatError('Gönderim kimliği başka mesajda kullanılmış.'); return publicMessage(existing);}
  await validateRecipients(pool,userId,body.conversationId,packet);
  const result = await pool.query(`INSERT INTO messages(conversation_id,sender_id,encrypted_content,key_version,client_id,voice) VALUES ($1,$2,$3,1,$4,$5) ON CONFLICT(sender_id,client_id) DO UPDATE SET client_id=messages.client_id RETURNING id,conversation_id,sender_id,encrypted_content,created_at,client_id,voice,revision,edited_at,reactions,readers,state_version`, [body.conversationId,userId,packet,body.clientId,voice]);
  const message = result.rows[0]; if (message.voice !== voice || message.conversation_id !== body.conversationId || !same(message.encrypted_content)) throw new ChatError('Gönderim kimliği başka mesajda kullanılmış.');
  message.username = (await pool.query('SELECT username FROM users WHERE id=$1',[userId])).rows[0].username; return message;
}
function validatePacket(packet,maxCiphertext) {
  const exact=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) && Object.keys(o).sort().join(',')===keys;
  const base64=(s,min,max)=>typeof s==='string' && s.length%4===0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s) && Buffer.from(s,'base64').toString('base64')===s && Buffer.from(s,'base64').length>=min && Buffer.from(s,'base64').length<=max;
  if (!exact(packet,'ciphertext,envelopes,iv,v') || packet.v!==1 || !base64(packet.iv,12,12) || !base64(packet.ciphertext,17,maxCiphertext) || !Array.isArray(packet.envelopes) || packet.envelopes.length<2 || packet.envelopes.length>100) throw new ChatError('Geçersiz şifreli paket.');
  for(const e of packet.envelopes) if(!exact(e,'keyVersion,userId,wrapped') || !Number.isSafeInteger(e.keyVersion) || e.keyVersion<1 || !base64(e.wrapped,256,256)) throw new ChatError('Geçersiz anahtar zarfı.'); else id(e.userId);
}
async function validateRecipients(pool,userId,conversationId,packet) {
  const keys=await conversationKeys(pool,userId,conversationId);
  if(new Set(packet.envelopes.map(e=>e.userId)).size!==keys.length || packet.envelopes.length!==keys.length || keys.some(k=>!k.key_version || !packet.envelopes.some(e=>e.userId===k.user_id && e.keyVersion===k.key_version))) throw new ChatError('Üyelerin anahtarları eksik veya değişti. Anahtarları yeniden doğrulayın.');
}

function canonical(value) { if(Array.isArray(value)) return value.map(canonical); if(value && typeof value==='object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])); return value; }
function publicMessage(m) { return Object.fromEntries(['id','conversation_id','sender_id','encrypted_content','created_at','client_id','username','voice','edited_at','revision','reactions','readers','state_version'].map(k=>[k,m[k]])); }
export async function changeMessage(pool, userId, event, body) {
  const params = [id(body?.conversationId), id(body.messageId), userId];
  await member(pool, params[0], userId);
  let change, condition = '';
  if (event === 'reaction') {
    if (![null,'👍','❤️','😂','😮','😢','🙏','🔥','👎'].includes(body.emoji)) throw new ChatError('Geçersiz tepki.');
    change = 'reactions = reactions - $3::text';
    if (body.emoji) {
      params.push(body.emoji);
      change = 'reactions = reactions || jsonb_build_object($3::text,$4::text)';
    }
  } else {
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) throw new ChatError('Geçersiz sürüm.');
    params.push(body.revision);
    condition = ' AND revision=$4';
    if (event === 'read') {
      change = 'readers = array_append(readers,$3::text)';
      condition += ' AND sender_id<>$3::bigint AND NOT ($3::text=ANY(readers))';
    } else {
      validatePacket(body.packet,4016);
      await validateRecipients(pool,userId,params[0],body.packet);
      params.push(body.packet);
      change = "encrypted_content=$5, edited_at=now(), revision=revision+1, readers='{}'";
      condition += ' AND sender_id=$3::bigint AND NOT voice AND encrypted_content IS NOT NULL';
    }
  }
  const edit = event === 'editMessage';
  const result = await pool.query(`UPDATE messages m SET ${change}, state_version=state_version+1
    WHERE conversation_id=$1 AND id=$2 AND EXISTS (
      SELECT 1 FROM conversation_members cm WHERE cm.conversation_id=m.conversation_id
        AND cm.user_id=$3::bigint AND m.id>cm.cleared_through
    ) ${condition}
    RETURNING id,conversation_id,reactions,readers,state_version,revision,edited_at
    ${edit ? ',sender_id,created_at,client_id,encrypted_content,voice,(SELECT username FROM users WHERE id=m.sender_id) AS username' : ''}`,params);
  if (!result.rowCount && event !== 'read') {
    if (edit) {
      const target = await visibleMessage(pool,userId,params[0],params[1]);
      if (target.sender_id !== userId) throw new ChatError('Yalnızca kendi mesajınızı düzenleyebilirsiniz.',403);
      if (target.voice || !target.encrypted_content) throw new ChatError('Yalnızca şifreli metin düzenlenebilir.',400);
      throw new ChatError('Mesaj değişmiş. Güncel metni açıp tekrar deneyin.',409);
    }
    throw new ChatError('Mesaj bulunamadı.',404);
  }
  return result.rows[0];
}

async function visibleMessage(pool,userId,conversationId,messageId) {
  const {rows} = await pool.query(`SELECT m.sender_id,m.voice,m.encrypted_content IS NOT NULL AS encrypted_content
    FROM messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id
    WHERE m.conversation_id=$1 AND m.id=$2 AND cm.user_id=$3 AND m.id>cm.cleared_through`,
    [conversationId,messageId,userId]);
  if (!rows.length) throw new ChatError('Mesaj bulunamadı.',404);
  return rows[0];
}

export async function deleteMessage(pool,userId,body) {
  const conversationId = id(body?.conversationId), messageId = id(body?.messageId);
  await member(pool,conversationId,userId);
  const result = await pool.query(`DELETE FROM messages m
    WHERE id=$1 AND conversation_id=$2 AND sender_id=$3
    AND EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id=$2
      AND cm.user_id=$3 AND m.id>cm.cleared_through)`,[messageId,conversationId,userId]);
  if (!result.rowCount) {
    await visibleMessage(pool,userId,conversationId,messageId);
    throw new ChatError('Yalnızca kendi mesajınızı silebilirsiniz.',403);
  }
  return {conversationId,messageId};
}

export function chatRoutes(pool) {
 const router = Router(); router.use(requireAuth);
 const wrap = fn => async (req,res,next) => { try { await fn(req,res); } catch(e) { if (e instanceof ChatError) res.status(e.status).json({error:e.message}); else next(e); } };
 router.get('/keys/me',wrap(async(req,res)=>res.json({userId:req.session.userId,key:await ownKey(pool,req.session.userId)})));
 router.post('/keys',wrap(async(req,res)=>res.status(201).json({key:await publishKey(pool,req.session.userId,req.body)})));
 router.get('/conversations/:id/keys',wrap(async(req,res)=>res.json({keys:await conversationKeys(pool,req.session.userId,req.params.id)})));
 router.get('/conversations', wrap(async (req, res) => {
   const { rows } = await pool.query(`
     SELECT c.id, c.kind, c.name,
       (SELECT string_agg(u.username, ', ' ORDER BY u.username)
        FROM conversation_members cm JOIN users u ON u.id = cm.user_id
        WHERE cm.conversation_id = c.id) AS members,
       (SELECT m.created_at FROM messages m WHERE m.conversation_id = c.id AND m.id > cm.cleared_through
        ORDER BY m.id DESC LIMIT 1) AS last_message_at
     FROM conversations c JOIN conversation_members cm ON cm.conversation_id = c.id
     WHERE cm.user_id = $1 AND NOT cm.hidden ORDER BY last_message_at DESC NULLS LAST, c.id DESC`, [req.session.userId]);
   res.json({ conversations: rows });
 }));
 router.post('/conversations',wrap(async(req,res) => res.status(201).json(await createConversation(pool,req.session.userId,req.body))));
 router.get('/conversations/:id/messages',wrap(async(req,res) => res.json(await history(pool,req.session.userId,req.params.id,req.query.before))));
 const messagePath = '/conversations/:id/messages/:messageId';
 router.patch(messagePath,wrap(async(req,res)=>{
   if (!req.body || Object.keys(req.body).sort().join(',')!=='packet,revision')
     throw new ChatError('Şifreli paket ve mesaj sürümü gerekli.');
   const {id:conversationId,messageId}=req.params;
   const message=await changeMessage(pool,req.session.userId,'editMessage',{conversationId,messageId,...req.body});
   await req.app.locals.broadcast?.('chat:'+conversationId,'message',message);
   res.json({message});
 }));
 router.delete(messagePath,wrap(async(req,res)=>{
   const {id:conversationId,messageId}=req.params;
   const deleted=await deleteMessage(pool,req.session.userId,{conversationId,messageId});
   await req.app.locals.broadcast?.('chat:'+conversationId,'messageDeleted',deleted);
   res.status(204).end();
 }));
 const profilePath = '/conversations/:id/writing-profiles/:ownerId';
 router.get(profilePath,wrap(async(req,res)=>{
   const {id:conversationId,ownerId}=req.params;
   await member(pool,conversationId,req.session.userId);
   const result=await pool.query('SELECT encrypted_profile,updated_at FROM writing_profiles WHERE conversation_id=$1 AND user_id=$2',[conversationId,id(ownerId)]);
   res.json({profile:result.rows[0] ?? null});
 }));
 router.post(profilePath,wrap(async(req,res)=>{
   const {id:conversationId,ownerId}=req.params;
   const userId=req.session.userId;
   await member(pool,conversationId,userId);
   if(id(ownerId)!==userId) throw new ChatError('Yalnızca kendi yazım profilinizi kaydedebilirsiniz.',403);
   if(!req.body || Object.keys(req.body).join(',')!=='packet') throw new ChatError('Yalnızca şifreli yazım profili kabul edilir.');
   const {packet}=req.body;
   validatePacket(packet,12016);
   await validateRecipients(pool,userId,conversationId,packet);
   const result=await pool.query(`INSERT INTO writing_profiles(conversation_id,user_id,encrypted_profile)
     VALUES ($1,$2,$3) ON CONFLICT(conversation_id,user_id) DO UPDATE
     SET encrypted_profile=EXCLUDED.encrypted_profile, updated_at=now() RETURNING updated_at`,[conversationId,userId,packet]);
   res.json(result.rows[0]);
 }));
 return router;
}
