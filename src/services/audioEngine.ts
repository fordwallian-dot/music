import type {EQPreset, Track} from '../types/music';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS: EQPreset[] = [
  {id: 'flat', name: '原音直出', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]},
  {id: 'vinyl', name: '黑胶暖声', gains: [2.5, 2, 1.5, 0.5, 0, -0.5, -1, 0.5, 1.5, 1]},
  {id: 'bass', name: '低音下潜', gains: [5.5, 4.5, 3, 1.5, 0, 0, 0, 0.5, 1, 1]},
  {id: 'vocal', name: '人声清澈', gains: [-2, -1, 0, 1.5, 3, 3.5, 2.5, 1.5, 0.5, 0]},
  {id: 'electronic', name: '电子律动', gains: [4, 3, 1, 0, -1, 1, 2, 3, 4, 3.5]},
  {id: 'classical', name: '古典大厅', gains: [2, 1.5, 0.5, 0, 0, 0.5, 1.5, 2.5, 3, 2]},
];

class HiFiAudioEngine {
  private audio: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private activeObjectUrl: string | null = null;
  private spectrumData: Uint8Array<ArrayBuffer> | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
  }

  private ensureWebAudioPipeline() {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.audioCtx = new AudioCtx();
      this.sourceNode = this.audioCtx.createMediaElementSource(this.audio);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.82;
      this.spectrumData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.audioCtx!.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.2;
        filter.gain.value = 0;
        return filter;
      });

      let prev: AudioNode = this.sourceNode;
      for (const filter of this.filters) {
        prev.connect(filter);
        prev = filter;
      }
      prev.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
    } catch {
      // If Web Audio initialization fails on restricted devices, native HTMLAudio still plays cleanly
    }
  }

  getElement(): HTMLAudioElement {
    return this.audio;
  }

  async loadAndPlay(track: Track, offlineBlob?: Blob): Promise<void> {
    this.ensureWebAudioPipeline();

    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }

    if (offlineBlob) {
      this.activeObjectUrl = URL.createObjectURL(offlineBlob);
      this.audio.src = this.activeObjectUrl;
    } else {
      this.audio.src = track.streamUrl;
    }

    this.audio.load();
    await this.audio.play();
    this.updateMediaSession(track);
  }

  async play(): Promise<void> {
    this.ensureWebAudioPipeline();
    await this.audio.play();
  }

  pause(): void {
    this.audio.pause();
  }

  seek(timeSeconds: number): void {
    if (Number.isFinite(timeSeconds) && timeSeconds >= 0) {
      this.audio.currentTime = timeSeconds;
    }
  }

  setVolume(volume: number): void {
    this.audio.volume = Math.max(0, Math.min(1, volume));
  }

  setEQGains(gains: number[]): void {
    this.filters.forEach((filter, idx) => {
      if (typeof gains[idx] === 'number') {
        filter.gain.value = gains[idx];
      }
    });
  }

  getFrequencyData(): Uint8Array<ArrayBuffer> | null {
    if (!this.analyser || !this.spectrumData) return null;
    this.analyser.getByteFrequencyData(this.spectrumData);
    return this.spectrumData;
  }

  updateMediaSession(track: Track, handlers?: {
    onPlay?: () => void;
    onPause?: () => void;
    onPrev?: () => void;
    onNext?: () => void;
    onSeek?: (time: number) => void;
  }) {
    if (!('mediaSession' in navigator)) return;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.artwork
        ? [
            {src: track.artwork, sizes: '512x512', type: 'image/jpeg'},
          ]
        : [],
    });

    if (handlers) {
      navigator.mediaSession.setActionHandler('play', handlers.onPlay || null);
      navigator.mediaSession.setActionHandler('pause', handlers.onPause || null);
      navigator.mediaSession.setActionHandler('previoustrack', handlers.onPrev || null);
      navigator.mediaSession.setActionHandler('nexttrack', handlers.onNext || null);
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          handlers.onSeek?.(details.seekTime);
        }
      });
    }
  }
}

export const audioEngine = new HiFiAudioEngine();
