/* ==========================================================================
   main.js — Orquesta toda la experiencia (una sola página, sin recargas)
   --------------------------------------------------------------------------
   Flujo:
     apertura → mezcla (agitar) → transición → carta → gran pregunta → sí
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Ajustes                                                            */
  /* ------------------------------------------------------------------ */
  var CONFIG = {
    // URL del backend (Cloudflare Worker) que guarda la respuesta y avisa por
    // Discord. Ejemplo: 'https://parami-answers.TU-SUBDOMINIO.workers.dev'
    // Si lo dejas vacío, la experiencia funciona igual: solo no se envía aviso.
    answerEndpoint: 'https://parami-answers.hombrecarovhombre.workers.dev',

    progressPerShake: 0.085,  // avance por sacudida (≈9-11 sacudidas para el 100%)
    progressPerTap: 0.1       // avance por toque (alternativa táctil)
  };

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                         */
  /* ------------------------------------------------------------------ */
  var global = window;

  function $(sel) { return document.querySelector(sel); }
  function rand(a, b) { return a + Math.random() * (b - a); }

  function vibrate(pattern) {
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (err) { /* sin vibración */ }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Elementos                                                          */
  /* ------------------------------------------------------------------ */
  var app = $('#app');

  var screens = {
    intro: $('#screen-intro'),
    mix: $('#screen-mix'),
    reveal: $('#screen-reveal'),
    letter: $('#screen-letter'),
    question: $('#screen-question'),
    yes: $('#screen-yes')
  };

  var flash = $('#flash');
  var progressFill = $('#progress-fill');
  var progressPct = $('#progress-pct');
  var mixAction = $('#mix-action');
  var mixHint = $('#mix-hint');
  var mixCount = $('#mix-count');
  var btnTapMix = $('#btn-tap-mix');
  var btnStart = $('#btn-start');
  var btnStartLabel = btnStart ? btnStart.querySelector('span') : null;
  var btnAudio = $('#audio-toggle');
  var audioLabel = $('#audio-label');
  var answerNote = $('#answer-note');
  var qName = $('#q-name');
  var qLead = $('#q-lead');
  var qFinal = $('#q-final');

  /* ------------------------------------------------------------------ */
  /* Estado                                                             */
  /* ------------------------------------------------------------------ */
  var current = 'intro';
  var progress = 0;
  var shakeTotal = 0;
  var sensorOk = true;
  var finished = false;
  var letterPlayed = false;
  var questionAsked = false;
  var questionTimers = [];

  var layerEngine = new ColorLayers($('#layers'), { onComplete: onMixingComplete });
  var fx = new Effects($('#fx'));
  var ambient = new Ambient({ src: 'music.mp3', volume: 0.16 });
  var detector = new ShakeDetector({
    onShake: function (strength) { handleShake(strength); },
    onUnavailable: function () { sensorUnavailable(); }
  });

  /* ------------------------------------------------------------------ */
  /* Navegación entre escenas                                           */
  /* ------------------------------------------------------------------ */
  function go(name) {
    if (current === name) return;
    var from = screens[current];
    var to = screens[name];

    if (from) {
      from.classList.remove('is-active');
      from.classList.add('is-past');
    }
    if (to) {
      to.scrollTop = 0;
      to.classList.add('is-active');
    }
    current = name;
    if (app) app.setAttribute('data-scene', name);
  }

  /* ------------------------------------------------------------------ */
  /* 1. Cielos decorativos (estrellas y motas)                          */
  /* ------------------------------------------------------------------ */
  function buildFloatLayer(container, options) {
    if (!container) return;
    var cfg = options || {};
    var stars = cfg.stars || 0;
    var motes = cfg.motes || 0;
    var i, el;

    for (i = 0; i < stars; i++) {
      el = document.createElement('span');
      el.className = 'star';
      var size = rand(1.4, 3);
      el.style.width = size + 'px';
      el.style.height = size + 'px';
      el.style.left = rand(2, 98) + '%';
      el.style.top = rand(2, 96) + '%';
      el.style.animationDuration = rand(2.4, 5.4) + 's';
      el.style.animationDelay = -rand(0, 4.5) + 's';
      container.appendChild(el);
    }

    var glyphs = ['✦', '✧', '·', '✦', '✧'];
    for (i = 0; i < motes; i++) {
      el = document.createElement('span');
      el.className = 'floater';
      el.textContent = glyphs[(Math.random() * glyphs.length) | 0];
      el.style.left = rand(4, 92) + '%';
      el.style.fontSize = rand(9, 17) + 'px';
      el.style.animationDuration = rand(11, 19) + 's';
      el.style.animationDelay = -rand(0, 16) + 's';
      el.style.setProperty('--dx', rand(-70, 70) + 'px');
      el.style.setProperty('--rot', rand(-40, 40) + 'deg');
      container.appendChild(el);
    }
  }

  buildFloatLayer($('#reveal-sky'), { stars: 22, motes: 7 });
  buildFloatLayer($('#letter-sky'), { stars: 44, motes: 8 });
  buildFloatLayer($('#question-sky'), { stars: 28, motes: 10 });
  buildFloatLayer($('#yes-sky'), { stars: 26, motes: 12 });

  /* ------------------------------------------------------------------ */
  /* 2. Mecánica principal (agitar)                                     */
  /* ------------------------------------------------------------------ */
  var ACTIONS = [
    [0.95, 'Una más, amor'],
    [0.75, 'Ya casi se juntan'],
    [0.5, 'Mira cómo se mezclan'],
    [0.25, 'Sigue así, mi niña'],
    [0, 'Agítalo, amor']
  ];

  var HINTS = [
    [0.85, 'Un poquito más. Siento que ya va a pasar algo bonito.'],
    [0.6, 'No te detengas: los colores se están abrazando.'],
    [0.3, 'Eso, mi amor. Sigue agitando con ganas.'],
    [0, 'Muévelo de un lado a otro, con ganas.']
  ];

  function pick(list) {
    for (var i = 0; i < list.length; i++) {
      if (progress >= list[i][0]) return list[i][1];
    }
    return list[list.length - 1][1];
  }

  function updateHud() {
    var pct = Math.round(progress * 100);
    if (progressFill) progressFill.style.width = pct + '%';
    if (progressPct) progressPct.textContent = String(pct);
    if (mixCount) {
      mixCount.textContent = shakeTotal + (shakeTotal === 1 ? ' movimiento' : ' movimientos');
    }
    if (sensorOk && mixAction && mixHint) {
      mixAction.textContent = pick(ACTIONS);
      mixHint.textContent = pick(HINTS);
    }
  }

  function handleShake(strength, source) {
    if (finished) return;
    if (current !== 'mix') return;

    var gain = source === 'tap'
      ? CONFIG.progressPerTap
      : CONFIG.progressPerShake + 0.045 * Math.min(strength || 0.5, 1.6);

    progress = Math.min(1, progress + gain);
    shakeTotal++;

    layerEngine.addShake(strength || 0.5);
    layerEngine.setProgress(progress);
    updateHud();
    vibrate(source === 'tap' ? 12 : 20);

    if (progress >= 1) onMixingComplete();
  }

  function showTapButton() {
    if (btnTapMix) btnTapMix.hidden = false;
  }

  function sensorUnavailable() {
    if (sensorOk === false) return;
    sensorOk = false;
    showTapButton();
    if (mixAction) mixAction.textContent = 'Toca la pantalla';
    if (mixHint) {
      mixHint.textContent = 'Tu teléfono no me deja usar el sensor, pero puedes mezclar tocando aquí.';
    }
  }

  /* Toques como alternativa táctil */
  if (btnTapMix) {
    btnTapMix.addEventListener('click', function () { handleShake(0.6, 'tap'); });
  }

  if (screens.mix) {
    screens.mix.addEventListener('click', function (e) {
      if (e.target === btnTapMix) return;
      if (sensorOk) return;             // con sensor disponible, solo se agita
      handleShake(0.6, 'tap');
    });

    /* En computadora: un gesto rápido también mezcla */
    var swipe = { x: 0, y: 0, t: 0, last: 0 };
    screens.mix.addEventListener('pointerdown', function (e) {
      swipe.x = e.clientX;
      swipe.y = e.clientY;
      swipe.t = performance.now();
    });
    screens.mix.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch' && sensorOk) return;
      var t = performance.now();
      var dt = t - swipe.t;
      if (dt < 12) return;
      var dx = e.clientX - swipe.x;
      var dy = e.clientY - swipe.y;
      swipe.x = e.clientX;
      swipe.y = e.clientY;
      swipe.t = t;
      var speed = Math.sqrt(dx * dx + dy * dy) / (dt / 1000);
      if (speed > 1200 && t - swipe.last > 280) {
        swipe.last = t;
        handleShake(0.75);
      }
    });

    /* Bloqueamos el rebote de la página dentro de la mezcla */
    screens.mix.addEventListener('touchmove', function (e) {
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
  }

  /* ------------------------------------------------------------------ */
  /* 3. Transición al descubrimiento                                    */
  /* ------------------------------------------------------------------ */
  function onMixingComplete() {
    if (finished) return;
    finished = true;

    /* Final: los colores se juntan en un círculo y lo abren con luz */
    layerEngine.celebrate();
    vibrate([40, 70, 40, 70, 160]);
    fx.sparkles(16);

    global.setTimeout(function () {
      if (flash) flash.classList.add('is-on');
      fx.sparkles(22);
    }, 900);

    global.setTimeout(function () {
      go('reveal');
      detector.stop();
    }, 1350);

    global.setTimeout(function () {
      if (flash) flash.classList.remove('is-on');
      layerEngine.stop();
    }, 2200);
  }

  /* ------------------------------------------------------------------ */
  /* 4. La carta (lectura revelada al desplazar)                        */
  /* ------------------------------------------------------------------ */
  var paragraphs = Array.prototype.slice.call(document.querySelectorAll('#letter [data-rv]'));
  var letterEndShown = false;

  function revealLetterEnd() {
    if (letterEndShown) return;
    letterEndShown = true;
    var sign = $('#letter-sign');
    var next = $('#letter-next');
    if (sign) sign.hidden = false;
    if (next) {
      next.hidden = false;
      global.setTimeout(function () {
        next.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 150);
    }
    fx.sparkles(16);
  }

  function playLetter() {
    if (letterPlayed) return;
    letterPlayed = true;

    if (!('IntersectionObserver' in global)) {
      paragraphs.forEach(function (p) { p.classList.add('is-shown'); });
      global.setTimeout(revealLetterEnd, 600);
      return;
    }

    var last = paragraphs[paragraphs.length - 1];

    var io = new global.IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-shown');
        io.unobserve(entry.target);
        if (entry.target === last) global.setTimeout(revealLetterEnd, 750);
      });
    }, { rootMargin: '0px 0px -14% 0px', threshold: 0.12 });

    paragraphs.forEach(function (p) { io.observe(p); });

    /* Red de seguridad: nunca dejamos la carta a medias */
    global.setTimeout(function () {
      paragraphs.forEach(function (p) { p.classList.add('is-shown'); });
      revealLetterEnd();
    }, 26000);
  }

  /* ------------------------------------------------------------------ */
  /* 5. La gran pregunta (revelación por etapas)                        */
  /* ------------------------------------------------------------------ */
  function askQuestion() {
    if (questionAsked) return;
    questionAsked = true;

    go('question');
    fx.sparkles(18);

    questionTimers.push(global.setTimeout(function () {
      qName.classList.add('is-in');
    }, 750));

    questionTimers.push(global.setTimeout(function () {
      qLead.classList.add('is-in');
    }, 2500));

    questionTimers.push(global.setTimeout(function () {
      qFinal.classList.add('is-in');
      fx.floatHearts(4);
    }, 4700));
  }

  /* ------------------------------------------------------------------ */
  /* 6. La respuesta (Sí / No) → backend → Discord                       */
  /* ------------------------------------------------------------------ */
  var answered = false;

  function newEventId() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function setAnswerNote(text) {
    if (!answerNote) return;
    answerNote.textContent = text;
    answerNote.hidden = false;
  }

  /* Envía la respuesta al backend. El webhook de Discord vive SOLO allí,
     nunca en este archivo público. */
  function sendAnswer(payload) {
    if (!CONFIG.answerEndpoint) {
      return Promise.reject(new Error('Sin endpoint configurado'));
    }
    return fetch(CONFIG.answerEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json().catch(function () { return {}; });
    });
  }

  function celebrateYes() {
    go('yes');
    vibrate([30, 60, 30, 60, 200]);
    fx.rainConfetti(6);
    fx.heartStream(9);
    fx.sparkles(30);
    global.setTimeout(function () {
      fx.burstConfetti(140, { y: global.innerHeight * 0.62, power: 1.25 });
    }, 220);
    global.setTimeout(function () {
      fx.burstConfetti(90, { x: global.innerWidth * 0.22, y: global.innerHeight * 0.5, power: 0.9 });
      fx.burstConfetti(90, { x: global.innerWidth * 0.78, y: global.innerHeight * 0.5, power: 0.9 });
    }, 900);
    global.setTimeout(function () { fx.sparkles(26); }, 1500);
  }

  function answer(kind) {
    /* 8. Anti-doble-pulsación: una sola respuesta por sesión */
    if (answered) return;
    answered = true;

    questionTimers.forEach(global.clearTimeout);

    [$('#btn-yes'), $('#btn-no')].forEach(function (b) {
      if (!b) return;
      b.disabled = true;
      b.classList.add('is-locked');
    });

    /* Si el "No" ya anda suelto por la pantalla, lo quitamos de en medio */
    var escapedNo = $('#btn-no');
    if (escapedNo) escapedNo.style.display = 'none';

    vibrate(kind === 'si' ? [34, 60, 34, 60, 180] : [24, 70, 24]);

    /* 7. Fecha y hora del evento (hora del dispositivo, en ISO).
       Solo enviamos la respuesta, un identificador del evento y la marca
       de tiempo: nada de información personal. */
    var payload = {
      answer: kind,
      eventId: newEventId(),
      answeredAt: new Date().toISOString()
    };

    if (kind === 'si') {
      /* 9. Confirmación visual: la celebración */
      celebrateYes();
      sendAnswer(payload).catch(function () { /* el cariño no depende de la red */ });
      return;
    }

    /* No: confirmación escrita sobre la propia pregunta */
    var qButtons = $('#question-buttons');
    setAnswerNote('Enviando tu respuesta…');
    sendAnswer(payload).then(function () {
      if (qButtons) qButtons.hidden = true;
      setAnswerNote('Gracias por tu sinceridad. Se lo he hecho saber. ❤');
      fx.floatHearts(5);
    }).catch(function () {
      if (qButtons) qButtons.hidden = true;
      setAnswerNote('Gracias por tu sinceridad. ❤');
      fx.floatHearts(5);
    });
  }

  $('#btn-yes').addEventListener('click', function () { answer('si'); });
  $('#btn-no').addEventListener('click', function () { answer('no'); });

  /* ------------------------------------------------------------------ */
  /* El "No" se escapa: cuando intentan atraparlo, salta por la pantalla */
  /* ------------------------------------------------------------------ */
  var btnNo = $('#btn-no');
  var noEscaped = false;
  var noDodges = 0;

  function dodgeNo(ev) {
    if (!btnNo || answered || btnNo.disabled) return;
    if (ev && ev.cancelable) ev.preventDefault();

    /* Primera huida: lo sacamos del flujo y lo hacemos flotar libre */
    if (!noEscaped) {
      var start = btnNo.getBoundingClientRect();
      if (btnNo.parentNode !== document.body) document.body.appendChild(btnNo);
      btnNo.style.position = 'fixed';
      btnNo.style.left = start.left + 'px';
      btnNo.style.top = start.top + 'px';
      btnNo.style.width = start.width + 'px';
      btnNo.style.height = start.height + 'px';
      btnNo.classList.add('btn--dodging');
      noEscaped = true;
    }

    var w = btnNo.offsetWidth || 120;
    var h = btnNo.offsetHeight || 48;
    var pad = 12;
    var maxX = Math.max(pad, global.innerWidth - w - pad);
    var maxY = Math.max(pad, global.innerHeight - h - pad);

    var x = pad + Math.random() * (maxX - pad);
    var y = pad + Math.random() * (maxY - pad);

    /* Que no se quede encima del "Sí": si cae ahí, lo empujamos hacia abajo */
    var yes = $('#btn-yes');
    if (yes) {
      var yr = yes.getBoundingClientRect();
      var overlaps = x < yr.right + 20 && x + w > yr.left - 20 &&
                     y < yr.bottom + 20 && y + h > yr.top - 20;
      if (overlaps) y = Math.min(maxY, yr.bottom + 36 + Math.random() * 90);
    }

    noDodges++;
    var scale = Math.max(0.6, 1 - noDodges * 0.04);
    btnNo.style.left = x + 'px';
    btnNo.style.top = y + 'px';
    btnNo.style.transform = 'rotate(' + rand(-15, 15).toFixed(1) + 'deg) scale(' + scale.toFixed(2) + ')';

    vibrate(noDodges === 1 ? 22 : 12);
  }

  ['mouseenter', 'pointerdown'].forEach(function (type) {
    btnNo.addEventListener(type, dodgeNo);
  });
  btnNo.addEventListener('touchstart', dodgeNo, { passive: false });

  /* ------------------------------------------------------------------ */
  /* 7. Música ambiental                                                */
  /* ------------------------------------------------------------------ */
  btnAudio.addEventListener('click', function () {
    btnAudio.classList.remove('is-hinting');
    ambient.toggle().then(function (playing) {
      btnAudio.classList.toggle('is-playing', playing);
      btnAudio.setAttribute('aria-pressed', String(playing));
      btnAudio.setAttribute('aria-label', playing ? 'Pausar la música' : 'Activar la música');
      if (audioLabel) audioLabel.textContent = playing ? 'Sonando' : 'Música';
    });
  });

  /* ------------------------------------------------------------------ */
  /* 8. Arranque                                                        */
  /* ------------------------------------------------------------------ */
  btnStart.addEventListener('click', function () {
    btnStart.disabled = true;
    btnStart.style.opacity = '0.55';
    if (btnStartLabel) btnStartLabel.textContent = 'Listo';

    var begin = function (granted) {
      sensorOk = granted;
      go('mix');
      layerEngine.setProgress(progress);
      layerEngine.start();
      updateHud();
      detector.start();

      if (!granted) sensorUnavailable();

      /* Si en 12 s no avanzó nada, ofrecemos la alternativa táctil */
      global.setTimeout(function () {
        if (!finished && progress < 0.3) showTapButton();
      }, 12000);

      /* Pista discreta de que hay música disponible */
      global.setTimeout(function () {
        if (!ambient.playing) btnAudio.classList.add('is-hinting');
      }, 4200);
    };

    if (detector.needsPermission()) {
      detector.requestPermission().then(function (granted) {
        begin(granted);
      });
      return;
    }

    begin(detector.supported);
  });

  $('#btn-discover').addEventListener('click', function () {
    go('letter');
    playLetter();
  });

  $('#btn-to-question').addEventListener('click', askQuestion);

  /* ------------------------------------------------------------------ */
  /* 9. Eventos globales                                                */
  /* ------------------------------------------------------------------ */
  var resizeTimer = 0;
  global.addEventListener('resize', function () {
    if (resizeTimer) global.clearTimeout(resizeTimer);
    resizeTimer = global.setTimeout(function () {
      layerEngine.resize();
      fx.resize();
    }, 140);
  });

  global.addEventListener('orientationchange', function () {
    global.setTimeout(function () {
      layerEngine.resize();
      fx.resize();
    }, 260);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      layerEngine.stop();
      fx.stop();
      detector.stop();
      return;
    }
    if (current === 'intro' || current === 'mix') layerEngine.start();
    if (current === 'mix' && !finished) detector.start();
  });

  /* Los colores acompañan desde la apertura: la experiencia empieza viva */
  layerEngine.start();
  updateHud();
})();
