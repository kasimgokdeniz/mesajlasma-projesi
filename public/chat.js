import { analysisBadge, updateAnalysis, resetAnalysis } from './author-view.js';
import { decorate, record, closeActions } from './message-actions.js';
import { encryptMessage, decryptVoice, decryptMessage, fingerprint } from './crypto.js';
import { preferences, loadPreferences } from './preferences.js';
import { setWritingContext, renderWritingMessages } from './writing-panel.js';
import { Keyring } from './keyring.js';

const chatState = document.querySelector('#chat-state');
const messageBox = document.querySelector('#message');
const messageForm = document.querySelector('#message-form');
const mic = document.querySelector('#mic');
mic.onclick = () => record(selected.id,keyring,emit);
const sendButton = document.querySelector('#send');
const messagesNode = document.querySelector('#messages');
const scroller = document.querySelector('#message-scroll');
const older = document.querySelector('#older');
const writingOlder = document.querySelector('#writing-older');
const writingHistory = document.querySelector('#writing-history-state');
const securityStatus = document.querySelector('#security-status');
const securitySelect = document.querySelector('#security-chat');
const verifyKeys = document.querySelector('#verify-keys');
const ownKey = document.querySelector('#own-key');
const resetKey = document.querySelector('#reset-key');
const fingerprintOutput = document.querySelector('#fingerprint');
let writingRoute, securityRoute, securityOperation, securityChat, requestedRoute;
const chatList = document.querySelector('#conversation-list');
const chatRefresh = document.querySelector('#refresh-chats');
const search = document.querySelector('#chat-search');
const listState = document.querySelector('#list-state');
const typingNode = document.querySelector('#typing');
const timeFormat = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long' });
const searchKey = text => text.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i');

let socket, keyring, keyReady, ready = false;
let selected = null, nextBefore = null, generation = 0, pending = null, sending = false;
let joined = false, loading = false, historyLoaded = false, listRequest = 0, listMessage = '';
let chats = [];
const rendered = new Map(), writers = new Map();
const removed = new Set();
const deleteDialog = document.querySelector('#delete-dialog');
const selectButton = document.querySelector('#select-messages');
const selectionBar = document.querySelector('#selection-bar');
const selectAll = document.querySelector('#select-all');
const deleteSelected = document.querySelector('#delete-selected');
const picked = new Set();
let deletion, selecting = false;

function ownIds() {
  return [...rendered.values()].filter(m => m.sender_id === keyring?.userId).map(m => m.id);
}
function updateSelection() {
  for (const id of picked) if (!rendered.has(id)) picked.delete(id);
  const count = ownIds().length;
  selectButton.hidden = !selected || (!count && !selecting);
  selectButton.textContent = selecting ? 'Vazgeç' : 'Mesaj seç';
  selectionBar.hidden = !selecting;
  messageForm.hidden = selecting;
  if (!selecting) return;
  document.querySelector('#selection-count').textContent = picked.size ? picked.size + ' seçildi' : 'Kendi mesajlarını seç';
  deleteSelected.disabled = !picked.size;
  selectAll.disabled = !count;
  selectAll.textContent = count && picked.size === Math.min(count,100) ? 'Seçimi kaldır' : count > 100 ? 'Son 100’ü seç' : 'Tümünü seç';
  for (const row of messagesNode.querySelectorAll('.outgoing')) {
    const box = row.querySelector('input');
    if (box) {
      box.checked = picked.has(row.dataset.id);
      box.disabled = !box.checked && picked.size >= 100;
    }
  }
}
function setSelecting(active) {
  selecting = active;
  picked.clear();
  renderMessages('anchor');
}
selectButton.onclick = () => setSelecting(!selecting);
selectAll.onclick = () => {
  const ids = ownIds().sort((a,b) => BigInt(a) > BigInt(b) ? -1 : 1).slice(0,100);
  if (picked.size === ids.length) picked.clear();
  else {
    picked.clear();
    ids.forEach(id => picked.add(id));
  }
  updateSelection();
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && selecting && !deleteDialog.open) setSelecting(false);
});
function confirmDeletion(chat, ids) {
  deletion = { conversationId: chat.id, ids, ring: keyring };
  const label = ids?.length > 1 ? ids.length + ' mesaj' : 'Mesaj';
  document.querySelector('#delete-title').textContent = ids ? label + ' silinsin mi?' : 'Sohbet silinsin mi?';
  document.querySelector('#delete-description').textContent = ids
    ? 'Seçtiğin ' + (ids.length === 1 ? 'mesaj' : 'mesajlar') + ' herkesten silinecek. Bu işlemi geri alamazsın.'
    : '“' + chatName(chat) + '” ve geçmişi yalnızca senin hesabından kaldırılacak. Yeni mesaj gelirse sohbet eski geçmiş olmadan geri döner.';
  deleteDialog.querySelector('[value="delete"]').textContent = ids ? 'Herkesten sil' : 'Benden sil';
  deleteDialog.returnValue = '';
  deleteDialog.showModal();
}
deleteSelected.onclick = () => confirmDeletion(selected, [...picked]);
deleteDialog.addEventListener('close', async () => {
  const target = deletion;
  deletion = null;
  if (deleteDialog.returnValue !== 'delete' || !target || target.ring !== keyring) return;
  const {conversationId, ids} = target;
  try {
    if (!ids) {
      await emit('clearConversation', {conversationId});
      if (target.ring !== keyring) return;
      if (workspaceRoute?.id === conversationId) location.hash = 'chats';
      await loadChats();
      return;
    }
    if (conversationId !== selected?.id) return;
    if (ids.length === 1) await api('/conversations/'+conversationId+'/messages/'+ids[0],undefined,'DELETE');
    else await emit('deleteMessages', {conversationId, messageIds: ids});
    if (conversationId === selected?.id && selecting) setSelecting(false);
  } catch (err) { if (keyring === target.ring) showError(err.message); }
});

