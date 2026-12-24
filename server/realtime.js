import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app.js';
import { id, member, changeMessage, saveMessage, ChatError } from './chat.js';
export function createChatServer(options) {
 const app = createApp(options), server = createServer(app);
 const io = new Server(server, { maxHttpBufferSize: 786432, allowRequest: (req,done) => { const origin=req.headers.origin; done(null,!origin || origin === `${req.socket.encrypted || (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] === 'https') ? 'https' : 'http'}://${req.headers.host}`); } });
 io.engine.use(app.locals.sessionMiddleware);
 const authenticate = async socket => {
  await new Promise((resolve,reject) => socket.request.session.reload(e => e ? reject(new ChatError('Oturum geçersiz.',401)) : resolve()));
  const userId=socket.request.session.userId;
  if (!userId || !(await options.pool.query('SELECT 1 FROM users WHERE id=$1',[userId])).rowCount) throw new ChatError('Oturum geçersiz.',401);
  return userId;
 };
 const broadcast = async (room,event,data,except) => {
  const recipients = await io.in(room).fetchSockets();
  await Promise.all(recipients.filter(s=>s.id!==except).map(async recipient=>{
   try {
    const userId = await authenticate(recipient);
    if (event === 'message' || event === 'messageState') {
      const visible = await options.pool.query(
        'SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2 AND cleared_through<$3',
        [room.slice(5),userId,data.id]);
      if (!visible.rowCount) return;
    } else await member(options.pool, room.slice(5), userId);
    recipient.emit(event,data);
   } catch { recipient.disconnect(true); }
  }));
 };
 io.use(async(socket,next) => { try { socket.data.userId = await authenticate(socket); next(); } catch { next(new Error('Önce giriş yapın.')); } });
 io.on('connection',socket => {
  socket.join(`user:${socket.data.userId}`);
  const typing=new Map();
  const clear = conversationId => { const entry=typing.get(conversationId); if (!entry) return; clearTimeout(entry.timer); typing.delete(conversationId); void broadcast(`chat:${conversationId}`,'typing',{conversationId,userId:entry.userId,username:entry.username,active:false},socket.id); };
  // Preserve packet order while asynchronous session and membership queries run.
  let operations = Promise.resolve();
  const run = (event, fn) => socket.on(event, (body, ack) => {
    if (typeof ack !== 'function') return;
    operations = operations.then(async () => {
      if (!socket.connected) return;
      try {
        const userId = await authenticate(socket);
        ack({ ok: true, ...await fn(body, userId) });
      } catch (e) {
        ack({ ok: false, error: e instanceof ChatError ? e.message : 'İşlem tamamlanamadı.' });
        if (e.status === 401) socket.disconnect(true);
      }
    });
  });
  run('join',async(body,userId) => { await member(options.pool,body?.conversationId,userId); for(const room of socket.rooms) if(room.startsWith('chat:')) { clear(room.slice(5)); socket.leave(room); } await socket.join(`chat:${body.conversationId}`); return {}; });
  run('message',async(body,userId) => {
    const message=await saveMessage(options.pool,userId,body);
    clear(body.conversationId);
    const restored = await options.pool.query(
      'UPDATE conversation_members SET hidden=false WHERE conversation_id=$1 AND hidden AND cleared_through<$2 RETURNING user_id',
      [message.conversation_id, message.id]);
    for (const row of restored.rows) io.to(`user:${row.user_id}`).emit('refreshChats');
    await broadcast(`chat:${message.conversation_id}`,'message',message);
    return {message};
  });
  for (const event of ['reaction','read','editMessage']) {
    run(event, async (body,userId) => {
      const message = await changeMessage(options.pool,userId,event,body);
      if (message) await broadcast('chat:'+message.conversation_id, event === 'editMessage' ? 'message' : 'messageState', message);
      return {message};
    });
  }
  run('clearConversation', async (body, userId) => {
    const conversationId = id(body?.conversationId);
    const result = await options.pool.query(`
      UPDATE conversation_members SET hidden=true, cleared_through=GREATEST(cleared_through,
        COALESCE((SELECT MAX(id) FROM messages WHERE conversation_id=$1),0))
      WHERE conversation_id=$1 AND user_id=$2`, [conversationId,userId]);
    if (!result.rowCount) throw new ChatError('Bu sohbete erişiminiz yok.',403);
    io.to(`user:${userId}`).emit('refreshChats');
    return {};
  });
  run('deleteMessages', async (body, userId) => {
    const conversationId = id(body?.conversationId);
    const messageIds = body?.messageIds;
    if (!Array.isArray(messageIds) || !messageIds.length || messageIds.length > 100 ||
        new Set(messageIds).size !== messageIds.length) throw new ChatError('1–100 farklı mesaj seçin.');
    messageIds.forEach(id);
    await member(options.pool, conversationId, userId);
    // Lock in ID order and delete only if the entire selection belongs to this sender.
    const result = await options.pool.query(`
      WITH owned AS (
        SELECT id FROM messages WHERE conversation_id=$1 AND sender_id=$2 AND id=ANY($3::bigint[])
        ORDER BY id FOR UPDATE
      )
      DELETE FROM messages WHERE id IN (SELECT id FROM owned)
        AND (SELECT count(*) FROM owned)=cardinality($3::bigint[])`, [conversationId,userId,messageIds]);
    if (!result.rowCount) throw new ChatError('Seçimde silinmiş veya size ait olmayan mesaj var.');
    await broadcast(`chat:${conversationId}`, 'messagesDeleted', { conversationId, messageIds });
    return {};
  });
  run('deleteMessage', async (body, userId) => {
    const conversationId = id(body?.conversationId);
    const messageId = id(body?.messageId);
    await member(options.pool, conversationId, userId);
    const result = await options.pool.query(
      'DELETE FROM messages WHERE id=$1 AND conversation_id=$2 AND sender_id=$3',
      [messageId, conversationId, userId]
    );
    if (!result.rowCount) throw new ChatError('Mesaj bulunamadı veya size ait değil.');
    await broadcast(`chat:${conversationId}`, 'messageDeleted', { conversationId, messageId });
    return {};
  });
  run('typing',async(body,userId) => {
   await member(options.pool,body?.conversationId,userId); if(typeof body.active!=='boolean') throw new ChatError('Geçersiz yazıyor paketi.');
   if (!body.active) clear(body.conversationId);
   else if (typing.has(body.conversationId)) clearTimeout(typing.get(body.conversationId).timer);
   if(body.active) { const username=(await options.pool.query('SELECT username FROM users WHERE id=$1',[userId])).rows[0].username; typing.set(body.conversationId,{userId,username,timer:setTimeout(()=>clear(body.conversationId),3000)}); await broadcast(`chat:${body.conversationId}`,'typing',{conversationId:body.conversationId,userId,username,active:true},socket.id); } return {};
  });
  const expiry=setInterval(()=>authenticate(socket).catch(()=>socket.disconnect(true)),1000); expiry.unref();
  socket.on('disconnect',()=>{ clearInterval(expiry); for(const key of typing.keys()) clear(key); });
 });
 return {app,server,io};
}
