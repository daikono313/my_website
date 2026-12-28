#!/usr/bin/env node
// 依存パッケージの脆弱性を調べ、lock ファイルの更新だけで直せるものを直す（GitHub Actions の audit-fix.yml から実行）
// 使い方: node scripts/audit-fix.mjs --out <dir>
// 標準出力に結果を 1 語で出す: none（することがない） / pr（lock ファイルを直した。PR にする） / issue（high 以上が、自動では直せずに残る）
// <dir> に、PR や Issue の本文にする body.md を書く
//
// 安全のための設計:
// - パッケージをインストールしない（`--package-lock-only --ignore-scripts`）。書き込み権限のあるジョブで、第三者のコードを実行しないため。
//   直した結果でビルドと検査が通るかは、PR の CI（読み取り権限だけ）が確かめる
// - `npm audit fix --force`（メジャーバージョンを変える）は使わない
// - 報告の文面（パッケージ名・タイトル）は外から来る文字列なので、コードの記法に入れて書く（リンク・メンション・表の記法を無効にする）
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const outDir = process.argv[process.argv.indexOf("--out") + 1];
if (!process.argv.includes("--out") || !outDir) {
  console.error("usage: audit-fix.mjs --out <dir>");
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

// npm audit は、脆弱性があると 0 以外で終わる。JSON が読めればよい
function audit() {
  let out;
  try {
    out = execFileSync("npm", ["audit", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    out = e.stdout;
  }
  const json = JSON.parse(out);
  if (!json.metadata?.vulnerabilities) throw new Error(`npm audit の結果を読めない: ${String(out).slice(0, 300)}`);
  return json;
}

const code = (s) => `\`${String(s ?? "").replace(/[`\r\n|]/g, " ").slice(0, 200)}\``;
const SEVERITY = ["critical", "high", "moderate", "low", "info"];
// 報告（advisory）ごとに 1 行。同じ報告が複数のパッケージの経路に出るので、URL でまとめる
function advisories(json) {
  const seen = new Map();
  for (const v of Object.values(json.vulnerabilities ?? {})) {
    for (const via of v.via ?? []) {
      if (typeof via !== "object" || !via.title) continue;
      const key = via.url ?? `${via.name}:${via.title}`;
      if (!seen.has(key)) seen.set(key, { name: via.name, severity: via.severity, title: via.title, range: via.range, url: via.url });
    }
  }
  return [...seen.values()].sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity) || String(a.name).localeCompare(String(b.name)));
}
const table = (list) =>
  list.length === 0
    ? "なし"
    : ["| 重大度 | パッケージ | 対象のバージョン | 内容 |", "|---|---|---|---|"]
        .concat(
          list.map((a) => {
            // リンクにするのは GitHub の報告の URL だけ
            const link = /^https:\/\/github\.com\/advisories\/GHSA-[a-z0-9-]+$/.test(a.url ?? "") ? `（[報告](${a.url})）` : "";
            return `| ${code(a.severity)} | ${code(a.name)} | ${code(a.range)} | ${code(a.title)}${link} |`;
          }),
        )
        .join("\n");
const counts = (json) => {
  const v = json.metadata.vulnerabilities;
  return `critical ${v.critical} / high ${v.high} / moderate ${v.moderate} / low ${v.low}`;
};
const highOrAbove = (json) => json.metadata.vulnerabilities.critical + json.metadata.vulnerabilities.high;
const lockVersions = () => {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  return new Map(Object.entries(lock.packages ?? {}).filter(([k]) => k).map(([k, v]) => [k, v.version]));
};

const before = audit();
const versionsBefore = lockVersions();
let fixLog = "";
try {
  fixLog = execFileSync("npm", ["audit", "fix", "--package-lock-only", "--ignore-scripts"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
} catch (e) {
  // 直しきれないものが残ると 0 以外で終わる。lock ファイルの変更は残るので、続けて調べる
  fixLog = `${e.stdout ?? ""}${e.stderr ?? ""}`;
}
const after = audit();
const versionsAfter = lockVersions();
const changed = [...new Set([...versionsBefore.keys(), ...versionsAfter.keys()])]
  .filter((k) => versionsBefore.get(k) !== versionsAfter.get(k))
  .sort()
  .map((k) => `| ${code(k.replace(/^node_modules\//, ""))} | ${code(versionsBefore.get(k) ?? "（なし）")} | ${code(versionsAfter.get(k) ?? "（削除）")} |`);

const remaining = advisories(after);
const fixed = advisories(before).filter((a) => !remaining.some((r) => r.url === a.url && r.name === a.name));
const changeTable = changed.length ? ["| パッケージ | 変更前 | 変更後 |", "|---|---|---|", ...changed].join("\n") : "なし";

let result = "none";
let body = "";
if (highOrAbove(after) > 0) {
  result = "issue";
  body = [
    "依存パッケージに、重大度 high 以上の脆弱性の報告があり、`npm audit fix`（lock ファイルの更新）だけでは直せませんでした。",
    "",
    "**このままだと、検査（`scripts/security-scan.sh` の `npm audit (high+)`）が失敗し、本番のデプロイと Weekly の生成が止まります。**",
    "",
    `- 検出: ${counts(before)}`,
    `- \`npm audit fix\` を試したあと: ${counts(after)}`,
    "",
    "### 残っている報告",
    "",
    table(remaining),
    "",
    "### 対処の候補",
    "",
    "- `package.json` の `overrides` で、修正済みの版が入る組み合わせに固定する（過去の例: #44、#55）",
    "- 上流のパッケージ（Astro など）の更新で直るなら、更新する",
    "- `npm audit fix --force` は、メジャーバージョンを変えることがあるので、そのままは使わない",
    "",
    "この Issue は `.github/workflows/audit-fix.yml` が自動で作りました。high 以上の報告がなくなると、自動で閉じます。",
  ].join("\n");
} else if (changed.length > 0) {
  result = "pr";
  body = [
    "## 概要",
    "依存パッケージに脆弱性の報告があり、`npm audit fix`（lock ファイルの更新だけ）で直せたので、自動で PR にしました。",
    "",
    "## 変更種別",
    "- [x] security（脆弱性対応）",
    "",
    "## 変更内容",
    `- 検出: ${counts(before)}`,
    `- 修正後: ${counts(after)}`,
    "",
    "### 直した報告",
    "",
    table(fixed),
    "",
    "### 変わるパッケージ（`package-lock.json`）",
    "",
    changeTable,
    "",
    "### 残っている報告（moderate 以下。自動では直せない）",
    "",
    table(remaining),
    "",
    "## 確認（マージ前に人が見る）",
    "- [ ] CI（`build-and-scan`）が通っている。このワークフローはパッケージをインストールしていないので、ビルドと検査は CI で初めて確かめる",
    "- [ ] 変わるパッケージが、意図しないもの（メジャーバージョンの変更など）を含んでいない",
    "- [ ] Preview URL で表示を確認",
    "",
    "## リリース影響",
    "- [x] なし（依存の更新のみ）",
    "",
    "この PR は `.github/workflows/audit-fix.yml` が自動で作りました。マージは人が行います。",
  ].join("\n");
}
writeFileSync(`${outDir}/body.md`, body ? `${body}\n` : "");
console.error(`before: ${counts(before)} / after: ${counts(after)} / lock の変更: ${changed.length} 件 → ${result}`);
if (fixLog.trim()) console.error(fixLog.trim().split("\n").slice(-6).join("\n"));
console.log(result);