function updateComposer() {
  messageBox.disabled = !ready || !joined || !socket?.connected;
  mic.disabled = sendButton.disabled = messageBox.disabled || sending;
}

function setChatState(message = '') {
  chatState.textContent = message;
  chatState.hidden = !message;
  writingHistory.textContent = message;
}

function showWriters() {
  typingNode.hidden = !writers.size;
  typingNode.textContent = writers.size ? `${[...writers.values()].join(', ')} yazıyor…` : '';
}

function emit(event, body) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(new Error('Bağlantı yok. Yeniden bağlanmayı bekleyin.'));
    socket.timeout(6000).emit(event, body, (err, result) => {
      if (err) reject(new Error('Yanıt alınamadı. İşlemi yeniden deneyebilirsiniz.'));
      else if (!result?.ok) reject(new Error(result?.error || 'İşlem tamamlanamadı.'));
      else resolve(result);
    });
  });
}

async function decode(message, ring, readiness) {
  try {
    await readiness;
    if (message.voice) {
      const blob = await decryptVoice(message,ring.userId,await ring.keys());
      return {...message,blob,decrypted:true};
    }
    return { ...message, content: await decryptMessage(message, ring.userId, await ring.keys()), decrypted: true };
  } catch (err) {
    return { ...message, content: err.message, decrypted: false };
  }
}

const states = new Map();
const audioNodes = new Map();
const reading = new Set();
function dispose(id) {
  const audio = audioNodes.get(id);
  if (audio) {
    audio.pause();
    URL.revokeObjectURL(audio.src);
    audioNodes.delete(id);
  }
  states.delete(id);
  rendered.delete(id);
}
function resetMessages() {
  resetAnalysis();
  closeActions();
  for (const id of audioNodes.keys()) dispose(id);
  states.clear();
  rendered.clear();
  reading.clear();
}

function merge(message) {
  const current = rendered.get(message.id);
  if (removed.has(message.id) || current?.revision > message.revision) return;
  const state = states.get(message.id);
  if (state?.revision === message.revision && state.state_version > message.state_version) Object.assign(message,state);
  if (current?.state_version > message.state_version) return;
  rendered.set(message.id,message);
}
function markVisible() {
  if (!joined || !socket?.connected || document.hidden || workspaceRoute?.name !== 'chats' || document.querySelector('dialog[open]')) return;
  const bounds = scroller.getBoundingClientRect();
  for (const row of messagesNode.querySelectorAll('.incoming')) {
    const m = rendered.get(row.dataset.id);
    if (!m?.decrypted || m.readers.includes(keyring.userId)) continue;
    const rect = row.getBoundingClientRect();
    if (!rect.height || Math.min(bounds.bottom,rect.bottom)-Math.max(bounds.top,rect.top) < Math.min(40,rect.height/2)) continue;
    const key = m.id+'-'+m.revision;
    if (reading.has(key)) continue;
    reading.add(key);
    emit('read',{conversationId:selected.id,messageId:m.id,revision:m.revision})
      .catch(()=>{}).finally(()=>reading.delete(key));
  }
}
let frame;
function scheduleRead() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(markVisible);
}
scroller.addEventListener('scroll',scheduleRead);
document.addEventListener('visibilitychange',scheduleRead);
document.addEventListener('close',scheduleRead,true);
window.addEventListener('resize',scheduleRead);

