/**
 * Reference data for the minutes prompt: the right spelling of people,
 * departments, companies and running tasks, taken from the app's own data.
 */
import { DEPARTMENTS } from "@/modules/tasks/constants";
import type { Profile, Task } from "@/types/database";

const MAX_TASKS = 150;
const MAX_NAMES = 300;
const MAX_TITLE = 140;

const oneLine = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
const WORD = /[\p{L}\p{N}&]+/gu;

/**
 * Proper names and abbreviations found in the tasks, most used first. There is
 * no table of contractors: they only appear inside the text people write.
 *
 * A word written in lowercase more often than capitalised ("Hợp", "hợp đồng")
 * is an ordinary word; a few sloppy "aqua" do not hide "Aqua". A name seen only at the start of a sentence is skipped too,
 * unless it cannot be an ordinary word.
 */
export function extractNames(texts: string[]): { name: string; count: number }[] {
  const clean = texts.map((t) =>
    t.normalize("NFC").replace(/https?:\/\/\S+/g, " ").replace(/[*_`]/g, ""),
  );
  // Lowercase uses minus capitalised uses, per word
  const balance = new Map<string, number>();
  for (const t of clean)
    for (const [w] of t.matchAll(WORD)) {
      const lower = w.toLowerCase();
      balance.set(lower, (balance.get(lower) ?? 0) + (w === lower ? 1 : -1));
    }
  const isOrdinary = (w: string) => (balance.get(w.toLowerCase()) ?? 0) > 0;

  const found = new Map<string, { count: number; inSentence: boolean }>();
  const names = /(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}&]*(?:[ -]\p{Lu}[\p{L}\p{N}&]*)*/gu;
  for (const t of clean) {
    for (const m of t.matchAll(names)) {
      const name = m[0];
      const words = name.split(/[ -]/);
      if (name.length < 2 || /\d/.test(name)) continue;
      if (words.every(isOrdinary)) continue;
      const before = t.slice(0, m.index).replace(/[ \t]+$/, "");
      const inSentence = !!before && !/[\n.:;!?+\-•/]$/.test(before);
      const entry = found.get(name) ?? { count: 0, inSentence: false };
      entry.count += 1;
      entry.inSentence ||= inSentence || (words.length === 1 && name === name.toUpperCase());
      found.set(name, entry);
    }
  }
  return [...found]
    .filter(([, e]) => e.inSentence || e.count > 1)
    .map(([name, e]) => ({ name, count: e.count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi"));
}

/** Given names shared by several people: "Tuấn" alone does not say who. */
function sharedGivenNames(names: string[]): string[] {
  const byGiven = new Map<string, string[]>();
  for (const n of names) {
    const given = n.split(" ").pop()!;
    byGiven.set(given, [...(byGiven.get(given) ?? []), n]);
  }
  return [...byGiven]
    .filter(([, people]) => people.length > 1)
    .map(([given, people]) => `- "${given}": ${people.join(" / ")}`);
}

export function buildMinutesContext(profiles: Profile[], tasks: Task[]): string {
  const people = profiles
    .map((p) => ({ ...p, name: oneLine(p.full_name ?? "") }))
    .filter((p) => p.name && !p.name.includes("@"));
  const nameById = new Map(people.map((p) => [p.id, p.name]));
  const shared = sharedGivenNames(people.map((p) => p.name));

  const names = extractNames(
    tasks.map((t) => [t.title, t.description, t.latest_update, t.note].filter(Boolean).join("\n")),
  ).slice(0, MAX_NAMES);

  const running = tasks
    .filter((t) => t.status !== "done")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, MAX_TASKS)
    .map((t) => {
      const title = oneLine(t.title);
      const who = t.assignee_ids.map((id) => nameById.get(id)).filter(Boolean).join(", ");
      return `- [${t.department ?? "Chưa có phòng"}] ${
        title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE)}…` : title
      }${who ? ` (${who})` : ""}`;
    });

  const sections: [string, string[]][] = [
    ["Nhân viên (họ tên chuẩn)", people.map((p) => `- ${p.name}${p.department ? `, ${p.department}` : ""}`)],
    ["Tên gọi bị trùng", shared],
    ["Phòng ban, đơn vị (tên chuẩn)", DEPARTMENTS.map((d) => `- ${d.value}`)],
    [
      "Tên riêng, công ty, nhà thầu, chữ viết tắt trong các công việc (kèm số lần xuất hiện)",
      names.length ? [names.map((n) => `${n.name} (${n.count})`).join("; ")] : [],
    ],
    ["Công việc đang làm: [phòng] tên việc (người phụ trách)", running],
  ];
  return sections
    .filter(([, lines]) => lines.length)
    .map(([title, lines]) => `### ${title}\n${lines.join("\n")}`)
    .join("\n\n");
}
