// 製品・技術のつながりの図（Topics の「Connections」）のデータを、Weekly Tech Note の本文から作る（ビルド時）。
// つながりは「製品・技術 — テーマ — 製品・技術」の三つ組で表す。
//   例: Weekly の 1 項目に AWS と Apache Iceberg が出てきて、その項目のテーマが「データ連携」なら、[AWS] — [データ連携] — [Apache Iceberg] を 1 回と数える
// どの名前を数えるか・項目のテーマが何かは、下の辞書と正規表現で決める（AI は使わない）。
import { TECHS } from "../../scripts/weekly/sources.mjs";
import { getWeeklies } from "./posts";
import { tagSlug } from "./tags";
import { curve, placeLabels, placeOnCircle, settle, textWidth, type SimLink, type SimNode } from "./force";

export type TopicKind = "tech" | "product";
export type GraphNode = { id: string; name: string; kind: TopicKind; count: number; x: number; y: number; r: number; pad: number; tip: string };
/** a・b は nodes の添字。k・n は、同じ 2 点の間の何本目か・全部で何本か（線を弓なりにずらすため） */
export type GraphEdge = { a: number; b: number; theme: string; count: number; k: number; n: number; d: string; mx: number; my: number; clash: boolean }; // clash: テーマ名がほかと重なるので、ふだんは出さない
export type TopicGraph = { nodes: GraphNode[]; edges: GraphEdge[]; themes: { name: string; edges: number }[]; items: number; weeks: number; width: number; height: number };

/** 図に線として出す、三つ組の回数の下限（1 回だけのものは、たまたま一緒に出ただけのことが多い） */
export const MIN_EDGE = 2;
/** 1 項目に出てくる名前がこれより多いときは数えない（製品を並べて挙げただけの項目で、つながりが水増しされるため） */
const MAX_NAMES = 4;
/** 図の中の文字の大きさ（px）。src/styles/global.css の .graph-label・.graph-node text と合わせる */
export const LABEL_FONT = 10;
export const NAME_FONT = 11;
export const GRAPH_SIZE = { width: 720, height: 660 };

type Entry = { name: string; kind: TopicKind; match: RegExp; not?: RegExp };
// 毎週追っている技術（Weekly の「技術ウォッチ」と同じ一覧・同じ判定）
const techs: Entry[] = (TECHS as { name: string; match: RegExp; not?: RegExp }[]).map((t) => ({ name: t.name, kind: "tech", match: t.match, not: t.not }));
// 製品・サービス。名前そのものと、その製品に属する機能の名前で判定する
const products: Entry[] = [
  { name: "Snowflake", kind: "product", match: /snowflake|snowpark|snowpipe|\bcortex\b/i },
  { name: "Databricks", kind: "product", match: /databricks|unity catalog|lakeflow|lakebase/i },
  { name: "BigQuery", kind: "product", match: /bigquery/i },
  { name: "Google Cloud", kind: "product", match: /google cloud|\bgcp\b|\bdataflow\b|vertex ai|\bgemini\b/i },
  { name: "AWS", kind: "product", match: /\baws\b|amazon|redshift|\bathena\b|\bglue\b|\bemr\b|sagemaker|bedrock/i },
  { name: "Azure", kind: "product", match: /\bazure\b|microsoft fabric|onelake/i },
  { name: "PostgreSQL", kind: "product", match: /postgres/i },
  { name: "ClickHouse", kind: "product", match: /clickhouse/i },
  { name: "MCP", kind: "product", match: /\bmcp\b/i },
  { name: "Claude", kind: "product", match: /\bclaude\b|anthropic/i },
  { name: "OpenAI", kind: "product", match: /openai|chatgpt/i },
];
const entries = [...techs, ...products];

