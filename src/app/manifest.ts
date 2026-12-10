import type { MetadataRoute } from "next";

/** Lets Yunhai be added to a phone's Home Screen (needed for notifications on iPhone and iPad). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Yunhai 云海 · Donghua guide",
    short_name: "Yunhai",
    description: "Chinese animation schedule, guide and official free episodes.",
    start_url: "/",
    display: "standalone",
    background_color: "#07090f",
    theme_color: "#07090f",
    icons: [
      { src: "/xiangyun.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/favicon.ico", sizes: "48x48", type: "image/x-icon" },
    ],
  };
}
