import type { Profile } from "@/types/database";

export type MentionEntry = {
  id: string;
  name: string;
};

/** Display name inserted after `@` when mentioning a user. */
export function mentionDisplayName(
  profile: Pick<Profile, "full_name" | "email">,
): string {
  const name = profile.full_name?.trim();
  return name && name.length > 0 ? name : profile.email;
}

/** Strips Vietnamese diacritics for accent-insensitive `@` filtering. */
function normalizeSearch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/**
 * Finds an active `@query` immediately before `cursor` (only when `@` is at
 * index 0 or preceded by whitespace, and the query has no newline).
 */
export function findMentionTrigger(
  text: string,
  cursor: number,
): { start: number; query: string } | null {
  const before = text.slice(0, cursor);
  const atIndex = before.lastIndexOf("@");
  if (atIndex === -1) return null;
  if (atIndex > 0 && !/\s/.test(before[atIndex - 1])) return null;
  const query = before.slice(atIndex + 1);
  if (query.includes("\n")) return null;
  return { start: atIndex, query };
}

/** Filters profiles by the text typed after `@`. */
export function filterMentionProfiles(
  profiles: Profile[],
  query: string,
): Profile[] {
  const q = normalizeSearch(query.trim());
  if (!q) return profiles;
  return profiles.filter((p) => {
    const name = normalizeSearch(mentionDisplayName(p));
    const email = normalizeSearch(p.email);
    return name.includes(q) || email.includes(q);
  });
}

/**
 * Returns unique user ids from `tracked` whose `@Name` token is still present
 * in `text` followed by a non-letter/non-digit boundary (Unicode-aware).
 * Longer names are matched first; hand-typed `@Name` not in `tracked` is ignored.
 */
export function extractMentionedIds(
  text: string,
  tracked: Iterable<MentionEntry>,
): string[] {
  const byToken = new Map<string, string[]>();
  for (const entry of tracked) {
    if (!entry.name) continue;
    const token = `@${entry.name}`;
    const list = byToken.get(token) ?? [];
    if (!list.includes(entry.id)) list.push(entry.id);
    byToken.set(token, list);
  }
  if (byToken.size === 0 || !text) return [];

  const tokens = Array.from(byToken.keys()).sort((a, b) => b.length - a.length);
  const re = new RegExp(
    `(?:${tokens.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`,
    "gu",
  );

  const ids: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(re)) {
    const matchedIds = byToken.get(match[0]);
    if (!matchedIds) continue;
    for (const id of matchedIds) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

export type ContentSegment = {
  text: string;
  mentioned: boolean;
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Splits comment text into plain and highlighted mention segments.
 * Only `@Name` tokens for ids in `mentionedIds` that resolve to an existing
 * profile are highlighted; deleted accounts and hand-typed `@Name` stay plain.
 */
export function splitMentionSegments(
  content: string,
  mentionedIds: string[],
  profiles: Pick<Profile, "id" | "full_name" | "email">[],
): ContentSegment[] {
  if (!content || mentionedIds.length === 0) {
    return [{ text: content, mentioned: false }];
  }

  const byId = new Map(profiles.map((p) => [p.id, p]));
  const tokens = Array.from(
    new Set(
      mentionedIds
        .map((id) => byId.get(id))
        .filter((p): p is Pick<Profile, "id" | "full_name" | "email"> => !!p)
        .map((p) => `@${mentionDisplayName(p)}`),
    ),
  ).sort((a, b) => b.length - a.length);

  if (tokens.length === 0) {
    return [{ text: content, mentioned: false }];
  }

  const re = new RegExp(
    `(${tokens.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`,
    "gu",
  );
  const parts = content.split(re);
  const tokenSet = new Set(tokens);

  return parts
    .filter((p) => p.length > 0)
    .map((text) => ({ text, mentioned: tokenSet.has(text) }));
}
