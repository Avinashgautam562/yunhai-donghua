import {
  accountsEnabled,
  createClient,
  getAuthProviders,
  getViewer,
} from "@/lib/supabase/server";
import { BookmarkButton } from "./BookmarkButton";
import { GuestSync } from "./guest";
import { defaultAvatar } from "@/lib/avatars";
import { AccountMenu } from "./AccountMenu";
import { GuestAccountMenu } from "./GuestAccountMenu";

/** Header slot: avatar with the account dropdown, for members and guests. Render inside <Suspense>. */
export async function AccountButton() {
  const viewer = accountsEnabled ? await getViewer() : null;
  if (viewer) return <SignedIn viewer={viewer} />;
  const providers = accountsEnabled
    ? await getAuthProviders()
    : { google: false };
  return (
    <GuestAccountMenu accounts={accountsEnabled} google={providers.google} />
  );
}

async function SignedIn({
  viewer,
}: {
  viewer: NonNullable<Awaited<ReturnType<typeof getViewer>>>;
}) {
  const fallback = viewer.character ? null : await defaultAvatar(viewer.id);
  return (
    <>
      <GuestSync hasAvatar={Boolean(viewer.character)} />
      <AccountMenu
        name={viewer.name}
        email={viewer.email}
        avatars={[
          viewer.character?.image ?? null,
          viewer.photo,
          fallback?.image ?? null,
        ]}
        character={viewer.character?.name ?? null}
      />
    </>
  );
}

export function AccountButtonFallback() {
  return accountsEnabled ? (
    <span className="h-10 w-10 shrink-0 rounded-xl bg-white/[0.04]" />
  ) : null;
}

/** Show page slot: bookmark toggle. Account list when signed in, this browser's list for guests. Render inside <Suspense>. */
export async function BookmarkSlot({
  mediaId,
  title,
  cover,
}: {
  mediaId: number;
  title: string;
  cover: string | null;
}) {
  const viewer = accountsEnabled ? await getViewer() : null;
  let saved = false;
  if (viewer) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("bookmarks")
      .select("media_id")
      .eq("media_id", mediaId)
      .maybeSingle();
    saved = Boolean(data);
  }
  return (
    <BookmarkButton
      show={{ mediaId, title, cover }}
      initial={saved}
      signedIn={Boolean(viewer)}
    />
  );
}
