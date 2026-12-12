"use client";

import { useActionState, useEffect, useState } from "react";
import {
  PROVIDER_META,
  PROVIDERS,
  type ProviderId,
} from "@/lib/providers/meta";
import {
  addSource,
  login,
  saveOffset,
  saveSchedule,
  updateSource,
  type FormState,
  type SourceFormState,
  deleteUser,
  runImportNow,
  approveImport,
  approveShownImports,
  approveAllImports,
  approveGroup,
  subscribeAlertsNow,
  recheckNow,
  markImportSeen,
  createLocalShow,
  updateLocalShow,
  moveLocalShow,
  linkBangumi,
  fixModelLinks,
  updateModelShow,
} from "./actions";
import type { LocalShow } from "@/lib/local-shows";

export const inputCls =
  "w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none transition placeholder:text-mist/35 focus:border-jade/60";
/** Same look as inputCls, but sized by the caller (for inline rows). */
const rowInputCls = inputCls.replace("w-full ", "");
export const btnCls =
  "cut-corner-sm bg-jade px-4 py-2 text-sm font-bold text-ink transition hover:bg-white disabled:opacity-50";

function Message({ state }: { state: FormState }) {
  if (!state) return null;
  return (
    <p
      role="status"
      className={`text-sm ${state.error ? "text-cinnabar" : "text-jade"}`}
    >
      {state.error ?? state.ok}
    </p>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-mist/60">
        {label}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-mist/40">{hint}</span>}
    </label>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Password">
        <input
          name="password"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          className={inputCls}
        />
      </Field>
      <button className={`${btnCls} w-full`} disabled={pending}>
        {pending ? "Checking…" : "Sign in"}
      </button>
      <Message state={state} />
    </form>
  );
}

export function ScheduleForm({
  id,
  defaults,
}: {
  id: number;
  defaults: { episode?: number; airsAt?: string; interval?: number };
}) {
  const [state, action, pending] = useActionState(saveSchedule, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Next episode #" hint="As numbered on this site">
          <input
            name="episode"
            type="number"
            min={1}
            required
            defaultValue={defaults.episode}
            className={inputCls}
          />
        </Field>
        <Field label="Airs at (China time, UTC+8)" hint="Official release time">
          <input
            name="airsAt"
            type="datetime-local"
            required
            defaultValue={defaults.airsAt}
            className={inputCls}
          />
        </Field>
        <Field label="Repeats every" hint="Days between episodes">
          <select
            name="interval"
            defaultValue={defaults.interval ?? 7}
            className={inputCls}
          >
            <option value={7}>7 days (weekly)</option>
            <option value={3}>3 days</option>
            <option value={14}>14 days</option>
            <option value={1}>Daily</option>
          </select>
        </Field>
      </div>
      <div className="flex items-center gap-4">
        <button className={btnCls} disabled={pending}>
          {pending ? "Saving…" : "Save schedule"}
        </button>
        <Message state={state} />
      </div>
    </form>
  );
}

export function OffsetForm({ id, offset }: { id: number; offset: number }) {
  const [state, action, pending] = useActionState(saveOffset, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-4">
      <input type="hidden" name="id" value={id} />
      <div className="w-40">
        <Field label="Add to episode #">
          <input
            name="offset"
            type="number"
            defaultValue={offset}
            className={inputCls}
          />
        </Field>
      </div>
      <button className={btnCls} disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      <Message state={state} />
    </form>
  );
}

const LANGUAGES = [
  "Chinese · English sub",
  "Chinese · Indonesian sub",
  "Chinese · Hindi sub",
  "Chinese · Spanish sub",
  "Chinese (no subs)",
  "English dub",
  "Hindi dub",
];
const QUALITIES = ["4K", "1080p", "720p", "480p", "360p"];

