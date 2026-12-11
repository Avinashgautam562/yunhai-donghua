import { NotFoundView } from "@/components/NotFoundView";

/** Proxy rewrites missing show and watch pages here, with a 404 status. */
export const metadata = { title: "Not found", robots: { index: false } };

export default function Missing() {
  return <NotFoundView />;
}
