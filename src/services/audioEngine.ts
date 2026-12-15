import type {EQPreset, Track} from '../types/music';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/**
 * 判断 play() 的拒绝是否属于「被新的一次 load / pause 打断」这种正常竞态。
 * 这类 AbortError 不该当作播放失败暴露给用户（Chrome 会带上 goo.gl/LdLk22 文档链接）。
 */
function isBenignInterrupt(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const domErr = err as DOMException;
  if (domErr.name === 'AbortError') return true;
  return /interrupted by (a new load request|a call to pause)/i.test(String(domErr.message || ''));
}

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
  private loadToken = 0;
  private fadeTimer: number | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
  }

  private cancelFade() {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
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
    this.cancelFade();
    this.ensureWebAudioPipeline();

    // 每次换源自增，用于判断本次播放是否已被更新的一次点播取代
    const token = ++this.loadToken;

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

    // 赋值 src 本身就会触发加载，无需再显式 load()；
    // 少一次 load() 就少一次打断尚未完成的 play() 的机会
    try {
      await this.audio.play();
    } catch (err) {
      // 被后续换源/暂停打断属于正常竞态，不是真正的播放失败
      if (token !== this.loadToken || isBenignInterrupt(err)) return;
      throw err;
    }

    if (token !== this.loadToken) return;
    this.updateMediaSession(track);
  }

  async play(): Promise<void> {
    this.cancelFade();
    this.ensureWebAudioPipeline();
    try {
      await this.audio.play();
    } catch (err) {
      if (!isBenignInterrupt(err)) throw err;
    }
  }

  pause(): void {
    this.cancelFade();
    this.audio.pause();
  }

  fadeOutAndPause(restoreVolume: number, durationMs = 1800): void {
    this.cancelFade();
    if (this.audio.paused) {
      this.setVolume(restoreVolume);
      return;
    }
    const startVol = Math.max(0, Math.min(1, this.audio.volume));
    const steps = 18;
    const stepMs = Math.max(50, Math.floor(durationMs / steps));
    let currentStep = 0;

    this.fadeTimer = window.setInterval(() => {
      currentStep++;
      if (currentStep >= steps || this.audio.paused) {
        this.cancelFade();
        this.audio.pause();
        this.setVolume(restoreVolume);
        return;
      }
      const ratio = 1 - currentStep / steps;
      this.audio.volume = Math.max(0, startVol * ratio);
    }, stepMs);
  }

  seek(timeSeconds: number): void {
    if (Number.isFinite(timeSeconds) && timeSeconds >= 0) {
      this.audio.currentTime = timeSeconds;
    }
  }

  setVolume(volume: number): void {
    this.cancelFade();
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
