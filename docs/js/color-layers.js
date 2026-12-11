/* ==========================================================================
   color-layers.js
   --------------------------------------------------------------------------
   Motor de capas de colores líquidas (canvas 2D).

   Comportamiento:
     · Con progreso 0 los colores son grandes franjas onduladas y separadas
       (como la referencia: amarillo, naranja, rojo, azul...).
     · Al agitar, las franjas se empujan, se deslizan, sus ondas crecen y sus
       bordes se derriten hasta fusionarse por completo.
     · El progreso es acumulativo: sube con cada sacudida y nunca baja.
     · Al llegar al 100% los colores se juntan en un círculo luminoso y luego
       lo abren hacia afuera hasta engullir la pantalla (apertura tipo iris).

   Nota de dibujo: cada franja cubre desde su borde superior ondulado hasta
   debajo de la pantalla. Así NUNCA quedan huecos oscuros entre colores y la
   mezcla se logra con "costuras" degradadas sobre cada frontera.
   ========================================================================== */
(function (global) {
  'use strict';

  /* Paleta: amarillo, naranja, rojo, rojo rosado, magenta, morado, índigo, azul */
  var PALETTE = [
    '#ffe23d',
    '#ff9a1f',
    '#ff3b30',
    '#ff2d78',
    '#ff2bd6',
    '#a445ff',
    '#5b4dff',
    '#1f7bff'
  ];

  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgba(c, a) {
    return 'rgba(' + (c.r | 0) + ',' + (c.g | 0) + ',' + (c.b | 0) + ',' + a + ')';
  }

  function mixRgb(a, b, t) {
    return {
      r: a.r + (b.r - a.r) * t,
      g: a.g + (b.g - a.g) * t,
      b: a.b + (b.b - a.b) * t
    };
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function easeInOut(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInCubic(t) {
    return t * t * t;
  }

  var TAU = Math.PI * 2;

  function ColorLayers(canvas, options) {
    options = options || {};
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.colors = options.colors || PALETTE;
    this.onComplete = options.onComplete || null;

    this.progress = 0;   // progreso real (acumulado por las sacudidas)
    this.shown = 0;      // progreso suavizado que se dibuja
    this.done = false;

    this.time = 0;
    this.energy = 0;     // chispa que deja cada sacudida (amplitud/velocidad)
    this.jolt = 0;       // pequeño resorte vertical por sacudida
    this.joltV = 0;
    this.joltDir = 1;

    this.bursting = false;
    this.burst = 0;
    this.burstDir = Math.random() < 0.5 ? -1 : 1;

    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.rafId = 0;
    this.lastTs = 0;
    this.points = 96;

    this.layers = this.colors.map(function (color, i) {
      return {
        color: color,
        rgb: hexToRgb(color),
        f1: 0.85 + (i % 3) * 0.42,
        f2: 2 + (i % 4) * 0.55,
        f3: 3.4 + (i % 5) * 0.62,
        p1: (i * 1.37) % TAU,
        p2: (i * 2.11 + 0.9) % TAU,
        p3: (i * 3.05 + 1.7) % TAU,
        sp1: (0.85 + (i % 3) * 0.18) * (i % 2 ? -1 : 1),
        sp2: (1.1 + (i % 4) * 0.14) * (i % 2 ? 1 : -1),
        sp3: (0.62 + (i % 5) * 0.12) * (i % 3 === 0 ? -1 : 1),
        dir: i % 2 === 0 ? 1 : -1
      };
    });

    this._resize = this.resize.bind(this);
    this._frame = this.frame.bind(this);
    this.resize();
  }

  /* ------------------------------------------------------------------ */
  /* Tamaño y ciclo de vida                                              */
  /* ------------------------------------------------------------------ */
  ColorLayers.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width || global.innerWidth));
    var h = Math.max(1, Math.round(rect.height || global.innerHeight));
    var dpr = Math.min(global.devicePixelRatio || 1, 2);

    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.render();
  };

  ColorLayers.prototype.start = function () {
    if (this.rafId) return;
    this.lastTs = 0;
    this.rafId = global.requestAnimationFrame(this._frame);
  };

  ColorLayers.prototype.stop = function () {
    if (this.rafId) global.cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  };

  ColorLayers.prototype.frame = function (ts) {
    var dt = this.lastTs ? Math.min((ts - this.lastTs) / 1000, 0.05) : 0.016;
    this.lastTs = ts;

    this.update(dt);
    this.render();
    this.rafId = global.requestAnimationFrame(this._frame);
  };

  /* ------------------------------------------------------------------ */
  /* Entradas de la mecánica                                             */
  /* ------------------------------------------------------------------ */
  ColorLayers.prototype.setProgress = function (p) {
    this.progress = clamp(p, 0, 1);
  };

  ColorLayers.prototype.getProgress = function () {
    return this.progress;
  };

  /** Cada sacudida deja energía y un empujón tipo líquido. */
  ColorLayers.prototype.addShake = function (strength) {
    var s = clamp(typeof strength === 'number' ? strength : 0.5, 0, 1.6);
    this.energy = Math.min(1.7, this.energy + 0.5 + 0.5 * s);
    this.joltDir = Math.random() < 0.5 ? -1 : 1;
    this.joltV += (0.85 + s * 0.95) * this.joltDir;
  };

  /** Fusión espectacular al 100%. */
  ColorLayers.prototype.celebrate = function () {
    if (this.bursting) return;
    this.bursting = true;
    this.energy = 1.7;
    this.joltV += 2.4;
  };

  /* ------------------------------------------------------------------ */
  /* Simulación                                                          */
  /* ------------------------------------------------------------------ */
  ColorLayers.prototype.update = function (dt) {
    var p = this.progress;

    // el progreso dibujado persigue al real: la mezcla "avanza" sola
    this.shown += (p - this.shown) * Math.min(1, dt * 3.4);
    if (Math.abs(p - this.shown) < 0.001) this.shown = p;

    // el movimiento se acelera conforme avanza la mezcla
    this.time += dt * (0.5 + 1.05 * this.shown + this.energy * 0.85);
    this.energy *= Math.exp(-dt * 2.6);

    // resorte: las capas se sacuden y se reacomodan
    this.joltV += (-32 * this.jolt - 7.2 * this.joltV) * dt;
    this.jolt += this.joltV * dt;

    if (this.bursting) this.burst = Math.min(1, this.burst + dt * 0.8);

    if (!this.done && !this.bursting && this.progress >= 1) {
      this.done = true;
      if (this.onComplete) this.onComplete();
    }
  };

  /* ------------------------------------------------------------------ */
  /* Dibujo                                                              */
  /* ------------------------------------------------------------------ */
  ColorLayers.prototype.background = function (p) {
    var ctx = this.ctx;
    var g = ctx.createLinearGradient(0, 0, this.w * 0.35, this.h);

    if (p < 0.5) {
      // inicio: noche profunda con un dejo de cada color
      var k = p / 0.5;
      g.addColorStop(0, 'rgb(' + Math.round(18 + 26 * k) + ',' + Math.round(6 + 8 * k) + ',' + Math.round(34 + 12 * k) + ')');
      g.addColorStop(0.55, 'rgb(' + Math.round(30 + 60 * k) + ',' + Math.round(8 + 12 * k) + ',' + Math.round(48 + 20 * k) + ')');
      g.addColorStop(1, '#0a0416');
    } else {
      // final: fondo romántico luminoso detrás de la mezcla
      var k2 = (p - 0.5) / 0.5;
      g.addColorStop(0, 'rgb(' + Math.round(44 + 120 * k2) + ',' + Math.round(14 + 30 * k2) + ',' + Math.round(60 + 60 * k2) + ')');
      g.addColorStop(1, 'rgb(' + Math.round(10 + 40 * k2) + ',4,' + Math.round(22 + 40 * k2) + ')');
    }
    return g;
  };

  ColorLayers.prototype.render = function () {
    var ctx = this.ctx;
    var w = this.w;
    var h = this.h;
    var p = clamp(this.shown, 0, 1);
    var ep = easeInOut(p);
    var b = this.burst;
    var N = this.colors.length;
    var unit = h / N;
    var energy = this.energy;

    /* Parámetros que hacen visible el avance ------------------------- */
    var amp = unit * (0.26 + 0.5 * ep) * (1 + 0.28 * energy);  // ondas
    var feather = unit * (0.03 + 1.05 * ep);                   // derretido de bordes
    var speed = 0.55 + 1.25 * ep + energy * 1.05;
    var shear = w * 0.14 * ep;                                 // deslizamiento horizontal
    var bounce = this.jolt * unit * 0.5;
    var pull = 0.16 * ep;                                      // las franjas se aprietan al centro

    var P = this.points;
    var pad = w * 0.22;
    var x0 = -pad;
    var spanX = w + pad * 2;
    var bottom = h + pad;
    var i, j, s;

    /* Fase final: el círculo --------------------------------------------------
       Primero los colores se cierran en un orbe luminoso (0 → 0.45) y luego
       ese círculo se abre hacia afuera hasta cubrir la pantalla (0.45 → 1). */
    var cx = w * 0.5;
    var cy = h * 0.5;
    var Rmax = Math.sqrt(w * w + h * h) * 0.52;
    var Rorb = Math.min(w, h) * 0.32;
    var gather = clamp(b / 0.45, 0, 1);
    var open = clamp((b - 0.45) / 0.55, 0, 1);
    var R = Rmax + (Rorb - Rmax) * easeOutCubic(gather) +
      (Rmax * 1.75 - Rorb) * easeInCubic(open);
    var cs = 1 + 0.34 * easeOutCubic(gather) * (1 - easeInOut(open));
    var clipR = R / cs;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = this.background(p);
    ctx.fillRect(0, 0, w, h);

    if (b > 0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(b * 0.4 * this.burstDir);
      ctx.scale(cs, cs);
      ctx.translate(-cx, -cy);
      ctx.beginPath();
      ctx.arc(cx, cy, clipR, 0, TAU);   // el iris: sólo se ve dentro del círculo
      ctx.clip();
    }

    /* Colores que se van fundiendo conforme avanza la mezcla ---------- */
    var cols = [];
    for (i = 0; i < N; i++) {
      var own = this.layers[i].rgb;
      var a = this.layers[i > 0 ? i - 1 : 0].rgb;
      var c = this.layers[i < N - 1 ? i + 1 : N - 1].rgb;
      cols.push(mixRgb(own, mixRgb(a, c, 0.5), 0.32 * ep));
    }

    /* Fronteras: el borde superior ondulado de cada franja ------------ */
    var bounds = [];
    var loB = [];
    var hiB = [];
    for (i = 0; i < N; i++) {
      var L = this.layers[i];
      var base = i * unit +
        (h * 0.5 - i * unit) * pull +
        Math.sin(this.time * speed * 0.4 + i * 1.9) * unit * 0.5 * ep +
        bounce * L.dir;
      var shift = Math.sin(i * 1.31 + L.p1) * shear;
      var arr = new Float32Array(P + 1);
      var mn = 1e9;
      var mx = -1e9;
      for (j = 0; j <= P; j++) {
        var x = x0 + (j / P) * spanX;
        var u = (x - shift) / w;
        var y = base +
          (Math.sin(u * TAU * L.f1 + this.time * speed * L.sp1 + L.p1) * 1.0 +
           Math.sin(u * TAU * L.f2 - this.time * speed * L.sp2 + L.p2) * 0.5 +
           Math.sin(u * TAU * L.f3 + this.time * speed * L.sp3 + L.p3) * 0.26) * amp;
        if (i === 0 && y > 0) y = 0;           // la primera franja siempre cubre el borde superior
        arr[j] = y;
        if (y < mn) mn = y;
        if (y > mx) mx = y;
      }
      bounds.push(arr);
      loB.push(mn);
      hiB.push(mx);
    }

    /* Franjas: cada una cubre desde su borde ondulado hasta abajo ----- */
    var bandPaths = [];
    for (i = 0; i < N; i++) {
      var arrI = bounds[i];
      var path = new Path2D();
      path.moveTo(x0, arrI[0]);
      for (j = 1; j <= P; j++) path.lineTo(x0 + (j / P) * spanX, arrI[j]);
      path.lineTo(x0 + spanX, bottom);
      path.lineTo(x0, bottom);
      path.closePath();
      bandPaths.push(path);
      ctx.fillStyle = rgba(cols[i], 1);
      ctx.fill(path);
    }

    /* Costuras derretidas: aquí los colores realmente se mezclan ------ */
    if (feather > 1.5 && b === 0) {
      var steps = 6;
      ctx.globalCompositeOperation = 'source-over';
      for (i = 1; i < N; i++) {
        var pth = bandPaths[i];
        var top = loB[i] - feather - 4;
        var bot = hiB[i] + 4;
        ctx.save();
        ctx.beginPath();
        ctx.rect(-2, top, w + 4, bot - top);
        ctx.clip();
        ctx.fillStyle = rgba(cols[i], 1);
        for (s = 1; s <= steps; s++) {
          var d = (s / steps) * feather;
          ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, -d * this.dpr);
          ctx.globalAlpha = 1 / (steps - s + 1);
          ctx.fill(pth);
        }
        ctx.restore();
      }
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
    }

    if (b > 0) {
      ctx.restore();

      /* Oscurecemos todo lo que queda fuera del círculo ------------- */
      var dark = new Path2D();
      dark.rect(0, 0, w, h);
      dark.arc(cx, cy, R, 0, TAU, true);
      ctx.fillStyle = 'rgba(8, 2, 14,' + (0.95 * easeInOut(gather)) + ')';
      ctx.fill(dark);

      /* Aro luminoso en el borde del círculo ------------------------ */
      ctx.globalCompositeOperation = 'screen';
      var ring = ctx.createRadialGradient(cx, cy, Math.max(0, R * 0.7), cx, cy, R * 1.22);
      ring.addColorStop(0, 'rgba(255,225,242,0)');
      ring.addColorStop(0.6, 'rgba(255,238,248,' + (0.6 * (0.35 + 0.65 * gather)) + ')');
      ring.addColorStop(1, 'rgba(255,175,228,0)');
      ctx.fillStyle = ring;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    /* Pasada luminosa: los colores se "encienden" al juntarse --------- */
    if (ep > 0.25 || b > 0) {
      ctx.globalCompositeOperation = 'screen';
      var glow = (0.04 + 0.14 * ep) * (1 + b * 1.3);
      var rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.85);
      rg.addColorStop(0, 'rgba(255,225,240,' + Math.min(0.42, glow) + ')');
      rg.addColorStop(1, 'rgba(255,150,215,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    /* Al abrirse, la luz engulle la pantalla -------------------------- */
    if (open > 0) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(1, easeInCubic(open) * 1.15);
      var bloom = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * (0.55 + 0.6 * open));
      bloom.addColorStop(0, 'rgba(255,255,255,1)');
      bloom.addColorStop(0.42, 'rgba(255,224,242,0.8)');
      bloom.addColorStop(1, 'rgba(255,180,230,0)');
      ctx.fillStyle = bloom;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  };

  ColorLayers.PALETTE = PALETTE;

  global.ColorLayers = ColorLayers;
  if (typeof module !== 'undefined' && module.exports) module.exports = ColorLayers;
})(typeof window !== 'undefined' ? window : this);
