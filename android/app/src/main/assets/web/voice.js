// Голос: два движка — онлайн (распознавание браузера) и офлайн (Vosk внутри DiceScore.exe).
// Режим «авто» сам переключается: есть интернет — онлайн, нет или онлайн сломался — офлайн.
// Можно выбрать микрофон; уровень звука отдаётся наружу, чтобы экран показывал реакцию на голос.
const Voice = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const hasSR = !!SR;
  const hasServer = /^https?:$/.test(location.protocol);

  let mode = 'auto';
  let engine = null;          // 'online' | 'offline' | null
  let listening = false;
  let note = '';
  let grammar = [];
  let deviceId = '';          // '' — системный по умолчанию
  let onlineBrokenUntil = 0;
  let cb = { text: () => {}, partial: () => {}, state: () => {}, level: () => {} };

  // В приложении на Android речевой движок может не знать русский: сообщаем сразу,
  // иначе человеку кажется, что озвучка просто сломалась.
  let ttsNote = '';
  let apkModel = null;
  // Приложение на Android присылает события сразу после запуска страницы — поэтому все
  // обработчики заводим заранее, а не в момент нажатия «Слушать».
  if (window.AndroidBridge && window.AndroidBridge.talk) {
    window.AndroidVoice = Object.assign(window.AndroidVoice || {}, {
      onTts: (ok) => { ttsNote = ok ? '' : 'нет русского голоса для озвучки'; cb.state({ listening, engine, mode, note: note || ttsNote, hasSR, hasServer, deviceId }); },
      onModel: (ok) => { apkModel = ok; if (!ok) setState('в приложении нет модели распознавания'); else if (!listening) setState('модель готова'); },
      onState: () => { }, onPartial: () => { }, onText: () => { }, onError: () => { }
    });
  }
  let sr = null, srRestart = null;
  let ws = null, wsRetry = null, actx = null, mic = null, node = null, srcNode = null, analyser = null;
  let meterTimer = null, testWs = null, realCb = null;

  function setState(n) { note = n || ''; cb.state({ listening, engine, mode, note, hasSR, hasServer, deviceId }); }

  function pick() {
    if (window.AndroidBridge && window.AndroidBridge.startVoice) return 'offline'; // в APK свой движок
    if (mode === 'online') return hasSR ? 'online' : 'offline';
    if (mode === 'offline') return 'offline';
    if (!navigator.onLine) return 'offline';
    if (hasSR && Date.now() > onlineBrokenUntil) return 'online';
    return hasServer ? 'offline' : (hasSR ? 'online' : null);
  }

  function normalizeWords(words) {
    const set = new Set();
    (words || []).forEach(w => RU.norm(w).split(' ').filter(Boolean).forEach(x => set.add(x)));
    set.add('[unk]');
    return Array.from(set);
  }

  async function devices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter(d => d.kind === 'audioinput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || ('Микрофон ' + (i + 1)) }));
    } catch (e) { return []; }
  }

  // ---------- общий захват микрофона ----------
  async function openMic(onFailed) {
    if (actx) return true;
    const base = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const tryList = deviceId ? [{ ...base, deviceId: { exact: deviceId } }, base] : [base];
    for (const constraints of tryList) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: constraints });
        break;
      } catch (e) {
        if (constraints !== tryList[tryList.length - 1]) continue;
        if (onFailed) onFailed(e);
        return false;
      }
    }
    if (!mic) { if (onFailed) onFailed(new Error('микрофон не открылся')); return false; }
    actx = new (window.AudioContext || window.webkitAudioContext)();
    srcNode = actx.createMediaStreamSource(mic);
    analyser = actx.createAnalyser();
    analyser.fftSize = 1024;
    srcNode.connect(analyser);
    startMeter();
    return true;
  }

  function startMeter() {
    const buf = new Uint8Array(analyser.fftSize);
    const tick = () => {
      if (!analyser) return;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
      cb.level(Math.min(1, Math.sqrt(sum / buf.length) * 3.2));
      meterTimer = requestAnimationFrame(tick);
    };
    cancel();
    meterTimer = requestAnimationFrame(tick);
  }
  function cancel() { if (meterTimer) { cancelAnimationFrame(meterTimer); meterTimer = null; } }

  function closeMic() {
    cancel();
    try { node && node.disconnect(); } catch (e) { }
    try { srcNode && srcNode.disconnect(); } catch (e) { }
    try { analyser && analyser.disconnect(); } catch (e) { }
    try { mic && mic.getTracks().forEach(t => t.stop()); } catch (e) { }
    try { actx && actx.close(); } catch (e) { }
    node = srcNode = mic = actx = analyser = null;
    cb.level(0);
  }

  // ---------- онлайн ----------
  function startOnline() {
    sr = new SR();
    sr.lang = 'ru-RU';
    sr.continuous = true;
    sr.interimResults = true;
    sr.maxAlternatives = 1;
    sr.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const t = (r[0] && r[0].transcript || '').trim();
        if (r.isFinal) { if (t) cb.text(t); } else interim += t + ' ';
      }
      if (interim) cb.partial(interim.trim());
    };
    sr.onerror = (e) => {
      const err = e.error;
      if (err === 'network' || err === 'service-not-allowed') {
        onlineBrokenUntil = Date.now() + 120000;
        stopEngine();
        if (listening) { engine = 'offline'; startEngine('онлайн-распознавание недоступно, перешёл на офлайн'); }
        return;
      }
      if (err === 'not-allowed') {
        listening = false; stopEngine(); setState('браузер запретил микрофон — разреши его в настройках сайта'); return;
      }
      if (err === 'audio-capture') {
        listening = false; stopEngine(); setState('микрофон не найден — выбери другой в настройках'); return;
      }
    };
    sr.onend = () => {
      if (!listening || engine !== 'online') return;
      clearTimeout(srRestart);
      srRestart = setTimeout(() => { try { sr.start(); } catch (e) { /* уже запущен */ } }, 350);
    };
    try { sr.start(); } catch (e) { /* повторный старт */ }
    openMic((e) => setState('открыть микрофон не вышло: ' + (e && e.name || e)));   // только для индикатора уровня
  }

  // ---------- офлайн (Vosk) ----------
  // ---------- офлайн прямо в приложении на Android (Vosk внутри APK) ----------
  function startApk(why) {
    window.AndroidVoice = Object.assign(window.AndroidVoice || {}, {
      onModel: (ok) => setState(ok ? (why || 'слушаю') : 'в приложении не нашлось модели распознавания'),
      onState: (on) => { if (on) setState('слушаю'); },
      onNote: (m) => setState(m || ''),
      onPartial: (t) => { if (t) cb.partial(t); },
      onText: (t) => { const s = (t || '').trim(); if (s) cb.text(s); },
      onError: (m) => setState(m || 'микрофон недоступен')
    });
    try {
      window.AndroidBridge.startVoice(JSON.stringify(normalizeWords(grammar)));
      setState(why || 'слушаю (офлайн, в приложении)');
    } catch (e) { setState('не удалось включить микрофон: ' + (e && e.message || e)); }
  }

  function startOffline(why) {
    if (window.AndroidBridge && window.AndroidBridge.startVoice) { startApk(why); return; }
    if (!hasServer) { setState('офлайн-движок доступен только при запуске через DiceScore.exe'); return; }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(proto + '://' + location.host + '/ws');
    ws.binaryType = 'arraybuffer';
    ws.onopen = async () => {
      ws.send(JSON.stringify({ type: 'start', rate: 16000, grammar: normalizeWords(grammar) }));
      const ok = await openMic((e) => setState('нет доступа к микрофону: ' + (e && e.message || e)));
      if (!ok) return;
      await wireWorklet();
    };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'partial') cb.partial(m.text || '');
      else if (m.type === 'result') { if ((m.text || '').trim()) cb.text(m.text.trim()); }
      else if (m.type === 'ready') setState(why);
      else if (m.type === 'error') setState(m.message || 'офлайн-движок не готов');
    };
    ws.onclose = () => {
      ws = null; closeMic();
      if (!listening || engine !== 'offline') return;
      if (mode === 'auto' && hasSR) { engine = 'online'; startEngine('связь с программой потеряна, пробую онлайн'); return; }
      clearTimeout(wsRetry);
      wsRetry = setTimeout(() => { if (listening && engine === 'offline') startOffline(); }, 2000);
    };
    ws.onerror = () => { /* onclose отработает следом */ };
  }

  async function wireWorklet() {
    if (!actx) return;
    if (!actx.audioWorklet) { setState('браузер не поддерживает AudioWorklet — обнови браузер'); return; }
    await actx.audioWorklet.addModule('resample.js');
    node = new AudioWorkletNode(actx, 'pcm16k');
    node.port.onmessage = (e) => { if (ws && ws.readyState === 1) ws.send(e.data); };
    srcNode.connect(node);
    node.connect(actx.destination);
  }

  function startEngine(why) {
    if (engine === 'online') startOnline();
    else if (engine === 'offline') startOffline(why);
    else { listening = false; setState('нет ни одного доступного движка распознавания'); }
    setState(why);
  }

  function stopEngine() {
    if (window.AndroidBridge && window.AndroidBridge.stopVoice) { try { window.AndroidBridge.stopVoice(); } catch (e) { } }
    clearTimeout(srRestart); clearTimeout(wsRetry);
    if (sr) { try { sr.onend = null; sr.abort(); } catch (e) { } sr = null; }
    if (ws) { try { ws.send(JSON.stringify({ type: 'stop' })); ws.close(); } catch (e) { } ws = null; }
    closeMic();
  }

  return {
    init(handlers) { cb = Object.assign(cb, handlers); },
    devices,
    async setDevice(id) {
      deviceId = id || '';
      if (listening) { stopEngine(); engine = pick(); startEngine(); }
      setState();
      return true;
    },
    setGrammar(words) {
      grammar = words || [];
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'grammar', grammar: normalizeWords(grammar) }));
    },
    setMode(m) {
      mode = m;
      if (!listening) { setState(); return; }
      const want = pick();
      if (want !== engine) { stopEngine(); engine = want; startEngine(); }
      else setState();
    },
    start() {
      if (listening) return;
      listening = true;
      engine = pick();
      startEngine();
      cb.state({ listening, engine, mode, note, hasSR, hasServer, deviceId });
    },
    stop() {
      listening = false; stopEngine(); engine = null; setState();
      cb.state({ listening, engine, mode, note, hasSR, hasServer, deviceId });
    },
    toggle() { listening ? this.stop() : this.start(); },
    // Проверка микрофона: захват + уровень + текст из Vosk, команды не выполняются.
    async test(handlers) {
      const h = handlers || {};
      realCb = cb;
      cb = { text: h.text || (() => { }), partial: h.text || (() => { }), state: () => { }, level: h.level || (() => { }) };
      const ok = await openMic(h.error);
      if (ok && hasServer) {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        testWs = new WebSocket(proto + '://' + location.host + '/ws');
        testWs.binaryType = 'arraybuffer';
        testWs.onopen = async () => {
          testWs.send(JSON.stringify({ type: 'start', rate: 16000, grammar: normalizeWords(grammar.length ? grammar : ['раз']) }));
          await wireWorkletTo(testWs);
        };
        testWs.onmessage = (ev) => {
          let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m.type === 'partial' || m.type === 'result') h.text && h.text(m.text || '');
        };
      }
      return ok;
    },
    stopTest() {
      if (testWs) { try { testWs.close(); } catch (e) { } testWs = null; }
      closeMic();
      if (realCb) { cb = realCb; realCb = null; }
    },
    get listening() { return listening; },
    info() { return { listening, engine, mode, note, hasSR, hasServer, deviceId }; }
  };

  async function wireWorkletTo(socket) {
    if (!actx || !actx.audioWorklet) return;
    await actx.audioWorklet.addModule('resample.js');
    node = new AudioWorkletNode(actx, 'pcm16k');
    node.port.onmessage = (e) => { if (socket.readyState === 1) socket.send(e.data); };
    srcNode.connect(node);
    node.connect(actx.destination);
  }
})();
