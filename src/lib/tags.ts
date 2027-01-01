import type { Post } from "./posts";

// タグ別の一覧ページ（/tags/<slug>/）と、タグの重なりで選ぶ関連リンクのための処理

// 同じものを指す別の表記（左を右にまとめる）。Weekly のタグは週によって表記がゆれるので、ページが分かれないようにする
const ALIASES: Record<string, string> = {
  airflow: "apache-airflow",
  iceberg: "apache-iceberg",
};

/** タグを URL 用の文字列にする（「Apache Iceberg」→ apache-iceberg、「生成AI」→ 生成ai）。文字と数字以外はハイフンにまとめる */
export const tagSlug = (tag: string) => {
  const slug = tag
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return ALIASES[slug] ?? slug;
};

export const tagPath = (tag: string) => `/tags/${tagSlug(tag)}/`;

export type TagGroup = { slug: string; name: string; posts: Post[] };

/** 投稿をタグごとにまとめる（投稿の多い順）。表記ゆれ（大文字・小文字など）は同じタグとして扱い、表示にはいちばん多い表記を使う */
export function groupByTag(posts: Post[]): TagGroup[] {
  const groups = new Map<string, { names: Map<string, number>; posts: Post[] }>();
  for (const p of posts) {
    for (const slug of new Set(p.tags.map(tagSlug))) {
      if (!slug) continue; // 記号だけのタグはページにしない
      const g = groups.get(slug) ?? { names: new Map(), posts: [] };
      for (const t of p.tags.filter((t) => tagSlug(t) === slug)) g.names.set(t, (g.names.get(t) ?? 0) + 1);
      g.posts.push(p);
      groups.set(slug, g);
    }
  }
  return [...groups]
    .map(([slug, g]) => ({
      slug,
      name: [...g.names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      posts: g.posts.sort((a, b) => b.date.getTime() - a.date.getTime()),
    }))
    .sort((a, b) => b.posts.length - a.posts.length || a.name.localeCompare(b.name));
}

/** 検索エンジンに載せるタグページか。投稿が 1 件だけのページは中身が薄いので noindex にし、サイトマップにも載せない */
export const isIndexableTag = (g: TagGroup) => g.posts.length >= 2;

/** タグが重なる投稿を、重なりの多い順・新しい順に返す。1 つも重ならない投稿は含めない */
export function relatedByTags(tags: string[], candidates: Post[], limit = 3): Post[] {
  const own = new Set(tags.map(tagSlug).filter(Boolean));
  const shared = (p: Post) => new Set(p.tags.map(tagSlug).filter((s) => own.has(s))).size;
  return candidates
    .map((p) => ({ p, n: shared(p) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || b.p.date.getTime() - a.p.date.getTime())
    .slice(0, limit)
    .map((x) => x.p);
}
