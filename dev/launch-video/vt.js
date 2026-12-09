/*
 * Virtual time for one office "take".
 *
 * The office (media/office.js) is a live simulation: it steps on performance.now(), timers and
 * requestAnimationFrame, and rolls dice with Math.random(). To film it frame by frame, this script is
 * put at the top of the preview page before the office loads. It replaces the clocks, the timers, the
 * dice and the sound card with ones the film controls:
 *
 *   __vt.step(ms)   moves the clock on, runs the timers that came due and one animation frame
 *   __vt.sounds     every note the office asked its AudioContext to play, with its start time
 *
 * With the same seed the office plays out the same way every time, so a render can be repeated.
 */
(() => {
  const cfg = window.__vtConfig || {};
  const EPOCH = new Date(2026, 11, 9, 10, 0, 0).getTime(); // a fixed wall clock
  let t = 0; // virtual milliseconds since the page loaded

  // ---- clocks
  const RealDate = Date;
  class VirtualDate extends RealDate {
    constructor(...args) {
      if (args.length) super(...args);
      else super(EPOCH + t);
    }
    static now() {
      return EPOCH + t;
    }
  }
  window.Date = VirtualDate;
  performance.now = () => t;
  if (cfg.dpr) Object.defineProperty(window, 'devicePixelRatio', { get: () => cfg.dpr });

  // ---- dice (mulberry32)
  let seed = (cfg.seed || 1) >>> 0;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let r = seed;
    r = Math.imul(r ^ (r >>> 15), r | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };

  // ---- timers and animation frames
  const realSetTimeout = window.setTimeout.bind(window);
  let nextId = 1;
  const timers = new Map();
  let frames = [];
  window.setTimeout = (fn, ms = 0, ...args) => {
    const id = nextId++;
    timers.set(id, { at: t + Math.max(0, +ms || 0), fn, args });
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    const every = Math.max(1, +ms || 0);
    const id = nextId++;
    timers.set(id, { at: t + every, every, fn, args });
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);
  window.requestAnimationFrame = (fn) => {
    const id = nextId++;
    frames.push({ id, fn });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    frames = frames.filter((f) => f.id !== id);
  };
  const run = (fn, args) => {
    try {
      if (typeof fn === 'function') fn(...args);
    } catch (e) {
      console.error(e);
    }
  };

  // ---- sound: nothing is played; every note is written down
  const sounds = [];
  class Param {
    constructor(value) {
      this.value = value;
      this.events = [];
    }
    setValueAtTime(v, at) {
      this.events.push(['set', v, at]);
      return this;
    }
    exponentialRampToValueAtTime(v, at) {
      this.events.push(['exp', v, at]);
      return this;
    }
    linearRampToValueAtTime(v, at) {
      this.events.push(['lin', v, at]);
      return this;
    }
    setTargetAtTime(v, at, k) {
      this.events.push(['target', v, at, k]);
      return this;
    }
    cancelScheduledValues() {
      return this;
    }
  }
  class Node {
    constructor(kind) {
      this.kind = kind;
      this.outs = [];
    }
    connect(dest) {
      this.outs.push(dest);
      return dest;
    }
    disconnect() {}
  }
  class FakeAudioContext {
    constructor() {
      this.destination = new Node('destination');
      this.state = 'running';
      this.sampleRate = 48000;
    }
    get currentTime() {
      return t / 1000;
    }
    resume() {
      return Promise.resolve();
    }
    createGain() {
      const n = new Node('gain');
      n.gain = new Param(1);
      return n;
    }
    createBiquadFilter() {
      const n = new Node('filter');
      n.type = 'lowpass';
      n.frequency = new Param(350);
      n.Q = new Param(1);
      return n;
    }
    createOscillator() {
      const n = new Node('osc');
      n.type = 'sine';
      n.frequency = new Param(440);
      n.start = (at) => {
        n.startAt = at;
        sounds.push(n);
      };
      n.stop = (at) => {
        n.stopAt = at;
      };
      return n;
    }
  }
  window.AudioContext = window.webkitAudioContext = FakeAudioContext;

  /** The notes so far as plain data: wave, pitch curve, and the volume curve of the gain it runs through. */
  function soundLog() {
    return sounds.map((o) => {
      // The office wires every note as oscillator -> its own gain -> a shared gain. The note's own
      // envelope is the first gain; the shared ones (volume) are left to the film's mix.
      const own = o.outs[0];
      return {
        type: o.type,
        start: o.startAt,
        stop: o.stopAt,
        freq: o.frequency.events,
        gain: own && own.gain ? own.gain.events : [],
      };
    });
  }

  window.__vt = {
    now: () => t,
    sounds: soundLog,
    /** A real pause, so messages posted between windows get delivered. */
    settle: () => new Promise((done) => realSetTimeout(done, 0)),
    step(ms) {
      const target = t + ms;
      for (;;) {
        let due = null;
        let dueId = 0;
        for (const [id, timer] of timers) {
          if (timer.at <= target && (!due || timer.at < due.at)) {
            due = timer;
            dueId = id;
          }
        }
        if (!due) break;
        t = Math.max(t, due.at);
        if (due.every) due.at += due.every;
        else timers.delete(dueId);
        run(due.fn, due.args);
      }
      t = target;
      const now = frames;
      frames = [];
      for (const f of now) run(f.fn, [t]);
    },
  };
})();
