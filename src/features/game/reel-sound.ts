/**
 * The sounds of the photo reel (PhotoReel.tsx), made in the browser with the
 * Web Audio API so there are no sound files to load: a short mechanical click
 * each time a new photo passes the window, and a two-note ding when it lands.
 *
 * The page is opened by pressing "Start writing", so the browser normally
 * allows sound straight away. If it does not, the reel simply runs silent.
 */

type ReelSound = { tick(): void; ding(): void; close(): void };

const SILENT: ReelSound = { tick() {}, ding() {}, close() {} };

export function createReelSound(): ReelSound {
  const Context =
    typeof window === "undefined" ? undefined : (window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!Context) return SILENT;
  let ctx: AudioContext;
  try {
    ctx = new Context();
  } catch {
    return SILENT;
  }
  void ctx.resume().catch(() => {});

  const out = ctx.createGain();
  out.gain.value = 0.6;
  out.connect(ctx.destination);

  // A burst of noise, used for every click.
  const noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.03), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);

  return {
    tick() {
      if (ctx.state !== "running") return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 1800 + Math.random() * 600;
      band.Q.value = 6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.5, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
      src.connect(band).connect(gain).connect(out);
      src.start(t);
    },
    ding() {
      if (ctx.state !== "running") return;
      const t = ctx.currentTime;
      // Two bright notes, the second a fifth above, like a bell on a counter.
      [
        [1046.5, 0],
        [1568, 0.11],
      ].forEach(([freq, delay]) => {
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.value = freq;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, t + delay);
        gain.gain.exponentialRampToValueAtTime(0.28, t + delay + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.7);
        osc.connect(gain).connect(out);
        osc.start(t + delay);
        osc.stop(t + delay + 0.75);
      });
    },
    close() {
      // Let the ding ring out before letting go of the audio.
      setTimeout(() => void ctx.close().catch(() => {}), 1200);
    },
  };
}
