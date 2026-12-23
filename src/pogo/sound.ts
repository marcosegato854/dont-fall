let audio: AudioContext | null = null;

/** Browsers only allow sound after a click, so this is called from the play button. */
export function unlockAudio(): void {
  audio ??= new AudioContext();
  void audio.resume();
}

function tone(type: OscillatorType, from: number, to: number, seconds: number, volume: number): void {
  if (!audio) return;
  const now = audio.currentTime;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, now);
  oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(now);
  oscillator.stop(now + seconds);
}

/** Pitch rises with timing quality and chain length, so good rhythm can be heard. */
export function playBoing(quality: number, chain: number): void {
  const pitch = 140 + quality * 110 + Math.min(chain, 6) * 35;
  tone('triangle', pitch, pitch * 2.1, 0.22, 0.12 + quality * 0.14);
}

export function playLand(speed: number): void {
  tone('sine', 150, 55, 0.1, Math.min(0.3, 0.05 + speed * 0.012));
}

export function playCrash(): void {
  tone('square', 190, 45, 0.3, 0.1);
}
