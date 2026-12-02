export class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  public init(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private tone(f1: number, f2: number, dur: number, type: OscillatorType = 'triangle', vol = 0.06): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, f2), now + dur);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  jump(): void { this.tone(210, 420, 0.12, 'triangle', 0.06); }
  doubleJump(): void { this.tone(360, 720, 0.14, 'sine', 0.07); }
  wallJump(): void { this.tone(270, 590, 0.13, 'sawtooth', 0.045); }
  vault(): void { this.tone(240, 520, 0.11, 'triangle', 0.065); }
  climbGrab(): void { this.tone(150, 220, 0.07, 'sine', 0.05); }
  flip(): void { this.tone(320, 640, 0.18, 'sine', 0.065); }
  roll(): void { this.tone(140, 70, 0.2, 'triangle', 0.075); }
  slide(): void { this.tone(160, 85, 0.16, 'triangle', 0.055); }
  land(): void { this.tone(95, 45, 0.09, 'sine', 0.055); }
  bounce(): void { this.tone(180, 680, 0.24, 'sine', 0.085); }
  orb(): void {
    this.tone(587.33, 880, 0.14, 'triangle', 0.075);
    setTimeout(() => this.tone(880, 1174.66, 0.2, 'triangle', 0.075), 75);
  }
  upgrade(): void { this.tone(440, 880, 0.16, 'triangle', 0.07); }
}