async function receive(message) {
  if (message.conversation_id !== selected?.id || rendered.get(message.id)?.revision >= message.revision) return;
  const token = generation;
  const decoded = await decode(message, keyring, keyReady);
  if (token !== generation || removed.has(message.id)) return;
  merge(decoded);
  renderMessages('follow');
  if (joined && !loading && chatState.textContent === 'Henüz mesaj yok. İlk mesajı yazın.') setChatState();
}

function renderMessages(scrollMode) {
  const follow = scrollMode === 'bottom' || (scrollMode === 'follow' &&
    scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 48);
  const top = scroller.getBoundingClientRect().top;
  const anchor = follow ? null : [...messagesNode.querySelectorAll('article')].find(node => node.getBoundingClientRect().bottom > top);
  const offset = anchor?.getBoundingClientRect().top;
  older.hidden = writingOlder.hidden = !nextBefore;
  const nodes = new Map();
  const rows = [];
  const count = selected?.members.split(', ').length;
  let previousDay;

  const ordered = [...rendered.values()].sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  const results = updateAnalysis(ordered);
  for (const message of ordered) {
    const date = new Date(message.created_at);
    const day = dateFormat.format(date);
    if (day !== previousDay) {
      const divider = document.createElement('div');
      divider.className = 'day-divider';
      divider.textContent = day;
      rows.push(divider);
      previousDay = day;
    }
    let article = document.createElement('article');
    const own = message.sender_id === keyring?.userId;
    article.className = own ? 'bubble outgoing' : 'bubble incoming';
    article.dataset.id = message.id;
    if (selected?.kind === 'group') {
      const author = document.createElement('strong');
      author.textContent = message.username;
      article.append(author);
    }
    if (message.blob) {
      let audio = audioNodes.get(message.id);
      if (!audio) {
        audio = document.createElement('audio');
        audio.controls = true;
        audio.preload = 'metadata';
        audio.src = URL.createObjectURL(message.blob);
        audioNodes.set(message.id,audio);
      }
      const existing = audio.closest('article');
      if (existing) {
        existing.querySelector('footer').remove();
        existing.onclick = null;
      }
      if (!existing) article.append(audio);
      else article = existing;
    } else {
      const text = document.createElement('p');
      text.textContent = message.content;
      article.append(text);
      const result = results.get(message.id);
      if (result && !selecting) article.append(analysisBadge(message,result));
    }
    const time = document.createElement('time');
    time.dateTime = message.created_at;
    time.textContent = timeFormat.format(date);
    const meta = document.createElement('footer');
    decorate(meta,message,keyring,count,selecting,emit,showError,api);
    meta.append(time);
    if (own && selecting) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('aria-label', 'Mesajı seç ' + time.textContent);
      box.onchange = () => {
        if (box.checked) picked.add(message.id);
        else picked.delete(message.id);
        updateSelection();
      };
      article.onclick = event => { if (event.target !== box) box.click(); };
      meta.append(box);
    } else if (own) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'delete-message';
      button.title = 'Mesajı sil';
      button.setAttribute('aria-label', button.title);
      button.innerHTML = '<svg aria-hidden="true"><use href="#i-trash"/></svg>';
      button.onclick = () => confirmDeletion(selected, [message.id]);
      meta.append(button);
    }
    article.append(meta);
    nodes.set(message.id, article);
    rows.push(article);
  }
  // Keep audio elements mounted during incoming messages and receipt updates.
  for (const child of [...messagesNode.children]) {
    if (nodes.get(child.dataset.id) !== child) child.remove();
  }
  rows.forEach((row,index)=>{
    const current = messagesNode.children[index];
    if (row !== current) messagesNode.insertBefore(row,current || null);
  });
  scheduleRead();
  updateSelection();
  if (follow) scroller.scrollTop = scroller.scrollHeight;
  else if (anchor && nodes.has(anchor.dataset.id)) scroller.scrollTop += nodes.get(anchor.dataset.id).getBoundingClientRect().top - offset;
  renderWritingMessages();
}

