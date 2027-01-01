// ビルド時に、ページ表示の記録（Workers Analytics Engine）を集計する。Stats ページ（/stats/）で使う。
// 記録の仕組みと列の意味は docs/analytics.md。取得に失敗してもビルドは止めず、null を返す（ページは「取得できませんでした」と出す）。
//
// 記録されるパスと流入元は、誰でも /api/pv に送れる値。公開するページにそのまま出すと、好きな文字列を載せられてしまうので、
// - パスは、このサイトに実在するページ（呼び出し側が渡す一覧）に当たるものだけを数える
// - 流入元は、下の RULES に当たるものだけ名前を出し、それ以外は「その他」にまとめる

// 読み取り専用トークン（Account Analytics: Read）。GitHub Actions では ANALYTICS_READ_TOKEN（Secrets の CF_ANALYTICS_READ_TOKEN）、
// 手元では CLOUDFLARE_API_TOKEN（CLAUDE.md の cf CLI と同じ読み取り専用トークン）を使う。デプロイ用のトークンはビルドに渡さない
const token = process.env.ANALYTICS_READ_TOKEN ?? process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;

const DAY = 24 * 60 * 60 * 1000;
const JST = 9 * 60 * 60 * 1000;

export type DayViews = { date: string; views: number };
export type Ranked = { label: string; href?: string; views: number };
export type Analytics = {
  days: DayViews[]; // 直近 30 日（古い順。記録のない日は 0）
  last7: number;
  prev7: number;
  last30: number;
  pages: Ranked[]; // 直近 30 日。実在するページだけ
  referrers: Ranked[]; // 直近 30 日
  devices: Ranked[]; // 直近 30 日
  generatedAt: Date;
};

// 流入元のホスト名 → 表示名。上から順に調べ、どれにも当たらないものは「その他」
const OTHER = "その他";
const RULES: [RegExp, string][] = [
  [/(^|\.)linkedin\.com$|^com\.linkedin\./, "LinkedIn"],
  [/(^|\.)slack\.com$|^com\.slack$/i, "Slack"],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|copilot\.microsoft\.com)$|^gemini\.google\.com$/, "AI アシスタント"],
  [/(^|\.)google\.[a-z.]{2,6}$|^com\.google\.android\.googlequicksearchbox$/, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yahoo\.(co\.jp|com)$/, "Yahoo!"],
  [/^t\.co$|(^|\.)(x|twitter)\.com$/, "X"],
  [/(^|\.)github\.com$/, "GitHub"],
  [/(^|\.)zenn\.dev$/, "Zenn"],
  [/(^|\.)qiita\.com$/, "Qiita"],
  [/(^|\.)medium\.com$/, "Medium"],
  [/(^|\.)hatena\.ne\.jp$/, "はてな"],
];
const referrerLabel = (host: string) => RULES.find(([re]) => re.test(host))?.[1] ?? OTHER;

const DEVICES: Record<string, string> = { desktop: "パソコン", mobile: "スマートフォン" };

async function query(sql: string): Promise<Record<string, unknown>[] | null> {
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: `${sql} FORMAT JSON`,
    });
    if (!res.ok) {
      console.warn(`[analytics] ${res.status} ${sql.slice(0, 60)}…`);
      return null;
    }
    const json = (await res.json()) as { data?: Record<string, unknown>[] };
    return Array.isArray(json.data) ? json.data : null;
  } catch (e) {
    console.warn("[analytics] fetch failed", e);
    return null;
  }
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};

// 件数の少ない項目は「その他」にまとめる（1 件だけの流入元から、だれのアクセスかを推測されないようにする）
function fold(items: Map<string, number>, min: number): Ranked[] {
  let other = items.get(OTHER) ?? 0;
  const kept: Ranked[] = [];
  for (const [label, views] of items) {
    if (label === OTHER) continue;
    if (views < min) other += views;
    else kept.push({ label, views });
  }
  kept.sort((a, b) => b.views - a.views || a.label.localeCompare(b.label));
  return other > 0 ? [...kept, { label: OTHER, views: other }] : kept;
}

type Rows = Record<string, unknown>[];
type Raw = { daily: Rows; pages: Rows; refs: Rows; devices: Rows };

