import { useState, useRef, useEffect, type FormEvent } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  Square,
  RotateCcw,
  MapPin,
  ChevronRight,
  Compass,
} from 'lucide-react';
import { apiRequest } from '../services/apiClient.ts';
import {
  getAvailableFemaleVoices,
  speakAssistantText,
  stopSpeaking,
  supportsWebSpeechRecognition,
  type SpeechRecognitionWindow,
  type SpeechRecognitionInstance,
} from '../services/voiceService.ts';
import { PlacePhoto } from './PlacePhoto.tsx';
import type {
  ChatMessage,
  LocationState,
  PlaceSummary,
  UserProfile,
  VoiceMode,
  VoiceSettings,
} from '../types.ts';

interface HomeVoiceScreenProps {
  user: UserProfile;
  location: LocationState;
  voiceSettings: VoiceSettings;
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
  messages: ChatMessage[];
  discoveredPlaces: PlaceSummary[];
  onNewExchange: (
    userMsg: ChatMessage,
    assistantMsg: ChatMessage,
    newPlaces: PlaceSummary[]
  ) => void;
  onSelectPlace: (place: PlaceSummary) => void;
  onOpenDiscover: () => void;
  onChangeLocation: () => void;
}

const STARTER_PROMPTS = [
  'Find restaurants near me.',
  'Find peaceful places to relax.',
  'Show me nearby bookstores.',
  'Suggest places I can visit within my budget.',
];