function chatName(chat) {
  return chat.name || chat.members.split(', ').find(name => name !== currentUser?.username) || chat.members;
}

function renderChats() {
  const query = searchKey(search.value.trim());
  const matches = chats.filter(chat => searchKey(chatName(chat)).includes(query));
  chatList.replaceChildren(...matches.map(chat => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    const avatar = document.createElement('span');
    const name = document.createElement('span');
    name.className = 'chat-name';
    name.textContent = chatName(chat);
    avatar.className = 'avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = initials(name.textContent);
    button.type = 'button';
    button.dataset.chatId = chat.id;
    if (chat.id === selected?.id) button.setAttribute('aria-current', 'true');
    button.append(avatar, name);
    if (chat.last_message_at) {
      const time = document.createElement('time');
      const date = new Date(chat.last_message_at);
      time.dateTime = chat.last_message_at;
      time.title = date.toLocaleString('tr-TR');
      time.textContent = date.toDateString() === new Date().toDateString() ? timeFormat.format(date) : date.toLocaleDateString('tr-TR');
      button.append(time);
    }
    button.onclick = () => {
      const hash = `#chats/${chat.id}`;
      if (location.hash !== hash) location.hash = hash;
      else if (!joined && !loading && socket?.connected) void joinSelected();
    };
    const remove = document.createElement('button');
    remove.className = 'remove-chat';
    remove.type = 'button';
    remove.title = 'Sohbeti sil';
    remove.setAttribute('aria-label', chatName(chat) + ' sohbetini sil');
    remove.innerHTML = '<svg aria-hidden="true"><use href="#i-trash"/></svg>';
    remove.onclick = () => confirmDeletion(chat);
    li.append(button, remove);
    return li;
  }));
  listState.textContent = listMessage || (matches.length ? '' : query ? 'Aramanızla eşleşen sohbet yok.' : 'Henüz sohbet yok. Kişilerden bir sohbet başlatın.');
  listState.hidden = !listState.textContent;
}

async function loadChats() {
  const request = ++listRequest;
  listMessage = chats.length ? '' : 'Sohbetler yükleniyor…';
  listState.textContent = listMessage;
  listState.hidden = !listMessage;
  try {
    const data = await api('/conversations');
    if (request !== listRequest) return;
    chats = data.conversations;
    if (selected && !chats.some(chat => chat.id === selected.id)) {
      const closedId = selected.id;
      selectChat(null);
      if (workspaceRoute?.id === closedId) location.hash = 'chats';
    }
    listMessage = '';
  } catch (err) {
    if (request === listRequest) listMessage = 'Sohbetler alınamadı. Listeyi yeniden yükleyin.';
    throw err;
  } finally {
    if (request === listRequest) {
      renderChats();
      syncRoute();
    }
  }
}

async function loadHistory({ before = null, reconnect = false } = {}) {
  const token = generation;
  const conversationId = selected.id;
  const ring = keyring, readiness = keyReady;
  loading = true;
  older.disabled = writingOlder.disabled = true;
  setChatState('Mesajlar yükleniyor…');
  try {
    let cursor = before;
    const stale = reconnect ? new Set(rendered.keys()) : new Set();
    const oldest = stale.size ? [...stale].reduce((a,b) => BigInt(a) < BigInt(b) ? a : b) : null;
    let page;
    const batch = [];
    do {
      page = await api(`/conversations/${conversationId}/messages${cursor ? `?before=${cursor}` : ''}`);
      if (token !== generation) return;
      for (const message of page.messages) stale.delete(message.id);
      batch.push(...page.messages);
      cursor = page.nextBefore;
    } while (oldest && cursor && BigInt(cursor) > BigInt(oldest));

    const decoded = await Promise.all(batch.map(message => decode(message, ring, readiness)));
    if (token !== generation) return;
    for (const message of decoded) merge(message);
    for (const id of stale) dispose(id);
    nextBefore = cursor;
    historyLoaded = true;
    setChatState(rendered.size ? '' : 'Henüz mesaj yok. İlk mesajı yazın.');
    renderMessages(before ? 'anchor' : reconnect ? 'follow' : 'bottom');
  } finally {
    if (token === generation) {
      loading = false;
      older.disabled = writingOlder.disabled = false;
      updateComposer();
    }
  }
}

