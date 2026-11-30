import type { VoiceSettings } from '../types.ts';
import { getAuthToken } from './apiClient.ts';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  mode: 'auto_female',
  preferredBrowserVoice: '',
  speechRate: 0.96,
};

let activeAudio: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let keepAliveInterval: number | null = null;
let speechSessionCounter = 0;

const PREFERRED_FEMALE_PATTERNS = [
  /natural/i,
  /online/i,
  /neural/i,
  /google uk english female/i,
  /google us english/i,
  /samantha/i,
  /karen/i,
  /aria/i,
  /jenny/i,
  /sonia/i,
  /libby/i,
  /ava/i,
  /moira/i,
  /victoria/i,
  /serena/i,
  /tessa/i,
  /fiona/i,
  /zira/i,
  /susan/i,
  /hazel/i,
  /allison/i,
  /catherine/i,
  /female/i,
];

const AVOID_VOICE_PATTERNS = [
  /\bdavid\b/i,
  /\bmark\b/i,
  /\balex\b/i,
  /\bdaniel\b/i,
  /\bfred\b/i,
  /\bgeorge\b/i,
  /\bryan\b/i,
  /\bguy\b/i,
  /\bjames\b/i,
  /\brichard\b/i,
  /\bpaul\b/i,
  /\bmale\b/i,
  /espeak/i,
  /festival/i,
  /\balbert\b/i,
  /\bralph\b/i,
  /\bbruce\b/i,
  /\bjunior\b/i,
  /\bbah/i,
];

function scoreFemaleVoice(voice: SpeechSynthesisVoice): number {
  let score = 0;
  const lang = voice.lang.toLowerCase();
  if (lang.startsWith('en-us') || lang.startsWith('en-gb')) score += 30;
  else if (lang.startsWith('en')) score += 20;
  else return -100;

  if (AVOID_VOICE_PATTERNS.some((re) => re.test(voice.name))) {
    return -50;
  }

  for (let i = 0; i < PREFERRED_FEMALE_PATTERNS.length; i++) {
    if (PREFERRED_FEMALE_PATTERNS[i].test(voice.name)) {
      score += 40 - Math.min(i, 20);
    }
  }

  if (!voice.localService) {
    // Cloud/online natural voices generally sound warmer and less robotic
    score += 12;
  }

  return score;
}

export async function loadVoicesAsync(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) {
    return existing;
  }

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', finish);
    window.setTimeout(finish, 600);
  });
}

export async function getAvailableFemaleVoices(): Promise<
  Array<{ name: string; lang: string }>