function formatDistance(meters: number | null): string {
  if (meters === null) return '';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function logSpeechClientError(message: string): void {
  void apiRequest('/api/analytics/event', {
    method: 'POST',
    body: JSON.stringify({
      eventType: 'client_error',
      source: 'voice_mic',
      message,
    }),
  }).catch(() => {
    // Non-blocking analytics log
  });
}

export function HomeVoiceScreen({
  user,
  location,
  voiceSettings,
  onUpdateVoiceSettings,
  messages,
  discoveredPlaces,
  onNewExchange,
  onSelectPlace,
  onOpenDiscover,
  onChangeLocation,
}: HomeVoiceScreenProps) {
  const [textInput, setTextInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [captureMode, setCaptureMode] = useState<'idle' | 'speech_api' | 'recorder'>('idle');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [activeTranscript, setActiveTranscript] = useState('');
  const [lastRecognizedWords, setLastRecognizedWords] = useState('');
  const [availableVoices, setAvailableVoices] = useState<
    Array<{ name: string; lang: string }>
  >([]);
  const [micLevels, setMicLevels] = useState<number[]>([25, 40, 60, 80, 60, 40, 25]);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const analyserRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastSpokenTextRef = useRef<string>('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const firstName = user.fullName.split(' ')[0] || user.fullName;

  useEffect(() => {
    void getAvailableFemaleVoices().then((list) => setAvailableVoices(list));
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, isThinking]);

  const cleanupAnalyser = () => {
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      cleanupAnalyser();
      stopSpeaking();
    };
  }, []);

  const sendMessageToAssistant = async (
    rawText: string,
    inputMode: 'voice' | 'text'
  ) => {
    const clean = rawText.trim();
    if (!clean || isThinking) return;

    setMicError(null);
    if (inputMode === 'text') {
      setTextInput('');
    }
    setActiveTranscript('');
    setIsThinking(true);

    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      inputMode,
      timestamp: Date.now(),
    };

    try {
      const historyPayload = messages.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      const res = await apiRequest<{
        reply: string;
        places: PlaceSummary[];
      }>('/api/assistant/converse', {
        method: 'POST',
        body: JSON.stringify({
          message: clean,
          inputMode,
          history: historyPayload,
          location: {
            lat: location.lat,
            lng: location.lng,
            areaLabel: location.areaLabel,
            mode: location.mode,
          },
          recentPlaces: discoveredPlaces.slice(0, 6),
        }),
      });

      const assistantMessage: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        places: res.places,
        timestamp: Date.now(),
      };

      onNewExchange(userMessage, assistantMessage, res.places || []);
      lastSpokenTextRef.current = res.reply;

      await speakAssistantText(res.reply, voiceSettings, {
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
      });
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Sorry dear, I had trouble answering just now. Please try again.';
      const fallbackMessage: ChatMessage = {
        id: `a-err-${Date.now()}`,
        role: 'assistant',
        text: errMsg,
        timestamp: Date.now(),
      };
      onNewExchange(userMessage, fallbackMessage, []);
    } finally {
      setIsThinking(false);
    }
  };

  const handleStopListening = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    cleanupAnalyser();
    setIsListening(false);
    setCaptureMode('idle');
  };

  const startMediaRecorderFallback = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const msg =
        'Microphone capture is not supported in this browser. You can type your request below.';
      setMicError(msg);
      logSpeechClientError('MediaDevices not supported');
      setIsListening(false);
      setCaptureMode('idle');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      // Live volume bars via AudioContext
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 32;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const updateBars = () => {
            analyser.getByteFrequencyData(data);
            const sampled = [0, 1, 2, 3, 4, 5, 6].map((i) => {
              const val = data[i % data.length] || 0;
              return Math.max(18, Math.min(100, Math.round((val / 255) * 100)));
            });
            setMicLevels(sampled);
            analyserRafRef.current = requestAnimationFrame(updateBars);
          };
          analyserRafRef.current = requestAnimationFrame(updateBars);
        }
      } catch {
        // Fallback smoothly to CSS wave animation if AudioContext unavailable
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        cleanupAnalyser();
        setIsListening(false);
        setCaptureMode('idle');
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 250) {
          setMicError('No audio detected. Please tap the mic and speak clearly, or type below.');
          return;
        }

        setIsThinking(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = String(reader.result || '');
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          const res = await apiRequest<{ text: string }>('/api/voice/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          setIsThinking(false);
          if (res.text && res.text.trim()) {
            const recognized = res.text.trim();
            setLastRecognizedWords(recognized);
            await sendMessageToAssistant(recognized, 'voice');
          } else {
            setMicError('Could not catch any words. Please try again or type below.');
          }
        } catch {
          setIsThinking(false);
          setMicError('Could not transcribe voice right now. Please type your request below.');
          logSpeechClientError('Gemini audio transcription request failed');
        }
      };

      mediaRecorderRef.current = recorder;
      setCaptureMode('recorder');
      setIsListening(true);
      recorder.start();
    } catch {
      cleanupAnalyser();
      setIsListening(false);
      setCaptureMode('idle');
      setMicError(
        'Microphone permission was denied or unavailable. Please enable mic access or type below.'
      );
      logSpeechClientError('Microphone permission denied');
    }
  };

  const handleMicToggle = async () => {
    setMicError(null);
    stopSpeaking();
    setIsSpeaking(false);

    if (isListening) {
      handleStopListening();
      return;
    }

    if (supportsWebSpeechRecognition()) {
      const w = window as SpeechRecognitionWindow;
      const RecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (RecognitionCtor) {
        try {
          const recognition = new RecognitionCtor();
          recognition.continuous = false;
          recognition.interimResults = true;
          recognition.lang = 'en-US';

          let finalText = '';
          let fellBackToRecorder = false;

          recognition.onresult = (event) => {
            let combined = '';
            for (let i = 0; i < event.results.length; i++) {
              combined += event.results[i][0].transcript;
            }
            finalText = combined;
            setActiveTranscript(combined);
          };

          recognition.onerror = (event) => {
            recognitionRef.current = null;
            if (event.error === 'not-allowed') {
              setIsListening(false);
              setCaptureMode('idle');
              setMicError(
                'Microphone permission was denied. Enable mic access in your browser settings or type below.'
              );
              logSpeechClientError('Web Speech permission denied');
            } else if (
              event.error === 'network' ||
              event.error === 'service-not-allowed' ||
              event.error === 'language-not-supported' ||
              event.error === 'audio-capture'
            ) {
              // Automatically fall back to MediaRecorder + server transcription
              if (!finalText.trim() && !fellBackToRecorder) {
                fellBackToRecorder = true;
                void startMediaRecorderFallback();
              }
            } else if (event.error !== 'aborted') {
              setIsListening(false);
              setCaptureMode('idle');
              setMicError(
                'Did not catch that clearly. Tap the microphone again or type below.'
              );
            }
          };

          recognition.onend = () => {
            if (fellBackToRecorder) return;
            setIsListening(false);
            setCaptureMode('idle');
            recognitionRef.current = null;
            if (finalText.trim()) {
              const recognized = finalText.trim();
              setLastRecognizedWords(recognized);
              void sendMessageToAssistant(recognized, 'voice');
            }
          };

          recognitionRef.current = recognition;
          setActiveTranscript('');
          setCaptureMode('speech_api');
          setIsListening(true);
          recognition.start();
          return;
        } catch {
          setIsListening(false);
          setCaptureMode('idle');
        }
      }
    }

    await startMediaRecorderFallback();
  };

  const handleTextSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessageToAssistant(textInput, 'text');
  };

  const handleReplay = (text: string) => {
    lastSpokenTextRef.current = text;
    void speakAssistantText(text, voiceSettings, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  };

  const handleStopVoice = () => {
    stopSpeaking();
    setIsSpeaking(false);
  };

  const locationUnavailable = location.mode === 'denied' || location.lat === null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
      {/* Left/Main Column: Companion Greeting + Big Microphone + Conversation */}
      <section className="lg:col-span-7 space-y-5">
        <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <button
              type="button"
              onClick={onChangeLocation}
              className="inline-flex items-center gap-2 text-xs font-medium text-[#5E5475] hover:text-[#1E1633] transition-colors"
            >
              <MapPin
                className={`w-3.5 h-3.5 ${
                  locationUnavailable ? 'text-[#B45309]' : 'text-[#7C3AED]'
                }`}
              />
              <span>
                {locationUnavailable
                  ? 'Location unavailable — tap to set area'
                  : `${location.areaLabel} · ${
                      location.mode === 'gps' ? 'Live GPS' : 'Manual Area'
                    }`}
              </span>
            </button>

            {/* Built-in Female Voice Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="voice-mode-select" className="sr-only">
                Assistant female voice mode
              </label>
              <select
                id="voice-mode-select"
                value={voiceSettings.mode}
                onChange={(e) =>
                  onUpdateVoiceSettings({
                    ...voiceSettings,
                    mode: e.target.value as VoiceMode,
                  })
                }
                className="min-h-[34px] px-2.5 py-1 rounded-xl border border-[#E4D9F5] bg-[#FAF7FC] text-xs font-medium text-[#4C1D95] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
              >
                <option value="auto_female">Natural Female Voice (Auto)</option>
                <option value="neural_female">Warm Neural Female (Kore)</option>
                <option value="text_only">Mute Voice (Text Only)</option>
              </select>

              {voiceSettings.mode === 'auto_female' && availableVoices.length > 0 && (
                <select
                  aria-label="Choose browser female voice"
                  value={voiceSettings.preferredBrowserVoice}
                  onChange={(e) =>
                    onUpdateVoiceSettings({
                      ...voiceSettings,
                      preferredBrowserVoice: e.target.value,
                    })
                  }
                  className="min-h-[34px] max-w-[170px] px-2.5 py-1 rounded-xl border border-[#E4D9F5] bg-[#FAF7FC] text-xs text-[#5E5475] truncate focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
                >
                  <option value="">Best Available Female</option>
                  {availableVoices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1633]">
            Okay dear, welcome {firstName}!
          </h1>
          <p className="text-sm sm:text-base text-[#5E5475] mt-2 leading-relaxed">
            I am TALKIE TALKIE, your AI voice exploration buddy. Ask me in your own
            words—for restaurants, pizza, peaceful parks, bookstores, or budget-friendly
            places—and let&apos;s explore together.
          </p>

          {/* Main Microphone Focal Anchor */}
          <div className="mt-7 flex flex-col items-center justify-center py-4">
            <div className="relative flex items-center justify-center">
              {(isListening || isSpeaking) && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 -m-3 rounded-full bg-[#F3E8FF] opacity-80 animate-ping"
                />
              )}
              <button
                type="button"
                onClick={handleMicToggle}
                disabled={isThinking}
                aria-label={isListening ? 'Stop listening' : 'Tap to speak to TALKIE TALKIE'}
                className={`relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7C3AED] ${
                  isListening
                    ? 'bg-[#EC4899] text-white shadow-[#EC4899]/30'
                    : 'bg-[#7C3AED] hover:bg-[#6D28D9] text-white shadow-[#7C3AED]/25'
                }`}
              >
                {isListening ? (
                  <MicOff className="w-9 h-9" />
                ) : (
                  <Mic className="w-9 h-9" />
                )}
              </button>
            </div>

            {/* Animated / Audio-Reactive Waveform */}
            <div
              className="mt-5 h-8 flex items-center justify-center gap-1.5"
              aria-hidden="true"
            >
              {[0, 1, 2, 3, 4, 5, 6].map((bar) => (
                <span
                  key={bar}
                  className={`w-1.5 rounded-full transition-all ${
                    isListening
                      ? captureMode === 'recorder'
                        ? 'bg-[#EC4899]'
                        : 'bg-[#EC4899] h-7 animate-gentle-wave'
                      : isSpeaking
                      ? 'bg-[#7C3AED] h-6 animate-gentle-wave'
                      : 'bg-[#DFD3F0] h-2.5'
                  }`}
                  style={
                    isListening && captureMode === 'recorder'
                      ? { height: `${Math.max(8, Math.round((micLevels[bar] / 100) * 30))}px` }
                      : { animationDelay: `${bar * 0.11}s` }
                  }
                />
              ))}
            </div>

            <p className="mt-2 text-sm font-medium text-[#1E1633] text-center">
              {isListening
                ? captureMode === 'recorder'
                  ? 'Listening via microphone... tap mic again when finished speaking'
                  : 'Listening... speak naturally now'
                : isThinking
                ? 'Understanding your request & finding real places...'
                : isSpeaking
                ? 'TALKIE TALKIE is speaking...'
                : 'Tap the microphone and speak naturally'}
            </p>

            {/* Clear display of recognized words on screen */}
            {(activeTranscript || lastRecognizedWords) && (
              <div className="mt-3 px-4 py-2 rounded-2xl bg-[#FAF7FC] border border-[#ECE4F6] text-xs sm:text-sm text-[#3E3554] max-w-md text-center">
                <span className="font-semibold text-[#7C3AED]">You said: </span>
                <span>“{activeTranscript || lastRecognizedWords}”</span>
              </div>
            )}

            {/* Voice Playback Controls */}
            <div className="mt-3 flex items-center gap-3">
              {isSpeaking && (
                <button
                  type="button"
                  onClick={handleStopVoice}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#FFF1F2] text-[#9F1239] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FFE4E6] transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Speaking</span>
                </button>
              )}
              {!isSpeaking && lastSpokenTextRef.current && (
                <button
                  type="button"
                  onClick={() => handleReplay(lastSpokenTextRef.current)}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#F5EFFB] text-[#5E5475] hover:text-[#1E1633] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay Last Reply</span>
                </button>
              )}
            </div>

            {micError && (
              <p
                role="alert"
                className="mt-3 text-xs text-[#9F1239] bg-[#FFF1F2] border border-[#FECDD3] px-3.5 py-2 rounded-xl text-center max-w-md"
              >
                {micError}
              </p>
            )}
          </div>

          {/* Text Input Alternative */}
          <form onSubmit={handleTextSubmit} className="mt-4 flex gap-2.5">
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Or type here (e.g., Where can I get pizza? or Find peaceful places)..."
              className="flex-1 min-h-[46px] px-4 rounded-2xl border border-[#DFD3F0] bg-[#FDFBFF] text-sm text-[#1E1633] placeholder:text-[#9488AA] focus:outline-none focus:ring-2 focus:ring-[#7C3AED]"
            />
            <button
              type="submit"
              disabled={isThinking || !textInput.trim()}
              aria-label="Send message"
              className="min-h-[46px] px-5 bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white font-semibold text-sm rounded-2xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Ask</span>
            </button>
          </form>

          {/* Natural Example Ideas */}
          <div className="mt-4 flex flex-wrap gap-2">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isThinking}
                onClick={() => void sendMessageToAssistant(prompt, 'text')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#F5EFFB] hover:bg-[#EDE4F9] text-xs font-medium text-[#4C1D95] transition-colors text-left"
              >
                “{prompt}”
              </button>
            ))}
          </div>
        </div>

        {/* Conversation Feed */}
        {messages.length > 0 && (
          <div className="bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#5E5475]">Conversation</h2>
            <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-[#F5EFFB] text-[#1E1633]'
                    }`}
                  >
                    <p>{msg.text}</p>
                    {msg.role === 'assistant' && (
                      <div className="mt-2 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleReplay(msg.text)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#6D28D9] hover:underline"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Speak / Replay</span>
                        </button>
                        {isSpeaking && (
                          <button
                            type="button"
                            onClick={handleStopVoice}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#9F1239] hover:underline"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          </div>
        )}
      </section>

      {/* Right Column: Simple Nearby Discovery Section */}
      <aside className="lg:col-span-5 bg-white rounded-3xl border border-[#ECE4F6] shadow-sm p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#1E1633]">
              Nearby Discovery
            </h2>
            <p className="text-xs text-[#5E5475] mt-0.5">
              {locationUnavailable
                ? 'Set your location to browse real nearby places'
                : `Real places around ${location.areaLabel}`}
            </p>
          </div>
          {discoveredPlaces.length > 0 && (
            <button
              type="button"
              onClick={onOpenDiscover}
              className="text-xs font-semibold text-[#7C3AED] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>See all</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {locationUnavailable ? (
          <div className="py-10 text-center space-y-3">
            <Compass className="w-8 h-8 text-[#8B5CF6] mx-auto" />
            <p className="text-sm text-[#5E5475] max-w-xs mx-auto">
              Location access is currently unavailable. Share your location or enter
              your current city to discover nearby spots.
            </p>
            <button
              type="button"
              onClick={onChangeLocation}
              className="min-h-[44px] px-5 py-2 bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-semibold rounded-2xl transition-colors"
            >
              Set Current Location
            </button>
          </div>
        ) : discoveredPlaces.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <Compass className="w-8 h-8 text-[#8B5CF6] mx-auto" />
            <p className="text-sm text-[#5E5475] max-w-xs mx-auto">
              Ask TALKIE TALKIE about cafes, restaurants, parks, or bookstores—or tap
              below to browse nearby places.
            </p>
            <button
              type="button"
              onClick={onOpenDiscover}
              className="min-h-[44px] px-5 py-2 bg-[#F5EFFB] hover:bg-[#EDE4F9] text-[#4C1D95] text-sm font-semibold rounded-2xl border border-[#DFD3F0] transition-colors"
            >
              Browse Nearby Places
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#ECE4F6]">
            {discoveredPlaces.slice(0, 4).map((place) => (
              <button
                key={place.id}
                type="button"
                onClick={() => onSelectPlace(place)}
                className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center gap-3.5 text-left hover:bg-[#FAF7FC] rounded-2xl px-2 -mx-2 transition-colors"
              >
                <div className="w-20 h-16 rounded-xl overflow-hidden shrink-0">
                  <PlacePhoto
                    photoName={place.photoName}
                    placeName={place.name}
                    maxWidthPx={300}
                    className="w-20 h-16 object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-[#1E1633] truncate">
                    {place.name}
                  </h3>
                  <p className="text-xs text-[#5E5475] truncate mt-0.5">
                    {place.category} · {place.area}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-[#6D28D9] mt-1">
                    {[
                      formatDistance(place.distanceMeters),
                      place.estimatedTravelTimeText
                        ? `${place.estimatedTravelTimeText} ${
                            place.estimatedTravelMode === 'DRIVE' ? 'drive' : 'walk'
                          }`
                        : null,
                      place.rating !== null ? `★ ${place.rating.toFixed(1)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[#9488AA] shrink-0" />
              </button>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
