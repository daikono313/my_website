import type { APIRoute } from "astro";
import { getArticles, getWeeklies } from "../lib/posts";
import { getTagPages, isIndexableTagPage } from "../lib/watch";

// 検索エンジン向けのサイトマップ（ビルド時に静的生成）。依存を増やさないよう自前で書く
// 404・検索結果（noindex）は含めない
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL("http://localhost");
  const [articles, weeklies] = await Promise.all([getArticles(), getWeeklies()]);
  // タグ別の一覧は、投稿が 2 件以上あるか、年表が 2 週以上あるものだけ載せる（それ以外は noindex）
  const tags = (await getTagPages()).filter(isIndexableTagPage);
  const tagDates = (t: (typeof tags)[number]) => [...t.posts.map((p) => p.date), ...(t.timeline?.weeks.map((w) => w.end) ?? [])];
  const latest = (dates: Date[]) => (dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : undefined);

  const entries: { path: string; lastmod?: Date }[] = [
    { path: "/", lastmod: latest([...articles.map((a) => a.data.updated ?? a.data.date), ...weeklies.map((w) => w.data.date)]) },
    { path: "/articles/", lastmod: latest(articles.map((a) => a.data.updated ?? a.data.date)) },
    ...articles.map((a) => ({ path: `/articles/${a.id}/`, lastmod: a.data.updated ?? a.data.date })),
    { path: "/weekly/", lastmod: latest(weeklies.map((w) => w.data.date)) },
    ...weeklies.map((w) => ({ path: `/weekly/${w.id}/`, lastmod: w.data.date })),
    { path: "/tags/", lastmod: latest(tags.flatMap(tagDates)) },
    ...tags.map((t) => ({ path: `/tags/${t.slug}/`, lastmod: latest(tagDates(t)) })),
    { path: "/contact/" },
    { path: "/privacy/" },
  ];

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (e) =>
        `  <url><loc>${esc(new URL(e.path, base).href)}</loc>${e.lastmod ? `<lastmod>${e.lastmod.toISOString().slice(0, 10)}</lastmod>` : ""}</url>`,
    ),
    "</urlset>",
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
