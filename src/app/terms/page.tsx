import Link from "next/link";
import { Contact, LegalPage } from "@/components/LegalPage";
import { pageMeta } from "@/lib/site";

export const metadata = pageMeta({
  title: "Terms of Use",
  description: "The rules for using Yunhai.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <LegalPage glyph="约" title="Terms of Use" updated="10 December 2026">
      <p>
        By using Yunhai (云海) you agree to these terms. If you don&apos;t
        agree, please don&apos;t use the site.
      </p>

      <h2>What Yunhai is</h2>
      <ul>
        <li>
          A guide to Chinese animation (donghua): schedules, show information
          and a place to watch episodes.
        </li>
        <li>
          Show information comes from{" "}
          <a href="https://anilist.co" target="_blank" rel="noreferrer">
            AniList
          </a>{" "}
          and may be incomplete or out of date.
        </li>
        <li>
          Episodes play from the official channels of the companies that publish
          them, or from sources Yunhai is licensed to use, inside those
          providers&apos; own players. Yunhai doesn&apos;t host or upload
          episodes, and each video stays subject to its provider&apos;s terms.
        </li>
        <li>
          Yunhai uses YouTube API Services. By using Yunhai you agree to be
          bound by the{" "}
          <a
            href="https://www.youtube.com/t/terms"
            target="_blank"
            rel="noreferrer"
          >
            YouTube Terms of Service
          </a>
          . See our <Link href="/privacy">Privacy Policy</Link> and the{" "}
          <a
            href="http://www.google.com/policies/privacy"
            target="_blank"
            rel="noreferrer"
          >
            Google Privacy Policy
          </a>{" "}
          for how information is handled.
        </li>
        <li>
          Episodes can disappear or change at any time if the provider removes
          or restricts them.
        </li>
      </ul>

      <h2>Accounts</h2>
      <ul>
        <li>
          An account is optional. You&apos;re responsible for activity on yours,
          so keep your sign-in secure.
        </li>
        <li>
          You can delete your account at any time from{" "}
          <Link href="/me/profile#delete">your Profile</Link>.
        </li>
        <li>
          We may suspend accounts that are used to abuse, attack or overload the
          site.
        </li>
      </ul>

      <h2>Fair use</h2>
      <ul>
        <li>
          Don&apos;t try to break, overload, scrape at scale or get around the
          security of the site.
        </li>
        <li>
          Don&apos;t use Yunhai to distribute content you don&apos;t have the
          rights to.
        </li>
      </ul>

      <h2>Rights and takedowns</h2>
      <p>
        Shows, characters, artwork and videos belong to their owners. If you own
        rights in something shown on Yunhai and want it removed, contact{" "}
        <Contact /> with the page link and proof of ownership, and we&apos;ll
        remove it promptly.
      </p>

      <h2>No warranty</h2>
      <p>
        Yunhai is provided &ldquo;as is&rdquo;, without guarantees that it will
        always be available, accurate or error-free. To the extent the law
        allows, we aren&apos;t liable for losses arising from using it.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms; the date at the top shows the latest version.
        Continuing to use the site after a change means you accept it. See also
        our <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </LegalPage>
  );
}
