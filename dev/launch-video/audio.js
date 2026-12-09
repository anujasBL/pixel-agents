/*
 * The soundtrack, made from scratch (no samples, nothing to license): a chiptune loop over the same
 * four chords as the office's own lo-fi music (Cmaj7, Am7, Fmaj7, G7), with the scene cuts on the
 * bar lines. On top go the office's real chimes (a call, a push, tests passing, a basket), at the
 * moments the office played them while it was being filmed.
 *
 * soundtrack({ duration, sounds }) returns a 48 kHz stereo WAV file as a Buffer.
 */
const SR = 48000;
const BAR = 2.5; // 96 beats a minute
const STEP = BAR / 16;

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const WAVES = {
  sine: (p) => Math.sin(2 * Math.PI * p),
  triangle: (p) => 1 - 4 * Math.abs((p % 1) - 0.5),
  square: (p) => (p % 1 < 0.5 ? 1 : -1),
  pulse: (p) => (p % 1 < 0.25 ? 1 : -1),
  sawtooth: (p) => 2 * (p % 1) - 1,
};

/** The value of a Web Audio parameter at time t, from the list of changes scheduled on it. */
function automation(events, t, initial) {
  let v = initial;
  let at = 0;
  for (const [kind, to, when] of events) {
    if (t < when) {
      const k = when > at ? (t - at) / (when - at) : 1;
      if (kind === 'exp' && v > 0 && to > 0) return v * (to / v) ** k;
      if (kind === 'lin') return v + (to - v) * k;
      return v;
    }
    v = to;
    at = when;
  }
  return v;
}

