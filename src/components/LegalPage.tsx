import { SectionTitle } from "./ui";

/** Shared layout for /privacy and /terms. */
export function LegalPage({
  glyph,
  title,
  updated,
  children,
}: {
  glyph: string;
  title: string;
  updated: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto mt-10 max-w-[820px] px-4 sm:px-6">
      <SectionTitle
        glyph={glyph}
        title={title}
        sub={`Last updated ${updated}`}
      />
      <article className="glass space-y-6 rounded-2xl p-6 text-[15px] leading-relaxed text-mist/80 [&_a]:text-jade [&_a:hover]:underline [&_h2]:mt-2 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-white [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-white [&_ul]:space-y-1.5">
        {children}
      </article>
    </main>
  );
}

/** Where people can reach the site owner (set NEXT_PUBLIC_CONTACT_EMAIL). */
export const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || null;

export function Contact() {
  return contactEmail ? (
    <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
  ) : (
    <span>
      the contact address shown on this page once the site is published
    </span>
  );
}
