# リリースフロー

| # | フェーズ | 実施内容 | 担保する仕組み |
|---|---------|----------|----------------|
| 1 | 開発 | `main` から `feat/*` `fix/*` `chore/*` ブランチを切る。`npm run dev` で確認 | — |
| 2 | 診断 | Claude Code で `/prepush-security-review` → `.security-review/<SHA>.md` に Verdict 出力 | skill |
| 3 | push | `git push`。レポートが PASS でない／自動検査失敗ならブロック | `.githooks/pre-push`、Claude hook（`--no-verify` 禁止） |
| 4 | PR | テンプレートに沿って作成し、診断レポートを PR コメントに投稿 | `.github/pull_request_template.md` |
| 5 | CI・プレビュー | build + `scripts/security-scan.sh`。通過後、Workers Preview（`pr-<番号>-de.<subdomain>.workers.dev`）を作成・更新して URL を PR にコメント。PR を閉じると削除 | `.github/workflows/ci.yml` |
| 6 | マージ | CI green・プレビュー確認・セルフレビュー後に squash merge。重要な変更は人がマージし、それ以外は CI が通れば Claude がマージしてよい（何が重要な変更かは `CLAUDE.md` の「運用」）。ブランチが `main` より古いとマージできないので、`main` を取り込む（SHA が変わるので、診断レポートを作り直して push する） | ブランチ保護（PR 必須・`build-and-scan` 必須・`main` への追従が必須・管理者にも適用・force push 禁止） |
| 7 | デプロイ | `main` push で Cloudflare Workers へ自動デプロイ。毎日 06:00 JST に GitHub 活動を再取得して再デプロイ | `.github/workflows/deploy.yml` |
| 8 | 確認・切り戻し | 本番 URL 表示確認。問題時は `git revert` → PR、緊急時は `npx wrangler rollback` | Cloudflare バージョン管理 |

## Weekly Tech Note
| # | 実施内容 | 担保する仕組み |
|---|----------|----------------|
| 1 | 毎週月曜 07:17 JST に `weekly-report.yml` が前週分を収集し、Cloudflare Workers AI（無料枠）で生成する。schedule は数時間遅れることがあるため、12:43 JST に予備の実行がある（作成済みならスキップ） | GitHub Actions（schedule）。手動実行は Actions 画面から `week` を指定 |
| 2 | `validate-weekly --check-links`・build・`security-scan` がすべて通ったら、内容の確認（AI）を行う。生成した文を 1 つずつ、リンク先として収集した項目の本文と照らし、日付・数値・名称・提供状況が食い違っていないかを Workers AI に判定させる | `scripts/weekly/review.mjs`（すべての文に判定が返らなければ「確認できなかった」にする） |
| 3 | 自動診断レポートを作って push → PR → 診断結果と内容の確認の結果をコメント → bot の PR で承認待ちになる CI（`build-and-scan`・Preview）を承認 | ワークフロー内のステップ、pre-push hook |
| 4 | **内容の確認で指摘がなければ自動でマージする**。条件は、PR の変更が生成したファイル 1 つだけ・`build-and-scan` が通っている・確認したコミットのまま、の 3 つ。マージ後、デプロイ（`deploy.yml`）とプレビューの削除を起動する（`GITHUB_TOKEN` によるマージでは push をきっかけにしたワークフローが起動しないため） | `weekly-report.yml` の「Auto-merge and deploy」、ブランチ保護（PR 必須・CI 必須） |
| 5 | 指摘があるとき・確認できなかったとき・自動マージに失敗したときは、PR を残してコメントする。Claude に頼むと、skill `weekly-tech-report` で出典と照らして直し、別のエージェントで再確認して、問題がなければマージまで行う（人の承認は不要）。人が Preview URL で確認してマージしてもよい | PR コメント、ワークフローの失敗通知（自動マージの失敗時） |

- 自動マージを一時的に止めたいとき: Actions 画面から手動実行し、`automerge` をオフにする（schedule の実行は常に自動マージの対象）。恒久的に止めるときは、`weekly-report.yml` の「Auto-merge and deploy」のステップを外す
- 内容の確認（AI）は生成と同じモデルによる確認で、項目の選び方の良し悪しと、収集した本文にない誤りは見ていない。公開後に誤りを見つけたら、PR で直すか `git revert` する

## 依存パッケージの脆弱性
| # | 実施内容 | 担保する仕組み |
|---|----------|----------------|
| 1 | 毎日 04:37 JST に `audit-fix.yml` が `npm audit` を調べ、`npm audit fix --package-lock-only` を試す（パッケージはインストールしない） | GitHub Actions（schedule）。手動実行は Actions 画面から |
| 2 | lock ファイルの更新だけで直せたら、`fix/npm-audit-auto` ブランチで PR を作る（開いている PR があれば更新する）。CI（`build-and-scan`・Preview）で確かめてマージする（lock ファイルだけの更新は重要な変更に当たらないので、Claude がマージしてよい） | `scripts/audit-fix.mjs`、ブランチ保護 |
| 3 | high 以上が自動では直せずに残ったら、Issue を作る。この状態では `security-scan` の `npm audit (high+)` が失敗し、デプロイと Weekly の生成が止まる。`package.json` の `overrides` で、修正済みの版が入る組み合わせに固定する（例: #44、#55）。`npm audit fix --force` はそのまま使わない | Issue（high 以上の報告がなくなると自動で閉じる） |

- 無料枠: 公開リポジトリの GitHub Actions だけを使う（追加のサービスなし）
- 検査の基準（high 以上で失敗）は、このワークフローでは変えない

## 初回セットアップ
- `npm install`（`prepare` で `core.hooksPath=.githooks` を設定）
- GitHub Secrets: `CLOUDFLARE_API_TOKEN`（Edit Cloudflare Workers テンプレート）、`CLOUDFLARE_ACCOUNT_ID`
- GitHub Secrets: `CLOUDFLARE_AI_TOKEN`（Workers AI 権限だけのトークン。Weekly の自動生成用）
- GitHub Secrets: `CF_ANALYTICS_READ_TOKEN`（Account Analytics: Read だけのトークン。Stats ページの集計をビルド時に読む。未設定でもビルドは通り、Stats は「集計を取得できませんでした」と表示される）
- GitHub Actions の設定で「Actions に PR の作成を許可」を有効にする（Weekly の自動 PR 用）
- 問い合わせフォーム（手順の詳細は `docs/contact/README.md`）
  - Cloudflare Turnstile のウィジェットを作り、サイトキーを GitHub Variables `TURNSTILE_SITE_KEY` に、シークレットキーを Worker の Secret `TURNSTILE_SECRET_KEY` に設定
  - `docs/contact/apps-script.gs` を Google Apps Script にデプロイし、URL と合言葉を Worker の Secrets `CONTACT_GAS_URL` / `CONTACT_GAS_SECRET` に設定
- GitHub Variables: `CF_ANALYTICS_TOKEN`（Cloudflare Web Analytics のサイト token。本番デプロイ時のみ埋め込む）
- GitHub Environment `production` を作成（必要なら承認者を設定）
- Preview URL は既定で公開。限定したい場合は Cloudflare Access で保護
