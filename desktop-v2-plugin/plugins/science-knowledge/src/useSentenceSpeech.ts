import { useCallback, useEffect, useRef, useState } from 'react';
import {
  speechSupported,
  speak,
  splitSentences,
  type SpeakHandle,
  type SpeechLang,
} from './speech';

export type { SpeechLang };
export { splitSentences };

export function useSentenceSpeech() {
  const supported = speechSupported;
  const [sentences, setSentences] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [speakingLang, setSpeakingLang] = useState<SpeechLang | null>(null);
  const [speakingText, setSpeakingText] = useState<string | null>(null);
  const handleRef = useRef<SpeakHandle | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stop = useCallback(() => {
    handleRef.current?.cancel();
    handleRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    setSpeakingLang(null);
    setSpeakingText(null);
    setSentences([]);
    setActiveIndex(-1);
  }, []);

  const startTts = useCallback((text: string, lang: SpeechLang) => {
    const parts = splitSentences(text);
    const starts: number[] = [];
    let acc = 0;
    for (const part of parts) {
      starts.push(acc);
      acc += part.length;
    }

    setSentences(parts);
    setActiveIndex(0);
    handleRef.current = speak({
      text,
      lang,
      onBoundary: (absIndex) => {
        let idx = 0;
        for (let i = 0; i < starts.length; i += 1) {
          if (absIndex >= starts[i]) idx = i;
          else break;
        }
        setActiveIndex(idx);
      },
      onEnd: () => {
        handleRef.current = null;
        setActiveIndex(-1);
        setSpeakingLang(null);
        setSpeakingText(null);
      },
    });
  }, []);

  const toggle = useCallback(
    (text: string, lang: SpeechLang, audioUrl?: string) => {
      if (!supported || !text) return;
      if (speakingLang === lang && speakingText === text) {
        stop();
        return;
      }

      handleRef.current?.cancel();
      handleRef.current = null;
      audioRef.current?.pause();
      audioRef.current = null;

      setSpeakingLang(lang);
      setSpeakingText(text);
      setSentences([]);
      setActiveIndex(-1);

      if (audioUrl) {
        const audio = new Audio(audioUrl);
        audioRef.current = audio;
        let settled = false;
        const toTts = () => {
          if (settled) return;
          settled = true;
          audioRef.current = null;
          startTts(text, lang);
        };
        audio.addEventListener('error', toTts, { once: true });
        audio.addEventListener(
          'ended',
          () => {
            if (settled) return;
            settled = true;
            audioRef.current = null;
            setSpeakingLang(null);
            setSpeakingText(null);
          },
          { once: true },
        );
        audio.play().catch(toTts);
        return;
      }

      startTts(text, lang);
    },
    [speakingLang, speakingText, stop, startTts, supported],
  );

  useEffect(() => {
    return () => {
      handleRef.current?.cancel();
      handleRef.current = null;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  return { supported, sentences, activeIndex, speakingLang, speakingText, toggle, stop };
}
