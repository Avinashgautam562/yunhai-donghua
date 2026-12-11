import Link from "next/link";
import { Contact, LegalPage } from "@/components/LegalPage";
import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "Privacy Policy",
  description:
    "What Yunhai stores about you, why, and how to export or delete it.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <LegalPage glyph="私" title="Privacy Policy" updated="10 December 2026">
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

      <h2>New-episode notifications</h2>
      <p>
        If you press <strong>Notify me of new episodes</strong> on a show and
        allow notifications, your browser gives us a push address (a link to
        your browser&apos;s notification service, such as Google&apos;s or
        Apple&apos;s) and two encryption keys. We store those with the shows
        you follow, and nothing else: no name, email or account. We use them
        only to send one notification when a new episode of a followed show is
        on Yunhai. Press the button again to stop following a show, or turn off
        notifications for this site in your browser settings; addresses that
        stop working are deleted automatically.
      </p>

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

      <h2>YouTube API Services</h2>
      <p>
        Yunhai uses YouTube API Services to find episodes on official YouTube
        channels, to check that each video can still be played, and to show
        episodes in YouTube&apos;s embedded player. By watching a YouTube video
        on Yunhai you also agree to the{" "}
        <a
          href="https://www.youtube.com/t/terms"
          target="_blank"
          rel="noreferrer"
        >
          YouTube Terms of Service
        </a>
        , and Google&apos;s handling of your information is described in the{" "}
        <a
          href="http://www.google.com/policies/privacy"
          target="_blank"
          rel="noreferrer"
        >
          Google Privacy Policy
        </a>
        .
      </p>
      <ul>
        <li>
          <strong>What we get from YouTube:</strong> public information about
          videos only: video ID, title, channel name, thumbnail address, length,
          whether the video is public and embeddable, whether it&apos;s made for
          kids, and the countries where it can or can&apos;t be played. We
          don&apos;t access your YouTube or Google account through the YouTube
          API, and we don&apos;t send YouTube anything about you.
        </li>
        <li>
          <strong>How we use and store it:</strong> to list episodes and pick a
          working player. For videos shown on Yunhai this information is
          refreshed from YouTube every day; titles of videos we don&apos;t use
          are deleted after 30 days. It isn&apos;t sold or shared with anyone.
        </li>
        <li>
          <strong>The player:</strong> videos load in YouTube&apos;s
          privacy-enhanced mode (youtube-nocookie.com), so YouTube sets no
          cookies until you press play. After that, YouTube may store or read
          cookies and similar data on your device under Google&apos;s Privacy
          Policy. For videos marked as made for kids, Yunhai adds no tracking of
          its own to the player.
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
