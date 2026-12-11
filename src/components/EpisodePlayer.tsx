"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PROVIDER_META, type PlayableSource } from "@/lib/providers/meta";
import { useHydrated } from "@/lib/guest-store";
import type { Coming } from "@/lib/views";
import {
  autoplayNext,
  clearProgress,
  clock,
  markFinished,
  resumeAt,
  saveProgress,
  setAutoplayNext,
} from "@/lib/watch-prefs";
import { watchYouTube } from "@/lib/youtube-iframe-api";
import { ComingNote } from "./ComingNote";
import { LiveIframe } from "./LiveIframe";
import { useTheatre } from "./WatchLayout";

/** What the player needs to know about the episode around it. */
export type EpisodeContext = {
  mediaId: number;
  episode: number;
  next: { episode: number; href: string } | null;
  showHref: string;
  coming: Coming | null;
};

const PREF_KEY = "yunhai:server-pref:v1";
type Pref = { provider: string; language: string };

function readPref(): Pref | null {
  try {
    return JSON.parse(localStorage.getItem(PREF_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Pick the starting server: ?server= in the address, then the viewer's last choice, then the admin's default. */
function initialSource(sources: PlayableSource[]) {
  const usable = sources.filter((s) => s.status !== "unavailable");
  const pool = usable.length ? usable : sources;
  const fromUrl = new URLSearchParams(window.location.search).get("server");
  const pref = readPref();
  return (
    pool.find((s) => s.id === fromUrl) ??
    (pref &&
      pool.find(
        (s) => s.provider === pref.provider && s.language === pref.language,
      )) ??
    pool.find((s) => s.isDefault) ??
    pool[0]
  ).id;
}

export function EpisodePlayer({
  sources,
  title,
  ctx,
}: {
  sources: PlayableSource[];
  title: string;
  ctx: EpisodeContext;
}) {
  const hydrated = useHydrated();
  if (!hydrated)
    return (
      <PlayerFrame>
        <div className="h-full w-full animate-pulse bg-white/[0.03]" />
      </PlayerFrame>
    );
  return <Player sources={sources} title={title} ctx={ctx} />;
}

/** Arrived here from the previous episode's countdown: start playing straight away. */
function takeAutoplayFlag() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("autoplay") !== "1") return false;
  url.searchParams.delete("autoplay");
  window.history.replaceState(window.history.state, "", url);
  return true;
}

/** YouTube embed with the player API on, and where to start. */
function youtubeSrc(embedUrl: string, start: number, autoplay: boolean) {
  const u = new URL(embedUrl);
  u.searchParams.set("enablejsapi", "1");
  u.searchParams.set("origin", window.location.origin);
  if (start > 0) u.searchParams.set("start", String(start));
  if (autoplay) u.searchParams.set("autoplay", "1");
  return u.toString();
}

function Player({
  sources,
  title,
  ctx,
}: {
  sources: PlayableSource[];
  title: string;
  ctx: EpisodeContext;
}) {
  const { mediaId, episode } = ctx;
  const [currentId, setCurrentId] = useState(() => initialSource(sources));
  const [autoStart] = useState(takeAutoplayFlag);
  const [start, setStart] = useState(() => resumeAt(mediaId, episode));
  const [resumed, setResumed] = useState(start > 0);
  const [ended, setEnded] = useState(false);
  const theatre = useTheatre();
  const progress = useCallback(
    (t: number, d: number) => saveProgress(mediaId, episode, t, d),
    [mediaId, episode],
  );
  const nextEpisode = ctx.next?.episode ?? null;
  const finished = useCallback(() => {
    clearProgress(mediaId, episode);
    markFinished(mediaId, episode, nextEpisode);
    setEnded(true);
  }, [mediaId, episode, nextEpisode]);
  const [failed, setFailed] = useState<string | null>(null);
  // stable callbacks, so the players' effects (timers, the HLS stream) don't restart on re-render
  const onStuck = useCallback(
    () => setFailed("This server is taking too long to load."),
    [],
  );
  const onFail = useCallback((why: string) => setFailed(why), []);
  const current = sources.find((s) => s.id === currentId) ?? sources[0];
  const meta = PROVIDER_META[current.provider];

  // next server to suggest when this one fails: same language first (next in the list, wrapping round),
  // then other languages; never one the host already reports as gone
  const fallback = useMemo(() => {
    const same = sources.filter((s) => s.language === current.language);
    const i = same.indexOf(current);
    const ordered = [
      ...same.slice(i + 1),
      ...same.slice(0, i),
      ...sources.filter((s) => s.language !== current.language),
    ];
    return ordered.find((s) => s.status !== "unavailable") ?? null;
  }, [sources, current]);

  function choose(s: PlayableSource) {
    setFailed(null);
    setEnded(false);
    setCurrentId(s.id);
    try {
      localStorage.setItem(
        PREF_KEY,
        JSON.stringify({
          provider: s.provider,
          language: s.language,
        } satisfies Pref),
      );
    } catch {}
    // keep the choice in the address so a refresh or shared link opens the same server, without a page load
    const url = new URL(window.location.href);
    url.searchParams.set("server", s.id);
    window.history.replaceState(window.history.state, "", url);
  }

  const offline = current.status === "unavailable";
  const problem =
    failed ??
    (offline ? "The video host says this video is no longer available." : null);

  return (
    <div>
      <PlayerFrame>
        {problem ? (
          <Problem message={problem} fallback={fallback} onSwitch={choose} />
        ) : meta.kind === "iframe" ? (
          <EmbedPlayer
            key={`${current.id}:${start}`}
            source={current}
            title={title}
            onStuck={onStuck}
            start={start}
            autoplay={autoStart}
            onProgress={progress}
            onEnded={finished}
          />
        ) : (
          <FilePlayer
            key={`${current.id}:${start}`}
            source={current}
            title={title}
            onFail={onFail}
            start={start}
            autoplay={autoStart}
            onProgress={progress}
            onEnded={finished}
          />
        )}
        {ended && !problem && (
          <EndScreen
            ctx={ctx}
            onReplay={() => {
              setEnded(false);
              setResumed(false);
              setStart(0);
            }}
          />
        )}
      </PlayerFrame>

      {(resumed || theatre) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-mist/60">
          <span>
            {resumed && start > 0 && (
              <>
                Picked up where you left off ({clock(start)}) ·{" "}
                <button
                  onClick={() => {
                    clearProgress(mediaId, episode);
                    setResumed(false);
                    setStart(0);
                  }}
                  className="font-semibold text-gold hover:text-white"
                >
                  Start over
                </button>
              </>
            )}
          </span>
          {theatre && (
            <button
              onClick={theatre.toggle}
              className="rounded-lg border border-white/10 px-2.5 py-1 text-mist/70 hover:border-white/25 hover:text-white"
              title="Theatre mode: a wider player"
            >
              {theatre.on ? "⊟ Default view" : "⊞ Theatre mode"}
            </button>
          )}
        </div>
      )}

      {current.provider === "youtube" && (
        <p className="mt-2 text-xs text-mist/55">
          Quality: use the gear icon in the player (up to 4K when the uploader provides it)
        </p>
      )}

      <ServerPicker
        sources={sources}
        currentId={current.id}
        onChoose={choose}
      />

      <p className="mt-3 text-xs text-mist/50">
        Playing from <span className="text-mist/80">{meta.name}</span>
        {current.uploader && (
          <>
            {" "}
            · uploaded by{" "}
            {current.uploaderUrl ? (
              <a
                href={current.uploaderUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-jade hover:underline"
              >
                {current.uploader}
              </a>
            ) : (
              <span className="font-semibold text-mist/80">
                {current.uploader}
              </span>
            )}
          </>
        )}
        {!meta.reportsErrors && fallback && !problem && (
          <>
            {" "}
            · Not playing?{" "}
            <button
              onClick={() => choose(fallback)}
              className="font-semibold text-gold hover:text-white"
            >
              Try {fallback.label}
            </button>
          </>
        )}
      </p>
    </div>
  );
}

function PlayerFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="glass rounded-2xl p-2">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
        {children}
      </div>
    </div>
  );
}

