/**
 * YouTube's official IFrame Player API, attached to an iframe we already created
 * (the embed URL must carry enablejsapi=1 and origin=<this site>).
 * Used only to read the playback position and to notice when an episode ends.
 */

type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    el: HTMLIFrameElement,
    opts: {
      events: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayer;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export const YT_ENDED = 0;
export const YT_PLAYING = 1;
export const YT_PAUSED = 2;

let loading: Promise<YTNamespace> | null = null;

/** Load https://www.youtube.com/iframe_api once per page. */
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error("YouTube API didn't load"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** Watch an embedded YouTube player. Returns a function that stops watching. */
export function watchYouTube(
  iframe: HTMLIFrameElement,
  on: {
    progress: (t: number, d: number) => void;
    ended: () => void;
  },
): () => void {
  let player: YTPlayer | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  const report = () => {
    try {
      const t = player?.getCurrentTime() ?? 0;
      const d = player?.getDuration() ?? 0;
      if (t > 0) on.progress(t, d);
    } catch {}
  };
  loadApi()
    .then((YT) => {
      if (stopped) return;
      player = new YT.Player(iframe, {
        events: {
          onReady: () => {
            if (stopped) return;
            timer = setInterval(report, 5000);
          },
          onStateChange: (e) => {
            if (e.data === YT_PAUSED) report();
            if (e.data === YT_ENDED) on.ended();
          },
        },
      });
    })
    .catch(() => {}); // without the API the video still plays; only resume and the end screen are lost
  return () => {
    stopped = true;
    if (timer) clearInterval(timer);
    report();
    // the iframe itself is removed by LiveIframe; don't let the API replace or destroy it
    player = null;
  };
}