async function joinSelected(reconnect = false) {
  const token = ++generation;
  joined = false;
  loading = true;
  updateComposer();
  setChatState('Mesajlar yükleniyor…');
  try {
    await emit('join', { conversationId: selected.id });
    if (token !== generation) return;
    await loadHistory({ reconnect });
    if (token === generation) { joined = true; scheduleRead(); }
  } catch {
    if (token === generation) setChatState('Sohbet yüklenemedi. Sohbeti yeniden seçin.');
  } finally {
    if (token === generation) {
      loading = false;
      updateComposer();
    }
  }
}

function displayChat() {
  document.querySelector('#chat-empty').hidden = Boolean(selected);
  document.querySelector('#chat-body').hidden = !selected;
  const name = selected ? chatName(selected) : 'Naber';
  const avatar = document.querySelector('#chat-avatar');
  document.querySelector('#chat-title').textContent = name;
  avatar.hidden = !selected;
  avatar.textContent = selected ? initials(name) : '';
  const writingLink = document.querySelector('#show-writing');
  writingLink.hidden = !selected;
  writingLink.href = selected ? `#writing/${selected.id}` : '#chats';
}

function selectChat(chat) {
  if (chat?.id === selected?.id) return;
  if (selected) emit('typing', { conversationId: selected.id, active: false }).catch(() => {});
  generation++;
  joined = loading = historyLoaded = false;
  selected = chat;
  selecting = false;
  picked.clear();
  pending = nextBefore = null;
  messageBox.value = '';
  resetMessages();
  removed.clear();
  deleteDialog.close('cancel');
  writers.clear();
  showWriters();
  setChatState('');
  displayChat();
  renderChats();
  renderMessages();
  updateComposer();
  if (selected && socket?.connected) void joinSelected();
}

const keyState = document.querySelector('#key-state');
const keySummary = document.querySelector('#key-summary');
const memberPrints = document.querySelector('#member-prints');
let checkedRoute, checkVersion = 0;

async function checkPageKeys(force = false) {
  const route = workspaceRoute, ring = keyring;
  if (!force && checkedRoute === route) return;
  const version = ++checkVersion;
  checkedRoute = null;
  keyState.hidden = verifyKeys.hidden = memberPrints.hidden = true;
  memberPrints.open = false;
  memberPrints.querySelector('pre').textContent = keySummary.textContent = '';
  if (!ring || !route?.id || !chats.some(chat=>chat.id===route.id)) return;
  checkedRoute = route;
  const current = () => version === checkVersion && route === workspaceRoute && ring === keyring;
  const security = route.name === 'security';
  const label = security ? keySummary : keyState;
  keyState.hidden = route.name !== 'chats';
  keyState.href = '#security/'+route.id;
  label.dataset.warning = 'false';
  label.textContent = 'Anahtarlar kontrol ediliyor…';
  try {
    await keyReady;
    if (!current()) return;
    if (!ready) throw new Error('Hesap anahtarına bu tarayıcıdan erişilemiyor.');
    const keys = await ring.recipients(route.id);
    if (!current()) return;
    label.textContent = security ? 'Anahtarlar hazır. Onay gerekmiyor.' : 'Uçtan uca şifreli';
    label.title = label.textContent;
    if (security) {
      const prints = await Promise.all(keys.map(async k => k.username+' (v'+k.key_version+')\n'+await fingerprint(k.public_key)));
      if (!current()) return;
      memberPrints.querySelector('pre').textContent = prints.join('\n\n');
      memberPrints.hidden = false;
    }
  } catch (err) {
    if (!current()) return;
    const changed = err.code === 'KEY_CHANGED';
    label.dataset.warning = 'true';
    label.title = err.message;
    label.textContent = security ? err.message : changed ? 'Üye anahtarı değişti' : 'Anahtarlar hazır değil';
    verifyKeys.hidden = !security || !changed;
  }
}

