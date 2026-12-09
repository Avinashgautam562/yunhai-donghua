import Link from "next/link";
import { Contact, LegalPage } from "@/components/LegalPage";

export const metadata = {
  title: "Privacy Policy",
  description:
    "What Yunhai stores about you, why, and how to export or delete it.",
};

export default function PrivacyPage() {
  return (
    <LegalPage glyph="私" title="Privacy Policy" updated="9 December 2026">
      <p>
        Yunhai (云海) is a donghua guide: airing schedules, show information and
        episodes from official channels. This page explains what we store about
        you and what you can do about it. In short: you can use everything
        without an account, and if you make one we only keep what&apos;s needed
        for your list, history and profile.
      </p>

      <h2>Without an account</h2>
      <ul>
        <li>
          You can browse and watch without signing in. Your bookmarks, watch
          history and chosen avatar are kept{" "}
          <strong>only in your own browser</strong> (local storage). We never
          receive them.
        </li>
        <li>
          Clearing your browser data deletes them. You can export them first
          from your Profile page.
        </li>
      </ul>

      <h2>With an account</h2>
      <p>If you sign in with Google or with an email link, we store:</p>
      <ul>
        <li>
          <strong>Your email address</strong>, and from Google also your name
          and profile picture. Used to sign you in and show who is signed in. We
          don&apos;t send you marketing email.
        </li>
        <li>
          <strong>Your list and history</strong>: which shows you bookmarked or
          opened, the last episode, and when.
        </li>
        <li>
          <strong>Your profile choices</strong>: display name and the donghua
          character you picked as your avatar.
        </li>
      </ul>
      <p>
        We use this only to run Yunhai for you. We don&apos;t sell it, and we
        don&apos;t use it for advertising. The site administrator can see
        account emails, sign-up dates and list/history counts in order to run
        the site and stop abuse.
      </p>

      <h2>Cookies</h2>
      <ul>
        <li>
          <strong>Sign-in cookies</strong> keep you signed in. They&apos;re
          needed for accounts to work; without an account none are set.
        </li>
        <li>We don&apos;t use advertising or analytics cookies of our own.</li>
        <li>
          <strong>Video players</strong>: episodes play in the provider&apos;s
          own player (for example YouTube, in its privacy-enhanced mode). When
          you press play, that provider may set its own cookies under its own
          privacy policy.
        </li>
      </ul>

      <h2>Services we rely on</h2>
      <ul>
        <li>
          <strong>Supabase</strong> stores accounts, lists and history, and
          handles sign-in.
        </li>
        <li>
          <strong>Google</strong>, if you choose &ldquo;Continue with
          Google&rdquo;. Google tells us your email, name and picture.
        </li>
        <li>
          <strong>Vercel</strong> hosts the website and may keep standard server
          logs (such as IP address and pages requested) for security and
          reliability.
        </li>
        <li>
          <strong>AniList</strong> provides show information. We don&apos;t send
          it anything about you.
        </li>
        <li>
          <strong>YouTube and other video providers</strong> play episodes, as
          described above.
        </li>
      </ul>

      <h2>Your choices</h2>
      <ul>
        <li>
          <strong>Export</strong> everything you&apos;ve saved as a file:{" "}
          <Link href="/me/profile#data">Profile → Export</Link>.
        </li>
        <li>
          <strong>Delete your account</strong> and everything in it, at any
          time: <Link href="/me/profile#delete">Profile → Delete account</Link>.
          Deletion is immediate and permanent.
        </li>
        <li>
          <strong>Sign out</strong> from the account menu. Signing out removes
          the sign-in cookies from your browser.
        </li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        Your account data is kept until you delete your account. Server logs
        kept by our hosting provider are deleted on their normal schedule.
      </p>

      <h2>Children</h2>
      <p>
        Yunhai isn&apos;t aimed at children under 13, and they shouldn&apos;t
        create an account.
      </p>

      <h2>Changes and contact</h2>
      <p>
        If this policy changes, we&apos;ll update the date at the top. Questions
        or requests: <Contact />.
      </p>
    </LegalPage>
  );
}
