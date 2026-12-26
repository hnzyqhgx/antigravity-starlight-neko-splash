(() => {
  const stage = document.getElementById('stage');
  const sceneCanvas = document.getElementById('sceneCanvas');
  const brandBadge = document.getElementById('brandBadge');
  const subtitleBox = document.getElementById('subtitleBox');
  const subtitleText = document.getElementById('subtitleText');
  const subtitleZh = document.getElementById('subtitleZh');
  const greetingLayer = document.getElementById('greetingLayer');
  const greetingLine = document.getElementById('greetingLine');

  // Default metadata (overridden by ../assets/character_meta.json on boot)
  let charMeta = {
    width: 1440,
    height: 1440,
    mainFile: '../assets/character_main.png',
    hairpinStar: {
      nx: 0.68333,
      ny: 0.275,
      rx: 0.06667,
      ry: 0.06667,
      tiltRad: -0.078
    },
    sparkles: [],
    charms: []
  };

  // 4-stage choreographed timeline (seconds): fast cosmic prelude -> generous 8s+ hero showcase
  const T_WAVE1 = 0.42;
  const T_WAVE2 = 0.94;
  const T_WAVE3 = 1.46;
  const T_ALIGN_START = 1.46;
  const T_ALIGN_END = 2.20;
  const T_OUTLINE_START = 2.04;
  const T_OUTLINE_END = 3.05;
  const T_BLOOM_START = 2.80;
  const T_BLOOM_END = 3.82;
  const T_LINE_MELT_START = 3.18;
  const T_LINE_MELT_END = 4.18;
  const T_VOICE1 = 3.85;
  const T_VOICE2 = 7.35;
  const T_GREETING = 11.80;
  const T_AUDIO_EXIT = 13.30;
  const T_FINISH = 14.20;

  let config = {
    userName: 'Starfarer',
    introVolume: 0.5
  };

  let rafId = 0;
  let finishing = false;
  let voice1Played = false;
  let voice2Played = false;
  let greetingShown = false;
  let audioExiting = false;
  let activeSubtitleKey = '';

  // Web Audio
  let audioCtx = null;
  let masterFilterNode = null;
  let masterGainNode = null;
  let sfxIntroBuf = null;
  let sfxTransBuf = null;
  let voice1Buf = null;
  let voice2Buf = null;
  let activeSources = [];

  // Visual assets & offscreen buffers
  let charImg = null;
  let charmAssets = [];
  let lineArtCanvas = null;
  let lineMaskedCanvas = null;
  let charMaskedCanvas = null;
  let bgStars = [];
  let floatingMotes = [];

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * (3 - 2 * t);
  }

  function smootherstep(edge0, edge1, x) {
    const t = clamp01((x - edge0) / (edge1 - edge0));
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function easeInOutSine(t) {
    return 0.5 * (1 - Math.cos(Math.PI * clamp01(t)));
  }

  function easeOutCubic(t) {
    const u = 1 - clamp01(t);
    return 1 - u * u * u;
  }

  function easeInOutCubic(t) {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function easeOutBack(t) {
    const x = clamp01(t);
    const c1 = 1.45;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  function wavePulse(elapsed, startT, attackDur, decayDur) {
    const dt = elapsed - startT;
    if (dt <= 0 || dt >= attackDur + decayDur) return 0;
    if (dt < attackDur) {
      return Math.sin((dt / attackDur) * Math.PI * 0.5);
    }
    const u = (dt - attackDur) / decayDur;
    return Math.pow(0.5 * (1 + Math.cos(Math.PI * u)), 1.35);
  }

  function setWindowMode(isMaximized) {
    document.body.classList.toggle('maximized', Boolean(isMaximized));
    document.body.classList.toggle('windowed', !isMaximized);
  }

  function getGreetingPrefix() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Good morning';
    if (h >= 12 && h < 18) return 'Good afternoon';
    return 'Good evening';
  }

  // Deterministic PRNG for silky, reproducible starfield distribution
  function createRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function initStarfield() {
    bgStars = [];
    floatingMotes = [];
    const rand = createRng(20261227);

    const tiers = [
      { count: 290, minD: 0.04, span: 0.50, pow: 0.86 },
      { count: 380, minD: 0.16, span: 0.66, pow: 0.90 },
      { count: 400, minD: 0.28, span: 0.74, pow: 0.92 }
    ];

    // Character-inspired palette: lavender-violet, sakura-magenta (left eye/hair), amber-gold (right eye/star), pearl-white
    const palette = [
      '182, 162, 255', // lavender periwinkle (~34%)
      '248, 152, 240', // pastel magenta pink (~28%)
      '255, 212, 118', // amber honey gold (~22%)
      '248, 244, 255'  // starlight pearl (~16%)
    ];

    for (let t = 0; t < tiers.length; t++) {
      const cfg = tiers[t];
      for (let i = 0; i < cfg.count; i++) {
        const angle = rand() * Math.PI * 2;
        const distNorm = cfg.minD + Math.pow(rand(), cfg.pow) * cfg.span;
        const cRand = rand();
        const rgb = cRand < 0.34 ? palette[0] : (cRand < 0.62 ? palette[1] : (cRand < 0.84 ? palette[2] : palette[3]));
        const sRand = rand();
        const isFourPoint = sRand >= 0.87;
        const r = isFourPoint
          ? (1.8 + rand() * 1.4)
          : (sRand < 0.60 ? (0.55 + rand() * 0.75) : (1.35 + rand() * 1.0));

        bgStars.push({
          tier: t,
          angle,
          distNorm,
          driftPx: 14 + rand() * 24,
          r,
          brightness: 0.52 + rand() * 0.48,
          phase: rand() * Math.PI * 2,
          speed: 1.4 + rand() * 2.5,
          rgb,
          isFourPoint
        });
      }
    }

    // Dreamy rising cosmic dust motes during Stage 4
    for (let i = 0; i < 42; i++) {
      const cRand = rand();
      floatingMotes.push({
        nx: rand(),
        ny: rand(),
        vy: 0.015 + rand() * 0.025,
        swayAmp: 10 + rand() * 18,
        swaySpeed: 0.8 + rand() * 1.4,
        phase: rand() * Math.PI * 2,
        r: 1.4 + rand() * 2.4,
        isStar: rand() > 0.55,
        rgb: cRand < 0.4 ? '248, 162, 242' : (cRand < 0.72 ? '184, 166, 255' : '255, 214, 122')
      });
    }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function loadAudioBuffer(ctx, url) {
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    return await ctx.decodeAudioData(arr);
  }

  async function ensureAudioReady() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      masterFilterNode = audioCtx.createBiquadFilter();
      masterFilterNode.type = 'lowpass';
      masterFilterNode.frequency.value = 20000;
      masterFilterNode.Q.value = 0.7;

      masterGainNode = audioCtx.createGain();
      masterGainNode.gain.value = 1.0;

      masterFilterNode.connect(masterGainNode);
      masterGainNode.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    const loads = [];
    if (!sfxIntroBuf) loads.push(loadAudioBuffer(audioCtx, '../assets/sfx_intro.wav').then((b) => { sfxIntroBuf = b; }).catch(() => {}));
    if (!sfxTransBuf) loads.push(loadAudioBuffer(audioCtx, '../assets/sfx_transition.wav').then((b) => { sfxTransBuf = b; }).catch(() => {}));
    if (!voice1Buf) loads.push(loadAudioBuffer(audioCtx, '../assets/voice_1.mp3').then((b) => { voice1Buf = b; }).catch(() => {}));
    if (!voice2Buf) loads.push(loadAudioBuffer(audioCtx, '../assets/voice_2.mp3').then((b) => { voice2Buf = b; }).catch(() => {}));
    await Promise.all(loads);
  }

  function playOneShotBuffer(buf, volume, withAirReverb = false) {
    if (!audioCtx || !buf) return;
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    const gain = audioCtx.createGain();
    gain.gain.value = Math.max(0, Math.min(1.5, volume));
    src.connect(gain);
    const dest = masterFilterNode || audioCtx.destination;
    gain.connect(dest);

    // Subtle cosmic air shimmer for voice lines so TTS sits warmly inside the starry soundscape
    if (withAirReverb) {
      const hp = audioCtx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 340;
      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4600;
      const d1 = audioCtx.createDelay(0.5);
      d1.delayTime.value = 0.085;
      const d2 = audioCtx.createDelay(0.5);
      d2.delayTime.value = 0.165;
      const wet1 = audioCtx.createGain();
      wet1.gain.value = 0.16;
      const wet2 = audioCtx.createGain();
      wet2.gain.value = 0.08;

      gain.connect(hp);
      hp.connect(lp);
      lp.connect(d1);
      d1.connect(wet1);
      wet1.connect(dest);
      lp.connect(d2);
      d2.connect(wet2);
      wet2.connect(dest);
    }

    const entry = { src, gain };
    activeSources.push(entry);
    src.onended = () => {
      activeSources = activeSources.filter((item) => item !== entry);
    };
    src.start();
  }

  function playTransitionSfx(volume) {
    if (!audioCtx || !sfxTransBuf) return;
    const src = audioCtx.createBufferSource();
    src.buffer = sfxTransBuf;
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    const targetVol = Math.max(0.01, Math.min(1.2, volume));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetVol, now + 0.08);
    src.connect(gain);
    gain.connect(audioCtx.destination);
    src.start();
  }

  function beginSoftAudioExit() {
    if (!audioCtx || audioExiting) return;
    audioExiting = true;
    const now = audioCtx.currentTime;
    if (masterFilterNode) {
      masterFilterNode.frequency.cancelScheduledValues(now);
      masterFilterNode.frequency.setValueAtTime(Math.max(950, masterFilterNode.frequency.value), now);
      masterFilterNode.frequency.exponentialRampToValueAtTime(950, now + 1.45);
    }
    if (masterGainNode) {
      const cur = Math.max(0.001, masterGainNode.gain.value);
      masterGainNode.gain.cancelScheduledValues(now);
      masterGainNode.gain.setValueAtTime(cur, now);
      masterGainNode.gain.linearRampToValueAtTime(cur * 0.45, now + 0.65);
      masterGainNode.gain.linearRampToValueAtTime(0.0001, now + 1.65);
    }
  }

  function fadeOutAllAudio(fadeDur = 0.85) {
    if (!audioCtx) return;
    const dur = Math.max(0.08, fadeDur);
    const now = audioCtx.currentTime;
    if (masterGainNode) {
      const cur = Math.max(0.0001, masterGainNode.gain.value);
      masterGainNode.gain.cancelScheduledValues(now);
      masterGainNode.gain.setValueAtTime(cur, now);
      masterGainNode.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    }
    for (const item of activeSources) {
      try {
        const g = item.gain.gain;
        const cur = Math.max(0.0001, g.value);
        g.cancelScheduledValues(now);
        g.setValueAtTime(cur, now);
        g.exponentialRampToValueAtTime(0.0001, now + dur);
        item.src.stop(now + dur + 0.02);
      } catch {}
    }
  }

  /**
   * Extract luminous lavender-pink-gold line-art directly from transparent character_main.png
   * Uses Scharr gradient on luminance + alpha silhouette so crayon strokes glow cleanly on dark cosmos.
   */
  function buildCharacterLineArt(img) {
    const size = 960;
    const tmp = document.createElement('canvas');
    tmp.width = size;
    tmp.height = size;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.drawImage(img, 0, 0, size, size);
    const src = tctx.getImageData(0, 0, size, size).data;

    // Composite onto virtual bright matte for internal stroke detection & keep alpha mask
    const luma = new Float32Array(size * size);
    const alphaArr = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) {
      const idx = i * 4;
      const a = src[idx + 3] / 255;
      alphaArr[i] = a;
      const r = src[idx] * a + 252 * (1 - a);
      const g = src[idx + 1] * a + 245 * (1 - a);
      const b = src[idx + 2] * a + 235 * (1 - a);
      luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }

    const smooth = new Float32Array(size * size);
    for (let y = 1; y < size - 1; y++) {
      const row = y * size;
      for (let x = 1; x < size - 1; x++) {
        const i = row + x;
        smooth[i] = (
          luma[i - size - 1] + 2 * luma[i - size] + luma[i - size + 1] +
          2 * luma[i - 1] + 4 * luma[i] + 2 * luma[i + 1] +
          luma[i + size - 1] + 2 * luma[i + size] + luma[i + size + 1]
        ) * 0.0625;
      }
    }

    const mag = new Float32Array(size * size);
    const dirX = new Float32Array(size * size);
    const dirY = new Float32Array(size * size);

    for (let y = 1; y < size - 1; y++) {
      const row = y * size;
      for (let x = 1; x < size - 1; x++) {
        const i = row + x;
        if (alphaArr[i] < 0.05) continue;
        const gx =
          -3 * smooth[i - size - 1] + 3 * smooth[i - size + 1] -
          10 * smooth[i - 1] + 10 * smooth[i + 1] -
          3 * smooth[i + size - 1] + 3 * smooth[i + size + 1];
        const gy =
          -3 * smooth[i - size - 1] - 10 * smooth[i - size] - 3 * smooth[i - size + 1] +
          3 * smooth[i + size - 1] + 10 * smooth[i + size] + 3 * smooth[i + size + 1];
        const m = Math.hypot(gx, gy) * 0.0625;
        mag[i] = m;
        if (m > 0.001) {
          dirX[i] = gx / (m * 16);
          dirY[i] = gy / (m * 16);
        }
      }
    }

    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = size;
    rawCanvas.height = size;
    const rctx = rawCanvas.getContext('2d');
    const outImg = rctx.createImageData(size, size);
    const out = outImg.data;

    for (let y = 2; y < size - 2; y++) {
      const row = y * size;
      const yFrac = y / size;
      for (let x = 2; x < size - 2; x++) {
        const i = row + x;
        const m = mag[i];
        if (m < 10.0) continue;

        const ax = Math.abs(dirX[i]);
        const ay = Math.abs(dirY[i]);
        let sx = 0;
        let sy = 0;
        if (ax > ay * 2.0) { sx = 1; sy = 0; }
        else if (ay > ax * 2.0) { sx = 0; sy = 1; }
        else { sx = 1; sy = (dirX[i] * dirY[i] >= 0) ? 1 : -1; }

        const n1 = mag[(y + sy) * size + (x + sx)];
        const n2 = mag[(y - sy) * size + (x - sx)];
        const isRidge = (m >= n1 * 0.90 && m >= n2 * 0.90);
        const weight = isRidge ? 1.0 : 0.30;

        const norm = clamp01((m - 10.0) / 42.0) * weight * Math.min(1, alphaArr[i] * 1.4);
        if (norm < 0.04) continue;

        // Character-harmonized luminous ink: lavender-pink on left -> warm champagne-gold on right
        const xFrac = x / size;
        const idx = i * 4;
        const rCol = 232 + xFrac * 22;
        const gCol = 186 + (1 - Math.abs(yFrac - 0.45)) * 28 + xFrac * 26;
        const bCol = 252 - xFrac * 54;
        out[idx] = Math.round(Math.min(255, rCol + norm * 16));
        out[idx + 1] = Math.round(Math.min(255, gCol + norm * 22));
        out[idx + 2] = Math.round(Math.min(255, bCol + norm * 12));
        out[idx + 3] = Math.round(norm * 240);
      }
    }
    rctx.putImageData(outImg, 0, 0);

    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = size;
    finalCanvas.height = size;
    const fctx = finalCanvas.getContext('2d');
    fctx.shadowColor = 'rgba(242, 160, 255, 0.65)';
    fctx.shadowBlur = 5;
    fctx.drawImage(rawCanvas, 0, 0);
    fctx.shadowBlur = 0;
    fctx.drawImage(rawCanvas, 0, 0);

    lineArtCanvas = finalCanvas;
    lineMaskedCanvas = document.createElement('canvas');
    lineMaskedCanvas.width = size;
    lineMaskedCanvas.height = size;

    charMaskedCanvas = document.createElement('canvas');
    charMaskedCanvas.width = size;
    charMaskedCanvas.height = size;
  }

  // Compute responsive hero layout so character fits gracefully in any window aspect ratio
  // while leaving balanced headroom and room for subtitles at the bottom
  function getCharacterLayout(vw, vh, elapsed) {
    const baseSize = Math.min(vh * 0.78, vw * 0.58);
    // Gentle camera push + subtle zero-gravity float after character blooms
    const liveT = Math.max(0, elapsed - T_BLOOM_START);
    const pushScale = 1 + 0.032 * smoothstep(0, 6.2, liveT);
    const floatY = liveT > 0 ? Math.sin(liveT * 1.65) * Math.min(6, baseSize * 0.009) * smoothstep(0, 1.2, liveT) : 0;

    const size = baseSize * pushScale;
    const x = (vw - size) * 0.5;
    const y = (vh - size) * 0.44 + floatY;
    const star = charMeta.hairpinStar;
    return {
      x,
      y,
      size,
      anchorX: x + star.nx * size,
      anchorY: y + star.ny * size,
      starRx: star.rx * size,
      starRy: star.ry * size,
      tiltRad: star.tiltRad || -0.078
    };
  }

  function drawGeminiStar(ctx, cx, cy, rx, ry, fillStyle, glowColor, glowBlur, k = 0.448) {
    const kx = rx * k;
    const ky = ry * k;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = fillStyle;
    if (glowBlur > 0 && glowColor) {
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = glowBlur;
    }
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(0, -ky, kx, 0, rx, 0);
    ctx.bezierCurveTo(kx, 0, 0, ky, 0, ry);
    ctx.bezierCurveTo(0, ky, -kx, 0, -rx, 0);
    ctx.bezierCurveTo(-kx, 0, 0, -ky, 0, -ry);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function getWaveFrontR(elapsed, startT, duration, targetMaxR) {
    const dt = elapsed - startT;
    if (dt <= 0) return 0;
    if (dt >= duration) return targetMaxR;
    const p = dt / duration;
    return (1 - Math.pow(1 - p, 1.85)) * targetMaxR;
  }

  function drawRippleRing(ctx, cx, cy, elapsed, startT, duration, maxR, strokeAlphaMax, colorRgb) {
    const dt = elapsed - startT;
    if (dt <= 0 || dt >= duration) return 0;
    const p = dt / duration;
    const eased = 1 - Math.pow(1 - p, 1.85);
    const r = eased * maxR;
    const fade = Math.sin(Math.min(1, p) * Math.PI) * (1 - p * 0.28);

    ctx.save();
    ctx.strokeStyle = `rgba(${colorRgb}, ${(strokeAlphaMax * fade).toFixed(3)})`;
    ctx.lineWidth = 1.7;
    ctx.shadowColor = `rgba(${colorRgb}, ${(0.75 * fade).toFixed(3)})`;
    ctx.shadowBlur = 11;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(${colorRgb}, ${(0.18 * fade).toFixed(3)})`;
    ctx.lineWidth = 5.5;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2, r - 2), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    return r;
  }

  function drawOrbitHalo(ctx, cx, cy, radius, elapsed, alpha) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);

    // Subtle dreamy zodiac / starlight rings framing the character
    const grad = ctx.createRadialGradient(0, 0, radius * 0.15, 0, 0, radius * 1.12);
    grad.addColorStop(0, `rgba(176, 128, 255, ${(0.20 * alpha).toFixed(3)})`);
    grad.addColorStop(0.42, `rgba(242, 140, 232, ${(0.11 * alpha).toFixed(3)})`);
    grad.addColorStop(0.76, `rgba(255, 204, 108, ${(0.05 * alpha).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(20, 12, 46, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.12, 0, Math.PI * 2);
    ctx.fill();

    // Outer dashed fine constellation ring
    ctx.save();
    ctx.rotate(elapsed * 0.08);
    ctx.strokeStyle = `rgba(226, 198, 255, ${(0.22 * alpha).toFixed(3)})`;
    ctx.lineWidth = 1.15;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Small glowing 4-point beads along ring
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bx = Math.cos(a) * radius * 0.86;
      const by = Math.sin(a) * radius * 0.86;
      const col = i % 2 === 0 ? `rgba(248, 174, 245, ${(0.72 * alpha).toFixed(3)})` : `rgba(255, 214, 124, ${(0.72 * alpha).toFixed(3)})`;
      drawGeminiStar(ctx, bx, by, 4.5, 4.5, col, col, 6, 0.44);
    }
    ctx.restore();

    // Counter-rotating tilted elliptical starlight orbit
    ctx.save();
    ctx.rotate(-0.24 + Math.sin(elapsed * 0.35) * 0.04);
    ctx.scale(1.16, 0.44);
    ctx.strokeStyle = `rgba(255, 208, 152, ${(0.18 * alpha).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function resizeCanvasIfNeeded() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(1, Math.round(window.innerWidth * dpr));
    const ch = Math.max(1, Math.round(window.innerHeight * dpr));
    if (sceneCanvas.width !== cw || sceneCanvas.height !== ch) {
      sceneCanvas.width = cw;
      sceneCanvas.height = ch;
    }
    return { dpr, vw: window.innerWidth, vh: window.innerHeight };
  }

  function renderFrame(elapsed) {
    const { dpr, vw, vh } = resizeCanvasIfNeeded();
    const ctx = sceneCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const lay = getCharacterLayout(vw, vh, elapsed);
    const startCx = vw * 0.5;
    const startCy = vh * 0.48;
    const ax = lay.anchorX;
    const ay = lay.anchorY;
    const maxCornerDist = (px, py) => Math.max(
      Math.hypot(px, py),
      Math.hypot(vw - px, py),
      Math.hypot(px, vh - py),
      Math.hypot(vw - px, vh - py)
    );
    const maxR = Math.max(maxCornerDist(startCx, startCy), maxCornerDist(ax, ay)) * 1.08;

    // 1) Three-wave concentric ripple rings (lavender -> sakura pink -> amber gold)
    const w1MaxR = maxR * 0.62;
    const w2MaxR = maxR * 0.86;
    const w3MaxR = maxR * 1.08;
    const w1ActiveR = drawRippleRing(ctx, startCx, startCy, elapsed, T_WAVE1, 1.85, w1MaxR, 0.72, '174, 146, 255');
    const w2ActiveR = drawRippleRing(ctx, startCx, startCy, elapsed, T_WAVE2, 1.95, w2MaxR, 0.64, '246, 142, 234');
    const w3ActiveR = drawRippleRing(ctx, startCx, startCy, elapsed, T_WAVE3, 2.05, w3MaxR, 0.52, '255, 206, 112');

    // Lock-in ripple radiating from the hairpin star
    if (elapsed >= T_OUTLINE_START) {
      drawRippleRing(ctx, ax, ay, elapsed, T_OUTLINE_START, 1.35, maxR * 0.95, 0.50, '244, 176, 255');
    }

    // 2) 1,070 character-palette cosmic stars awakened progressively by the 3 waves (stay alive through Stage 4!)
    if (elapsed >= T_WAVE1) {
      const waveFronts = [
        getWaveFrontR(elapsed, T_WAVE1, 1.85, w1MaxR),
        getWaveFrontR(elapsed, T_WAVE2, 1.95, w2MaxR),
        getWaveFrontR(elapsed, T_WAVE3, 2.05, w3MaxR)
      ];
      const activeRings = [w1ActiveR, w2ActiveR, w3ActiveR];
      const postBloomDim = 1 - 0.22 * smoothstep(T_BLOOM_START, T_BLOOM_END + 0.4, elapsed);

      for (const s of bgStars) {
        const front = waveFronts[s.tier];
        if (front <= 1) continue;
        const baseDist = s.distNorm * maxR;
        const wake = smoothstep(baseDist - 55, baseDist + 45, front);
        if (wake <= 0.008) continue;

        const curDist = Math.max(2, baseDist - s.driftPx * (1 - wake * wake));
        let flare = 0;
        for (let w = 0; w < 3; w++) {
          const ar = activeRings[w];
          if (ar > 0) {
            const dRing = Math.abs(curDist - ar);
            if (dRing < 44) flare = Math.max(flare, (1 - dRing / 44) * 0.40);
          }
        }

        const twinkle = 0.48 + 0.52 * Math.sin(elapsed * s.speed + s.phase);
        const alpha = Math.min(1, wake * (twinkle * s.brightness + flare) * 0.92 * postBloomDim);
        const sx = startCx + Math.cos(s.angle) * curDist;
        const sy = startCy + Math.sin(s.angle) * curDist;
        if (sx < -12 || sx > vw + 12 || sy < -12 || sy > vh + 12) continue;

        if (s.isFourPoint) {
          ctx.fillStyle = `rgba(${s.rgb}, ${(alpha * 0.22).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r * 2.2, 0, Math.PI * 2);
          ctx.fill();
          drawGeminiStar(ctx, sx, sy, s.r * 2.6, s.r * 2.6, `rgba(${s.rgb}, ${alpha.toFixed(3)})`, null, 0, 0.448);
        } else {
          if (s.r >= 1.15) {
            ctx.fillStyle = `rgba(${s.rgb}, ${(alpha * 0.22).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, s.r * 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = `rgba(${s.rgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3) Starlight halo & zodiac ring blooming gently behind the character
    const bloomP = easeInOutCubic((elapsed - T_BLOOM_START) / (T_BLOOM_END - T_BLOOM_START));
    const haloAlpha = smoothstep(T_OUTLINE_START + 0.2, T_BLOOM_END, elapsed);
    drawOrbitHalo(ctx, lay.x + lay.size * 0.5, lay.y + lay.size * 0.52, lay.size * 0.54, elapsed, haloAlpha);

    // 4) Stage 4: Full-color character radial bloom from the hairpin star
    if (charImg && charMaskedCanvas && elapsed >= T_BLOOM_START) {
      if (bloomP < 0.996) {
        const mw = charMaskedCanvas.width;
        const mh = charMaskedCanvas.height;
        const mctx = charMaskedCanvas.getContext('2d');
        mctx.globalCompositeOperation = 'source-over';
        mctx.clearRect(0, 0, mw, mh);
        mctx.drawImage(charImg, 0, 0, mw, mh);

        const imgCx = charMeta.hairpinStar.nx * mw;
        const imgCy = charMeta.hairpinStar.ny * mh;
        const maxImgR = mw * 1.25;
        const curR = bloomP * maxImgR;
        const innerR = Math.max(0, curR * 0.42);
        const outerR = Math.max(innerR + 48, curR * 1.15);

        mctx.globalCompositeOperation = 'destination-in';
        const g = mctx.createRadialGradient(imgCx, imgCy, innerR, imgCx, imgCy, outerR);
        g.addColorStop(0, 'rgba(255, 255, 255, 1)');
        g.addColorStop(0.58, 'rgba(255, 255, 255, 0.78)');
        g.addColorStop(1, 'rgba(255, 255, 255, 0)');
        mctx.fillStyle = g;
        mctx.fillRect(0, 0, mw, mh);

        ctx.save();
        ctx.shadowColor = 'rgba(210, 148, 255, 0.36)';
        ctx.shadowBlur = 24;
        ctx.globalAlpha = Math.min(1, bloomP * 1.2);
        ctx.drawImage(charMaskedCanvas, lay.x, lay.y, lay.size, lay.size);
        ctx.restore();
      } else {
        ctx.save();
        ctx.shadowColor = 'rgba(208, 146, 255, 0.34)';
        ctx.shadowBlur = 24;
        ctx.drawImage(charImg, lay.x, lay.y, lay.size, lay.size);
        ctx.restore();
      }
    }

    // 5) Stage 3 -> 4: Feathered radial luminous line-art diffusion from hairpin star, then screen-melts into character
    const lineMelt = 1 - easeOutCubic((elapsed - T_LINE_MELT_START) / (T_LINE_MELT_END - T_LINE_MELT_START));
    if (lineArtCanvas && lineMaskedCanvas && elapsed >= T_OUTLINE_START && lineMelt > 0.006) {
      const outlineP = easeInOutCubic((elapsed - T_OUTLINE_START) / (T_OUTLINE_END - T_OUTLINE_START));
      const mw = lineMaskedCanvas.width;
      const mh = lineMaskedCanvas.height;
      const curR = outlineP * mw * 1.28;
      if (curR > 4) {
        const mctx = lineMaskedCanvas.getContext('2d');
        mctx.globalCompositeOperation = 'source-over';
        mctx.clearRect(0, 0, mw, mh);
        mctx.drawImage(lineArtCanvas, 0, 0);

        const imgCx = charMeta.hairpinStar.nx * mw;
        const imgCy = charMeta.hairpinStar.ny * mh;
        const innerR = Math.max(0, curR * 0.42);
        const outerR = Math.max(innerR + 40, curR * 1.15);

        mctx.globalCompositeOperation = 'destination-in';
        const grad = mctx.createRadialGradient(imgCx, imgCy, innerR, imgCx, imgCy, outerR);
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.72)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        mctx.fillStyle = grad;
        mctx.fillRect(0, 0, mw, mh);

        ctx.save();
        if (elapsed >= T_LINE_MELT_START) {
          ctx.globalCompositeOperation = 'screen';
        }
        ctx.globalAlpha = lineMelt;
        ctx.drawImage(lineMaskedCanvas, lay.x, lay.y, lay.size, lay.size);
        ctx.restore();
      }
    }

    // 6) Stage 4: 9 original hand-drawn charms (fish, star, music note, hearts, exclamation) floating independently!
    if (charmAssets.length > 0 && elapsed >= T_BLOOM_START + 0.15) {
      const wideRatio = Math.max(0, Math.min(1, (vw / Math.max(1, vh) - 1.0) / 0.78));
      for (let i = 0; i < charmAssets.length; i++) {
        const ch = charmAssets[i];
        const delay = 0.12 + i * 0.085;
        const p = clamp01((elapsed - (T_BLOOM_START + delay)) / 0.68);
        if (p <= 0.005) continue;

        const popScale = easeOutBack(p);
        const alpha = smoothstep(0, 0.55, p);
        const liveT = Math.max(0, elapsed - (T_BLOOM_START + delay));
        const bobY = Math.sin(liveT * ch.speed + ch.phase) * ch.bobAmp;
        const bobX = Math.cos(liveT * ch.speed * 0.62 + ch.phase) * (ch.bobAmp * 0.45);
        const rot = Math.sin(liveT * ch.speed * 0.85 + ch.phase) * ch.rotAmp;

        // Gently fan charms outward on widescreen displays to fill the stage gracefully
        const extraX = (ch.spreadX || 0) * wideRatio * lay.size;
        const cx = lay.x + ch.nx * lay.size + extraX + bobX;
        const cy = lay.y + ch.ny * lay.size + bobY;
        const cw = ch.nw * lay.size * popScale;
        const chH = ch.nh * lay.size * popScale;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.globalAlpha = alpha;
        ctx.shadowColor = ch.tint === 'gold'
          ? 'rgba(255, 212, 114, 0.52)'
          : 'rgba(255, 158, 224, 0.48)';
        ctx.shadowBlur = 14;
        ctx.drawImage(ch.img, -cw * 0.5, -chH * 0.5, cw, chH);
        ctx.restore();
      }
    }

    // 7) Stage 4: Subtle twinkling highlights on dangling hairpin stars, chest star & heterochromia eyes
    if (elapsed >= T_BLOOM_END - 0.35 && charMeta.sparkles && charMeta.sparkles.length > 0) {
      const sparkMaster = smoothstep(T_BLOOM_END - 0.35, T_BLOOM_END + 0.45, elapsed);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const sp of charMeta.sparkles) {
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 3.1 + sp.phase), 2.4);
        const a = sparkMaster * (0.18 + 0.68 * pulse);
        if (a < 0.04) continue;
        const sx = lay.x + sp.nx * lay.size;
        const sy = lay.y + sp.ny * lay.size;
        const sr = sp.r * lay.size * (0.75 + 0.42 * pulse);
        drawGeminiStar(
          ctx,
          sx,
          sy,
          sr,
          sr,
          `rgba(${sp.color}, ${a.toFixed(3)})`,
          `rgba(${sp.color}, ${(a * 0.9).toFixed(3)})`,
          10,
          0.42
        );
      }
      ctx.restore();
    }

    // 8) Stage 4: Gently rising dreamy starlight motes across the frame
    if (elapsed >= T_BLOOM_START) {
      const moteAlpha = smoothstep(T_BLOOM_START, T_BLOOM_END + 0.4, elapsed) * 0.72;
      if (moteAlpha > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (const m of floatingMotes) {
          const yNorm = ((m.ny - elapsed * m.vy) % 1 + 1) % 1;
          const mx = m.nx * vw + Math.sin(elapsed * m.swaySpeed + m.phase) * m.swayAmp;
          const my = yNorm * vh;
          const tw = 0.45 + 0.55 * Math.sin(elapsed * 2.8 + m.phase);
          const a = moteAlpha * tw * Math.sin(yNorm * Math.PI);
          if (a < 0.03) continue;
          if (m.isStar) {
            drawGeminiStar(ctx, mx, my, m.r * 2.3, m.r * 2.3, `rgba(${m.rgb}, ${a.toFixed(3)})`, null, 0, 0.44);
          } else {
            ctx.fillStyle = `rgba(${m.rgb}, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(mx, my, m.r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    // 9) Stage 1 -> 4: Rotating, ripple-pulsing Gemini 4-point star locking 1:1 onto the character's hairpin star!
    const ignition = smoothstep(0.0, 0.34, elapsed);
    const starMelt = 1 - easeOutCubic((elapsed - T_LINE_MELT_START) / (T_LINE_MELT_END - T_LINE_MELT_START));
    const starAlpha = ignition * starMelt;
    if (starAlpha > 0.01) {
      const alignP = smootherstep(T_ALIGN_START, T_ALIGN_END, elapsed);
      const starX = startCx + (ax - startCx) * alignP;
      const starY = startCy + (ay - startCy) * alignP;

      const rot1 = easeInOutSine((elapsed - T_WAVE1) / 0.52) * (Math.PI * 0.5);
      const rot2 = easeInOutSine((elapsed - T_WAVE2) / 0.52) * (Math.PI * 0.5);
      const rot3 = easeInOutSine((elapsed - T_WAVE3) / 0.66) * (Math.PI * 0.5);
      const starAngle = rot1 + rot2 + rot3 + lay.tiltRad * alignP;

      const targetR = lay.starRy;
      const baseR0 = targetR * 0.34;
      const step1 = targetR * 0.08 * smootherstep(T_WAVE1, T_WAVE1 + 0.32, elapsed);
      const step2 = targetR * 0.10 * smootherstep(T_WAVE2, T_WAVE2 + 0.32, elapsed);
      const preAlignBase = baseR0 + step1 + step2;
      const settledBase = preAlignBase + (targetR - preAlignBase) * alignP;

      const pulse1 = wavePulse(elapsed, T_WAVE1, 0.12, 0.42) * (targetR * 0.30);
      const pulse2 = wavePulse(elapsed, T_WAVE2, 0.12, 0.42) * (targetR * 0.36);
      const pulse3 = wavePulse(elapsed, T_WAVE3, 0.14, 0.52) * (targetR * 0.36);
      const idleBreath = 1 + 0.04 * (1 - alignP) * Math.sin(elapsed * 4.4);
      const starR = Math.max(5, (settledBase + pulse1 + pulse2 + pulse3) * idleBreath);

      ctx.save();
      ctx.translate(starX, starY);

      // Dual heterochromia aura (magenta-pink + lavender + soft amber rim)
      const auraR = starR * (1.42 + 0.38 * alignP);
      const aura = ctx.createRadialGradient(0, 0, starR * 0.1, 0, 0, auraR);
      aura.addColorStop(0, `rgba(248, 168, 255, ${(0.40 * starAlpha).toFixed(3)})`);
      aura.addColorStop(0.52, `rgba(162, 114, 255, ${(0.18 * starAlpha).toFixed(3)})`);
      aura.addColorStop(0.82, `rgba(255, 206, 114, ${(0.08 * starAlpha).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(120, 72, 220, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(starAngle);
      ctx.globalAlpha = starAlpha;

      const starGrad = ctx.createLinearGradient(-starR, -starR, starR, starR);
      starGrad.addColorStop(0, '#fff2ff');
      starGrad.addColorStop(0.45, '#f29cf5');
      starGrad.addColorStop(0.78, '#9f82ff');
      starGrad.addColorStop(1, '#ffd27a');
      drawGeminiStar(
        ctx,
        0,
        0,
        starR,
        starR,
        starGrad,
        'rgba(242, 148, 250, 0.94)',
        26,
        0.448
      );
      drawGeminiStar(
        ctx,
        0,
        0,
        starR * 0.50,
        starR * 0.50,
        'rgba(255, 246, 255, 0.96)',
        'rgba(255, 226, 255, 0.9)',
        10,
        0.448
      );
      ctx.restore();
    } else if (elapsed >= T_LINE_MELT_END) {
      // Gentle ongoing shimmer glint over the character's hairpin 4-point star
      const glint = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 2.4), 3.0);
      if (glint > 0.08) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.translate(ax, ay);
        ctx.rotate(lay.tiltRad);
        const r = lay.starRy * (0.92 + 0.14 * glint);
        drawGeminiStar(
          ctx,
          0,
          0,
          r,
          r,
          `rgba(255, 226, 255, ${(0.34 * glint).toFixed(3)})`,
          `rgba(248, 170, 255, ${(0.55 * glint).toFixed(3)})`,
          18,
          0.448
        );
        ctx.restore();
      }
    }
  }

  function showSubtitle(key, parts, zhLine) {
    if (!key) {
      activeSubtitleKey = '';
      subtitleBox.classList.remove('visible');
      return;
    }
    if (activeSubtitleKey !== key) {
      activeSubtitleKey = key;
      const frag = document.createDocumentFragment();
      for (const part of parts) {
        if (typeof part === 'string') {
          frag.appendChild(document.createTextNode(part));
        } else if (part && part.highlight === 'gemini') {
          const wrap = document.createElement('span');
          wrap.className = 'gemini-accent';
          const spark = document.createElement('span');
          spark.className = 'gemini-spark';
          spark.textContent = '\u2726';
          wrap.appendChild(spark);
          wrap.appendChild(document.createTextNode(part.text));
          frag.appendChild(wrap);
        }
      }
      subtitleText.replaceChildren(frag);
      subtitleZh.textContent = zhLine || '';
    }
    subtitleBox.classList.add('visible');
  }

  function finishAndReveal(skipped = false) {
    if (finishing) return;
    finishing = true;
    if (rafId) cancelAnimationFrame(rafId);

    if (skipped) {
      fadeOutAllAudio(0.26);
      window.launcherAPI.requestReveal();
      stage.classList.add('revealing-fast');
      setTimeout(() => {
        window.launcherAPI.notifyFinished();
      }, 340);
      return;
    }

    fadeOutAllAudio(0.90);
    playTransitionSfx(config.introVolume * 0.88);
    window.launcherAPI.requestReveal();
    setTimeout(() => {
      stage.classList.add('revealing');
      setTimeout(() => {
        window.launcherAPI.notifyFinished();
      }, 1300);
    }, 90);
  }

  async function startSplashSequence() {
    greetingLine.textContent = `${getGreetingPrefix()}, ${config.userName || 'Starfarer'}`;

    await ensureAudioReady().catch(() => {});
    playOneShotBuffer(sfxIntroBuf, config.introVolume * 0.90);

    let currentElapsed = 0;
    const t0 = performance.now();
    window.__getSplashElapsed = () => currentElapsed;
    const tick = () => {
      if (finishing) return;
      const elapsed = (performance.now() - t0) / 1000;
      currentElapsed = elapsed;

      renderFrame(elapsed);

      if (elapsed >= 3.10) {
        brandBadge.classList.add('visible');
      }

      if (elapsed >= T_VOICE1 && elapsed < T_VOICE2 - 0.30) {
        showSubtitle('line1', ['Beyond the stars, gravity lets go.'], '星海之外，重力悄然失重。');
        if (!voice1Played) {
          voice1Played = true;
          playOneShotBuffer(voice1Buf, config.introVolume * 1.15, true);
        }
      } else if (elapsed >= T_VOICE2 && elapsed < T_GREETING - 0.20) {
        showSubtitle(
          'line2',
          ["Hi, I'm ", { highlight: 'gemini', text: 'Gemini' }, '! Where to today?'],
          '你好，我是 Gemini，今天想一起去哪里探索？'
        );
        if (!voice2Played) {
          voice2Played = true;
          playOneShotBuffer(voice2Buf, config.introVolume * 1.15, true);
        }
      } else {
        showSubtitle('', null, '');
      }

      if (!greetingShown && elapsed >= T_GREETING) {
        greetingShown = true;
        sceneCanvas.classList.add('softening');
        greetingLayer.classList.add('visible');
      }

      if (!audioExiting && elapsed >= T_AUDIO_EXIT) {
        beginSoftAudioExit();
      }

      if (elapsed >= T_FINISH) {
        finishAndReveal(false);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') finishAndReveal(true);
  });

  window.addEventListener('dblclick', () => {
    const t = typeof window.__getSplashElapsed === 'function' ? window.__getSplashElapsed() : 99;
    if (t >= 2.0) finishAndReveal(true);
  });

  window.launcherAPI.onWindowMode((st) => {
    if (st) setWindowMode(st.isMaximized);
  });

  async function bootstrap() {
    initStarfield();
    const state = await window.launcherAPI.getInitialState();
    if (state && state.config) config = { ...config, ...state.config };
    setWindowMode(Boolean(state && state.isMaximized));

    try {
      const res = await fetch('../assets/character_meta.json');
      if (res.ok) {
        charMeta = await res.json();
      }
    } catch (err) {
      console.warn('[overlay] Using default character metadata:', err);
    }

    try {
      charImg = await loadImage(charMeta.mainFile || '../assets/character_main.png');
      buildCharacterLineArt(charImg);
    } catch (err) {
      console.warn('[overlay] Failed to load character_main.png:', err);
    }

    if (Array.isArray(charMeta.charms) && charMeta.charms.length > 0) {
      const loaded = await Promise.all(
        charMeta.charms.map(async (c) => {
          try {
            const img = await loadImage(c.file);
            return { ...c, img };
          } catch {
            return null;
          }
        })
      );
      charmAssets = loaded.filter(Boolean);
    }

    startSplashSequence();
  }

  bootstrap();
})();