function updateSecurity(route, chat) {
  if (securityRoute !== route) {
    securityRoute = route;
    securityOperation = null;
    securityStatus.textContent = '';
    fingerprintOutput.hidden = true;
    fingerprintOutput.textContent = '';
  }
  securityChat = chat;
  securitySelect.replaceChildren(new Option('Sohbet seçin', ''), ...chats.map(item => new Option(chatName(item), item.id)));
  securitySelect.value = chat?.id ?? '';
  document.querySelector('#security-conversation').textContent = chat
    ? `${chatName(chat)} sohbetindeki üyelerin parmak izlerini karşılaştırın.`
    : route.id ? 'Sohbet bilgisi bekleniyor veya bu sohbet erişilebilir değil.' : 'Doğrulamak istediğiniz sohbeti seçin.';
  verifyKeys.disabled = !chat || Boolean(securityOperation);
  ownKey.disabled = resetKey.disabled = Boolean(securityOperation);
}

function syncRoute() {
  if (!workspaceRoute || !keyring) return;
  const route = workspaceRoute;
  const { name, id } = route;
  const chat = id && chats.find(item => item.id === id);
  if (name === 'chats') selectChat(chat || null);
  if (name === 'writing' && chat) selectChat(chat);

  const writingChat = name === 'writing' && chat;
  const nextWritingRoute = writingChat ? route : null;
  if (writingRoute !== nextWritingRoute) {
    writingRoute = nextWritingRoute;
    setWritingContext(writingChat ? { conversationId: id, ring: keyring, messages: rendered, api } : null);
  }
  writingOlder.hidden = !writingChat || !nextBefore;
  if (name === 'writing') {
    document.querySelector('#writing-conversation').textContent = writingChat ? chatName(chat) : '';
    document.querySelector('#writing-back').href = writingChat ? `#chats/${id}` : '#chats';
    if (!writingChat) writingHistory.textContent = 'Sohbet bilgisi bekleniyor veya bu sohbet erişilebilir değil.';
    else writingHistory.textContent = chatState.textContent;
  }
  if (name === 'chats' && id && !chat) {
    document.querySelector('#chat-empty h2').textContent = 'Sohbet bekleniyor';
    document.querySelector('#chat-empty p').textContent = 'Sohbet erişilemiyorsa listeyi yenileyin.';
  } else {
    document.querySelector('#chat-empty h2').textContent = 'Kimler var?';
    document.querySelector('#chat-empty p').textContent = 'Listeden bir sohbet seç ya da yeni birine yaz.';
  }
  document.querySelector('#show-security').href = selected ? `#security/${selected.id}` : '#security';
  if (name === 'security') updateSecurity(route, chat);
  else if (securityRoute) {
    securityRoute = securityChat = securityOperation = null;
    securityStatus.textContent = fingerprintOutput.textContent = '';
    fingerprintOutput.hidden = true;
  }
  void checkPageKeys();
  if (id && !chat && requestedRoute !== route) {
    requestedRoute = route;
    void loadChats().catch(() => {});
  }
}

window.addEventListener('workspace-route', () => {
  closeActions();
  document.querySelector('#analysis-info').close();
  scheduleRead();
  if (selecting && workspaceRoute?.name !== 'chats') setSelecting(false);
  syncRoute();
});

