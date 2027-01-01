// 技術別の年表: Weekly Tech Note の「技術ウォッチ」と「OSS リリース」の表を、技術ごと・週ごとにまとめ直す（ビルド時）。
// タグ別のページ（/tags/<slug>/）に年表として出し、タグの一覧（/tags/）に「技術 × 週」の濃淡の表として出す。
//
// Weekly の本文は AI が生成した Markdown。ここでは HTML に変換せず、文字とリンクの並び（Inline[]）に分解して、
// ページ側が要素として組み立てる（set:html を使わない）。リンクにするのは https:// の URL だけ。
import { TECHS } from "../../scripts/weekly/sources.mjs";
import { getAllPosts, getWeeklies, type Post } from "./posts";
import { groupByTag, tagSlug } from "./tags";

/** 文の一部。href があればリンク、code があればコード */
export type Inline = { text: string; href?: string; code?: boolean };
export type Release = { name: string; url: string; kind?: string; date?: string; summary: Inline[] };
export type WatchWeek = {
  id: string; // Weekly の id（週の開始日 YYYY-MM-DD）
  url: string;
  start: Date;
  end: Date;
  releases: Release[];
  note: Inline[]; // その週の動き（技術ウォッチの表にある週だけ）
};
export type Timeline = { name: string; slug: string; weeks: WatchWeek[] }; // weeks は新しい順。動きのない週は含めない

type Tech = { name: string; repos: string[] };
const techs = TECHS as Tech[];
const repoTech = new Map(techs.flatMap((t) => t.repos.map((r) => [r.toLowerCase(), t.name] as const)));

const unescape = (s: string) => s.replace(/\\([\\[\]`|*_()<>#~-])/g, "$1");

/** 表のセルの Markdown を、文字・リンク・コードの並びにする。太字の記号は外す。https 以外のリンクは文字のままにする */
export function parseInline(md: string): Inline[] {
  const out: Inline[] = [];
  const push = (text: string) => {
    const t = unescape(text.replace(/\*\*/g, ""));
    if (t) out.push({ text: t });
  };
  const re = /\[((?:\\.|[^\]\\])+)\]\((https:\/\/[^)\s]+)\)|`([^`]+)`/g;
  let last = 0;
  for (const m of md.matchAll(re)) {
    push(md.slice(last, m.index));
    if (m[2]) out.push({ text: unescape(m[1].replace(/\*\*/g, "")), href: m[2] });
    else out.push({ text: m[3], code: true });
    last = m.index + m[0].length;
  }
  push(md.slice(last));
  return out;
}
const plain = (md: string) => parseInline(md).map((i) => i.text).join("").trim();

/** `## 見出し` の節にある表を、見出し行をキーにした行の配列にする */
function table(body: string, heading: string): Record<string, string>[] {
  const lines = body.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return [];
  const rows: string[][] = [];
  for (const l of lines.slice(start + 1)) {
    if (l.startsWith("## ")) break;
    if (!l.trim().startsWith("|")) continue;
    // セルの中の「\|」は区切りではない
    const cells = l.trim().split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // 区切りの行（|---|---|）
    rows.push(cells);
  }
  const [head, ...rest] = rows;
  if (!head) return [];
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const linksOf = (md: string) => parseInline(md).filter((i) => i.href) as Required<Pick<Inline, "text" | "href">>[];
const repoOf = (url: string) => url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\//)?.[1].toLowerCase();

let cache: Promise<Timeline[]> | undefined;

/** 技術ごとの年表（TECHS の順。動きが 1 週もない技術は含めない） */
export function getTimelines(): Promise<Timeline[]> {
  cache ??= build();
  return cache;
}

async function build(): Promise<Timeline[]> {
  const weeklies = await getWeeklies(); // 新しい順
  const byTech = new Map<string, WatchWeek[]>(techs.map((t) => [t.name, []]));

  for (const w of weeklies) {
    const body = w.body ?? "";
    const week = new Map<string, WatchWeek>();
    const get = (name: string) => {
      let e = week.get(name);
      if (!e) {
        e = { id: w.id, url: `/weekly/${w.id}/`, start: w.data.weekStart, end: w.data.weekEnd, releases: [], note: [] };
        week.set(name, e);
      }
      return e;
    };

    // OSS リリース: リポジトリから技術を決める（表の列の順は号によって違うので、見出しで引く）
    for (const row of table(body, "OSS リリース")) {
      const link = linksOf(row["プロジェクト"] ?? "")[0];
      const tech = link && repoTech.get(repoOf(link.href) ?? "");
      if (!link || !tech) continue;
      get(tech).releases.push({
        name: link.text,
        url: link.href,
        kind: plain(row["種別"] ?? "") || undefined,
        date: plain(row["公開日"] ?? "") || undefined,
        summary: parseInline(row["主な変更"] ?? ""),
      });
    }

    // 技術ウォッチ: 技術ごとの「今週の動き」と、OSS リリースの表にないリリース
    for (const row of table(body, "技術ウォッチ")) {
      const name = plain(row["技術"] ?? "");
      if (!byTech.has(name)) continue;
      const entry = get(name);
      entry.note = parseInline(row["今週の動き"] ?? "");
      for (const link of linksOf(row["リリース"] ?? "")) {
        if (!entry.releases.some((r) => r.url === link.href)) entry.releases.push({ name: link.text, url: link.href, summary: [] });
      }
    }

    for (const [name, entry] of week) {
      if (entry.releases.length > 0 || entry.note.length > 0) byTech.get(name)!.push(entry);
    }
  }

  return techs
    .map((t) => ({ name: t.name, slug: tagSlug(t.name), weeks: byTech.get(t.name)! }))
    .filter((t) => t.weeks.length > 0);
}

/** その週の項目の数（リリースの数 + 動きがあれば 1）。濃淡の表に使う */
export const weekCount = (w: WatchWeek) => w.releases.length + (w.note.length > 0 ? 1 : 0);

// ---- タグ別のページ（投稿の一覧と、年表をまとめたもの）

export type TagPage = { slug: string; name: string; posts: Post[]; timeline?: Timeline };

/** タグ別のページの一覧。投稿に付いたタグと、年表のある技術を合わせる（年表だけの技術にもページを作る） */
export async function getTagPages(): Promise<TagPage[]> {
  const pages: TagPage[] = groupByTag(await getAllPosts());
  for (const timeline of await getTimelines()) {
    const page = pages.find((p) => p.slug === timeline.slug);
    if (page) page.timeline = timeline;
    else pages.push({ slug: timeline.slug, name: timeline.name, posts: [], timeline });
  }
  return pages;
}

/** 検索エンジンに載せるページか。投稿が 1 件だけで年表もないページは中身が薄いので noindex にし、サイトマップにも載せない */
export const isIndexableTagPage = (p: TagPage) => p.posts.length >= 2 || (p.timeline?.weeks.length ?? 0) >= 2;
