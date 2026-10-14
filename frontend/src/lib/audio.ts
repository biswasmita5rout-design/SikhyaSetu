export interface AudioPlayback {
  pause: () => void;
  resume: () => void;
  stop: () => void;
  get paused(): boolean;
}

let activeAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;

export function unlockAudio() {
  audioUnlocked = true;
  const silentAudio = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAAA');
  void silentAudio.play().catch(() => undefined);
}

export function stopBase64Audio() {
  activeAudio?.pause();
  if (activeAudio) URL.revokeObjectURL(activeAudio.src);
  activeAudio = null;
}

export function playBase64Audio(base64: string, mimeType: string, onEnd?: () => void, onError?: () => void): AudioPlayback | null {
  try {
    stopBase64Audio();
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: mimeType })));
    activeAudio = audio;
    const cleanup = () => {
      if (activeAudio === audio) activeAudio = null;
      URL.revokeObjectURL(audio.src);
    };
    audio.onended = () => {
      cleanup();
      onEnd?.();
    };
    audio.onerror = () => {
      cleanup();
      onError?.();
    };
    const playback = {
      pause: () => audio.pause(),
      resume: () => { void audio.play(); },
      stop: () => {
        audio.pause();
        cleanup();
      },
      get paused() { return audio.paused; },
    };
    void audio.play().catch(() => {
      cleanup();
      onError?.();
    });
    if (!audioUnlocked) return playback;
    return playback;
  } catch {
    onError?.();
    return null;
  }
}
