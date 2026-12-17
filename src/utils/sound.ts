// 100% procedural Web Audio chimes & gentle holiday music box (zero external audio files)

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private musicInterval: number | null = null;
  private noteIndex: number = 0;

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) {
      this.stopMusicBox();
    }
  }

  private playTone(
    freq: number,
    duration: number,
    delay: number = 0,
    gainPeak: number = 0.08,
    type: OscillatorType = 'sine',
  ) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playOrnamentChime() {
    this.playTone(880, 0.22, 0, 0.055, 'triangle');
    this.playTone(1318.5, 0.28, 0.07, 0.045, 'sine');
  }

  public playGiftReceivedChime() {
    // Warm festive celesta triad
    this.playTone(523.25, 0.24, 0, 0.06, 'sine');
    this.playTone(659.25, 0.24, 0.09, 0.06, 'sine');
    this.playTone(783.99, 0.32, 0.18, 0.07, 'triangle');
    this.playTone(1046.5, 0.45, 0.27, 0.06, 'sine');
  }

  public playGiftSendWhoosh() {
    this.playTone(587.33, 0.16, 0, 0.045, 'sine');
    this.playTone(880.0, 0.22, 0.08, 0.05, 'triangle');
  }

  public playGiftUnwrapChime() {
    this.playTone(659.25, 0.18, 0, 0.06, 'triangle');
    this.playTone(987.77, 0.25, 0.06, 0.06, 'sine');
    this.playTone(1318.5, 0.38, 0.13, 0.055, 'sine');
  }

  public startMusicBox() {
    if (this.muted || this.musicInterval !== null || typeof window === 'undefined') {
      return;
    }
    // Gentle winter lullaby melody (Hz)
    const melody = [
      659.25, 659.25, 659.25, 0,
      659.25, 659.25, 659.25, 0,
      659.25, 783.99, 523.25, 587.33, 659.25, 0,
      698.46, 698.46, 698.46, 698.46,
      698.46, 659.25, 659.25, 659.25,
      659.25, 587.33, 587.33, 659.25, 587.33, 783.99, 0,
    ];
    this.noteIndex = 0;
    this.musicInterval = window.setInterval(() => {
      if (this.muted) return;
      const freq = melody[this.noteIndex % melody.length];
      this.noteIndex++;
      if (freq > 0) {
        this.playTone(freq, 0.35, 0, 0.025, 'sine');
      }
    }, 360);
  }

  public stopMusicBox() {
    if (this.musicInterval !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }
}

export const soundEngine = new SoundEngine();
