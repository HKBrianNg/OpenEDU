import { useEffect, useRef, useState } from 'react';

interface YouTubePlayer {
  getCurrentTime?: () => number;
  seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
  playVideo?: () => void;
  loadVideoById?: (videoId: string) => void;
}

interface YouTubeApi {
  Player: new (
    element: HTMLIFrameElement,
    options: {
      events?: {
        onReady?: (event: { target: YouTubePlayer }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YouTubePlayer;
}

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YouTubeApi> | null = null;

function loadApi(): Promise<YouTubeApi> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube IFrame API unavailable'));
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => reject(new Error('YouTube IFrame API failed to load'));
    document.head.appendChild(script);
  });
  return apiPromise;
}

const READY_TIMEOUT_MS = 6000;
const POLL_MS = 250;

/**
 * Take over an already-rendered YouTube iframe so its referrerPolicy survives.
 * `failed` turns on the in-app fallback when YouTube refuses embedding (error 153).
 */
export function useYouTubePlayer(iframeEl: HTMLIFrameElement | null, enabled: boolean) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const playerRef = useRef<YouTubePlayer | null>(null);

  useEffect(() => {
    setReady(false);
    setFailed(false);
    setTime(0);
    if (!enabled || !iframeEl) return;

    let cancelled = false;
    let timer: number | undefined;
    const timeout = window.setTimeout(() => {
      if (!cancelled && !playerRef.current) setFailed(true);
    }, READY_TIMEOUT_MS);

    loadApi()
      .then((YT) => {
        if (cancelled) return;
        const player = new YT.Player(iframeEl, {
          events: {
            onReady: (event) => {
              if (cancelled) return;
              window.clearTimeout(timeout);
              playerRef.current = event.target ?? player;
              setReady(true);
              setFailed(false);
              timer = window.setInterval(() => {
                const current = playerRef.current?.getCurrentTime?.();
                if (typeof current === 'number') setTime(current);
              }, POLL_MS);
            },
            onError: () => {
              if (!cancelled) return;
              window.clearTimeout(timeout);
              setFailed(true);
            },
          },
        });
      })
      .catch(() => {
        if (cancelled) return;
        window.clearTimeout(timeout);
        setFailed(true);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      if (timer) window.clearInterval(timer);
      playerRef.current = null;
      setReady(false);
      setFailed(false);
      setTime(0);
    };
  }, [iframeEl, enabled]);

  const seekTo = (seconds: number) => {
    const player = playerRef.current;
    if (!player || !Number.isFinite(seconds)) return;
    try {
      player.seekTo?.(Math.max(0, seconds), true);
      player.playVideo?.();
    } catch {
      /* player may not be ready yet */
    }
  };

  return { ready, failed, time, seekTo };
}
