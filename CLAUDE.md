# my_website

Astro の静的サイトを Cloudflare Workers（Worker 名 `de`）で配信する個人サイト。本番は https://de.daisuke-harato.workers.dev

このファイルには、コードを読んでも分からないことだけを書く。ページとファイルの対応は `docs/site-structure.md`、場所ごとのルールは `.claude/rules/` にある。

## 確認のしかた

- ビルドには Node 22 が要る（`.nvmrc`）。シェルの `node` が 22 でなければ、nvm の 22 を `PATH` の先頭に足してから実行する
- ビルドと自動検査: `npm run build && bash scripts/security-scan.sh`。同じ検査が pre-push hook と CI で走る
- 本番と同じ配信（CSP を含む）で見る: `npm run build` のあと `npx wrangler dev --port <番号>`
- 見た目の確認: `bash scripts/dev/screenshot.sh <出力.png> <幅> <高さ> <URL>` でスクリーンショットを撮って読む。見た目を変えたら、広い幅と狭い幅（500px）の両方を撮る
- Weekly の検証: `node scripts/validate-weekly.mjs src/content/weekly/<weekStart>.md --check-links`
- アクセスの集計: `npm run pv:report`（直近 7 日の要約）、`npm run pv -- "<SQL>"`（`docs/analytics.md`）
- PR のプレビュー（`pr-<番号>-de.daisuke-harato.workers.dev`）には集計用のトークンを渡していないので、Stats とトップの Popular は出ない

作業の報告には、実行したコマンドとその結果を添える。実際のブラウザで操作していない動き（ホバー・クリックなど）は、確認していないと書く。

## 無料枠だけを使う

- 有料プラン・従量課金が発生する機能は使わない（Cloudflare・GitHub・その他すべて）。提案や実装の前に無料枠で使えるかを確認し、上限（リクエスト数・保存期間など）があれば明記する
- 有料機能が必要になりそうなときは、実装せずに、無料の代替案と一緒にユーザーへ相談する
- いま使っている無料枠: Cloudflare Workers Free（静的アセット配信・Workers Previews・`/api/*` の Worker・Workers Logs）、Cloudflare Turnstile、Google Apps Script（MailApp は1日100通まで）、Cloudflare Workers AI（1日 10,000 Neurons。Free プランは超過してもエラーになるだけで課金されない）、Cloudflare Web Analytics、Workers Analytics Engine（書き込み1日10万件・クエリ1日1万回、保持3か月）、GitHub Free（公開リポジトリの Actions・ブランチ保護）、Google Search Console（検索での表示状況の確認。サイトには何も埋め込まない）

## 運用

- GitHub アカウントは daikono313（git/gh とも自動切替済み）
- push と PR 作成の前に `/prepush-security-review` を実行する。pre-push hook が `.security-review/<SHA>.md` の `Verdict: PASS` を要求する。コミットを足す・main を取り込むなどで SHA が変わったら、検査し直して新しい SHA のレポートを作る。PR を作ったら、レポートを PR コメントに投稿する
- マージ（2027-01-01 にユーザーが決めた方針）: 重要な変更の PR は、人がマージする。それ以外の PR は、CI（`build-and-scan`）が通り、push 前の診断が PASS なら、Claude がマージしてよい（`gh pr merge --squash --match-head-commit <確認した SHA>`。マージしたら、どの PR をマージしたかを報告する）。ユーザーが PR を名指しで頼んだとき（「#73 マージして」）は、重要な変更でもマージする
  - 重要な変更（人がマージする）は、次のもの。迷うときは重要な変更として扱い、マージせずにユーザーへ聞く
    - お金と外部サービス: 新しい外部サービス、有料になりうる機能、Cloudflare のバインディングの追加
    - 権限と秘密情報: GitHub Actions のワークフロー、Secrets とトークンの扱い、`.claude/settings.json` と hook
    - 守りの仕組み: CSP（`public/_headers`）、Worker（`src/worker.ts`・`wrangler.jsonc`）、自動検査（`scripts/security-scan.sh`）を緩める・外す変更
    - 個人情報: 記録する項目、公開する項目、問い合わせフォーム、`/privacy/`
    - ユーザーが見て決めるもの: 新しい記事と記事の主張を変える修正、プロフィール、新しいページやタブ、ページの名前、公開する文面
    - 依存パッケージの追加と、メジャーバージョンの変更
    - マージの規則（この項目）と、承認に関わる規則の変更
  - 重要な変更に当たらない例: 不具合の修正、lock ファイルだけの依存の更新、動きを変えない整理、説明書きや skill の文言の修正、小さな見た目の調整
