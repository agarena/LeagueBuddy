/* 声音导演：一个事件只发一个提示音；语音播放时自动压低其他音效；缺文件时静默跳过 */
(function () {
  const STORAGE_KEY = 'lb.clientDemo.sound';

  class ClientAudio {
    constructor(manifest) {
      this.cues = (manifest && manifest.cues) || {};
      this.lastPlayed = Object.create(null);
      this.activeSfx = new Set();
      this.voice = null;
      this.muted = false;
      try {
        this.muted = localStorage.getItem(STORAGE_KEY) === 'off';
      } catch (err) {
        this.muted = false;
      }
    }

    get enabled() {
      return !this.muted;
    }

    setMuted(next) {
      this.muted = !!next;
      try {
        localStorage.setItem(STORAGE_KEY, this.muted ? 'off' : 'on');
      } catch (err) {
        /* 本地文件环境下可能无法写入 localStorage，静默即可 */
      }
      if (this.muted) this.stopAll();
    }

    toggle() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    play(name, options) {
      if (this.muted) return false;
      const cue = this.cues[name];
      if (!cue || !cue.file) return false;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const gap = Number(cue.gap) || 60;
      if (now - (this.lastPlayed[name] || -Infinity) < gap) return false;
      this.lastPlayed[name] = now;

      if (cue.voice) this.stopVoice();

      const opts = options || {};
      const baseVolume = Math.max(0, Math.min(1, Number(opts.volume != null ? opts.volume : cue.volume) || 0.5));
      const audio = new Audio(cue.file);
      audio.preload = 'auto';
      audio.dataset.cue = name;
      audio._baseVolume = baseVolume;
      audio.volume = Math.max(0, Math.min(1, baseVolume * (cue.voice || !this.voice ? 1 : 0.32)));

      const release = () => {
        this.activeSfx.delete(audio);
        if (cue.voice && this.voice === audio) {
          this.voice = null;
          this.duck(false);
        }
      };
      audio.addEventListener('ended', release);
      audio.addEventListener('error', release);

      if (cue.voice) {
        this.voice = audio;
        this.duck(true);
      } else {
        this.activeSfx.add(audio);
      }

      const started = audio.play();
      if (started && typeof started.catch === 'function') {
        started.catch(() => release());
      }
      return true;
    }

    playVoice(championId, kind) {
      const key = kind === 'ban' ? `voice-${championId}-ban` : `voice-${championId}`;
      if (!this.cues[key]) return false;
      return this.play(key);
    }

    stopVoice() {
      if (!this.voice) return;
      try {
        this.voice.pause();
      } catch (err) {
        /* 忽略 */
      }
      this.voice = null;
      this.duck(false);
    }

    duck(on) {
      for (const audio of this.activeSfx) {
        try {
          audio.volume = Math.max(0, Math.min(1, audio._baseVolume * (on ? 0.3 : 1)));
        } catch (err) {
          /* 忽略 */
        }
      }
    }

    stopAll() {
      if (this.voice) {
        try { this.voice.pause(); } catch (err) { /* 忽略 */ }
        this.voice = null;
      }
      for (const audio of this.activeSfx) {
        try { audio.pause(); } catch (err) { /* 忽略 */ }
      }
      this.activeSfx.clear();
    }
  }

  window.ClientAudio = ClientAudio;
})();
