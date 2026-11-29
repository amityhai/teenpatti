'use strict';
// Synthesised sound effects (Web Audio API). No audio files needed.
// Sound.play(name, delaySeconds) · Sound.muted · Sound.setMuted(bool)
const Sound = (() => {
  let ctx = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem('tp_muted') === '1'; } catch {}

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      master = ctx.createGain();
      master.gain.value = 0.6;
      master.connect(comp).connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  // Browsers only allow audio after a user gesture.
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) addEventListener(ev, () => ensure(), { passive: true });

  function tone({ f = 440, f2, type = 'sine', t = 0, dur = 0.2, vol = 0.2, attack = 0.004 }) {
    const s = ctx.currentTime + t;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, s);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, s + dur);
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(vol, s + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    o.connect(g).connect(master);
    o.start(s);
    o.stop(s + dur + 0.05);
  }

  function noise({ t = 0, dur = 0.12, vol = 0.25, filter = 'bandpass', f = 2000, f2, q = 1, attack = 0.004 }) {
    const s = ctx.currentTime + t;
    const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    flt.type = filter;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(f, s);
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, s + dur);
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(vol, s + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
    src.connect(flt).connect(g).connect(master);
    src.start(s, Math.random() * 0.5);
    src.stop(s + dur + 0.05);
  }

  const rand = (a, b) => a + Math.random() * (b - a);

  // One chip / coin clink: bright inharmonic partials plus a tiny tick.
  function clink(t, vol = 0.1) {
    const f = rand(2500, 3400);
    tone({ f, t, dur: rand(0.16, 0.26), vol });
    tone({ f: f * 1.47, t, dur: 0.12, vol: vol * 0.5 });
    tone({ f: f * 2.09, t, dur: 0.07, vol: vol * 0.3 });
    noise({ t, dur: 0.02, vol: vol * 0.9, filter: 'highpass', f: 6000 });
  }
  function chips(n, t = 0, spread = 0.05) {
    for (let i = 0; i < n; i++) clink(t + i * spread + rand(0, 0.015), rand(0.06, 0.11));
    tone({ f: 220, f2: 140, t, dur: 0.08, vol: 0.05, type: 'triangle' }); // the stack landing
  }

  const SOUNDS = {
    click() {
      noise({ dur: 0.025, vol: 0.08, filter: 'highpass', f: 3500 });
      tone({ f: 1900, dur: 0.025, vol: 0.03 });
    },
    deal() {
      for (let i = 0; i < 6; i++) {
        noise({ t: i * 0.11, dur: 0.09, vol: 0.3, f: 3000, f2: 700, q: 0.8 });
        tone({ f: 170, f2: 110, t: i * 0.11 + 0.06, dur: 0.05, vol: 0.06, type: 'triangle' });
      }
    },
    flip() {
      noise({ dur: 0.08, vol: 0.25, f: 1200, f2: 4200, q: 0.9 });
      noise({ t: 0.08, dur: 0.08, vol: 0.2, f: 1400, f2: 4500, q: 0.9 });
      noise({ t: 0.16, dur: 0.08, vol: 0.18, f: 1600, f2: 4800, q: 0.9 });
    },
    chaal() { chips(3); },
    raise() { chips(7, 0, 0.045); },
    show() {
      noise({ dur: 0.35, vol: 0.18, f: 600, f2: 5000, q: 0.7, attack: 0.15 });
      tone({ f: 880, t: 0.3, dur: 0.6, vol: 0.09 });
      tone({ f: 1320, t: 0.3, dur: 0.5, vol: 0.05 });
    },
    pack() {
      noise({ dur: 0.22, vol: 0.3, filter: 'lowpass', f: 500 });
      tone({ f: 130, f2: 70, dur: 0.22, vol: 0.12, type: 'triangle' });
    },
    win() { // cash register "ka-ching" and falling coins
      noise({ dur: 0.04, vol: 0.2, filter: 'highpass', f: 2500 });
      tone({ f: 1568, dur: 0.07, vol: 0.08, type: 'triangle' });
      for (const [f, v] of [[2093, 0.11], [2637, 0.07], [3136, 0.05], [4186, 0.03]]) tone({ f, t: 0.08, dur: 1.1, vol: v });
      for (let i = 0; i < 12; i++) clink(0.25 + i * rand(0.04, 0.07), rand(0.04, 0.09));
    },
    lose() {
      tone({ f: 392, f2: 370, dur: 0.35, vol: 0.12, type: 'triangle' });
      tone({ f: 311, f2: 277, t: 0.2, dur: 0.6, vol: 0.12, type: 'triangle' });
    },
    split() {
      tone({ f: 523, dur: 0.3, vol: 0.1 });
      tone({ f: 523, t: 0.18, dur: 0.4, vol: 0.08 });
      chips(3, 0.1);
    },
    turn() {
      tone({ f: 659, dur: 0.25, vol: 0.09 });
      tone({ f: 988, t: 0.12, dur: 0.4, vol: 0.08 });
    },
    join() {
      tone({ f: 523, dur: 0.2, vol: 0.09 });
      tone({ f: 659, t: 0.1, dur: 0.2, vol: 0.09 });
      tone({ f: 784, t: 0.2, dur: 0.4, vol: 0.09 });
    },
    error() { tone({ f: 170, dur: 0.14, vol: 0.06, type: 'square' }); },
    coin() { clink(0, 0.1); },
  };

  return {
    get muted() { return muted; },
    setMuted(m) {
      muted = !!m;
      try { localStorage.setItem('tp_muted', muted ? '1' : '0'); } catch {}
      if (ctx) muted ? ctx.suspend() : ctx.resume();
    },
    play(name, delay = 0) {
      if (muted || !SOUNDS[name]) return;
      const run = () => { try { if (ensure()) SOUNDS[name](); } catch {} };
      delay ? setTimeout(run, delay * 1000) : run();
    },
  };
})();
