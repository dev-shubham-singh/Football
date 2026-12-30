// All sound is synthesised with the Web Audio API: no recorded assets.
import { settings } from '../core/store.js';

let ctx, sfx, music, crowdGain, noiseBuf, crowdBase = 0.12, musicTimer = null, beat = 0;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    sfx = ctx.createGain(); music = ctx.createGain(); sfx.connect(ctx.destination); music.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 3 + (Math.random() - 0.5) * 0.15; }
    // Looping crowd bed with a slow swell.
    crowdGain = ctx.createGain(); crowdGain.gain.value = 0; crowdGain.connect(sfx);
    for (const [freq, q, rate] of [[420, 0.6, 0.9], [1100, 0.9, 1.13]]) {
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; src.playbackRate.value = rate;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      lfo.frequency.value = 0.13 * rate; lg.gain.value = 0.25; g.gain.value = 0.9;
      lfo.connect(lg).connect(g.gain); lfo.start();
      src.connect(f).connect(g).connect(crowdGain); src.start();
    }
  }
  if (ctx.state !== 'running') ctx.resume();
  setVolumes();
}
export function setVolumes() { if (ctx) { sfx.gain.value = settings.sound; music.gain.value = settings.music * 0.5; } }
export function suspendAudio(s) { if (ctx) (s ? ctx.suspend() : ctx.resume()); }

function tone(freq, dur, { type = 'sine', vol = 0.3, to, delay = 0, out = sfx, attack = 0.005 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, freq, vol, { attack = 0.005, delay = 0, type = 'bandpass', q = 0.8, to } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true;
  f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (to) f.frequency.linearRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function whistle(dur, delay = 0) {
  for (const f of [2250, 2330]) tone(f, dur, { type: 'square', vol: 0.05, delay, attack: 0.02 });
}

// Supporters clapping and drumming along during matches.
let chant = 0;
setInterval(() => {
  if (!ctx || ctx.state !== 'running' || crowdBase < 0.1) return;
  const step = chant++ % 40;
  if ([0, 2, 4, 5, 6].includes(step)) { noise(0.07, 1900, 0.16); noise(0.05, 2600, 0.1, { delay: 0.015 }); tone(95, 0.16, { vol: 0.12, to: 60 }); }
}, 230);

export const sound = {
  click() { tone(880, 0.07, { type: 'triangle', vol: 0.15, to: 1320 }); },
  kick(power = 15) { const v = Math.min(1, power / 28); tone(160, 0.11, { vol: 0.25 + v * 0.45, to: 50 }); noise(0.05, 1800, 0.2 + v * 0.3); },
  bounce() { tone(120, 0.08, { vol: 0.15, to: 60 }); },
  post() { tone(620, 0.5, { type: 'triangle', vol: 0.45 }); tone(1480, 0.3, { vol: 0.15 }); },
  net() { noise(0.35, 3000, 0.3, { type: 'highpass' }); },
  whistle(kind) {
    if (kind === 'half') { whistle(0.4); whistle(0.8, 0.5); }
    else if (kind === 'full') { whistle(0.35); whistle(0.35, 0.45); whistle(1.1, 0.9); }
    else whistle(kind === 'stop' ? 0.25 : 0.5);
  },
  cheer() { noise(3.5, 700, 1.3, { attack: 0.15, q: 0.4, to: 1200 }); noise(3, 1800, 0.45, { attack: 0.3 }); [392, 494, 587, 784].forEach((f, i) => tone(f, 0.45, { type: 'sawtooth', vol: 0.07, delay: 0.25 + i * 0.13 })); },
  ooh() { noise(1.3, 600, 0.75, { attack: 0.2, to: 300, q: 1.4 }); },
  applause() { for (let i = 0; i < 28; i++) noise(0.05, 2200, 0.12, { delay: Math.random() * 1.4 }); },
  boo() { noise(1.5, 250, 0.7, { attack: 0.25, q: 2 }); },
  start() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.2, delay: i * 0.12 })); },
};

export function setCrowd(level) {
  crowdBase = level;
  if (ctx && crowdGain) crowdGain.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
}
export const crowdLevel = () => crowdBase;

/** Simple original menu loop generated note by note. */
export function setMusic(on) {
  clearInterval(musicTimer); musicTimer = null;
  if (!on) return;
  const chords = [[262, 330, 392], [196, 247, 392], [220, 262, 440], [175, 262, 349]];
  musicTimer = setInterval(() => {
    if (!ctx || ctx.state !== 'running') return;
    const c = chords[Math.floor(beat / 8) % 4];
    if (beat % 8 === 0) for (const f of c) tone(f, 2.2, { type: 'triangle', vol: 0.09, out: music, attack: 0.25 });
    if (beat % 4 === 0) tone(c[0] / 2, 0.45, { vol: 0.35, out: music });
    tone(c[(beat * 2) % 3] * 2, 0.18, { type: 'sine', vol: beat % 2 ? 0.05 : 0.09, out: music });
    beat++;
  }, 230);
}

export function playEvent(e, match) {
  switch (e.type) {
    case 'kick': case 'header': sound.kick(e.power); break;
    case 'block': case 'tackled': sound.kick(8); break;
    case 'bounce': sound.bounce(); break;
    case 'touch': if (match.userSide !== null) sound.kick(2); break;
    case 'control': sound.kick(e.heavy ? 9 : 4); break;
    case 'post': sound.post(); break;
    case 'net': sound.net(); break;
    case 'whistle': sound.whistle(e.kind); break;
    case 'goal': sound.cheer(); break;
    case 'save': case 'woodwork': case 'miss': sound.ooh(); if (e.type === 'save') sound.applause(); break;
    case 'foul': sound.whistle('stop'); if (e.team === 0) sound.boo(); break;
    case 'offside': sound.whistle('stop'); break;
    case 'drillGood': sound.start(); break;
    case 'drillBad': sound.ooh(); break;
  }
}
