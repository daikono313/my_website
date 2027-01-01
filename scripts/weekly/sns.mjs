#!/usr/bin/env node
// Weekly Tech Note を SNS（LinkedIn など）で紹介する文を、frontmatter から組み立てる。AI は使わない。
// 使うのは、公開するレポートにすでに載っている題・注目ポイント・タグだけ。投稿は人が行う（このスクリプトはどこにも投稿しない）。
// 使い方: node scripts/weekly/sns.mjs src/content/weekly/2026-12-21.md            → 紹介文だけ
//         node scripts/weekly/sns.mjs src/content/weekly/2026-12-21.md --comment  → PR コメント用（説明と、コピーしやすいコードブロック）
import { readFileSync } from "node:fs";
import config from "../../astro.config.mjs";

const file = process.argv[2];
if (!file) {
  console.error("usage: sns.mjs <weekly file> [--comment]");
  process.exit(2);
}

const front = readFileSync(file, "utf8").match(/^---\n([\s\S]*?)\n---\n/)?.[1];
if (!front) throw new Error("frontmatter がない");

// frontmatter の値。自動生成は JSON と同じ二重引用符、手書きは引用符なし・単一引用符のこともある
const unquote = (s) => {
  const t = s.trim();
  if (t.startsWith('"')) {
    try {
      return String(JSON.parse(t));
    } catch {
      /* 下へ */
    }
  }
  return t.replace(/^(['"])(.*)\1$/, "$2");
};
const get = (k) => front.match(new RegExp(`^${k}:[ \\t]*(.+)$`, "m"))?.[1];
const list = (k) => {
  const inline = get(k);
  if (inline?.trim().startsWith("[")) {
    try {
      return JSON.parse(inline).map(String);
    } catch {
      return inline.trim().slice(1, -1).split(",").map(unquote).filter(Boolean);
    }
  }
  const block = front.match(new RegExp(`^${k}:[ \\t]*\\n((?:[ \\t]+- .*\\n?)+)`, "m"))?.[1] ?? "";
  return block.split("\n").map((l) => l.replace(/^\s+- /, "")).filter((l) => l.trim()).map(unquote);
};

// 1 行にし、コードブロックを閉じてしまう「```」や、制御文字を取り除く
const line = (s) => String(s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/`{3,}/g, "'").replace(/\s+/g, " ").trim();

const weekStart = unquote(get("weekStart") ?? "");
if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) throw new Error(`weekStart が日付ではない: ${weekStart}`);
const highlights = list("highlights").map(line).filter(Boolean).slice(0, 3);
if (highlights.length === 0) throw new Error("highlights がない");

// ハッシュタグ: タグから記号と空白を除く（「Apache Iceberg」→ #ApacheIceberg）。文字と数字だけ残す
const hashtag = (t) => t.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
const hashtags = ["データエンジニアリング", ...list("tags")].map(hashtag).filter(Boolean);
const tags = [...new Set(hashtags)].slice(0, 6).map((t) => `#${t}`).join(" ");

const [, m, d] = weekStart.split("-").map(Number);
const url = new URL(`/weekly/${weekStart}/`, config.site).href;

const post = [
  `Weekly Tech Note（${m}/${d} 週）を公開しました。データ基盤・OSS・AI × データの 1 週間の動きをまとめています。`,
  "",
  "今週の注目ポイント",
  ...highlights.map((h) => `・${h}`),
  "",
  url,
  "",
  "※ AI が公開情報をもとに作成したレポートです。",
  "",
  tags,
].join("\n");

if (process.argv.includes("--comment")) {
  console.log(
    [
      "## 📣 SNS 用の紹介文",
      "",
      "マージして本番に反映されたあと、下の文をコピーして LinkedIn などに投稿できます（投稿は人が行います。自動では投稿されません）。",
      "文はレポートの注目ポイント（frontmatter の `highlights`）とタグから機械的に組み立てたものです。言い回しは自由に直してください。",
      "",
      "```text",
      post,
      "```",
      "",
      `${[...post].length} 文字（LinkedIn の投稿は 3,000 文字まで）`,
    ].join("\n"),
  );
} else {
  console.log(post);
}
