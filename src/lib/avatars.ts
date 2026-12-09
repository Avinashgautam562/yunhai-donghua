import "server-only";
import { getAvatarCatalog, type AvatarChoice } from "./anilist";

/**
 * A default donghua avatar for people who haven't picked one: chosen from the same catalog as the
 * profile picker, and always the same character for the same account.
 */
export async function defaultAvatar(
  seed: string,
): Promise<AvatarChoice | null> {
  const all = (await getAvatarCatalog().catch(() => [])).flatMap(
    (g) => g.characters,
  );
  if (!all.length) return null;
  let h = 2166136261; // FNV-1a
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return all[(h >>> 0) % all.length];
}