// テーマ（項目が何の話か）。項目ごとに、語がいちばん多く当たったテーマを 1 つだけ付ける（同数なら上にあるもの）。
// どれにも当たらない項目は、つながりに数えない
const THEMES: { name: string; match: RegExp }[] = [
  { name: "データ連携", match: /連携|コネクタ|コネクター|connector|取り込|ingest|\bcdc\b|レプリケーション|同期|zero-?etl|フェデレーション|federat|外部テーブル|sharing|書き込/gi },
  { name: "パフォーマンス改善", match: /高速|倍速|[0-9.]+ ?倍|性能|パフォーマンス|performance|最適化|スキャン|レイテンシ/gi },
  { name: "コスト", match: /コスト|料金|課金|削減|無料|価格/gi },
  { name: "AI・エージェント", match: /\bai\b|エージェント|agent|\bllm\b|\bmcp\b|生成 ?ai|\brag\b|ベクトル|embedding|copilot|アシスタント/gi },
  { name: "カタログ・メタデータ", match: /カタログ|catalog|メタデータ|リネージ|lineage|スキーマ/gi },
  { name: "セキュリティ・権限", match: /セキュリティ|認証|\bmfa\b|権限|アクセス制御|ガバナンス|暗号|脆弱性|マスキング|監査|\btls\b/gi },
  { name: "移行・互換性", match: /移行|マイグレーション|migrat|互換|アップグレード|廃止|非推奨|deprecat|破壊的|動作の変更|サポート終了/gi },
  { name: "運用・オーケストレーション", match: /オーケストレ|スケジュール|ジョブ|パイプライン|ワークフロー|\bdag\b|監視|可観測|observab|テスト|デプロイ/gi },
  { name: "SQL・クエリ", match: /\bsql\b|クエリ|merge|ビュー|マテリアライズ|構文/gi },
  { name: "ストリーミング", match: /ストリーミング|streaming|リアルタイム|kafka|flink/gi },
];
function themeOf(text: string): string | null {
  let best: string | null = null;
  let bestHits = 0;
  for (const t of THEMES) {
    const hits = text.match(t.match)?.length ?? 0;
    if (hits > bestHits) {
      best = t.name;
      bestHits = hits;
    }
  }
  return best;
}

/** Weekly の本文を、項目（表の 1 行・箇条書きの 1 行）に分ける。広告の節と、表の区切りの行は除く */
function itemsOf(body: string): string[] {
  const out: string[] = [];
  let section = "";
  for (const line of body.split("\n")) {
    if (line.startsWith("## ")) { section = line.slice(3).trim(); continue; }
    if (section === "関連書籍") continue;
    const row = line.trim().startsWith("|");
    const bullet = /^(\d+\.|-)\s/.test(line);
    if (!row && !bullet) continue;
    if (row && /^\|[\s:|-]+\|$/.test(line.trim())) continue; // 区切りの行
    // リンク先の URL に含まれる語は数えない（本文の語だけを見る）
    out.push(line.replace(/\]\(https?:\/\/[^)\s]*\)/g, "]"));
  }
  return out;
}

let cache: Promise<TopicGraph> | undefined;
export function getTopicGraph(): Promise<TopicGraph> {
  cache ??= build();
  return cache;
}

const SEP = "\u0000";