window.addEventListener('account-change', event => {
  const ring = event.detail ? new Keyring(event.detail.id, api) : null;
  keyring = ring;
  checkedRoute = null;
  checkVersion++;
  keyState.hidden = memberPrints.hidden = verifyKeys.hidden = true;
  keySummary.textContent = memberPrints.querySelector('pre').textContent = '';
  loadPreferences(ring?.userId);
  ready = false;
  keyReady = ring ? ring.initialize().then(() => {
    if (keyring === ring) { ready = true; updateComposer(); }
  }).catch(err => { if (keyring === ring) showError(err.message); }) : Promise.resolve();

  const previous = socket;
  socket = null;
  previous?.disconnect();
  generation++;
  listRequest++;
  selected = pending = nextBefore = null;
  selecting = false;
  picked.clear();
  updateSelection();
  joined = loading = historyLoaded = false;
  resetMessages();
  removed.clear();
  deleteDialog.close('cancel');
  messagesNode.replaceChildren();
  writers.clear();
  showWriters();
  setChatState('');
  chats = [];
  search.value = messageBox.value = '';
  listMessage = 'Sohbetler yükleniyor…';
  older.hidden = true;

  writingRoute = securityRoute = securityOperation = securityChat = requestedRoute = null;
  setWritingContext(null);
  writingOlder.hidden = fingerprintOutput.hidden = true;
  writingHistory.textContent = securityStatus.textContent = fingerprintOutput.textContent = '';
  document.querySelector('#security-conversation').textContent = '';
  document.querySelector('#writing-conversation').textContent = '';
  document.querySelector('#writing-back').href = '#chats';
  document.querySelector('#show-security').href = '#security';
  securitySelect.replaceChildren();
  displayChat();
  renderChats();
  updateComposer();
  if (!ring) return;

  const connection = socket = io();
  connectionStatus.textContent = 'Anlık bağlantı kuruluyor…';
  connection.on('connect', () => {
    connectionStatus.textContent = 'Anlık bağlantı açık.';
    checkedRoute = null;
    void loadChats().catch(() => {});
    if (selected) void joinSelected(historyLoaded && rendered.size > 0);
  });
  connection.on('disconnect', reason => {
    if (socket !== connection) return;
    writers.clear();
    showWriters();
    connectionStatus.textContent = 'Bağlantı kesildi. Yeniden bağlanılıyor…';
    updateComposer();
    if (reason === 'io server disconnect') {
      connectionStatus.textContent = 'Bağlantı kesildi. Yenileme düğmesiyle yeniden bağlanın.';
      void api('/auth/me').catch(() => {});
    }
  });
  connection.on('connect_error', () => {
    connectionStatus.textContent = 'Sohbet bağlantısı kurulamadı. Yenileme düğmesiyle tekrar deneyin.';
    updateComposer();
    if (!connection.active) void api('/auth/me').catch(() => {});
  });
  connection.on('refreshChats', () => {
    if (socket === connection) void loadChats().catch(() => {});
  });
  connection.on('messageDeleted', ({conversationId, messageId}) => removeMessages({conversationId,messageIds:[messageId]}));
  connection.on('messagesDeleted', removeMessages);
  function removeMessages({ conversationId, messageIds }) {
    if (socket !== connection) return;
    if (selected?.id === conversationId) {
      for (const messageId of messageIds) {
        removed.add(messageId);
        dispose(messageId);
      }
      renderMessages('anchor');
      if (!rendered.size) setChatState(nextBefore ? '' : 'Henüz mesaj yok. İlk mesajı yazın.');
    }
    void loadChats().catch(() => {});
  }
  connection.on('messageState', state => {
    if (connection !== socket || selected?.id !== state.conversation_id || removed.has(state.id)) return;
    const m = rendered.get(state.id);
    if (states.get(state.id)?.state_version >= state.state_version || m?.state_version >= state.state_version) return;
    states.set(state.id,state);
    if (!m || m.revision !== state.revision) return;
    Object.assign(m,state);
    const row = messagesNode.querySelector('[data-id="'+state.id+'"]');
    if (row && !selecting) {
      const footer = row.querySelector('footer');
      const time = footer.querySelector('time'), remove = footer.querySelector('.delete-message');
      footer.replaceChildren();
      decorate(footer,m,ring,selected.members.split(', ').length,false,emit,showError,api);
      footer.append(time);
      if (remove) footer.append(remove);
    }
  });
  connection.on('message', message => {
    void receive(message);
    if (message.revision) return;
    const chat = chats.find(chat => chat.id === message.conversation_id);
    if (chat && (!chat.last_message_at || new Date(message.created_at) > new Date(chat.last_message_at))) {
      chat.last_message_at = message.created_at;
      const time = [...chatList.querySelectorAll('button')].find(button => button.dataset.chatId === chat.id);
      if (time !== document.activeElement) renderChats();
    }
  });
  connection.on('typing', data => {
    if (data.conversationId !== selected?.id) return;
    if (data.active) writers.set(data.userId, data.username);
    else writers.delete(data.userId);
    showWriters();
  });
});

