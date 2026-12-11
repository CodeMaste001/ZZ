/* ==========================================================================
   effects.js — Confeti, corazones y destellos sobre un canvas fijo
   --------------------------------------------------------------------------
   Un único canvas cubre la pantalla (pointer-events: none). El bucle de
   animación solo se ejecuta mientras hay partículas vivas, para no gastar
   batería ni ralentizar la página.
   ========================================================================== */
(function (global) {
  'use strict';

  var CONFETTI_COLORS = [
    '#ffe23d', '#ff9a1f', '#ff3b30', '#ff1493', '#ff2bd6',
    '#a445ff', '#5b4dff', '#1f6bff', '#ffffff', '#ffd9ec'
  ];
  var HEART_COLORS = ['#ff3d78', '#ff6fb5', '#ff2bd6', '#ff4fa3', '#fff2f8', '#ffb3d9'];

  var MAX_PARTICLES = 460;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function Effects(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.rafId = 0;
    this.lastTs = 0;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.rain = 0;
    this.heartStreamTime = 0;

    var self = this;
    this._resize = function () { self.resize(); };
    this._frame = function (ts) { self.frame(ts); };
    this.resize();
  }

  Effects.prototype.resize = function () {
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    this.w = global.innerWidth;
    this.h = global.innerHeight;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
  };

  /* ------------------------------------------------------------------ */
  /* Partículas                                                          */
  /* ------------------------------------------------------------------ */
  Effects.prototype.add = function (p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push(p);
  };

  /** Confeti que sale disparado desde un punto. */
  Effects.prototype.burstConfetti = function (count, opts) {
    opts = opts || {};
    var x = opts.x === undefined ? this.w / 2 : opts.x;
    var y = opts.y === undefined ? this.h * 0.55 : opts.y;
    var power = opts.power || 1;
    for (var i = 0; i < count; i++) {
      var angle = rand(-Math.PI * 0.92, -Math.PI * 0.08);
      var speed = rand(220, 620) * power;
      this.add({
        kind: 'confetti',
        x: x + rand(-14, 14),
        y: y + rand(-14, 14),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: rand(6, 12),
        h: rand(8, 16),
        rot: rand(0, 6.28),
        vr: rand(-9, 9),
        color: CONFETTI_COLORS[(Math.random() * CONFETTI_COLORS.length) | 0],
        life: 0,
        ttl: rand(2.4, 4.6),
        sway: rand(0.6, 2.1),
        phase: rand(0, 6.28)
      });
    }
    this.start();
  };

  /** Lluvia de confeti durante N segundos. */
  Effects.prototype.rainConfetti = function (seconds) {
    this.rain = Math.max(this.rain, seconds || 4);
    this.start();
  };

  /** Corazones flotando hacia arriba. */
  Effects.prototype.floatHearts = function (count) {
    for (var i = 0; i < count; i++) {
      this.add({
        kind: 'heart',
        x: rand(0, this.w),
        y: this.h + rand(10, 120),
        vx: rand(-26, 26),
        vy: rand(-150, -70),
        size: rand(14, 34),
        rot: rand(-0.5, 0.5),
        vr: rand(-1.2, 1.2),
        color: HEART_COLORS[(Math.random() * HEART_COLORS.length) | 0],
        life: 0,
        ttl: rand(4.5, 8),
        sway: rand(0.5, 1.6),
        phase: rand(0, 6.28)
      });
    }
    this.start();
  };

  Effects.prototype.heartStream = function (seconds) {
    this.heartStreamTime = Math.max(this.heartStreamTime, seconds || 5);
    this.start();
  };

  /** Destellos brillantes en un punto (o repartidos si no se indica). */
  Effects.prototype.sparkles = function (count, x, y) {
    for (var i = 0; i < count; i++) {
      this.add({
        kind: 'sparkle',
        x: x === undefined ? rand(0, this.w) : x + rand(-60, 60),
        y: y === undefined ? rand(0, this.h) : y + rand(-60, 60),
        vx: rand(-40, 40),
        vy: rand(-60, 20),
        size: rand(1.6, 4.2),
        color: Math.random() < 0.5 ? '#fff6fb' : '#ffd9ec',
        life: 0,
        ttl: rand(1.2, 2.6)
      });
    }
    this.start();
  };

  Effects.prototype.clear = function () {
    this.particles.length = 0;
    this.rain = 0;
    this.heartStreamTime = 0;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  };

  /* ------------------------------------------------------------------ */
  /* Bucle                                                               */
  /* ------------------------------------------------------------------ */
  Effects.prototype.start = function () {
    if (this.rafId) return;
    this.lastTs = 0;
    this.rafId = global.requestAnimationFrame(this._frame);
  };

  Effects.prototype.stop = function () {
    if (this.rafId) global.cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  };

  Effects.prototype.frame = function (ts) {
    var dt = this.lastTs ? Math.min((ts - this.lastTs) / 1000, 0.05) : 0.016;
    this.lastTs = ts;

    // generadores continuos
    if (this.rain > 0) {
      this.rain -= dt;
      var n = Math.round(dt * 46);
      for (var r = 0; r < n; r++) {
        this.add({
          kind: 'confetti',
          x: rand(0, this.w),
          y: rand(-40, -10),
          vx: rand(-40, 40),
          vy: rand(60, 170),
          w: rand(6, 12),
          h: rand(8, 16),
          rot: rand(0, 6.28),
          vr: rand(-7, 7),
          color: CONFETTI_COLORS[(Math.random() * CONFETTI_COLORS.length) | 0],
          life: 0,
          ttl: rand(3.4, 6),
          sway: rand(0.6, 2.1),
          phase: rand(0, 6.28)
        });
      }
    }

    if (this.heartStreamTime > 0) {
      this.heartStreamTime -= dt;
      if (Math.random() < dt * 5) this.floatHearts(1);
    }

    this.step(dt);
    this.draw();

    if (this.particles.length || this.rain > 0 || this.heartStreamTime > 0) {
      this.rafId = global.requestAnimationFrame(this._frame);
    } else {
      this.rafId = 0;
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  };

  Effects.prototype.step = function (dt) {
    var list = this.particles;
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.life += dt;
      if (p.life > p.ttl) {
        list.splice(i, 1);
        continue;
      }
      p.phase += dt * 3;

      if (p.kind === 'confetti') {
        p.vy += 620 * dt;          // gravedad
        p.vx *= 1 - 1.1 * dt;      // aire
        p.vy *= 1 - 0.55 * dt;
        p.vx += Math.sin(p.phase * p.sway) * 26 * dt * 6;
        p.rot += p.vr * dt;
      } else if (p.kind === 'heart') {
        p.vy -= 26 * dt;           // flotan hacia arriba y ganan impulso
        p.vy *= 1 - 0.25 * dt;
        p.vx += Math.sin(p.phase * p.sway) * 22 * dt * 6;
        p.vx *= 1 - 0.6 * dt;
        p.rot += p.vr * dt;
      } else {
        p.vy += 20 * dt;
        p.vx *= 1 - 1.4 * dt;
        p.vy *= 1 - 1.4 * dt;
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  };

  Effects.prototype.draw = function () {
    var ctx = this.ctx;
    var list = this.particles;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var k = p.life / p.ttl;
      var alpha = k > 0.78 ? (1 - k) / 0.22 : 1;

      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.save();
      ctx.translate(p.x, p.y);

      if (p.kind === 'confetti') {
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.phase * 0.9)) + 2);
      } else if (p.kind === 'heart') {
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        drawHeart(ctx, p.size);
      } else {
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, 6.283);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.globalAlpha = 1;
  };

  /** Corazón vectorial centrado en el origen. */
  function drawHeart(ctx, size) {
    var s = size / 32;
    ctx.beginPath();
    ctx.moveTo(0, 7 * s);
    ctx.bezierCurveTo(-14 * s, -6 * s, -6 * s, -18 * s, 0, -9 * s);
    ctx.bezierCurveTo(6 * s, -18 * s, 14 * s, -6 * s, 0, 7 * s);
    ctx.closePath();
    ctx.fill();
  }

  global.Effects = Effects;
})(typeof window !== 'undefined' ? window : this);