async function build(): Promise<TopicGraph> {
  const weeklies = await getWeeklies();
  const count = new Map<string, number>(); // 名前 → 登場した項目の数
  const triple = new Map<string, number>(); // "a\u0000テーマ\u0000b"（a・b は名前の順）→ 回数
  let items = 0;
  for (const w of weeklies) {
    for (const text of itemsOf(w.body ?? "")) {
      const found = entries.filter((e) => e.match.test(text) && !e.not?.test(text)).map((e) => e.name);
      if (found.length === 0) continue;
      items++;
      for (const n of found) count.set(n, (count.get(n) ?? 0) + 1);
      if (found.length < 2 || found.length > MAX_NAMES) continue;
      const theme = themeOf(text);
      if (!theme) continue;
      for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
        const [a, b] = [found[i], found[j]].sort();
        const key = [a, theme, b].join(SEP);
        triple.set(key, (triple.get(key) ?? 0) + 1);
      }
    }
  }

  // 線として出す三つ組と、それに含まれる名前だけを図に出す
  const strong = [...triple]
    .filter(([, c]) => c >= MIN_EDGE)
    .map(([k, c]) => { const [a, theme, b] = k.split(SEP); return { a, b, theme, count: c }; })
    .sort((x, y) => y.count - x.count || `${x.a}${x.b}${x.theme}`.localeCompare(`${y.a}${y.b}${y.theme}`));
  const shown = entries.filter((e) => strong.some((s) => s.a === e.name || s.b === e.name));
  const index = new Map(shown.map((e, i) => [e.name, i]));
  const maxCount = Math.max(1, ...shown.map((e) => count.get(e.name) ?? 0));

  const nodes: GraphNode[] = shown.map((e) => {
    const c = count.get(e.name) ?? 0;
    const r = Math.round(7 + 17 * Math.sqrt(c / maxCount)); // 面積が回数に比例するように、半径は平方根
    const label = [...e.name].reduce((w, ch) => w + (ch.charCodeAt(0) > 0xff ? 12 : 6.4), 0); // 名前の幅のおおよそ（px）
    const links = strong.filter((s) => s.a === e.name || s.b === e.name).slice(0, 4).map((s) => `${s.a === e.name ? s.b : s.a}（${s.theme} ${s.count}）`);
    return { id: tagSlug(e.name), name: e.name, kind: e.kind, count: c, x: 0, y: 0, r, pad: Math.max(r + 16, label / 2 + 6), tip: `${e.name}: ${c} 件${links.length ? `。つながり: ${links.join("、")}` : ""}` };
  });

  // 同じ 2 点の間の線に、何本目かの番号を振る
  const perPair = new Map<string, number>();
  for (const s of strong) perPair.set(`${s.a}${SEP}${s.b}`, (perPair.get(`${s.a}${SEP}${s.b}`) ?? 0) + 1);
  const seen = new Map<string, number>();
  const edges: GraphEdge[] = strong.map((s) => {
    const pair = `${s.a}${SEP}${s.b}`;
    const k = seen.get(pair) ?? 0;
    seen.set(pair, k + 1);
    return { a: index.get(s.a)!, b: index.get(s.b)!, theme: s.theme, count: s.count, k, n: perPair.get(pair)!, d: "", mx: 0, my: 0, clash: false };
  });

  // 静的な配置: ブラウザと同じ計算を、落ち着くまで進めておく（JavaScript なしでも同じ図が見える）。
  // 引き合う力は、2 点の間の回数の合計で決める
  const sim: SimNode[] = nodes.map((n) => ({ x: 0, y: 0, vx: 0, vy: 0, r: n.r, pad: n.pad }));
  placeOnCircle(sim, GRAPH_SIZE);
  settle(sim, pairLinks(edges), GRAPH_SIZE);
  nodes.forEach((n, i) => { n.x = Math.round(sim[i].x * 10) / 10; n.y = Math.round(sim[i].y * 10) / 10; });
  for (const e of edges) Object.assign(e, curve(nodes[e.a].x, nodes[e.a].y, nodes[e.b].x, nodes[e.b].y, e.k, e.n));
  // ふだん出しているテーマ名（2 点の間でいちばん多いもの）のうち、点やほかのテーマ名と重なるものに印を付ける
  const primary = edges.filter((e) => e.k === 0);
  const placed = placeLabels(
    primary.map((e) => ({ x: e.mx, y: e.my, w: textWidth(e.theme, LABEL_FONT), weight: e.count })),
    nodes.map((n) => ({ x: n.x, y: n.y, r: n.r, nameWidth: textWidth(n.name, NAME_FONT) })),
    GRAPH_SIZE,
  );
  primary.forEach((e, i) => { e.mx = placed[i].x; e.clash = placed[i].hidden; });

  const themes = THEMES.map((t) => ({ name: t.name, edges: edges.filter((e) => e.theme === t.name).length })).filter((t) => t.edges > 0);
  return { nodes, edges, themes, items, weeks: weeklies.length, ...GRAPH_SIZE };
}

/** 力学配置に渡すつながり: 同じ 2 点の間の線を 1 本にまとめ、回数を足す */
export function pairLinks(edges: { a: number; b: number; count: number }[]): SimLink[] {
  const byPair = new Map<string, SimLink>();
  for (const e of edges) {
    const key = `${e.a}-${e.b}`;
    const link = byPair.get(key);
    if (link) link.w += e.count;
    else byPair.set(key, { a: e.a, b: e.b, w: e.count });
  }
  return [...byPair.values()];
}
