import { encryptMessage, encryptVoice } from './crypto.js';

const picker = document.querySelector('#reactions');
const editor = document.querySelector('#editor');
const recording = document.querySelector('#recording');
const preview = recording.querySelector('audio');
const stop = recording.querySelector('#stop-recording');
const send = recording.querySelector('#send-recording');
const status = recording.querySelector('p');
const input = recording.querySelector('#mic-input');
const level = recording.querySelector('#mic-level');
const retry = recording.querySelector('#retry-recording');
let session;

function releaseMic(active) {
  clearInterval(active.timer);
  active.stream?.getTracks().forEach(track=>track.stop());
  active.output?.getTracks().forEach(track=>track.stop());
  if (active.context && active.context.state !== 'closed') void active.context.close();
  level.hidden = true;
}

async function listInputs(active) {
  const devices = await navigator.mediaDevices.enumerateDevices();
  if (active !== session) return;
  const current = active.stream.getAudioTracks()[0].getSettings().deviceId;
  const mics = devices.filter(d=>d.kind === 'audioinput' && d.deviceId);
  input.replaceChildren(new Option('Varsayılan mikrofon',''),
    ...mics.map((d,i)=>new Option(d.label || 'Mikrofon '+(i+1), d.deviceId)));
  input.value = current || '';
}

// Measure the recorded signal, without routing the microphone to the speakers.
function prepareInput(active) {
  const ctx = active.context;
  if (!ctx || ctx.state !== 'running') return active.stream;
  const source = ctx.createMediaStreamSource(active.stream);
  const boost = ctx.createGain();
  boost.gain.value = 2;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 8;
  limiter.ratio.value = 12;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 4096;
  const output = ctx.createMediaStreamDestination();
  output.channelCount = 1;
  source.connect(boost).connect(limiter).connect(analyser).connect(output);
  active.output = output.stream;
  const samples = new Float32Array(analyser.fftSize);
  level.hidden = false;
  active.measure = () => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample*sample;
    const rms = Math.sqrt(sum/samples.length);
    active.heard ||= rms > 0.002;
    level.value = Math.max(0,100 + 40*Math.log10(rms || 1e-8));
  };
  return active.output;
}

async function hasSignal(blob,active) {
  if (!active.context) return true;
  try {
    const decoded = await active.context.decodeAudioData(await blob.arrayBuffer());
    for (let channel=0;channel<decoded.numberOfChannels;channel++) {
      if (decoded.getChannelData(channel).some(sample=>Math.abs(sample)>0.004)) return true;
    }
    return false;
  } catch {
    // Some browsers support playback but cannot decode their recorder format in Web Audio.
    return !active.measure || active.heard;
  }
}

export function closeActions() {
  picker.close();
  editor.close();
  recording.close();
  cleanup();
}
for (const dialog of [picker,editor,recording]) {
  dialog.onclick = e => {
    if (e.target === dialog || e.target.matches('.cancel')) dialog.close();
  };
}

function action(label, symbol, handler) {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label',label);
  button.textContent = symbol;
  button.onclick = handler;
  return button;
}

export function decorate(meta, m, ring, count, selecting, emit, report, api) {
  const own = ring.userId === m.sender_id;
  const target = {conversationId:m.conversation_id,messageId:m.id};
  const mine = m.reactions[ring.userId];
  function react(emoji) {
    picker.close();
    emit('reaction',{...target,emoji:emoji===mine ? null : emoji}).catch(e=>report(e.message));
  }
  const reactions = Object.values(m.reactions);
  for (const emoji of new Set(reactions)) {
    const total = reactions.filter(value=>value===emoji).length;
    const chip = action(emoji===mine?'Tepkiyi kaldır':'Tepki ver',emoji+(total>1?' '+total:''),()=>react(emoji));
    chip.className = 'reaction-chip';
    chip.setAttribute('aria-pressed',emoji===mine);
    chip.disabled = selecting;
    meta.append(chip);
  }
  if (!selecting) {
    meta.append(action('Emoji tepkisi','☺',()=>{
      picker.replaceChildren(...['👍','❤️','😂','😮','😢','🙏','🔥','👎'].map(emoji=>{
        const button = action(emoji===mine?'Tepkiyi kaldır':emoji,emoji,()=>react(emoji));
        button.setAttribute('aria-pressed',emoji===mine);
        return button;
      }));
      picker.showModal();
    }));
    if (own && m.decrypted && !m.voice && m.encrypted_content) {
      meta.append(action('Mesajı düzenle','✎',()=>edit(m,ring,target,api)));
    }
  }
  if (m.edited_at) {
    const note = document.createElement('small');
    note.textContent = 'düzenlendi';
    meta.append(note);
  }
  if (own) {
    const tick = document.createElement('span');
    const read = m.readers.length >= count-1;
    tick.className = read ? 'tick read' : 'tick';
    tick.textContent = read ? '✓✓' : '✓';
    tick.title = read ? 'Okundu' : count>2 ? 'Gönderildi · '+m.readers.length+'/'+(count-1)+' okudu' : 'Gönderildi';
    tick.setAttribute('aria-label',tick.title);
    meta.append(tick);
  }
}