> {
  const all = await loadVoicesAsync();
  return all
    .map((v) => ({ voice: v, score: scoreFemaleVoice(v) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => ({ name: entry.voice.name, lang: entry.voice.lang }));
}

function clearKeepAlive(): void {
  if (keepAliveInterval !== null) {
    window.clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

export function stopSpeaking(): void {
  speechSessionCounter += 1;
  if (typeof window !== 'undefined') {
    clearKeepAlive();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
}

function splitIntoNaturalChunks(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= 180) return [normalized];
  const sentences = normalized.match(/[^.!?]+[.!?]*\s*/g) || [normalized];
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if ((current + sentence).length > 200 && current.trim()) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) {
    chunks.push(current.trim());
  }
  return chunks.length > 0 ? chunks : [normalized];
}

async function speakWithBrowserFemaleVoice(
  text: string,
  settings: VoiceSettings,
  sessionId: number,
  callbacks: { onStart?: () => void; onEnd?: () => void }
): Promise<{ started: boolean; voiceLabel?: string }> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { started: false };
  }

  const voices = await loadVoicesAsync();
  if (sessionId !== speechSessionCounter) {
    return { started: false };
  }

  let selectedVoice: SpeechSynthesisVoice | undefined;
  if (settings.preferredBrowserVoice) {
    selectedVoice = voices.find((v) => v.name === settings.preferredBrowserVoice);
  }

  if (!selectedVoice) {
    const ranked = voices
      .map((v) => ({ voice: v, score: scoreFemaleVoice(v) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);
    selectedVoice = ranked[0]?.voice;
  }

  if (!selectedVoice) {
    // No non-robotic English female voice found in browser — let caller fall back to neural TTS
    return { started: false };
  }

  window.speechSynthesis.cancel();
  const chunks = splitIntoNaturalChunks(text);
  let startedNotified = false;

  // Chrome pause workaround for multi-sentence utterances
  clearKeepAlive();
  keepAliveInterval = window.setInterval(() => {
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      window.speechSynthesis.resume();
    }
  }, 10000);

  return new Promise<{ started: boolean; voiceLabel?: string }>((resolve) => {
    let idx = 0;

    const speakNext = () => {
      if (sessionId !== speechSessionCounter) {
        clearKeepAlive();
        resolve({ started: startedNotified });
        return;
      }

      if (idx >= chunks.length) {
        clearKeepAlive();
        callbacks.onEnd?.();
        resolve({ started: true, voiceLabel: selectedVoice?.name });
        return;
      }

      const utterance = new SpeechSynthesisUtterance(chunks[idx]);
      utterance.voice = selectedVoice!;
      utterance.lang = selectedVoice!.lang || 'en-US';
      utterance.rate = Math.min(Math.max(settings.speechRate || 0.96, 0.8), 1.15);
      utterance.pitch = 1.03;

      utterance.onstart = () => {
        if (!startedNotified && sessionId === speechSessionCounter) {
          startedNotified = true;
          callbacks.onStart?.();
        }
      };

      utterance.onend = () => {
        idx += 1;
        speakNext();
      };

      utterance.onerror = () => {
        clearKeepAlive();
        if (!startedNotified) {
          resolve({ started: false });
        } else {
          callbacks.onEnd?.();
          resolve({ started: true });
        }
      };

      window.speechSynthesis.speak(utterance);
    };

    speakNext();
  });
}

async function speakWithNeuralFemaleVoice(
  text: string,
  sessionId: number,
  callbacks: { onStart?: () => void; onEnd?: () => void }
): Promise<boolean> {
  try {
    const token = getAuthToken();
    const res = await fetch('/api/voice/tts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ text }),
    });

    if (!res.ok || sessionId !== speechSessionCounter) {
      return false;
    }

    const blob = await res.blob();
    if (sessionId !== speechSessionCounter || blob.size === 0) {
      return false;
    }

    const url = URL.createObjectURL(blob);
    activeAudioUrl = url;
    const audio = new Audio(url);
    activeAudio = audio;

    audio.onplay = () => {
      if (sessionId === speechSessionCounter) {
        callbacks.onStart?.();
      }
    };
    audio.onended = () => {
      stopSpeaking();
      callbacks.onEnd?.();
    };
    audio.onerror = () => {
      stopSpeaking();
      callbacks.onEnd?.();
    };

    await audio.play();
    return true;
  } catch {
    return false;
  }
}

export async function speakAssistantText(
  text: string,
  settings: VoiceSettings = DEFAULT_VOICE_SETTINGS,
  callbacks: { onStart?: () => void; onEnd?: () => void } = {}
): Promise<{
  usedMode: 'browser_female' | 'neural_female' | 'text_only';
  voiceLabel?: string;
}> {
  stopSpeaking();
  const sessionId = speechSessionCounter;

  const cleanText = text.trim();
  if (!cleanText || settings.mode === 'text_only') {
    callbacks.onEnd?.();
    return { usedMode: 'text_only' };
  }

  if (settings.mode === 'neural_female') {
    const ok = await speakWithNeuralFemaleVoice(cleanText, sessionId, callbacks);
    if (ok) {
      return { usedMode: 'neural_female', voiceLabel: 'Warm Neural Female (Kore)' };
    }
    if (sessionId !== speechSessionCounter) {
      return { usedMode: 'text_only' };
    }
    const browserRes = await speakWithBrowserFemaleVoice(
      cleanText,
      settings,
      sessionId,
      callbacks
    );
    if (browserRes.started) {
      return { usedMode: 'browser_female', voiceLabel: browserRes.voiceLabel };
    }
    callbacks.onEnd?.();
    return { usedMode: 'text_only' };
  }

  // Default: 'auto_female' -> best browser natural female voice first, then Gemini Kore fallback
  const browserRes = await speakWithBrowserFemaleVoice(
    cleanText,
    settings,
    sessionId,
    callbacks
  );
  if (browserRes.started) {
    return { usedMode: 'browser_female', voiceLabel: browserRes.voiceLabel };
  }

  if (sessionId !== speechSessionCounter) {
    return { usedMode: 'text_only' };
  }

  const neuralOk = await speakWithNeuralFemaleVoice(cleanText, sessionId, callbacks);
  if (neuralOk) {
    return { usedMode: 'neural_female', voiceLabel: 'Warm Neural Female (Kore)' };
  }

  callbacks.onEnd?.();
  return { usedMode: 'text_only' };
}

export interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
}

export interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function supportsWebSpeechRecognition(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as SpeechRecognitionWindow;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}
