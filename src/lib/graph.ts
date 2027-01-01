// 製品・技術のつながりの図（Topics の「Connections」）のデータを、Weekly Tech Note の本文から作る（ビルド時）。
// 「つながり」は、Weekly の同じ 1 項目（表の 1 行・箇条書きの 1 行）の中に、2 つの名前が一緒に出てきた回数。
// どの名前を数えるか・どの項目に出ているかは、下の辞書と正規表現で決める（AI は使わない）。
import { TECHS } from "../../scripts/weekly/sources.mjs";
import { getWeeklies } from "./posts";
import { tagSlug } from "./tags";
import { placeOnCircle, settle, type SimLink, type SimNode } from "./force";

export type TopicKind = "tech" | "product";
export type GraphNode = { id: string; name: string; kind: TopicKind; count: number; x: number; y: number; r: number; pad: number; neighbors: { name: string; count: number }[] };
export type GraphEdge = { a: number; b: number; count: number };
export type TopicGraph = { nodes: GraphNode[]; edges: GraphEdge[]; items: number; weeks: number; width: number; height: number };

/** 図に線として出す、つながりの回数の下限（これより少ないものは、たまたま一緒に出ただけのことが多い） */
export const MIN_EDGE = 3;
export const GRAPH_SIZE = { width: 720, height: 540 };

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

/** Weekly の本文を、項目（表の 1 行・箇条書きの 1 行）に分ける。広告の節と、表の見出し・区切りの行は除く */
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

async function build(): Promise<TopicGraph> {
  const weeklies = await getWeeklies();
  const count = new Map<string, number>();
  const pair = new Map<string, number>(); // "a\u0000b"（名前の順）→ 回数
  let items = 0;
  for (const w of weeklies) {
    for (const text of itemsOf(w.body ?? "")) {
      const found = entries.filter((e) => e.match.test(text) && !e.not?.test(text)).map((e) => e.name);
      if (found.length === 0) continue;
      items++;
      for (const n of found) count.set(n, (count.get(n) ?? 0) + 1);
      for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
        const key = [found[i], found[j]].sort().join("\u0000");
        pair.set(key, (pair.get(key) ?? 0) + 1);
      }
    }
  }

  // 線として出すつながりと、それに含まれる名前だけを図に出す
  const strong = [...pair].filter(([, c]) => c >= MIN_EDGE).map(([k, c]) => ({ names: k.split("\u0000"), count: c })).sort((a, b) => b.count - a.count || a.names.join().localeCompare(b.names.join()));
  const shown = entries.filter((e) => strong.some((s) => s.names.includes(e.name)));
  const index = new Map(shown.map((e, i) => [e.name, i]));
  const maxCount = Math.max(1, ...shown.map((e) => count.get(e.name) ?? 0));

  const nodes: GraphNode[] = shown.map((e) => {
    const c = count.get(e.name) ?? 0;
    const r = Math.round(7 + 17 * Math.sqrt(c / maxCount)); // 面積が回数に比例するように、半径は平方根
    const label = [...e.name].reduce((w, ch) => w + (ch.charCodeAt(0) > 0xff ? 12 : 6.4), 0); // 名前の幅のおおよそ（px）
    const neighbors = strong
      .filter((s) => s.names.includes(e.name))
      .map((s) => ({ name: s.names.find((n) => n !== e.name)!, count: s.count }))
      .slice(0, 5);
    return { id: tagSlug(e.name), name: e.name, kind: e.kind, count: c, x: 0, y: 0, r, pad: Math.max(r + 14, label / 2 + 5), neighbors };
  });
  const edges: GraphEdge[] = strong.map((s) => ({ a: index.get(s.names[0])!, b: index.get(s.names[1])!, count: s.count }));

  // 静的な配置: ブラウザと同じ計算を、落ち着くまで進めておく（JavaScript なしでも同じ図が見える）
  const sim: SimNode[] = nodes.map((n) => ({ x: 0, y: 0, vx: 0, vy: 0, r: n.r, pad: n.pad }));
  const links: SimLink[] = edges.map((e) => ({ a: e.a, b: e.b, w: e.count }));
  placeOnCircle(sim, GRAPH_SIZE);
  settle(sim, links, GRAPH_SIZE);
  nodes.forEach((n, i) => { n.x = Math.round(sim[i].x * 10) / 10; n.y = Math.round(sim[i].y * 10) / 10; });

  return { nodes, edges, items, weeks: weeklies.length, ...GRAPH_SIZE };
}
