/* ==========================================================================
   shake.js — Detección de sacudidas con DeviceMotionEvent
   --------------------------------------------------------------------------
   Objetivos:
     · Detectar sacudidas reales de teléfono y medir su intensidad.
     · Ignorar movimientos mínimos (umbral sobre aceleración lineal, es decir
       sin gravedad).
     · No contar una misma sacudida varias veces (agrupación en "sesiones"
       + tiempo de espera entre sacudidas).
     · Pedir permiso de movimiento en iOS (requiere gesto del usuario).
     · Avisar cuando el sensor no está disponible para ofrecer alternativa táctil.
   ========================================================================== */
(function (global) {
  'use strict';

  var DEFAULTS = {
    threshold: 9.5,        // m/s² de aceleración lineal para considerar movimiento
    sessionGap: 300,       // ms de calma para cerrar una sacudida
    cooldown: 230,         // ms mínimos entre dos sacudidas contadas
    maxSession: 900,       // ms máximos que dura una sacudida (evita quedarse pegada)
    hintDelay: 2600        // ms sin datos del sensor antes de avisar
  };

  function ShakeDetector(options) {
    options = options || {};
    this.threshold = options.threshold || DEFAULTS.threshold;
    this.sessionGap = options.sessionGap || DEFAULTS.sessionGap;
    this.cooldown = options.cooldown || DEFAULTS.cooldown;
    this.maxSession = options.maxSession || DEFAULTS.maxSession;
    this.hintDelay = options.hintDelay || DEFAULTS.hintDelay;

    this.onShake = options.onShake || function () {};
    this.onUnavailable = options.onUnavailable || function () {};
    this.onFirstData = options.onFirstData || function () {};

    this.supported = typeof global.DeviceMotionEvent !== 'undefined';
    this.running = false;
    this.permissionState = 'unknown'; // granted | denied | unknown

    this._session = null;
    this._lastEmit = 0;
    this._gotData = false;
    this._zeroAccelSamples = 0;
    this._gravity = { x: 0, y: 0, z: 0 };
    this._gravInit = false;
    this._hintTimer = 0;

    var self = this;
    this._handle = function (e) { self._onMotion(e); };
  }

  /** iOS 13+ exige permiso explícito dentro de un gesto del usuario. */
  ShakeDetector.prototype.needsPermission = function () {
    return this.supported &&
      typeof global.DeviceMotionEvent.requestPermission === 'function';
  };

  ShakeDetector.prototype.requestPermission = function () {
    if (!this.supported) {
      this.permissionState = 'denied';
      return Promise.resolve(false);
    }
    if (!this.needsPermission()) {
      this.permissionState = 'granted';
      return Promise.resolve(true);
    }
    var self = this;
    return global.DeviceMotionEvent.requestPermission()
      .then(function (state) {
        self.permissionState = state;
        return state === 'granted';
      })
      .catch(function () {
        self.permissionState = 'denied';
        return false;
      });
  };

  ShakeDetector.prototype.start = function () {
    if (!this.supported || this.running) return this.running;
    this.running = true;
    this._gotData = false;
    global.addEventListener('devicemotion', this._handle, { passive: true });

    var self = this;
    this._hintTimer = global.setTimeout(function () {
      if (!self._gotData) self.onUnavailable('sin-datos');
    }, this.hintDelay);

    return true;
  };

  ShakeDetector.prototype.stop = function () {
    if (!this.running) return;
    this.running = false;
    global.removeEventListener('devicemotion', this._handle);
    if (this._hintTimer) global.clearTimeout(this._hintTimer);
    this._hintTimer = 0;
    this._session = null;
  };

  /* ------------------------------------------------------------------ */
  /* Interno                                                             */
  /* ------------------------------------------------------------------ */
  ShakeDetector.prototype._linearMagnitude = function (e) {
    var acc = e.acceleration;

    if (acc && (acc.x !== null || acc.y !== null || acc.z !== null)) {
      var ax = acc.x || 0;
      var ay = acc.y || 0;
      var az = acc.z || 0;

      // Algunos Android devuelven acceleration en ceros; en ese caso usamos
      // accelerationIncludingGravity con un filtro paso alto para quitar la gravedad.
      if (ax === 0 && ay === 0 && az === 0) {
        this._zeroAccelSamples++;
      } else {
        this._zeroAccelSamples = 0;
        return Math.sqrt(ax * ax + ay * ay + az * az);
      }
    }

    var g = e.accelerationIncludingGravity;
    if (!g || (g.x === null && g.y === null && g.z === null)) return 0;

    var gx = g.x || 0;
    var gy = g.y || 0;
    var gz = g.z || 0;

    if (!this._gravInit) {
      this._gravity.x = gx;
      this._gravity.y = gy;
      this._gravity.z = gz;
      this._gravInit = true;
      return 0;
    }

    // paso bajo para estimar la gravedad + paso alto para quedarnos con el movimiento
    var a = 0.82;
    this._gravity.x = a * this._gravity.x + (1 - a) * gx;
    this._gravity.y = a * this._gravity.y + (1 - a) * gy;
    this._gravity.z = a * this._gravity.z + (1 - a) * gz;

    var lx = gx - this._gravity.x;
    var ly = gy - this._gravity.y;
    var lz = gz - this._gravity.z;
    return Math.sqrt(lx * lx + ly * ly + lz * lz);
  };

  ShakeDetector.prototype._onMotion = function (e) {
    var now = (global.performance && global.performance.now)
      ? global.performance.now()
      : Date.now();

    if (!this._gotData) {
      this._gotData = true;
      if (this._hintTimer) global.clearTimeout(this._hintTimer);
      this._hintTimer = 0;
      this.onFirstData();
    }

    var mag = this._linearMagnitude(e);

    if (mag >= this.threshold) {
      if (!this._session) {
        this._session = { start: now, last: now, peak: mag };
      } else {
        this._session.last = now;
        if (mag > this._session.peak) this._session.peak = mag;
      }

      // Una sacudida "eterna" (caminar, correr) se corta aquí.
      if (now - this._session.start > this.maxSession) this._emit(now);
      return;
    }

    if (!this._session) return;

    // ¿Ya pasó el tiempo de calma? Entonces la sacudida terminó.
    if (now - this._session.last > this.sessionGap) this._emit(now);
  };

  ShakeDetector.prototype._emit = function (now) {
    var s = this._session;
    this._session = null;
    if (!s) return;

    if (now - this._lastEmit < this.cooldown) return;
    this._lastEmit = now;

    // intensidad normalizada: 0 = apenas pasó el umbral, ~1.6 = sacudida fuerte
    var strength = Math.min(1.6, 0.3 + (s.peak - this.threshold) / this.threshold);
    this.onShake(strength);
  };

  ShakeDetector.DEFAULTS = DEFAULTS;
  global.ShakeDetector = ShakeDetector;
})(typeof window !== 'undefined' ? window : this);
