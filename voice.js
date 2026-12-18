(() => {
  'use strict';
  const button = document.getElementById('voiceRecord');
  const status = document.getElementById('voiceStatus');
  const input = document.getElementById('chatInput');
  if (!button || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return;
  const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) return;
  let recorder, timeout, recording, busy = false, section;

  const form = document.getElementById('chatForm');
  const meter = document.getElementById('voiceMeter');
  const wave = document.getElementById('voiceWave');
  const clock = document.getElementById('voiceTime');
  const send = form.querySelector('.send-button');
  const mic = button.innerHTML;
  const stop = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor"/></svg>';
  let context, frame, cancelled, sectionId;
  function showWave(stream) {
    const start = performance.now();
    const points = [];
    const ctx = wave.getContext('2d');
    let analyser, samples;
    try {
      context = new (window.AudioContext || window.webkitAudioContext)();
      analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      samples = new Float32Array(analyser.fftSize);
      context.resume().catch(()=>{});
    } catch { analyser = null; }
    let previous = 0;
    function draw(now) {
      if (now - previous > 42) {
        previous = now;
        const seconds = Math.max(0, Math.floor((now-start)/1000));
        clock.textContent = Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
        const ratio = Math.min(2,window.devicePixelRatio || 1);
        const w = wave.clientWidth, h = wave.clientHeight;
        if (wave.width !== Math.round(w*ratio) || wave.height !== Math.round(h*ratio)) {
          wave.width = Math.round(w*ratio); wave.height = Math.round(h*ratio);
        }
        let sum = 0;
        if (analyser) {
          analyser.getFloatTimeDomainData(samples);
          for (const value of samples) sum += value*value;
        }
        points.push(analyser ? Math.min(1,Math.sqrt(sum/samples.length)*8) : 0);
        if (points.length>Math.ceil(w/4)) points.shift();
        ctx.setTransform(ratio,0,0,ratio,0,0);
        ctx.clearRect(0,0,w,h);
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#007777';
        for (let x=w-3,i=points.length-1;x>=1;x-=4,i--) {
          const amp=(points[i] || 0)*(h-5)/2;
          ctx.globalAlpha = i<0 ? .25 : .5+.5*x/w;
          ctx.beginPath();ctx.moveTo(x,h/2-amp);ctx.lineTo(x,h/2+amp+.2);ctx.stroke();
        }
      }
      frame=requestAnimationFrame(draw);
    }
    frame=requestAnimationFrame(draw);
  }
  function releaseMic() {
    clearTimeout(timeout); cancelAnimationFrame(frame);
    context?.close().catch(()=>{});context=null;
    recorder?.stream.getTracks().forEach(track=>track.stop());
  }
  function discard() {
    cancelled=true;
    recording=null;
    if(recorder?.state==='recording')recorder.stop();
    releaseMic();
    announce('');
  }
  document.getElementById('voiceCancel').onclick=discard;
  window.addEventListener('pagehide',discard);
  window.addEventListener('hashchange',discard);
  window.addEventListener('tt:chat-reset',discard);
  form.addEventListener('submit',()=>announce(''));
  function refresh() {
    button.hidden = window.TT_REMOTE?.state !== 'connected' && !recorder;
    button.disabled = busy || form.hasAttribute('data-chat-closed');
    const active = recorder?.state === 'recording';
    meter.hidden = !active;
    form.classList.toggle('is-recording',active);
    input.disabled = active || form.hasAttribute('data-chat-closed');
    send.disabled = active || busy || form.hasAttribute('data-chat-closed');
    button.innerHTML = active ? stop : mic;
    const label = active ? 'Parar y transcribir' : recording ? 'Reintentar transcripción' : 'Grabar mensaje de voz';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String(active));
  }
  window.addEventListener('tt:chat-composer-change', refresh);
  function announce(message) {
    status.textContent = message;
    status.hidden = !message;
  }
  async function transcribe() {
    busy = true;
    refresh();
    announce('Transcribiendo…');
    try {
      const response = await fetch((window.TT_API_ORIGIN||'')+'/api/voice', {method:'POST', body:recording, headers:window.TT_REMOTE?.sessionHeaders?.()||{}, credentials:window.TT_API_ORIGIN?'include':'same-origin', signal:AbortSignal.timeout(50000)});
      const result = await response.json();
      if (!response.ok || !result.data?.text) throw Error();
      if (cancelled || location.hash !== section || window.TurismoTropicalChat?.getContext()?.conversation_id !== sectionId) { announce('La sección cambió. Graba el mensaje en la conversación que elijas.'); return; }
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
    if (busy || form.hasAttribute('data-chat-closed')) return;
    if (recorder?.state === 'recording') { recorder.stop(); return; }
    if (recording && section === location.hash) { await transcribe(); return; }
    recording = null;
    section = location.hash;
    cancelled=false;
    sectionId=window.TurismoTropicalChat?.getContext()?.conversation_id;
    busy = true;
    refresh();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
      if(cancelled){stream.getTracks().forEach(track=>track.stop());return;}
      recorder = new MediaRecorder(stream, {mimeType,audioBitsPerSecond:64000});
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        releaseMic();
        stream.getTracks().forEach(track => track.stop());
        recorder = null;
        if(cancelled){refresh();return;}
        recording = new Blob(chunks, {type:mimeType});
        if (!recording.size || section !== location.hash) { recording=null; announce('Grabación descartada.'); refresh(); return; }
        transcribe();
      };
      recorder.onerror=discard;
      recorder.start();
      refresh();showWave(stream);
      timeout = setTimeout(() => { if (recorder?.state === 'recording') recorder.stop(); }, 60000);
      announce('Grabando · Pulsa el cuadrado para parar y revisar.');
    } catch {
      discard();
      stream?.getTracks().forEach(track => track.stop());
      announce('Revisa el permiso del micrófono en tu navegador.');
    } finally { busy = false; refresh(); }
  };
  window.addEventListener('tt:connection-state', refresh);
  refresh();
})();