window.addEventListener('pageshow',event=>{ if (event.persisted) void checkPageKeys(true); });
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && keyring && workspaceRoute?.id) void checkPageKeys(true);
});
search.oninput = renderChats;
chatRefresh.onclick = () => {
  if (socket && !socket.connected) socket.connect();
  void loadChats().catch(() => {});
};
document.querySelector('#back-to-chats').onclick = () => { location.hash = 'chats'; };
older.onclick = writingOlder.onclick = async () => {
  if (loading || !nextBefore) return;
  const token = generation;
  try { await loadHistory({ before: nextBefore }); }
  catch { if (token === generation) setChatState('Geçmiş yüklenemedi. Yeniden deneyin.'); }
};
messageBox.onkeydown = event => {
  if (!preferences().enter || event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!sendButton.disabled) messageForm.requestSubmit();
};
document.querySelector('#share-typing').addEventListener('change', () => {
  if (selected && !preferences().typing) emit('typing', {conversationId: selected.id, active:false}).catch(() => {});
});
messageBox.oninput = () => {
  pending = null;
  if (selected && preferences().typing) emit('typing', { conversationId: selected.id, active: Boolean(messageBox.value.trim()) }).catch(() => {});
};
messageForm.onsubmit = async event => {
  event.preventDefault();
  const content = messageBox.value;
  if (!content.trim() || content.length > 1000) {
    showError('Mesaj 1–1000 karakter olmalı.');
    return;
  }
  const token = generation, conversationId = selected?.id, ring = keyring;
  if (sendButton.disabled || !ring || !conversationId) return;
  sending = true;
  messageBox.readOnly = true;
  updateComposer();
  try {
    // Recheck the directory on retry so identity changes still stop sending.
    const recipients = await ring.recipients(conversationId);
    if (token !== generation) return;
    if (!pending) {
      const clientId = crypto.randomUUID();
      const packet = await encryptMessage(content, conversationId, ring.userId, clientId, recipients);
      if (token !== generation) return;
      pending = { conversationId, packet, clientId };
    }
    const outgoing = pending;
    const result = await emit('message', outgoing);
    await receive(result.message);
    const chat = chats.find(chat => chat.id === conversationId);
    if (ring === keyring && chat) {
      chat.last_message_at = result.message.created_at;
      renderChats();
    }
    if (pending === outgoing) {
      messageBox.value = '';
      pending = null;
    }
  } catch (err) {
    if (token === generation) {
      if (err.code === 'KEY_CHANGED') void checkPageKeys(true);
      showError(err.message);
    }
  } finally {
    sending = false;
    messageBox.readOnly = false;
    updateComposer();
  }
};

securitySelect.onchange = () => {
  location.hash = securitySelect.value ? `security/${securitySelect.value}` : 'security';
};

async function runSecurity(action) {
  if (!keyring || securityOperation) return;
  const ring = keyring;
  const token = securityOperation = {};
  const isActive = () => securityOperation === token;
  updateSecurity(securityRoute, securityChat);
  securityStatus.dataset.tone = '';
  securityStatus.textContent = 'İşlem sürüyor…';
  try {
    const message = await action(ring, isActive);
    if (isActive()) {
      securityStatus.textContent = message;
      securityStatus.dataset.tone = 'success';
    }
  } catch (err) {
    if (isActive()) {
      securityStatus.textContent = err.message;
      securityStatus.dataset.tone = 'error';
    }
  } finally {
    if (isActive()) {
      securityOperation = null;
      updateSecurity(securityRoute, securityChat);
    }
  }
}

verifyKeys.onclick = () => {
  const chat = securityChat;
  if (!chat) return;
  return runSecurity(async ring => {
    await ring.recipients(chat.id, true);
    if (ring === keyring) void checkPageKeys(true);
    return 'Üye anahtarları bu tarayıcıda onaylandı.';
  });
};
ownKey.onclick = () => runSecurity(async (ring, isActive) => {
  const fingerprint = await ring.ownFingerprint();
  if (isActive()) {
    fingerprintOutput.textContent = fingerprint;
    fingerprintOutput.hidden = false;
  }
  return 'Parmak iziniz gösteriliyor.';
});
resetKey.onclick = () => runSecurity(async (ring, isActive) => {
  if (isActive()) fingerprintOutput.hidden = true;
  await ring.initialize(true);
  await ring.initialize();
  if (keyring === ring) { ready = true; pending = null; updateComposer(); void checkPageKeys(true); }
  return 'Güncel anahtar bu tarayıcıda hazır.';
});

// Account lookup may have finished before this module and its imports loaded.
if (currentUser) {
  window.dispatchEvent(new CustomEvent('account-change', { detail: currentUser }));
  syncRoute();
}