// SQL API への問い合わせは、1 回のビルドで 1 度だけ行う（Stats とトップページで同じ結果を使う）
const rawByHost = new Map<string, Promise<Raw | null>>();
function getRaw(host: string): Promise<Raw | null> {
  if (!token || !account || !/^[a-z0-9.-]+$/.test(host)) return Promise.resolve(null);
  let raw = rawByHost.get(host);
  if (!raw) {
    raw = fetchRaw(host);
    rawByHost.set(host, raw);
  }
  return raw;
}

async function fetchRaw(host: string): Promise<Raw | null> {
  // 本番ホストだけ・bot を除く。日付は日本時間
  const human = `blob5 = '${host}' AND blob4 != 'bot'`;
  const since = (days: number) => `timestamp > NOW() - INTERVAL '${days}' DAY`;
  const [daily, pages, refs, devices] = await Promise.all([
    query(`SELECT toDate(toDateTime(timestamp, 'Asia/Tokyo')) AS day, SUM(_sample_interval) AS views FROM my_website_pageviews WHERE ${human} AND ${since(38)} GROUP BY day ORDER BY day`),
    query(`SELECT blob1 AS path, SUM(_sample_interval) AS views FROM my_website_pageviews WHERE ${human} AND ${since(30)} GROUP BY path ORDER BY views DESC LIMIT 300`),
    query(`SELECT blob2 AS referrer, SUM(_sample_interval) AS views FROM my_website_pageviews WHERE ${human} AND blob2 != '' AND ${since(30)} GROUP BY referrer ORDER BY views DESC LIMIT 300`),
    query(`SELECT blob4 AS device, SUM(_sample_interval) AS views FROM my_website_pageviews WHERE ${human} AND ${since(30)} GROUP BY device ORDER BY views DESC`),
  ]);
  return daily && pages && refs && devices ? { daily, pages, refs, devices } : null;
}

/**
 * 直近 30 日の、ページごとの表示数（パス → 表示数）。実在するページ（knownPaths）だけを返す。
 * トップページの「よく読まれている記事」に使う
 */
export async function getPageViews(host: string, knownPaths: Set<string>): Promise<Map<string, number> | null> {
  const raw = await getRaw(host);
  if (!raw) return null;
  const views = new Map<string, number>();
  for (const r of raw.pages) {
    const path = String(r.path);
    if (knownPaths.has(path)) views.set(path, (views.get(path) ?? 0) + num(r.views));
  }
  return views;
}

/**
 * 直近 30 日の集計を返す。
 * @param host 本番のホスト名（Preview・ローカルの記録を除くため）
 * @param knownPages 実在するページ（パス → 表示名）。ここにないパスは数えない
 */
export async function getAnalytics(host: string, knownPages: Map<string, string>): Promise<Analytics | null> {
  const raw = await getRaw(host);
  if (!raw) return null;
  const { daily, refs, devices } = raw;

  // 日別: 今日（日本時間）までの 37 日分を、記録のない日を 0 で埋めて並べる
  const now = new Date();
  const today = new Date(now.getTime() + JST).toISOString().slice(0, 10);
  const byDay = new Map(daily.map((r) => [String(r.day).slice(0, 10), num(r.views)]));
  const series: DayViews[] = [];
  for (let i = 36; i >= 0; i--) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - i * DAY).toISOString().slice(0, 10);
    series.push({ date, views: byDay.get(date) ?? 0 });
  }
  const sum = (xs: DayViews[]) => xs.reduce((n, d) => n + d.views, 0);
  const days = series.slice(-30);

  // ページ: 実在するページだけ。上位 10 件
  const pageViews = (await getPageViews(host, new Set(knownPages.keys())))!;
  const topPages = [...pageViews]
    .map(([path, views]) => ({ label: knownPages.get(path)!, href: path, views }))
    .sort((a, b) => b.views - a.views || a.href.localeCompare(b.href))
    .slice(0, 10);

  const refViews = new Map<string, number>();
  for (const r of refs) {
    const label = referrerLabel(String(r.referrer).toLowerCase());
    refViews.set(label, (refViews.get(label) ?? 0) + num(r.views));
  }

  const deviceViews = new Map<string, number>();
  for (const r of devices) {
    const label = DEVICES[String(r.device)];
    if (label) deviceViews.set(label, (deviceViews.get(label) ?? 0) + num(r.views));
  }

  return {
    days,
    last7: sum(series.slice(-7)),
    prev7: sum(series.slice(-14, -7)),
    last30: sum(days),
    pages: topPages,
    referrers: fold(refViews, 2),
    devices: fold(deviceViews, 1),
    generatedAt: now,
  };
}
