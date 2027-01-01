import type { APIRoute } from "astro";
import { getArticles, getWeeklies, KINDS } from "../../lib/posts";
import { renderOgImage, defaultOgImage, type OgImage } from "../../lib/og";

// 共有したときに出る画像（OGP 画像）。ビルド時に、記事・Weekly ごとに 1 枚と、それ以外のページ用の 1 枚を作る。
// /og/articles/<slug>.png ・ /og/weekly/<weekStart>.png ・ /og/default.png
// 題の下に、タグを 6 つまで並べる
const tagLine = (tags: string[]) => tags.slice(0, 6).join(" ・ ") || undefined;

export async function getStaticPaths() {
  const [articles, weeklies] = await Promise.all([getArticles(), getWeeklies()]);
  const page = (path: string, image: OgImage) => ({ params: { path }, props: { image } });
  return [
    page("default", defaultOgImage()),
    ...articles.map((a) => page(`articles/${a.id}`, { label: KINDS.articles.label, title: a.data.title, sub: tagLine(a.data.tags) })),
    ...weeklies.map((w) => page(`weekly/${w.id}`, { label: KINDS.weekly.label, title: w.data.title, sub: tagLine(w.data.tags) })),
  ];
}

export const GET: APIRoute = async ({ props, site }) => {
  const png = await renderOgImage(props.image as OgImage, site ?? new URL("http://localhost"));
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png" } });
};
