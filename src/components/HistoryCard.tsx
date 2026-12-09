import Image from "next/image";
import Link from "next/link";

export type HistoryRow = {
  media_id: number;
  title: string;
  cover: string | null;
  last_episode: number | null;
  updated_at: string;
};

export function HistoryCard({ row }: { row: HistoryRow }) {
  const href = row.last_episode
    ? `/anime/${row.media_id}/watch/${row.last_episode}`
    : `/anime/${row.media_id}`;
  return (
    <Link
      href={href}
      className="group glass flex w-[260px] shrink-0 snap-start items-center gap-3 rounded-2xl p-2 pr-3 transition hover:border-jade/40"
    >
      <div className="cut-corner-sm relative h-[72px] w-[52px] shrink-0 overflow-hidden">
        {row.cover && (
          <Image
            src={row.cover}
            alt=""
            fill
            sizes="52px"
            className="object-cover"
          />
        )}
      </div>
      <div className="min-w-0">
        <p className="line-clamp-2 text-[13px] font-semibold text-white/90 group-hover:text-jade">
          {row.title}
        </p>
        <p className="mt-1 text-[11px] font-semibold text-gold">
          {row.last_episode ? `▶ Episode ${row.last_episode}` : "Viewed"}
        </p>
      </div>
    </Link>
  );
}
