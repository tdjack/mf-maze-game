// sound.js — tiny WebAudio bleeps for Lantern Maze. No audio files, no
// network; the context is created on the first user gesture.

export function createSound() {
  let ctx = null;
  let enabled = true;
  let unlocked = false;

  function ensure() {
    if (!ctx) {
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
      } catch {
        ctx = null;
      }
    }
    if (ctx && ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }

  function tone(freq, durMs, type = 'sine', gain = 0.05, whenMs = 0) {
    if (!enabled || !unlocked) return;
    const ac = ensure();
    if (!ac) return;
    const t0 = ac.currentTime + whenMs / 1000;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);
    osc.connect(g).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + durMs / 1000 + 0.05);
  }

  return {
    unlock() {
      unlocked = true;
      ensure();
    },
    toggle() {
      enabled = !enabled;
      return enabled;
    },
    get enabled() {
      return enabled;
    },
    step() {
      tone(220, 60, 'triangle', 0.025);
    },
    coin() {
      tone(880, 90, 'sine', 0.05);
      tone(1318, 140, 'sine', 0.045, 70);
    },
    blocked() {
      tone(110, 90, 'square', 0.02);
    },
    win() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 220, 'sine', 0.05, i * 110));
    },
  };
}
