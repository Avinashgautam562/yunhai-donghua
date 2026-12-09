"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  useActionState,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  deleteMyAccount,
  exportMyData,
  importGuestData,
  saveAvatar,
  saveName,
} from "@/app/account-actions";
import type { AvatarChoice, AvatarGroup } from "@/lib/anilist";
import { downloadBackup, makeBackup, readBackup } from "@/lib/backup";
import {
  mergeIntoGuest,
  setGuestAvatar,
  takeGuestData,
  useGuestAvatar,
  useHydrated,
} from "@/lib/guest-store";
import { SectionTitle } from "./ui";
import { Avatar } from "./Avatar";
import { SignInLink } from "./SignInDialog";

type Pick = { id: number; name: string; image: string } | null;
type ViewerInfo = {
  name: string | null;
  email: string | null;
  character: Pick;
  photo: string | null;
} | null;

export function ProfileEditor({
  accounts,
  catalog,
  viewer,
  defaultCharacter = null,
}: {
  /** Shown until the person picks their own (same character every visit). */
  defaultCharacter?: Pick;
  accounts: boolean;
  catalog: AvatarGroup[];
  viewer: ViewerInfo;
}) {
  const hydrated = useHydrated();
  const guestAvatar = useGuestAvatar();
  const signedIn = Boolean(viewer);

  const [accountPick, setAccountPick] = useState<Pick>(
    viewer?.character ?? null,
  );
  const [optimisticPick, setOptimisticPick] = useOptimistic(accountPick);
  const [pending, start] = useTransition();
  const [avatarError, setAvatarError] = useState(false);

  const current: Pick = signedIn
    ? optimisticPick
    : hydrated
      ? guestAvatar
      : null;
  const displayName = viewer?.name ?? (signedIn ? "My profile" : "Guest");

  function choose(c: AvatarChoice | null) {
    const next: Pick = c && { id: c.id, name: c.name, image: c.image };
    if (!signedIn) return setGuestAvatar(next);
    setAvatarError(false);
    start(async () => {
      setOptimisticPick(next);
      const ok = await saveAvatar(next?.id ?? null).catch(() => false);
      if (ok) setAccountPick(next);
      else setAvatarError(true);
    });
  }

  return (
    <div className="mt-6 space-y-14">
      {/* identity card */}
      <div className="glass-strong relative overflow-hidden rounded-3xl p-6 sm:p-8">
        <span className="vertical pointer-events-none absolute right-6 top-4 hidden font-brush text-5xl text-white/[0.06] sm:block">
          道友
        </span>
        <div className="flex flex-wrap items-center gap-5">
          <div className="cut-corner relative h-28 w-28 shrink-0 overflow-hidden border border-gold/40 bg-gold/10">
            <Avatar
              sources={[
                current?.image,
                signedIn ? viewer!.photo : null,
                defaultCharacter?.image,
              ]}
              fallback={
                <span className="grid h-full w-full place-items-center font-display text-5xl font-bold text-gold">
                  {signedIn ? (
                    displayName.charAt(0).toUpperCase()
                  ) : (
                    <span className="font-brush">客</span>
                  )}
                </span>
              }
              size={112}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold/80">
              {signedIn ? "Profile" : "Guest profile"}
            </p>
            <h1 className="font-display text-4xl font-bold text-white">
              {displayName}
            </h1>
            <p className="mt-1 text-sm text-mist/55">
              {current ? (
                <>
                  Avatar: <span className="text-jade">{current.name}</span>
                </>
              ) : defaultCharacter ? (
                <>
                  Default avatar:{" "}
                  <span className="text-mist/80">{defaultCharacter.name}</span>{" "}
                  · pick your own below
                </>
              ) : (
                "No avatar chosen yet. Pick a character below."
              )}
            </p>
            {!signedIn && accounts && (
              <p className="mt-1 text-xs text-mist/45">
                Saved in this browser only.{" "}
                <SignInLink
                  next="/me/profile"
                  className="text-jade hover:text-white"
                >
                  Sign in
                </SignInLink>{" "}
                to keep it on every device.
              </p>
            )}
          </div>
        </div>
        {signedIn && <NameForm initial={viewer!.name ?? ""} />}
      </div>

      {/* avatar picker */}
      <section>
        <SectionTitle
          id="avatar"
          glyph="像"
          title="Choose your avatar"
          sub="Characters from the most-watched donghua"
          action={
            current ? (
              <button
                onClick={() => choose(null)}
                disabled={pending}
                className="shrink-0 text-xs font-semibold uppercase tracking-wider text-cinnabar hover:text-white"
              >
                Remove avatar
              </button>
            ) : null
          }
        />
        {avatarError && (
          <p className="mb-4 text-sm text-cinnabar">
            Couldn&apos;t save that avatar. Try again.
          </p>
        )}
        {catalog.length ? (
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
            {catalog.map((g) => (
              <div key={g.mediaId}>
                <h3 className="mb-3 text-sm font-semibold text-white/80">
                  {g.show}
                </h3>
                <div className="flex flex-wrap gap-3">
                  {g.characters.map((c) => {
                    const on = current?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        onClick={() => choose(c)}
                        disabled={pending}
                        aria-pressed={on}
                        title={c.native ? `${c.name} · ${c.native}` : c.name}
                        className="group w-[76px] text-center"
                      >
                        <span
                          className={`relative block h-[76px] w-[76px] overflow-hidden rounded-2xl border-2 transition ${
                            on
                              ? "border-jade shadow-[0_0_0_4px_rgba(95,212,180,0.18)]"
                              : "border-white/10 group-hover:border-gold/60"
                          }`}
                        >
                          <Image
                            src={c.image}
                            alt=""
                            fill
                            sizes="76px"
                            className="object-cover object-top"
                          />
                          {on && (
                            <span className="absolute bottom-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-jade text-[11px] font-bold text-ink">
                              ✓
                            </span>
                          )}
                        </span>
                        <span
                          className={`mt-1.5 block truncate text-[11px] ${on ? "text-jade" : "text-mist/60 group-hover:text-white"}`}
                        >
                          {c.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="glass rounded-2xl p-8 text-center text-sm text-mist/55">
            Avatars couldn&apos;t load right now. Try again later.
          </p>
        )}
      </section>

      <DataSection signedIn={signedIn} guestAvatar={guestAvatar} />
      {signedIn && <DeleteAccount />}
    </div>
  );
}

function NameForm({ initial }: { initial: string }) {
  const [state, action, pending] = useActionState(saveName, null);
  return (
    <form
      action={action}
      className="mt-6 flex flex-wrap items-end gap-3 border-t border-white/10 pt-5"
    >
      <label className="min-w-[220px] flex-1">
        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-mist/55">
          Display name
        </span>
        <input
          name="name"
          defaultValue={initial}
          maxLength={40}
          placeholder="Your name"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white outline-none focus:border-jade/60"
        />
      </label>
      <button
        disabled={pending}
        className="cut-corner-sm bg-jade px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-white disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save name"}
      </button>
      {state?.ok && <span className="text-sm text-jade">Saved.</span>}
      {state?.error && (
        <span className="text-sm text-cinnabar">{state.error}</span>
      )}
    </form>
  );
}

function DataSection({
  signedIn,
  guestAvatar,
}: {
  signedIn: boolean;
  guestAvatar: Pick;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function onExport() {
    setBusy("export");
    setMsg(null);
    try {
      if (signedIn) {
        const data = await exportMyData();
        if (!data) throw new Error();
        downloadBackup(makeBackup(data));
      } else {
        const { bookmarks, history } = takeGuestData();
        downloadBackup(
          makeBackup({
            profile: { name: null, avatar: guestAvatar },
            bookmarks,
            history,
          }),
        );
      }
      setMsg({
        ok: true,
        text: "Backup downloaded. Keep the file somewhere safe.",
      });
    } catch {
      setMsg({ ok: false, text: "Couldn't export right now. Try again." });
    }
    setBusy(null);
  }

  async function onImport(file: File | undefined) {
    if (!file) return;
    setBusy("import");
    setMsg(null);
    try {
      const data = await readBackup(file);
      if (signedIn) {
        if (!(await importGuestData(data)))
          throw new Error("Couldn't import into your account. Try again.");
        router.refresh();
        setMsg({
          ok: true,
          text: `Imported ${data.bookmarks.length} saved shows and ${data.history.length} history items.`,
        });
      } else {
        const added = mergeIntoGuest(data);
        setMsg({
          ok: true,
          text: `Added ${added.bookmarks} saved shows and ${added.history} history items.`,
        });
      }
    } catch (e) {
      setMsg({
        ok: false,
        text:
          e instanceof Error && e.message
            ? e.message
            : "Couldn't read that file.",
      });
    }
    if (fileRef.current) fileRef.current.value = "";
    setBusy(null);
  }

  return (
    <section>
      <SectionTitle
        id="data"
        glyph="卷"
        title="Your data"
        sub="Back up or move your list and history"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="glass rounded-2xl p-5">
          <h3 className="font-display text-xl font-bold text-white">Export</h3>
          <p className="mt-1 text-sm text-mist/55">
            Download your list, history and avatar as a file
            {signedIn ? "" : " from this browser"}.
          </p>
          <button
            onClick={onExport}
            disabled={busy !== null}
            className="cut-corner-sm mt-4 border border-gold/50 bg-gold/15 px-5 py-2.5 text-sm font-bold text-gold transition hover:bg-gold hover:text-ink disabled:opacity-60"
          >
            {busy === "export" ? "Preparing…" : "Export my data"}
          </button>
        </div>
        <div className="glass rounded-2xl p-5">
          <h3 className="font-display text-xl font-bold text-white">Import</h3>
          <p className="mt-1 text-sm text-mist/55">
            Load a Yunhai backup file. It&apos;s added to what you have: nothing
            is deleted.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => onImport(e.target.files?.[0])}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy !== null}
            className="cut-corner-sm mt-4 border border-white/15 bg-white/[0.05] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-white/10 disabled:opacity-60"
          >
            {busy === "import" ? "Importing…" : "Choose backup file"}
          </button>
        </div>
      </div>
      {msg && (
        <p className={`mt-4 text-sm ${msg.ok ? "text-jade" : "text-cinnabar"}`}>
          {msg.text}
        </p>
      )}
    </section>
  );
}

/** Permanently delete the signed-in account (required by Google sign-in and the privacy policy). */
function DeleteAccount() {
  const [state, action, pending] = useActionState(deleteMyAccount, null);
  const [open, setOpen] = useState(false);
  return (
    <section id="delete" className="scroll-mt-28">
      <div className="rounded-2xl border border-cinnabar/25 bg-cinnabar/[0.05] p-5">
        <h3 className="font-display text-xl font-bold text-white">
          Delete account
        </h3>
        <p className="mt-1 text-sm text-mist/60">
          Permanently removes your account, your list, your history and your
          profile. Export a backup first if you might want them later. This
          can&apos;t be undone.
        </p>
        {open ? (
          <form
            action={action}
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <input
              name="confirm"
              autoComplete="off"
              placeholder="Type DELETE"
              className="w-40 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-cinnabar/60"
            />
            <button
              disabled={pending}
              className="rounded-lg bg-cinnabar px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {pending ? "Deleting…" : "Delete my account forever"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-sm text-mist/60 hover:text-white"
            >
              Cancel
            </button>
            {state?.error && (
              <p className="w-full text-sm text-cinnabar">{state.error}</p>
            )}
          </form>
        ) : (
          <button
            onClick={() => setOpen(true)}
            className="mt-4 rounded-lg border border-cinnabar/40 px-3 py-1.5 text-xs font-bold text-cinnabar hover:bg-cinnabar hover:text-white"
          >
            Delete my account…
          </button>
        )}
      </div>
    </section>
  );
}
