// 单词卡 / 测验共用的朗读状态：预生成 mp3 优先，加载或播放失败由 audioPlayback 回退浏览器 TTS。

import { useCallback, useEffect, useRef, useState } from 'react';
import { playMp3OrSpeak } from '../audioPlayback';
import type { SpeakHandle, SpeechLang } from '../speech';

export interface WordSpeaker {
  speakingId: string | null;
  speak: (text: string, lang: SpeechLang, id: string, audioUrl?: string) => void;
  stop: () => void;
}

export function useWordSpeech(): WordSpeaker {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const speakingIdRef = useRef<string | null>(null);
  const handleRef = useRef<SpeakHandle | null>(null);

  const stop = useCallback(() => {
    handleRef.current?.cancel();
    handleRef.current = null;
    speakingIdRef.current = null;
    setSpeakingId(null);
  }, []);

  const speak = useCallback(
    (text: string, lang: SpeechLang, id: string, audioUrl?: string) => {
      if (speakingIdRef.current === id) {
        stop();
        return;
      }
      stop();
      speakingIdRef.current = id;
      setSpeakingId(id);
      handleRef.current = playMp3OrSpeak({
        url: audioUrl,
        text,
        lang,
        onEnd: () => {
          if (speakingIdRef.current === id) {
            speakingIdRef.current = null;
            setSpeakingId(null);
          }
          handleRef.current = null;
        },
      });
    },
    [stop],
  );

  useEffect(() => {
    return () => {
      handleRef.current?.cancel();
      handleRef.current = null;
    };
  }, []);

  return { speakingId, speak, stop };
}