function Lists() {
  return (
    <>
      <datalist id="languages">
        {LANGUAGES.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <datalist id="qualities">
        {QUALITIES.map((q) => (
          <option key={q} value={q} />
        ))}
      </datalist>
    </>
  );
}

function SourceMessage({ state }: { state: SourceFormState }) {
  if (!state) return null;
  return (
    <div role="status" className="space-y-1">
      <p className={`text-sm ${state.error ? "text-cinnabar" : "text-jade"}`}>
        {state.error ?? state.ok}
      </p>
      {state.warning && <p className="text-sm text-gold">⚠ {state.warning}</p>}
    </div>
  );
}

export function AddSourceForm({
  id,
  suggestedEpisode,
  selfHosted,
}: {
  id: number;
  suggestedEpisode?: number;
  /** Media hosts allowed for HLS/MP4; empty = self-hosted switched off. */
  selfHosted: string[];
}) {
  const [state, action, pending] = useActionState(addSource, null);
  const [provider, setProvider] = useState<ProviderId>("youtube");
  const meta = PROVIDER_META[provider];
  const blocked = meta.kind === "video" && !selfHosted.length;

  return (
    <form
      action={action}
      // A finished action resets the form, which would put the menu back on YouTube while the link hint
      // (and our state) still say another provider. The reset event fires before values reset, so restore after.
      onReset={(e) => {
        const select = e.currentTarget.elements.namedItem(
          "provider",
        ) as HTMLSelectElement | null;
        setTimeout(() => {
          if (select) select.value = provider;
        });
      }}
      className="space-y-4"
    >
      <Lists />
      <input type="hidden" name="id" value={id} />
      <div className="grid gap-4 sm:grid-cols-[110px_200px_1fr]">
        <Field label="Episode #">
          <input
            name="episode"
            type="number"
            min={1}
            required
            defaultValue={suggestedEpisode}
            className={inputCls}
          />
        </Field>
        <Field label="Provider">
          <select
            name="provider"
            // uncontrolled with a default that follows the choice: after a save resets the form,
            // the menu stays on the provider you were adding (matching the link hint below)
            defaultValue={provider}
            onChange={(e) => setProvider(e.target.value as ProviderId)}
            className={inputCls}
          >
            {PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_META[p].name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Video link" hint={meta.notes}>
          <input
            name="url"
            required
            placeholder={meta.inputHint}
            className={inputCls}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Language">
          <input
            name="language"
            list="languages"
            defaultValue={LANGUAGES[0]}
            maxLength={40}
            className={inputCls}
          />
        </Field>
        <Field label="Quality">
          <input
            name="quality"
            list="qualities"
            placeholder="1080p"
            maxLength={20}
            className={inputCls}
          />
        </Field>
        <Field label="Label" hint="Blank = Server 1, 2…">
          <input
            name="label"
            placeholder="e.g. Fast"
            maxLength={40}
            className={inputCls}
          />
        </Field>
        <Field label="Order" hint="Lower shows first">
          <input
            name="sort_order"
            type="number"
            defaultValue={0}
            className={inputCls}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-5 text-sm text-mist/80">
        {/* OK.ru can't be verified automatically, so it starts switched off for a human to check */}
        <label key={provider} className="flex items-center gap-2">
          <input
            type="checkbox"
            name="is_active"
            defaultChecked={provider !== "okru"}
            className="accent-jade"
          />{" "}
          Active
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_default" className="accent-jade" />{" "}
          Default server for this episode
        </label>
      </div>
      {blocked && (
        <p className="text-sm text-gold">
          Self-hosted video is off. Set SELF_HOSTED_MEDIA_HOSTS to the host(s)
          you serve your own licensed files from.
        </p>
      )}
      <div className="flex items-center gap-4">
        <button className={btnCls} disabled={pending || blocked}>
          {pending ? "Checking video…" : "Add source"}
        </button>
        <SourceMessage state={state} />
      </div>
    </form>
  );
}

export function EditSourceForm({
  source,
}: {
  source: {
    id: string;
    label: string | null;
    language: string;
    quality: string | null;
    sort_order: number;
  };
}) {
  const [state, action, pending] = useActionState(updateSource, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="source" value={source.id} />
      <input
        name="label"
        defaultValue={source.label ?? ""}
        placeholder="Label"
        maxLength={40}
        aria-label="Label"
        className={`${rowInputCls} w-28`}
      />
      <input
        name="language"
        list="languages"
        defaultValue={source.language}
        maxLength={40}
        aria-label="Language"
        className={`${rowInputCls} w-48`}
      />
      <input
        name="quality"
        list="qualities"
        defaultValue={source.quality ?? ""}
        placeholder="Quality"
        maxLength={20}
        aria-label="Quality"
        className={`${rowInputCls} w-24`}
      />
      <input
        name="sort_order"
        type="number"
        defaultValue={source.sort_order}
        aria-label="Order"
        className={`${rowInputCls} w-20`}
      />
      <button
        className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
        disabled={pending}
      >
        {pending ? "…" : "Save"}
      </button>
      {state && (
        <span
          className={`text-xs ${state.error ? "text-cinnabar" : "text-jade"}`}
        >
          {state.error ?? state.ok}
        </span>
      )}
    </form>
  );
}

/** Deleting an account can't be undone, so the admin must type its email first. */
export function DeleteUserForm({
  userId,
  email,
}: {
  userId: string;
  email: string;
}) {
  const [state, action, pending] = useActionState(deleteUser, null);
  return (
    <form
      action={action}
      className="rounded-xl border border-cinnabar/30 bg-cinnabar/[0.06] p-4"
    >
      <input type="hidden" name="user" value={userId} />
      <p className="text-sm font-semibold text-cinnabar">Delete account</p>
      <p className="mt-1 text-sm text-mist/60">
        Removes the account with its list and history. This can&apos;t be
        undone. Type <span className="text-white">{email}</span> to confirm.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          name="confirm"
          autoComplete="off"
          placeholder={email}
          className={`${inputCls} max-w-sm`}
        />
        <button
          disabled={pending}
          className="rounded-lg bg-cinnabar px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {pending ? "Deleting…" : "Delete forever"}
        </button>
      </div>
      {state?.error && (
        <p className="mt-2 text-sm text-cinnabar">{state.error}</p>
      )}
    </form>
  );
}

export function RunImportButton() {
  const [state, action, pending] = useActionState(runImportNow, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          name="recheck"
          value="0"
          disabled={pending}
          className="cut-corner-sm bg-jade px-4 py-2 text-sm font-bold text-ink disabled:opacity-60"
        >
          {pending ? "Importing…" : "Run import now"}
        </button>
        <button
          name="recheck"
          value="1"
          disabled={pending}
          title="Also re-match every upload waiting for review against AniList. Takes several minutes."
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-mist/70 hover:text-white disabled:opacity-60"
        >
          + re-check review list (slow)
        </button>
      </div>
      {state?.ok && <p className="text-sm text-jade">{state.ok}</p>}
      {state?.error && <p className="text-sm text-gold">{state.error}</p>}
    </form>
  );
}

export function ApproveImportForm({
  videoId,
  show,
  episode,
  name,
}: {
  videoId: string;
  show?: number;
  episode?: number;
  name?: string;
}) {
  const [state, action, pending] = useActionState(approveImport, null);
  if (state?.ok) return <p className="text-sm text-jade">{state.ok}</p>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="video" value={videoId} />
      <input
        name="show"
        defaultValue={show ?? ""}
        placeholder="AniList id or link"
        className={`${rowInputCls} w-40`}
      />
      <input
        name="episode"
        type="number"
        min={1}
        defaultValue={episode ?? ""}
        placeholder="Ep"
        className={`${rowInputCls} w-20`}
      />
      {name && (
        <label className="flex items-center gap-1.5 text-xs text-mist/60">
          <input
            type="checkbox"
            name="remember"
            defaultChecked
            className="accent-jade"
          />
          Always use this show for 《{name}》
        </label>
      )}
      <button
        disabled={pending}
        className="rounded-lg bg-jade px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-60"
      >
        {pending ? "Adding…" : "Approve"}
      </button>
      {state?.error && (
        <p className="w-full text-xs text-gold">{state.error}</p>
      )}
    </form>
  );
}

/** "Re-check now": report only, or switch broken imported servers off. */
export function RecheckButtons() {
  const [state, action, pending] = useActionState(recheckNow, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          name="apply"
          value="0"
          disabled={pending}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/85 hover:text-jade disabled:opacity-60"
        >
          {pending ? "Checking…" : "Re-check now (report only)"}
        </button>
        <button
          name="apply"
          value="1"
          disabled={pending}
          title="Switch off imported servers whose video is gone, private, not embeddable or blocked everywhere. Nothing is deleted."
          className="rounded-lg border border-cinnabar/40 px-3 py-2 text-xs text-cinnabar hover:text-white disabled:opacity-60"
        >
          Re-check and switch off broken
        </button>
      </div>
      {state?.ok && <p className="text-sm text-jade">{state.ok}</p>}
      {state?.error && <p className="text-sm text-gold">{state.error}</p>}
    </form>
  );
}

/** Approve the review-only matches listed on this page, in one go. */
export function ApproveShownButton({
  videoIds,
  walked,
}: {
  videoIds: string[];
  /** The "numbered straight through" view: the numbers were worked out, so say so. */
  walked?: boolean;
}) {
  const [state, action, pending] = useActionState(approveShownImports, null);
  if (!videoIds.length) return null;
  return (
    <form action={action} className="space-y-1">
      {videoIds.map((v) => (
        <input key={v} type="hidden" name="video" value={v} />
      ))}
      <button
        disabled={pending}
        className="rounded-lg bg-jade px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-60"
      >
        {pending
          ? "Adding…"
          : walked
            ? `Approve all ${videoIds.length} shown (worked-out numbers: spot-check a few first)`
            : `Approve all ${videoIds.length} “would add” matches shown`}
      </button>
      {state?.ok && <p className="text-xs text-jade">{state.ok}</p>}
      {state?.error && <p className="text-xs text-gold">{state.error}</p>}
    </form>
  );
}

/**
 * Approve the whole filtered review queue (every page) at once. Two clicks: the first asks to confirm.
 * Uploads with no show guessed can't be added and stay in review.
 */
export function ApproveAllButton({ videoIds, noShow }: { videoIds: string[]; noShow: number }) {
  const [state, action, pending] = useActionState(approveAllImports, null);
  const [armed, setArmed] = useState(false);
  if (!videoIds.length && !state) return null;
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!armed) {
          e.preventDefault();
          setArmed(true);
        } else setArmed(false);
      }}
      className="space-y-1"
    >
      {videoIds.map((v) => (
        <input key={v} type="hidden" name="video" value={v} />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        {videoIds.length > 0 && (
          <button
            disabled={pending}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-60 ${
              armed ? "bg-gold text-ink" : "border border-jade/50 text-jade hover:bg-jade hover:text-ink"
            }`}
          >
            {pending
              ? `Adding ${videoIds.length}… (can take a few minutes)`
              : armed
                ? `Click again to add all ${videoIds.length} as guessed`
                : `Approve all ${videoIds.length} with a show and episode (every page)`}
          </button>
        )}
        {armed && !pending && (
          <button
            type="button"
            onClick={() => setArmed(false)}
            className="text-xs text-mist/60 hover:text-white"
          >
            Cancel
          </button>
        )}
      </div>
      {noShow > 0 && (
        <p className="text-[11px] text-mist/45">
          {noShow} {noShow === 1 ? "upload has" : "uploads have"} no show on Yunhai yet and will stay in review.
        </p>
      )}
      {state?.ok && <p className="text-xs text-jade">{state.ok}</p>}
      {state?.error && <p className="text-xs text-gold">{state.error}</p>}
    </form>
  );
}

/** Marks the import page as seen once it has been shown. */
export function MarkImportSeen() {
  useEffect(() => {
    markImportSeen().catch(() => {});
  }, []);
  return null;
}

/** Bulk review of one show group: approve all as guessed, or all as one show with an episode shift. */
export function GroupApproveForms({
  channel,
  name,
  guessable,
  count,
  rawMin,
  rawMax,
  show,
  shift,
  learnsShift,
  reviewOnly,
  autoOn,
}: {
  channel: string;
  name: string;
  /** Uploads whose only question was "review-only channel" or a worked-out season number. */
  guessable: number;
  count: number;
  /** The channel's own episode numbers in this group. */
  rawMin: number | null;
  rawMax: number | null;
  show?: number;
  shift: number;
  /** New channels remember the shift per channel when "Always use this show" is ticked. */
  learnsShift: boolean;
  /** Review-only channel: offer "publish new episodes automatically". */
  reviewOnly?: boolean;
  /** Already turned on for this show. */
  autoOn?: boolean;
}) {
  const [auto, setAuto] = useState(false);
  const [gState, gAction, gPending] = useActionState(approveGroup, null);
  const [sState, sAction, sPending] = useActionState(approveGroup, null);
  const [d, setD] = useState(String(shift));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const n = Number(d);
  const lo = from.trim() ? Number(from) : rawMin;
  const hi = to.trim() ? Number(to) : rawMax;
  const ranged = Boolean(from.trim() || to.trim());
  const ok =
    d.trim() !== "" &&
    Number.isInteger(n) &&
    (lo == null || Number.isInteger(lo)) &&
    (hi == null || Number.isInteger(hi)) &&
    (lo == null || hi == null || lo <= hi);
  const busy = gPending || sPending;
  const autoField = auto ? (
    <input type="hidden" name="auto" value="on" />
  ) : null;
  return (
    <div className="space-y-2">
      {reviewOnly &&
        (autoOn ? (
          <p className="text-xs text-jade">
            ✓ New episodes of this show publish automatically.
          </p>
        ) : (
          <label className="flex items-center gap-1.5 text-xs text-mist/70">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => setAuto(e.target.checked)}
              className="accent-jade"
            />
            Also publish this show&apos;s new episodes automatically from now
            on (an episode number that doesn&apos;t follow on still waits for
            review)
          </label>
        ))}
      {guessable > 0 && (
        <form action={gAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="channel" value={channel} />
          <input type="hidden" name="name" value={name} />
          <input type="hidden" name="mode" value="guess" />
          {autoField}
          <button
            disabled={busy}
            className="rounded-lg bg-jade px-3 py-1.5 text-xs font-bold text-ink disabled:opacity-60"
          >
            {gPending
              ? "Adding…"
              : `Approve ${guessable} plain match${guessable === 1 ? "" : "es"} as guessed`}
          </button>
          {gState?.ok && <span className="text-xs text-jade">{gState.ok}</span>}
          {gState?.error && (
            <span className="text-xs text-gold">{gState.error}</span>
          )}
        </form>
      )}
      <form action={sAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="channel" value={channel} />
        <input type="hidden" name="name" value={name} />
        <input type="hidden" name="mode" value="show" />
        {autoField}
        <input
          name="show"
          defaultValue={show ?? ""}
          placeholder="AniList id or link"
          className={`${rowInputCls} w-40`}
        />
        <label className="flex items-center gap-1.5 text-xs text-mist/60">
          shift
          <input
            name="shift"
            type="number"
            value={d}
            onChange={(e) => setD(e.target.value)}
            className={`${rowInputCls} w-20`}
          />
        </label>
        <label
          className="flex items-center gap-1 text-xs text-mist/60"
          title="Only uploads numbered in this range (for a channel that numbers several AniList seasons straight through)"
        >
          only EP
          <input
            name="from"
            type="number"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            placeholder={rawMin != null ? String(rawMin) : "from"}
            className={`${rowInputCls} w-20`}
          />
          –
          <input
            name="to"
            type="number"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder={rawMax != null ? String(rawMax) : "to"}
            className={`${rowInputCls} w-20`}
          />
        </label>
        {lo != null && hi != null && ok && (
          <span className="text-xs text-mist/50">
            EP{lo}
            {hi !== lo && `–${hi}`} → episode {lo + n}
            {hi !== lo && `–${hi + n}`}
            {lo + n < 1 && (
              <span className="text-gold"> (below 1 are left in review)</span>
            )}
          </span>
        )}
        {learnsShift || n === 0 ? (
          <label className="flex items-center gap-1.5 text-xs text-mist/60">
            <input
              type="checkbox"
              name="remember"
              defaultChecked
              className="accent-jade"
            />
            Always use this show{learnsShift ? " and shift" : ""} for 《{name}》
          </label>
        ) : (
          <span className="text-xs text-mist/45">
            (this channel can&apos;t remember a shift, so later uploads stay in
            review)
          </span>
        )}
        <button
          disabled={busy || !ok}
          className="rounded-lg border border-jade/60 px-3 py-1.5 text-xs font-bold text-jade hover:bg-jade hover:text-ink disabled:opacity-60"
        >
          {sPending
            ? "Adding…"
            : ranged
              ? `Approve EP ${lo ?? "…"}–${hi ?? "…"} as this show`
              : `Approve all ${count} as this show`}
        </button>
        {sState?.ok && <p className="w-full text-xs text-jade">{sState.ok}</p>}
        {sState?.error && (
          <p className="w-full text-xs text-gold">{sState.error}</p>
        )}
      </form>
    </div>
  );
}

/** "Subscribe now": ask YouTube's hub for upload alerts on every import channel. */
export function SubscribeAlertsButton() {
  const [state, action, pending] = useActionState(subscribeAlertsNow, null);
  return (
    <form action={action} className="space-y-1">
      <button
        disabled={pending}
        className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/85 hover:text-jade disabled:opacity-60"
      >
        {pending ? "Requesting…" : "Subscribe to upload alerts now"}
      </button>
      {state?.ok && <p className="text-xs text-jade">{state.ok}</p>}
      {state?.error && <p className="text-xs text-gold">{state.error}</p>}
    </form>
  );
}

/** On a group with no AniList page: make Yunhai's own page for it and put its uploads there. */
export function MakeLocalShowForm({
  channel,
  name,
  suggested,
}: {
  channel: string;
  name: string;
  suggested: string;
}) {
  const [state, action, pending] = useActionState(createLocalShow, null);
  return (
    <form action={action} className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-2">
      <input type="hidden" name="channel" value={channel} />
      <input type="hidden" name="name" value={name} />
      <span className="text-xs text-mist/60">Not on AniList? Make a Yunhai page:</span>
      <input
        name="title"
        defaultValue={suggested}
        placeholder="English title"
        aria-label="English title"
        className={`${rowInputCls} w-64 py-1.5`}
      />
      <button
        disabled={pending}
        className="cut-corner-sm border border-gold/50 px-3 py-1.5 text-xs font-semibold text-gold transition hover:bg-gold/10 disabled:opacity-50"
      >
        {pending ? "Making…" : "Make Yunhai page"}
      </button>
      <Message state={state} />
    </form>
  );
}

/** Edit a Yunhai page's details, and move it to AniList once AniList lists the show. */
export function LocalShowEditor({ show }: { show: LocalShow }) {
  const [state, action, pending] = useActionState(updateLocalShow, null);
  const [moveState, move, moving] = useActionState(moveLocalShow, null);
  const [bgmState, link, linking] = useActionState(linkBangumi, null);
  const bgm = show.bangumi;
  return (
    <div className="space-y-6">
      <form action={action} className="space-y-3">
        <input type="hidden" name="id" value={show.id} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="English title">
            <input name="title" defaultValue={show.title} className={inputCls} required />
          </Field>
          <Field label="Chinese title">
            <input name="native" defaultValue={show.native} className={inputCls} />
          </Field>
        </div>
        <Field label="Synopsis">
          <textarea name="description" defaultValue={show.description} rows={6} className={inputCls} />
        </Field>
        <Field label="Cover image URL" hint="A YouTube thumbnail works (img.youtube.com or i.ytimg.com).">
          <input name="cover" defaultValue={show.cover ?? ""} className={inputCls} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Genres" hint="Comma separated, e.g. Action, Fantasy">
            <input name="genres" defaultValue={show.genres.join(", ")} className={inputCls} />
          </Field>
          <Field label="Status">
            <select name="status" defaultValue={show.status} className={inputCls}>
              <option value="RELEASING">Ongoing</option>
              <option value="FINISHED">Finished</option>
            </select>
          </Field>
          <Field label="Planned episodes">
            <input name="episodes" type="number" min={1} defaultValue={show.episodes ?? ""} className={inputCls} />
          </Field>
        </div>
        <Field label="Other names for search" hint="Comma separated: pinyin, short forms">
          <input name="synonyms" defaultValue={show.synonyms.join(", ")} className={inputCls} />
        </Field>
        <div className="flex items-center gap-3">
          <button disabled={pending} className={btnCls}>
            {pending ? "Saving…" : "Save"}
          </button>
          <Message state={state} />
        </div>
      </form>

      <form action={link} className="space-y-2 rounded-xl border border-white/10 p-3">
        <input type="hidden" name="id" value={show.id} />
        <p className="text-sm text-mist/70">
          {bgm ? (
            <>
              Details from Bangumi: <span className="text-mist">{bgm.nameCn || bgm.name}</span>
              {bgm.startDate.year ? ` (${bgm.startDate.year})` : ""}, last read{" "}
              {new Date(bgm.fetchedAt).toLocaleDateString("en-GB")}. Your own entries above always win; Bangumi
              fills the rest (poster, studio, score, episode count, year).
            </>
          ) : (
            <>
              Not linked to Bangumi (bgm.tv). Bangumi lists many donghua AniList doesn&apos;t: link the page to fill
              in its poster, studio, score and episode count.
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            name="bangumi"
            defaultValue={bgm ? `https://bgm.tv/subject/${bgm.id}` : ""}
            placeholder="Bangumi id or bgm.tv/subject/… link (blank: unlink)"
            aria-label="Bangumi id or link"
            className={`${rowInputCls} w-80 py-1.5`}
          />
          <button disabled={linking} className={btnCls}>
            {linking ? "Reading Bangumi…" : bgm ? "Re-read or change" : "Link"}
          </button>
        </div>
        <Message state={bgmState} />
      </form>

      <form action={move} className="space-y-2 rounded-xl border border-white/10 p-3">
        <input type="hidden" name="id" value={show.id} />
        <p className="text-sm text-mist/70">
          AniList lists this show now? Move its episodes to AniList&apos;s page. This page will redirect there,
          and new uploads will go there too.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input name="to" placeholder="AniList id or link" required className={`${rowInputCls} w-56 py-1.5`} />
          <input
            name="shift"
            type="number"
            placeholder="Shift (usually 0)"
            className={`${rowInputCls} w-40 py-1.5`}
          />
          <button disabled={moving} className={btnCls}>
            {moving ? "Moving…" : "Move to AniList"}
          </button>
        </div>
        <Message state={moveState} />
      </form>
    </div>
  );
}

/** Data model step 7: re-link the videos the consistency check lists. */
export function FixModelLinksButton({ count }: { count: number }) {
  const [state, action, pending] = useActionState(fixModelLinks, null);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="count" value={count} />
      <button
        disabled={pending}
        title="Clears these videos' episode link and links them again from their page id and episode number. What visitors see doesn't change."
        className="rounded-lg border border-gold/40 px-3 py-2 text-xs text-gold hover:text-white disabled:opacity-60"
      >
        {pending ? "Re-linking…" : `Re-link these ${count} ${count === 1 ? "video" : "videos"}`}
      </button>
      <Message state={state} />
    </form>
  );
}

export type EditableShow = {
  id: number;
  titleEn: string | null;
  titleZh: string;
  titlePinyin: string | null;
  status: string | null;
  posterUrl: string | null;
};

/** Edit a saved show's names, status and poster, folded under an "Edit" toggle on the Shows tab. */
export function ModelShowEditor({ show }: { show: EditableShow }) {
  const [state, action, pending] = useActionState(updateModelShow, null);
  return (
    <details className="mt-3 group">
      <summary className="cursor-pointer select-none text-xs font-semibold text-jade hover:text-white">Edit</summary>
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="id" value={show.id} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="English name" hint="Blank: the pinyin or Chinese name is shown">
            <input name="title_en" defaultValue={show.titleEn ?? ""} maxLength={300} className={inputCls} />
          </Field>
          <Field label="Chinese name">
            <input name="title_zh" defaultValue={show.titleZh} maxLength={300} required className={inputCls} />
          </Field>
          <Field label="Pinyin">
            <input name="title_pinyin" defaultValue={show.titlePinyin ?? ""} maxLength={300} className={inputCls} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <Field label="Status">
            <select name="status" defaultValue={show.status ?? ""} className={inputCls}>
              <option value="">Not set</option>
              <option value="airing">Airing</option>
              <option value="finished">Finished</option>
              <option value="upcoming">Upcoming</option>
              <option value="hiatus">On hiatus</option>
            </select>
          </Field>
          <Field label="Poster URL" hint="An image on AniList, Bangumi (lain.bgm.tv) or a YouTube thumbnail. Blank: no poster.">
            <input name="poster_url" defaultValue={show.posterUrl ?? ""} maxLength={1000} className={inputCls} />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <button disabled={pending} className={btnCls}>
            {pending ? "Saving…" : "Save"}
          </button>
          <Message state={state} />
        </div>
      </form>
    </details>
  );
}
