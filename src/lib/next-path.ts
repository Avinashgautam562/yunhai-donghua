/** Only same-site paths, so a post-login redirect can't be pointed at another website. */
export function safeNext(value: unknown) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\")
    ? v
    : "/me";
}
