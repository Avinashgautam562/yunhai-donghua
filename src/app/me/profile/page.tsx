import Link from "next/link";
import { Suspense } from "react";
import { getAvatarCatalog } from "@/lib/anilist";
import { accountsEnabled, getViewer } from "@/lib/supabase/server";
import { ProfileEditor } from "@/components/ProfileEditor";
import { defaultAvatar } from "@/lib/avatars";

export const metadata = { title: "Profile", robots: { index: false } };

export default function ProfilePage() {
  return (
    <main className="mx-auto mt-10 max-w-[1320px] px-3 sm:px-6">
      <Link
        href="/me"
        className="text-xs font-semibold uppercase tracking-wider text-jade hover:text-white"
      >
        ← My list
      </Link>
      <Suspense
        fallback={
          <div className="mt-6 h-96 animate-pulse rounded-2xl bg-white/[0.03]" />
        }
      >
        <Profile />
      </Suspense>
    </main>
  );
}

async function Profile() {
  const [viewer, catalog] = await Promise.all([
    accountsEnabled ? getViewer() : null,
    getAvatarCatalog().catch(() => []),
  ]);
  const fallback = viewer ? await defaultAvatar(viewer.id) : null;
  return (
    <ProfileEditor
      accounts={accountsEnabled}
      defaultCharacter={
        fallback && {
          id: fallback.id,
          name: fallback.name,
          image: fallback.image,
        }
      }
      catalog={catalog}
      viewer={
        viewer && {
          name: viewer.name,
          email: viewer.email,
          character: viewer.character,
          photo: viewer.photo,
        }
      }
    />
  );
}