/** The provider's own player page. Each provider gets its own permissions; controls are the provider's. */
function EmbedPlayer({
  source,
  title,
  onStuck,
  start,
  autoplay,
  onProgress,
  onEnded,
}: {
  source: PlayableSource;
  title: string;
  onStuck: () => void;
  start: number;
  autoplay: boolean;
  onProgress: (t: number, d: number) => void;
  onEnded: () => void;
}) {
  const meta = PROVIDER_META[source.provider];
  const [loaded, setLoaded] = useState(false);
  const youtube = source.provider === "youtube";
  // the URL is fixed for this player's life (its key changes when the start point changes)
  const [src] = useState(() =>
    youtube ? youtubeSrc(source.embedUrl, start, autoplay) : source.embedUrl,
  );
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  useEffect(() => {
    if (!youtube || !frame) return;
    return watchYouTube(frame, { progress: onProgress, ended: onEnded });
  }, [youtube, frame, onProgress, onEnded]);
  useEffect(() => {
    if (loaded) return;
    const t = setTimeout(onStuck, 20000);
    return () => clearTimeout(t);
  }, [loaded, onStuck]);
  return (
    <>
      {!loaded && <Spinner />}
      <LiveIframe
        src={src}
        title={title}
        allow={meta.allow}
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => setLoaded(true)}
        onElement={youtube ? setFrame : undefined}
        className="absolute inset-0 h-full w-full"
      />
    </>
  );
}