function soundtrack({ duration, sounds = [] }) {
  const N = Math.ceil(duration * SR);
  const L = new Float32Array(N);
  const R = new Float32Array(N);
  let seed = 20261209;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648) - 1;

  /** Mix a sound in: fn(seconds since it began) gives the sample. pan is -1 (left) to 1 (right). */
  function add(start, len, pan, fn) {
    const first = Math.round(start * SR);
    const count = Math.round(len * SR);
    const gl = Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < count; i++) {
      const at = first + i;
      if (at < 0 || at >= N) continue;
      const s = fn(i / SR, i);
      L[at] += s * gl;
      R[at] += s * gr;
    }
  }

  function tone(start, len, midi, { wave = 'square', gain = 0.1, pan = 0, decay = 0, vibrato = 0 } = {}) {
    const f = hz(midi);
    let phase = 0;
    add(start, len + 0.03, pan, (t) => {
      phase += (f * (1 + vibrato * Math.sin(2 * Math.PI * 6 * t) * Math.min(1, t * 4))) / SR;
      const attack = Math.min(1, t / 0.004);
      const release = t > len ? Math.max(0, 1 - (t - len) / 0.03) : 1;
      return WAVES[wave](phase) * gain * attack * release * Math.exp(-decay * t);
    });
  }
  function kick(start, gain = 0.85) {
    let phase = 0;
    add(start, 0.26, 0, (t) => {
      phase += (46 + 120 * Math.exp(-t * 30)) / SR;
      return Math.sin(2 * Math.PI * phase) * gain * Math.exp(-t * 13) * Math.min(1, t / 0.002);
    });
  }
  function snare(start, gain = 0.34) {
    let last = 0;
    add(start, 0.2, 0.05, (t) => {
      const n = noise();
      const bright = n - last * 0.6; // rough high-pass
      last = n;
      return (bright * Math.exp(-t * 24) + Math.sin(2 * Math.PI * 185 * t) * 0.7 * Math.exp(-t * 34)) * gain;
    });
  }
  function hat(start, gain = 0.1, ring = 95, pan = 0.25) {
    let last = 0;
    add(start, 5 / ring + 0.02, pan, (t) => {
      const n = noise();
      const bright = n - last;
      last = n;
      return bright * gain * Math.exp(-t * ring);
    });
  }
  /** Noise that swells into a cut. */
  function swell(end, len, gain) {
    let low = 0;
    add(end - len, len, 0, (t) => {
      const k = t / len;
      low += (noise() - low) * (0.02 + 0.5 * k * k);
      return low * gain * k * k;
    });
  }

  // ---- the tune
  const CHORDS = {
    C: [48, 60, 64, 67, 71],
    Am: [45, 57, 60, 64, 67],
    F: [41, 57, 60, 65, 64],
    G: [43, 59, 62, 65, 67],
  };
  // One chord per half bar. Bar 1 is the hook, bar 2 the reveal, bar 8 the outro.
  const HARMONY = ['Am', 'Am', 'C', 'C', 'Am', 'Am', 'F', 'F', 'C', 'C', 'G', 'G', 'F', 'G', 'C', 'C'];
  // The lead, in eighth notes (0 = rest).
  const LEAD = [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [72, 0, 76, 79, 0, 84, 0, 79],
    [81, 0, 79, 76, 0, 72, 76, 0],
    [77, 0, 81, 84, 0, 81, 77, 0],
    [76, 79, 0, 84, 0, 79, 76, 0],
    [74, 0, 79, 83, 0, 86, 83, 79],
    [77, 81, 84, 0, 79, 83, 86, 91],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ];
  const bars = Math.ceil(duration / BAR);
  for (let bar = 0; bar < bars; bar++) {
    const t0 = bar * BAR;
    const hook = bar === 0;
    const outro = bar === bars - 1;
    for (let step = 0; step < 16; step++) {
      const t = t0 + step * STEP;
      const chord = CHORDS[HARMONY[Math.min(HARMONY.length - 1, bar * 2 + (step >> 3))]];
      if (hook) {
        // Just a pulse and a ticking clock: something is going on, but you can't see what.
        if (step % 4 === 0) tone(t, STEP * 1.6, chord[0], { wave: 'triangle', gain: 0.3, decay: 3 });
        if (step % 2 === 0) hat(t, 0.045, 140, step % 4 ? 0.4 : -0.4);
        continue;
      }
      if (outro) {
        if (step === 0) {
          kick(t);
          hat(t, 0.2, 3.2, 0);
          for (const [i, m] of [60, 64, 67, 72].entries()) tone(t, 1.9, m, { wave: 'pulse', gain: 0.07, pan: i % 2 ? 0.4 : -0.4, decay: 1.6 });
          tone(t, 2.0, 36, { wave: 'triangle', gain: 0.42, decay: 1.1 });
          [72, 76, 79, 84].forEach((m, i) => tone(t + i * STEP, i === 3 ? 1.4 : STEP * 0.9, m, { wave: 'square', gain: 0.13, decay: i === 3 ? 1.6 : 0, vibrato: i === 3 ? 0.006 : 0 }));
        }
        continue;
      }
      // drums
      if (step === 0 || step === 7 || step === 8) kick(t, step === 7 ? 0.55 : 0.85);
      if (step === 4 || step === 12) snare(t);
      if (bar === 6 && step >= 13) snare(t, 0.2 + (step - 13) * 0.05); // a fill into the outro
      hat(t, step % 4 === 2 ? 0.11 : step % 2 ? 0.035 : 0.07, step % 4 === 2 ? 45 : 110);
      if (step === 0 && bar === 1) hat(t, 0.22, 3, 0); // the crash on the reveal
      // bass
      if ([0, 3, 6, 8, 11, 14].includes(step)) tone(t, STEP * 1.7, chord[0] + (step % 8 === 6 ? 12 : 0), { wave: 'triangle', gain: 0.4, decay: 2 });
      // a running arpeggio
      const arp = chord[1 + ((step * 3) % 4)] + (step % 8 >= 4 ? 12 : 0);
      tone(t, STEP * 0.8, arp, { wave: 'pulse', gain: 0.045, pan: step % 2 ? 0.5 : -0.5, decay: 6 });
      // the lead
      const note = step % 2 === 0 ? LEAD[bar][step / 2] : 0;
      if (note) tone(t, STEP * 1.7, note, { wave: 'square', gain: 0.11, pan: 0.1, decay: 2.5, vibrato: 0.004 });
    }
    if (!outro && !hook) swell(t0 + BAR, bar === 6 ? 0.5 : 0.22, bar === 6 ? 0.3 : 0.16);
  }
  swell(BAR, 1.1, 0.4); // into the reveal

  // ---- the office's own sounds
  const CHIME = 5.5; // they are written very quiet, for a tool that sits in a panel all day
  for (const s of sounds) {
    const wave = WAVES[s.type] || WAVES.sine;
    const f0 = s.freq.length ? s.freq[0][1] : 440;
    let phase = 0;
    add(s.start, Math.max(0, s.stop - s.start), 0, (t) => {
      const at = s.start + t;
      phase += automation(s.freq, at, f0) / SR;
      return wave(phase) * automation(s.gain, at, 0) * CHIME;
    });
  }

  // ---- finish: fade the tail, level it, write the file
  const fade = Math.round(0.45 * SR);
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const k = i > N - fade ? (N - i) / fade : 1;
    L[i] = Math.tanh(L[i] * 1.15) * k;
    R[i] = Math.tanh(R[i] * 1.15) * k;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  }
  const level = peak > 0 ? 0.89 / peak : 1;
  const wav = Buffer.alloc(44 + N * 4);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + N * 4, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(2, 22); // stereo
  wav.writeUInt32LE(SR, 24);
  wav.writeUInt32LE(SR * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) {
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * level)) * 32767), 44 + i * 4);
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * level)) * 32767), 46 + i * 4);
  }
  return wav;
}

module.exports = { soundtrack };
