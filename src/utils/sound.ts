class SoundEngine {
  private ctx: AudioContext | null = null;
  private crowdNode: AudioWorkletNode | ScriptProcessorNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private currentCheerLevel = 0.1;

  constructor() {
    // Audio Context is initialized lazily on user interaction
  }

  private initContext() {
    if (this.ctx) return;
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      this.ctx = new AudioContextClass();
    }
  }

  // Play a standard beep for countdown
  playCountdownBeep(highPitch = false) {
    this.initContext();
    if (!this.ctx) return;

    // Resume context if suspended (browser security)
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.type = 'sine';
    osc.frequency.setValueAtTime(highPitch ? 880 : 440, this.ctx.currentTime);

    gain.gain.setValueAtTime(0.15, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.35);

    osc.start();
    osc.stop(this.ctx.currentTime + 0.4);
  }

  // Play a discordant buzzer warning sound on false start
  playFoulWarning() {
    this.initContext();
    if (!this.ctx) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.ctx.destination);

    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';

    osc1.frequency.setValueAtTime(140, this.ctx.currentTime);
    osc2.frequency.setValueAtTime(144, this.ctx.currentTime);

    gain.gain.setValueAtTime(0.18, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.85);

    osc1.start();
    osc2.start();
    osc1.stop(this.ctx.currentTime + 0.9);
    osc2.stop(this.ctx.currentTime + 0.9);
  }

  // Play a gunshot sound using white noise and an envelope
  playGunshot() {
    this.initContext();
    if (!this.ctx) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    const bufferSize = this.ctx.sampleRate * 1.5; // 1.5 seconds of sound
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Generate white noise
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noiseSource = this.ctx.createBufferSource();
    noiseSource.buffer = buffer;

    // Filter to shape the gunshot's tone (low/mid frequency thump)
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(400, this.ctx.currentTime);
    filter.Q.setValueAtTime(2.0, this.ctx.currentTime);

    // Highpass filter for the metal cracks/echo
    const hpFilter = this.ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.setValueAtTime(1000, this.ctx.currentTime);

    // Dynamic gain envelope
    const gainNode = this.ctx.createGain();
    gainNode.gain.setValueAtTime(0.6, this.ctx.currentTime);
    // Sharp decline (the pop)
    gainNode.gain.exponentialRampToValueAtTime(0.05, this.ctx.currentTime + 0.08);
    // Longer tail/reverb
    gainNode.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 1.2);

    // Gunshot thud (pure sine wave pop)
    const thud = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thud.frequency.setValueAtTime(120, this.ctx.currentTime);
    thud.frequency.exponentialRampToValueAtTime(10, this.ctx.currentTime + 0.15);
    
    thudGain.gain.setValueAtTime(0.8, this.ctx.currentTime);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.2);

    // Connect noise
    noiseSource.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.ctx.destination);

    // Connect thud
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);

    // Start everything
    noiseSource.start(this.ctx.currentTime);
    thud.start(this.ctx.currentTime);

    noiseSource.stop(this.ctx.currentTime + 1.5);
    thud.stop(this.ctx.currentTime + 0.25);
  }

  // Play a step thud
  playStep(volume = 0.15) {
    this.initContext();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.type = 'sine';
    // Deep thud
    osc.frequency.setValueAtTime(100, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(30, this.ctx.currentTime + 0.08);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(120, this.ctx.currentTime);

    gain.gain.setValueAtTime(volume, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.1);

    osc.start();
    osc.stop(this.ctx.currentTime + 0.12);
  }

  // Start continuous crowd noise simulation
  startCrowdCheer() {
    this.initContext();
    if (!this.ctx) return;

    try {
      if (this.crowdNode) return; // Already running

      const bufferSize = 4096;
      // Using ScriptProcessor for simple procedural crowd noise simulation
      // Safe to use for ambient noise generation
      this.crowdNode = this.ctx.createScriptProcessor(bufferSize, 0, 1);
      
      let lastVal1 = 0;
      let lastVal2 = 0;

      this.crowdNode.onaudioprocess = (e) => {
        const output = e.outputBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          // Generate pink-like noise by filtering white noise
          const white = Math.random() * 2 - 1;
          
          // Basic multi-pole filter to create crowd roar texture
          lastVal1 = 0.95 * lastVal1 + 0.05 * white;
          lastVal2 = 0.90 * lastVal2 + 0.10 * lastVal1;
          
          output[i] = lastVal2;
        }
      };

      this.crowdFilter = this.ctx.createBiquadFilter();
      this.crowdFilter.type = 'bandpass';
      this.crowdFilter.frequency.setValueAtTime(350, this.ctx.currentTime);
      this.crowdFilter.Q.setValueAtTime(1.5, this.ctx.currentTime);

      this.crowdGain = this.ctx.createGain();
      this.crowdGain.gain.setValueAtTime(0.02, this.ctx.currentTime); // Quiet at start

      this.crowdNode.connect(this.crowdFilter);
      this.crowdFilter.connect(this.crowdGain);
      this.crowdGain.connect(this.ctx.destination);
    } catch (e) {
      console.warn("Crowd audio generation not supported or failed:", e);
    }
  }

  // Adjust cheering intensity dynamically (e.g., higher when running fast or crossing finish)
  setCrowdIntensity(level: number) {
    this.initContext();
    if (!this.ctx || !this.crowdGain || !this.crowdFilter) {
      if (level > 0 && !this.crowdNode) {
        this.startCrowdCheer();
      }
      return;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    this.currentCheerLevel = level;
    
    // Scale volume between 0.01 (calm crowd) and 0.25 (roaring finish)
    const targetGain = 0.01 + level * 0.22;
    const targetFreq = 280 + level * 180; // filter frequency shifts higher as crowd gets excited

    this.crowdGain.gain.linearRampToValueAtTime(targetGain, this.ctx.currentTime + 0.5);
    this.crowdFilter.frequency.linearRampToValueAtTime(targetFreq, this.ctx.currentTime + 0.5);
  }

  stopCrowdCheer() {
    if (this.crowdNode) {
      this.crowdNode.disconnect();
      this.crowdNode = null;
    }
    this.crowdGain = null;
    this.crowdFilter = null;
  }

  // Celebration chime sequence (Pentatonic positive scale)
  playCelebration() {
    this.initContext();
    if (!this.ctx) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const notes = [261.63, 329.63, 392.00, 523.25, 659.25, 783.99, 1046.50]; // C major notes
    
    notes.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      
      osc.connect(gain);
      gain.connect(this.ctx!.destination);
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.12, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.6);
      
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.7);
    });
  }

  // Play simple click sound for taps
  playTap() {
    this.initContext();
    if (!this.ctx) return;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1200, this.ctx.currentTime + 0.03);

    gain.gain.setValueAtTime(0.05, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.04);

    osc.start();
    osc.stop(this.ctx.currentTime + 0.05);
  }
}

export const sound = new SoundEngine();
export default sound;
