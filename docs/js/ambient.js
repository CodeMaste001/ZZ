/* ==========================================================================
   ambient.js — Música ambiental opcional (con botón de activar/desactivar)
   --------------------------------------------------------------------------
   · Nunca se reproduce automáticamente: solo tras un toque del usuario.
   · Si existe un archivo "music.mp3" en la carpeta del proyecto, se usa ese.
   · Si no existe, se genera un colchón de piano/pad suave con Web Audio API,
     así la página funciona sin depender de archivos externos.
   ========================================================================== */
(function (global) {
  'use strict';

  function note(semitone) {
    return 440 * Math.pow(2, semitone / 12);
  }

  /* Progresión cálida (Fa mayor 9 → La menor 7 → Re menor 9 → Do mayor 9) */
  var CHORDS = [
    [-28, -16, -12, -9, -5, -2],
    [-24, -12, -9, -5, -2, 2],
    [-31, -19, -16, -12, -9, -5],
    [-33, -21, -17, -14, -10, -7]
  ];
  var SPARKLE = [0, 3, 5, 7, 10, 12];
  var CHORD_SECONDS = 8;

  function Ambient(options) {
    options = options || {};
    this.src = options.src || 'music.mp3';
    this.volume = options.volume === undefined ? 0.16 : options.volume;

    this.ctx = null;
    this.master = null;
    this.playing = false;
    this.mode = null;          // 'file' | 'synth'
    this.audio = null;         // <audio> cuando hay archivo
    this.timer = null;
    this.chordIndex = 0;
    this.fileProbe = null;
    this._probing = false;
  }

  /* ------------------------------------------------------------------ */
  /* Comprobamos si hay archivo de música disponible                    */
  /* ------------------------------------------------------------------ */
  Ambient.prototype.probeFile = function () {
    if (this.fileProbe) return this.fileProbe;
    var self = this;

    this.fileProbe = new Promise(function (resolve) {
      var a = new Audio();
      var done = false;
      var finish = function (ok) {
        if (done) return;
        done = true;
        if (ok) {
          a.loop = true;
          a.preload = 'auto';
          a.volume = 0;
          a.crossOrigin = 'anonymous';
          self.audio = a;
        }
        resolve(ok);
      };

      a.addEventListener('canplaythrough', function () { finish(true); }, { once: true });
      a.addEventListener('loadeddata', function () { finish(true); }, { once: true });
      a.addEventListener('error', function () { finish(false); }, { once: true });

      try {
        a.src = self.src;
        a.load();
      } catch (err) {
        finish(false);
      }
      global.setTimeout(function () { finish(false); }, 2000);
    });

    return this.fileProbe;
  };

  /* ------------------------------------------------------------------ */
  /* Grafo de sonido sintetizado                                        */
  /* ------------------------------------------------------------------ */
  Ambient.prototype._buildSynth = function () {
    var Ctor = global.AudioContext || global.webkitAudioContext;
    if (!Ctor) return false;

    var ctx = new Ctor();
    this.ctx = ctx;

    var master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    var tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 1500;
    tone.Q.value = 0.6;
    tone.connect(master);

    // pequeña reverberación con delay realimentado
    var delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.42;
    var fb = ctx.createGain();
    fb.gain.value = 0.34;
    var wet = ctx.createGain();
    wet.gain.value = 0.4;
    tone.connect(delay);
    delay.connect(fb);
    fb.connect(delay);
    delay.connect(wet);
    wet.connect(master);

    this.master = master;
    this.tone = tone;
    this.wet = wet;
    return true;
  };

  Ambient.prototype._voice = function (freq, startAt, duration, level, type) {
    var ctx = this.ctx;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();

    osc.type = type || 'sine';
    osc.frequency.value = freq;
    osc.detune.value = (Math.random() - 0.5) * 10;

    var attack = duration * 0.35;
    var release = duration * 0.5;

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(level, startAt + attack);
    gain.gain.linearRampToValueAtTime(level * 0.82, startAt + duration - release);
    gain.gain.linearRampToValueAtTime(0.0001, startAt + duration);

    osc.connect(gain);
    gain.connect(this.tone);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.1);
  };

  Ambient.prototype._playChord = function () {
    if (!this.playing || this.mode !== 'synth') return;
    var ctx = this.ctx;
    var now = ctx.currentTime + 0.05;
    var chord = CHORDS[this.chordIndex % CHORDS.length];
    this.chordIndex++;

    for (var i = 0; i < chord.length; i++) {
      var level = i === 0 ? 0.075 : 0.045;
      this._voice(note(chord[i]), now, CHORD_SECONDS * 1.15, level, i % 2 ? 'triangle' : 'sine');
    }

    // un par de notas brillantes, tipo piano lejano
    var count = 1 + ((Math.random() * 2) | 0);
    for (var s = 0; s < count; s++) {
      var semi = SPARKLE[(Math.random() * SPARKLE.length) | 0] + 12;
      this._voice(note(semi), now + 1.4 + s * 1.6, 3.2, 0.03, 'sine');
    }
  };

  /* ------------------------------------------------------------------ */
  /* Control                                                            */
  /* ------------------------------------------------------------------ */
  Ambient.prototype._startSynth = function () {
    if (!this.ctx && !this._buildSynth()) return false;
    this.mode = 'synth';

    var ctx = this.ctx;
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();

    var now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(this.volume, now + 2.4);

    this.chordIndex = 0;
    this._playChord();
    var self = this;
    this.timer = global.setInterval(function () { self._playChord(); }, CHORD_SECONDS * 1000);
    return true;
  };

  Ambient.prototype._startFile = function () {
    var self = this;
    var a = this.audio;
    this.mode = 'file';
    var target = 0.55;
    a.volume = 0;
    a.currentTime = 0;

    var p = a.play();
    var fade = function () {
      var step = function () {
        if (!self.playing || self.mode !== 'file') return;
        a.volume = Math.min(target, a.volume + 0.03);
        if (a.volume < target) global.setTimeout(step, 120);
      };
      step();
    };

    if (p && p.then) p.then(fade).catch(function () { /* el toque ya ocurrió */ });
    else fade();
    return true;
  };

  Ambient.prototype.start = function () {
    if (this.playing) return Promise.resolve(true);
    var self = this;
    this.playing = true;

    return this.probeFile().then(function (hasFile) {
      if (!self.playing) return true;
      return hasFile ? self._startFile() : self._startSynth();
    }).catch(function () {
      return self._startSynth();
    });
  };

  Ambient.prototype.stop = function () {
    this.playing = false;

    if (this.timer) {
      global.clearInterval(this.timer);
      this.timer = null;
    }

    if (this.mode === 'file' && this.audio) {
      var a = this.audio;
      var fade = function () {
        a.volume = Math.max(0, a.volume - 0.05);
        if (a.volume > 0) global.setTimeout(fade, 110);
        else a.pause();
      };
      fade();
    }

    if (this.ctx && this.master) {
      var now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 1.1);
    }
  };

  Ambient.prototype.toggle = function () {
    if (this.playing) {
      this.stop();
      return Promise.resolve(false);
    }
    return this.start().then(function () { return true; });
  };

  global.Ambient = Ambient;
})(typeof window !== 'undefined' ? window : this);
