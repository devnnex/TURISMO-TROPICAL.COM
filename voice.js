(() => {
  'use strict';
  const button = document.getElementById('voiceRecord');
  const status = document.getElementById('voiceStatus');
  const input = document.getElementById('chatInput');
  if (!button || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return;
  const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) return;
  let recorder, timeout, recording, busy = false, section;

  function refresh() {
    button.hidden = window.TT_REMOTE?.state !== 'connected';
    button.disabled = busy;
    const active = recorder?.state === 'recording';
    const label = active ? 'Terminar grabación' : recording ? 'Reintentar transcripción' : 'Grabar mensaje de voz';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String(active));
  }
  function announce(message) {
    status.textContent = message;
    status.hidden = !message;
  }
  async function transcribe() {
    busy = true;
    refresh();
    announce('Transcribiendo…');
    try {
      const response = await fetch((window.TT_API_ORIGIN||'')+'/api/voice', {method:'POST', body:recording, credentials:window.TT_API_ORIGIN?'include':'same-origin', signal:AbortSignal.timeout(50000)});
      const result = await response.json();
      if (!response.ok || !result.data?.text) throw Error();
      if (location.hash !== section) { announce('La sección cambió. Graba el mensaje en la conversación que elijas.'); return; }
      const draft = [input.value.trim(), result.data.text].filter(Boolean).join(' ');
      if (draft.length > input.maxLength) { announce('El mensaje es demasiado largo. Graba una nota más corta.'); return; }
      input.value = draft;
      input.dispatchEvent(new Event('input', {bubbles:true}));
      window.dispatchEvent(new Event('tt:voice-ready'));
      announce('Revisa el texto y toca Enviar.');
    } catch {
      announce('No pudimos transcribir. Toca el micrófono para reintentar.');
      busy = false;
      refresh();
      return;
    } finally {
      if (busy) { recording = null; busy = false; refresh(); }
    }
  }
  button.onclick = async () => {
    if (busy) return;
    if (recorder?.state === 'recording') { recorder.stop(); return; }
    if (recording && section === location.hash) { await transcribe(); return; }
    recording = null;
    section = location.hash;
    busy = true;
    refresh();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
      recorder = new MediaRecorder(stream, {mimeType,audioBitsPerSecond:64000});
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        clearTimeout(timeout);
        stream.getTracks().forEach(track => track.stop());
        recording = new Blob(chunks, {type:mimeType});
        recorder = null;
        if (!recording.size || section !== location.hash) { recording=null; announce('Grabación descartada.'); refresh(); return; }
        transcribe();
      };
      recorder.start();
      timeout = setTimeout(() => { if (recorder?.state === 'recording') recorder.stop(); }, 60000);
      announce('Grabando · Toca el micrófono para terminar (máx. 1 minuto).');
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      announce('Revisa el permiso del micrófono en tu navegador.');
    } finally { busy = false; refresh(); }
  };
  window.addEventListener('tt:connection-state', refresh);
  refresh();
})();