- Weekly Tech Note の PR（`weekly/<weekStart>` ブランチで、変更が `src/content/weekly/<weekStart>.md` だけのもの）は、内容を確認したうえで、CI が通れば自動でマージしてよい（2026-12-13 にユーザーが決めた方針）。内容の確認（AI）の指摘が出て残っている PR は、Claude が直す → push → 別のエージェントで再確認 → 問題がなければマージ、まで行ってよい（人の承認は不要。2026-12-17 の方針）。
- ブランチが main より古いとマージできない（ブランチ保護）。main を取り込み、CI が通るのを待つ
- 依存パッケージの脆弱性（毎日の `npm audit`。high 以上が自動で直せないときは `package.json` の `overrides` で固定する）と、リリースの流れ: `docs/RELEASE.md`

## 全体に効くルール

- CSP（`public/_headers`）: インラインのスクリプトとスタイルは動かない（`style="..."` も）。スクリプトは `src/client/` に置き、Astro に外部ファイルとして出力させる。グラフなどの見た目は、SVG の属性と CSS の class で付ける。例外は、実行されない構造化データ（`type="application/ld+json"`）だけで、`jsonLd()`（`src/lib/seo.ts`）を通して出力する
- クライアントの JS で DOM を組み立てるときは `textContent` を使う（`innerHTML` などは自動検査が止める）
- `set:html` を使ってよいのは、構造化データ（`src/layouts/Base.astro`）と Weekly の本文（`src/pages/weekly/[...slug].astro`）の 2 か所だけ（自動検査が止める）。ほかの場所では、Astro の自動エスケープに任せる
- 外部から来る値は、公開するページにそのまま出さない。AI が生成した Weekly の本文、`/api/pv` に記録されたパスと流入元（誰でも送れる）、GitHub API の応答がこれに当たる。実在するページ・決まった名前・`https://` のリンクに当たるものだけを出す
- スタイルは `src/styles/global.css` の 1 ファイルに書く。色は `:root` の変数を使う（ダークモードに対応するため）
- アクセス記録・問い合わせフォーム・広告の仕組みを変えたら、`/privacy/`（`src/pages/privacy.astro`）の記載も直す
- 問い合わせの送信先アドレスは Apps Script のスクリプトプロパティにだけ置く。リポジトリ・Worker・ページに書かない
- ページやファイルを足した・役割を変えたときは、`docs/site-structure.md` を直す

## 場所ごとのルール（`.claude/rules/`）

その場所のファイルを Read・Edit したときに読み込まれる。シェルのコマンドだけで書き換えるときは読み込まれないので、先に該当のファイルを読む。

| ファイル | 対象 |
|---|---|
| `content.md` | `src/content/`（記事と Weekly の Markdown、広告、タグ） |
| `weekly.md` | Weekly の自動生成と表示（`scripts/weekly/`、`src/lib/watch.ts` など） |
| `analytics.md` | アクセス記録と Stats |
| `worker.md` | Worker と配信の設定 |

## Cloudflare の設定確認（cf CLI）

- `npx cf ...` で Cloudflare の設定を確認できる（devDependency の公式 CLI。技術プレビュー版をバージョン固定）。コマンドは `npx cf cli search "<やりたいこと>"` で探す（検索語にドメイン・ID・トークンを入れない）
- 認証は読み取り専用トークン（テンプレート「Read all resources」）。direnv が macOS キーチェーン（`cloudflare-readonly-my_website` / `cloudflare-account-id-my_website`）から `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` に読み込む。値を表示・出力・コミットしない
- 確認だけに使う。設定の変更は、Cloudflare ダッシュボードか、リポジトリの設定（`wrangler.jsonc`、`public/_headers`）を変えて PR → CI デプロイで行う