/** Self-hosted MP4 or HLS in our own <video> element, which does report errors. */
function FilePlayer({
  source,
  title,
  onFail,
  start,
  autoplay,
  onProgress,
  onEnded,
}: {
  source: PlayableSource;
  title: string;
  onFail: (why: string) => void;
  start: number;
  autoplay: boolean;
  onProgress: (t: number, d: number) => void;
  onEnded: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const lastSave = useRef(0);

  useEffect(() => {
    const video = ref.current;
    if (!video || source.provider !== "hls") return;
    // hls.js first wherever Media Source Extensions exist (consistent across browsers; some browsers claim
    // native HLS but can't play every stream). Native playback is the fallback, mainly for iPhone Safari.
    let destroyed = false;
    let hls: import("hls.js").default | null = null;
    import("hls.js").then(({ default: Hls }) => {
      if (destroyed) return;
      if (!Hls.isSupported()) {
        if (video.canPlayType("application/vnd.apple.mpegurl"))
          video.src = source.embedUrl;
        else onFail("This browser can't play this stream. Try another server.");
        return;
      }
      hls = new Hls({ enableWorker: true });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        onFail(
          data.type === Hls.ErrorTypes.NETWORK_ERROR
            ? "The stream couldn't be loaded from the media server."
            : "The stream stopped with a playback error.",
        );
        hls?.destroy();
      });
      hls.loadSource(source.embedUrl);
      hls.attachMedia(video);
    });
    return () => {
      destroyed = true;
      hls?.destroy();
    };
  }, [source, onFail]);

  // stop playback when the page is hidden (Next.js keeps left pages mounted for instant "back")
  useEffect(() => {
    const video = ref.current;
    return () => video?.pause();
  }, []);

  return (
    <video
      ref={ref}
      src={source.provider === "mp4" ? source.embedUrl : undefined}
      title={title}
      controls
      playsInline
      preload="metadata"
      autoPlay={autoplay}
      onLoadedMetadata={(e) => {
        if (start > 0) e.currentTarget.currentTime = start;
      }}
      onTimeUpdate={(e) => {
        const v = e.currentTarget;
        if (Math.abs(v.currentTime - lastSave.current) < 5) return;
        lastSave.current = v.currentTime;
        onProgress(v.currentTime, v.duration);
      }}
      onPause={(e) => onProgress(e.currentTarget.currentTime, e.currentTarget.duration)}
      onEnded={onEnded}
      onError={() => onFail("This video file couldn't be played.")}
      className="absolute inset-0 h-full w-full bg-black"
    />
  );
}

function Problem({
  message,
  fallback,
  onSwitch,
}: {
  message: string;
  fallback: PlayableSource | null;
  onSwitch: (s: PlayableSource) => void;
}) {
  return (
    <div className="absolute inset-0 grid place-items-center p-6 text-center">
      <div>
        <p className="font-brush text-4xl text-cinnabar/80">断</p>
        <p className="mt-2 text-sm font-semibold text-white">{message}</p>
        {fallback ? (
          <button
            onClick={() => onSwitch(fallback)}
            className="cut-corner-sm mt-4 bg-jade px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-white"
          >
            Switch to {fallback.label} · {PROVIDER_META[fallback.provider].name}
          </button>
        ) : (
          <p className="mt-2 text-xs text-mist/55">
            No other server is available for this episode right now.
          </p>
        )}
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center">
      <span className="h-10 w-10 animate-spin rounded-full border-2 border-white/15 border-t-jade" />
    </div>
  );
}

