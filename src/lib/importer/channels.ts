/**
 * Official YouTube channels that publish full donghua episodes themselves.
 * Only add channels run by the studio/platform that owns the shows (checked by hand).
 */
export type ImportChannel = {
  id: string; // YouTube channel id (UC…)
  name: string;
  /** Short label shown as the server name on episode pages. */
  label: string;
  handle: string;
};

export const IMPORT_CHANNELS: ImportChannel[] = [
  {
    id: "UCcYw1UUwxjIMYfvmdQrcyUA",
    name: "YOUKU ANIMATION (优酷动漫)",
    label: "Youku official",
    handle: "@YoukuAnimation",
  },
  {
    id: "UCQFyMGc6h30NMCd6HCk0ZPA",
    name: "Made By Bilibili",
    label: "Bilibili official",
    handle: "@MadeByBilibili",
  },
];
