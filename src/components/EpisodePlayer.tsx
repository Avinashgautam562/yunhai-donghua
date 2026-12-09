"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PROVIDER_META, type PlayableSource } from "@/lib/providers/meta";
import { useHydrated } from "@/lib/guest-store";
import { LiveIframe } from "./LiveIframe";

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
}: {
  sources: PlayableSource[];
  title: string;
}) {
  const hydrated = useHydrated();
  if (!hydrated)
    return (
      <PlayerFrame>
        <div className="h-full w-full animate-pulse bg-white/[0.03]" />
      </PlayerFrame>
    );
  return <Player sources={sources} title={title} />;
}

function Player({
  sources,
  title,
}: {
  sources: PlayableSource[];
  title: string;
}) {
  const [currentId, setCurrentId] = useState(() => initialSource(sources));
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
            key={current.id}
            source={current}
            title={title}
            onStuck={onStuck}
          />
        ) : (
          <FilePlayer
            key={current.id}
            source={current}
            title={title}
            onFail={onFail}
          />
        )}
      </PlayerFrame>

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
}: {
  source: PlayableSource;
  title: string;
  onStuck: () => void;
}) {
  const meta = PROVIDER_META[source.provider];
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded) return;
    const t = setTimeout(onStuck, 20000);
    return () => clearTimeout(t);
  }, [loaded, onStuck]);
  return (
    <>
      {!loaded && <Spinner />}
      <LiveIframe
        src={source.embedUrl}
        title={title}
        allow={meta.allow}
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => setLoaded(true)}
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
}: {
  source: PlayableSource;
  title: string;
  onFail: (why: string) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);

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