function ServerPicker({
  sources,
  currentId,
  onChoose,
}: {
  sources: PlayableSource[];
  currentId: string;
  onChoose: (s: PlayableSource) => void;
}) {
  // group by language so "English sub" and "Indonesian sub" servers sit together
  const groups = useMemo(() => {
    const m = new Map<string, PlayableSource[]>();
    for (const s of sources)
      m.set(s.language, [...(m.get(s.language) ?? []), s]);
    return [...m.entries()];
  }, [sources]);

  return (
    <div className="glass mt-3 space-y-3 rounded-2xl p-3">
      {groups.map(([language, list]) => (
        <div key={language} className="flex flex-wrap items-center gap-2">
          <span className="mr-1 min-w-[96px] text-[11px] font-semibold uppercase tracking-wider text-gold/80">
            {language}
          </span>
          <div
            role="radiogroup"
            aria-label={`${language} servers`}
            className="flex flex-wrap gap-2"
          >
            {list.map((s) => {
              const on = s.id === currentId;
              const off = s.status === "unavailable";
              return (
                <button
                  key={s.id}
                  role="radio"
                  aria-checked={on}
                  onClick={() => onChoose(s)}
                  title={
                    off
                      ? "The host reports this video is unavailable"
                      : undefined
                  }
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                    on
                      ? "border-jade bg-jade/15 text-white"
                      : off
                        ? "border-white/5 bg-white/[0.02] text-mist/35 line-through"
                        : "border-white/10 bg-white/[0.04] text-mist/80 hover:border-white/25 hover:text-white"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${off ? "bg-cinnabar" : on ? "bg-jade" : "bg-white/30"}`}
                  />
                  <span className="font-semibold">{s.label}</span>
                  <span className="text-mist/50">
                    {PROVIDER_META[s.provider].name}
                  </span>
                  {s.quality && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-gold">
                      {s.quality}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const COUNTDOWN = 8;

/** Shown over the player when an episode ends: the next one starts after a short countdown. */
function EndScreen({
  ctx,
  onReplay,
}: {
  ctx: EpisodeContext;
  onReplay: () => void;
}) {
  const router = useRouter();
  const [auto, setAuto] = useState(autoplayNext);
  const [left, setLeft] = useState(COUNTDOWN);
  const [cancelled, setCancelled] = useState(false);
  const next = ctx.next;
  const counting = !!next && auto && !cancelled;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(id);
  }, [counting]);
  useEffect(() => {
    if (counting && left <= 0 && next) router.push(`${next.href}?autoplay=1`);
  }, [counting, left, next, router]);

  return (
    <div className="absolute inset-0 z-10 grid place-items-center bg-ink/90 p-6 text-center backdrop-blur-sm">
      <div className="max-w-md">
        {next ? (
          <>
            <p className="text-xs uppercase tracking-widest text-gold/80">
              Up next
            </p>
            <p className="mt-1 font-display text-3xl font-bold text-white">
              Episode {next.episode}
            </p>
            {counting && (
              <p className="mt-1 text-sm text-mist/70">
                Starting in{" "}
                <span className="tabular-nums text-white">{Math.max(0, left)}</span>
                …
              </p>
            )}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link
                href={`${next.href}?autoplay=1`}
                className="cut-corner-sm bg-jade px-5 py-2.5 text-sm font-bold text-ink hover:bg-white"
              >
                ▶ Play now
              </Link>
              {counting ? (
                <button
                  onClick={() => setCancelled(true)}
                  className="cut-corner-sm border border-white/15 px-4 py-2.5 text-sm text-white/85 hover:bg-white/10"
                >
                  Cancel
                </button>
              ) : (
                <button
                  onClick={onReplay}
                  className="cut-corner-sm border border-white/15 px-4 py-2.5 text-sm text-white/85 hover:bg-white/10"
                >
                  ↺ Watch again
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="font-brush text-4xl text-gold/80">完</p>
            {ctx.coming ? (
              <div className="mt-2">
                <ComingNote coming={ctx.coming} compact />
              </div>
            ) : (
              <p className="mt-2 text-sm text-white/85">
                That&apos;s the newest episode on Yunhai.
              </p>
            )}
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Link
                href={ctx.showHref}
                className="cut-corner-sm bg-jade px-5 py-2.5 text-sm font-bold text-ink hover:bg-white"
              >
                Show page
              </Link>
              <button
                onClick={onReplay}
                className="cut-corner-sm border border-white/15 px-4 py-2.5 text-sm text-white/85 hover:bg-white/10"
              >
                ↺ Watch again
              </button>
            </div>
          </>
        )}
        {next && (
          <label className="mt-4 flex items-center justify-center gap-2 text-xs text-mist/60">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => {
                setAuto(e.target.checked);
                setAutoplayNext(e.target.checked);
              }}
              className="accent-jade"
            />
            Play the next episode automatically
          </label>
        )}
      </div>
    </div>
  );
}
