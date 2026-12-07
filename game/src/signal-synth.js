// SignalSynth: the cutter's voice. Every sound is synthesized with
// WebAudio after a user gesture; nothing is loaded from a file. Thrust is
// a low tone that follows the engine, each site answers at its own pitch,
// and docking plays the notes actually collected. Muting changes no rule.

function createSynth() {
  const synth = {
    ctx: null,
    master: null,
    thrustOsc: null,
    thrustGain: null,
    muted: false,
  };
  return synth;
}

// Start audio. Called only from a user gesture (a key or a click).
function ensureAudio(synth) {
  if (synth.ctx !== null) {
    if (synth.ctx.state === 'suspended') synth.ctx.resume();
    return true;
  }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    synth.ctx = new Ctx();
    synth.master = synth.ctx.createGain();
    synth.master.gain.value = synth.muted ? 0 : 0.25;
    synth.master.connect(synth.ctx.destination);
    synth.thrustOsc = synth.ctx.createOscillator();
    synth.thrustOsc.type = 'sawtooth';
    synth.thrustOsc.frequency.value = 52;
    synth.thrustGain = synth.ctx.createGain();
    synth.thrustGain.gain.value = 0;
    synth.thrustOsc.connect(synth.thrustGain);
    synth.thrustGain.connect(synth.master);
    synth.thrustOsc.start();
    return true;
  } catch (err) {
    synth.ctx = null;
    return false;
  }
}

function setMuted(synth, muted) {
  synth.muted = muted;
  if (synth.master !== null) synth.master.gain.value = muted ? 0 : 0.25;
}

// Follow the engine: a low tone while thrusting, quiet while coasting.
function synthThrust(synth, thrusting) {
  if (synth.ctx === null || synth.thrustGain === null) return;
  const target = thrusting && !synth.muted ? 0.12 : 0;
  synth.thrustGain.gain.setTargetAtTime(target, synth.ctx.currentTime, 0.05);
}

// One short note at a pitch, for pings, locks, and findings.
function synthNote(synth, freq, seconds, type) {
  if (synth.ctx === null || synth.master === null || synth.muted) return;
  const t = synth.ctx.currentTime;
  const osc = synth.ctx.createOscillator();
  osc.type = type || 'sine';
  osc.frequency.value = freq;
  const gain = synth.ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.35, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
  osc.connect(gain);
  gain.connect(synth.master);
  osc.start(t);
  osc.stop(t + seconds + 0.05);
}

// The notes the mission actually collected, in the order they were filed.
function synthDocking(synth, mission) {
  if (synth.ctx === null) return;
  const names = mission.log.map((entry) => entry.site);
  let played = 0;
  for (let i = 0; i < SITE_DEFS.length; i += 1) {
    if (names.indexOf(SITE_DEFS[i].name) === -1) continue;
    window.setTimeout(
      ((freq) => () => synthNote(synth, freq, 0.5, 'triangle'))(SITE_DEFS[i].pitch),
      180 * played,
    );
    played += 1;
  }
  window.setTimeout(() => synthNote(synth, 784, 0.7, 'triangle'), 180 * played + 120);
}