function edit(m, ring, target, api) {
  const form = editor.querySelector('form');
  const input = form.querySelector('textarea');
  const error = form.querySelector('p');
  const save = form.querySelector('button:last-child');
  input.value = m.content;
  error.textContent = '';
  save.disabled = false;
  editor.showModal();
  input.focus();
  form.onsubmit = async function submit(e) {
    e.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    try {
      const recipients = await ring.recipients(m.conversation_id);
      const packet = await encryptMessage(input.value,m.conversation_id,ring.userId,m.client_id,recipients);
      if (!editor.open || form.onsubmit !== submit) return;
      await api('/conversations/'+target.conversationId+'/messages/'+target.messageId,
        {revision:m.revision,packet},'PATCH');
      if (form.onsubmit === submit) editor.close();
    } catch (err) {
      if (form.onsubmit === submit) error.textContent = err.message;
    } finally { if (form.onsubmit === submit) save.disabled = false; }
  };
}

function cleanup() {
  const active = session;
  session = null;
  if (!active) return;
  releaseMic(active);
  preview.pause();
  preview.removeAttribute('src');
  if (active.url) URL.revokeObjectURL(active.url);
  send.onclick = stop.onclick = retry.onclick = null;
}
recording.onclose = () => { if (!recording.open) cleanup(); };

export async function record(conversationId,ring,emit,deviceId='') {
  cleanup();
  const active = session = {};
  status.textContent = 'Mikrofon izni bekleniyor…';
  preview.hidden = send.hidden = stop.hidden = true;
  retry.disabled = send.disabled = false;
  input.disabled = retry.hidden = true;
  level.value = 0;
  if (!recording.open) recording.showModal();
  function finish(message) {
    releaseMic(active);
    status.textContent = message;
    stop.hidden = true;
    input.disabled = false;
    retry.hidden = false;
    retry.onclick = () => record(conversationId,ring,emit,input.value);
  }
  try {
    const mimeType = ['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(type=>window.MediaRecorder?.isTypeSupported(type));
    if (!mimeType || !navigator.mediaDevices?.getUserMedia) throw new Error('Ses kaydı için localhost veya HTTPS ve desteklenen bir tarayıcı gerekir.');
    if (window.AudioContext) {
      active.context = new AudioContext();
      void active.context.resume().catch(()=>{});
    }
    await ring.recipients(conversationId);
    if (active !== session) return;
    const stream = await navigator.mediaDevices.getUserMedia({audio:{
      ...(deviceId ? {deviceId:{exact:deviceId}} : {}),
      channelCount:{ideal:1}, autoGainControl:true, noiseSuppression:false, echoCancellation:true
    }});
    if (active !== session) return stream.getTracks().forEach(track=>track.stop());
    active.stream = stream;
    void listInputs(active).catch(()=>{});
    const recorder = new MediaRecorder(prepareInput(active),{mimeType,audioBitsPerSecond:48000});
    const chunks = [];
    recorder.ondataavailable = e => chunks.push(e.data);
    recorder.onerror = () => {
      if (session !== active) return;
      active.failed = true;
      finish('Kayıt başarısız. Mikrofonunuzu kontrol edin.');
    };
    recorder.onstop = async () => {
      if (session !== active || active.failed) return;
      clearInterval(active.timer);
      stream.getTracks().forEach(track=>track.stop());
      stop.hidden = true;
      const blob = new Blob(chunks,{type:mimeType});
      if (!blob.size || blob.size >= 524288) {
        return finish('Kayıt boş veya çok büyük. Daha kısa bir kayıt deneyin.');
      }
      status.textContent = 'Kayıt kontrol ediliyor…';
      const audible = await hasSignal(blob,active);
      if (session !== active) return;
      if (!audible) return finish('Ses algılanmadı. Mikrofonun sessizde olmadığını kontrol et veya başka bir mikrofon seçip yeniden kaydet.');
      finish('Göndermeden önce dinleyebilirsin.');
      preview.src = active.url = URL.createObjectURL(blob);
      preview.hidden = send.hidden = false;
      preview.onerror = () => {
        if (session !== active) return;
        send.hidden = true;
        status.textContent = 'Kayıt oynatılamadı. Yeniden kaydetmeyi dene.';
      };
      const clientId = crypto.randomUUID();
      let packet;
      send.onclick = async () => {
        retry.disabled = send.disabled = true;
        status.textContent = 'Gönderiliyor…';
        try {
          const recipients = await ring.recipients(conversationId);
          packet ??= await encryptVoice(blob,conversationId,ring.userId,clientId,recipients);
          if (session !== active) return;
          await emit('message',{conversationId,clientId,packet,voice:true});
          if (session === active) recording.close();
        } catch (err) {
          if (session === active) { retry.disabled = send.disabled = false; status.textContent = err.message; }
        }
      };
    };
    recorder.start();
    stop.hidden = false;
    stop.onclick = () => { if (recorder.state === 'recording') recorder.stop(); };
    const start = Date.now();
    const tick = () => {
      const elapsed = Math.floor((Date.now()-start)/1000);
      active.measure?.();
      const quiet = active.measure && elapsed >= 2 && !active.heard;
      status.textContent = (quiet ? 'Ses algılanmıyor. Mikrofonu kontrol et.' : '● Kaydediliyor')+' · '+elapsed+' / 30 sn';
      if (elapsed >= 30) stop.click();
    };
    tick();
    active.timer = setInterval(tick,80);
    stream.getAudioTracks()[0].onended = () => {
      if (session === active && recorder.state === 'recording') recorder.stop();
    };
  } catch (err) {
    if (session !== active) return;
    finish(err.name === 'NotAllowedError' ? 'Mikrofon izni verilmedi.' : err.message);
  }
}
