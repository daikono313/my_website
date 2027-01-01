#!/usr/bin/env bash
# 機械的に判定できるセキュリティ検査。pre-push hook と CI から実行する。
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

fail=0
ok()  { echo "✅ $1"; }
ng()  { echo "❌ $1"; fail=1; }

# 1. 秘密情報（追跡対象ファイル）
# sk- は単語の途中（URL の "...large-task-values-..." など）に一致しないよう、直前が英数字でないときだけ検出する
patterns='AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}|(^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
if hits=$(git grep -nIE "$patterns" -- ':!scripts/security-scan.sh' 2>/dev/null); then
  ng "secret scan"; echo "$hits"
else ok "secret scan"; fi

# 2. 追跡してはいけないファイル
if bad=$(git ls-files | grep -E '(^|/)(\.env(\..*)?|\.dev\.vars|.*\.pem|.*\.p8|.*\.key|id_(rsa|ed25519)[^/]*)$'); then
  ng "forbidden files"; echo "$bad"
else ok "forbidden files"; fi

# 3. 依存ライブラリの既知脆弱性
if npm audit --audit-level=high >/tmp/npm-audit.$$ 2>&1; then ok "npm audit (high+)"
else ng "npm audit (high+)"; tail -20 /tmp/npm-audit.$$; fi
rm -f /tmp/npm-audit.$$

# 4. 配信物
if [ -d dist ]; then
  [ -z "$(find dist -name '*.map' -o -name '.env*' -o -name '*.pem')" ] && ok "dist: no sourcemap/secret files" || ng "dist: sourcemap/secret files"
  # 構造化データ（type="application/ld+json"）は実行されないデータなので除外する。中身は src/lib/seo.ts の jsonLd() でエスケープ済み
  grep -rhoE '<script(\s[^>]*)?>[^<]' dist --include='*.html' | grep -vqE '^<script type="application/ld\+json">' && ng "dist: inline script (CSP違反)" || ok "dist: no inline script"
  [ -f dist/_headers ] && grep -q 'Content-Security-Policy' dist/_headers && ok "dist: security headers" || ng "dist: security headers (_headers)"
  grep -qE "unsafe-(inline|eval)|script-src[^;]*\*" dist/_headers 2>/dev/null && ng "CSP: unsafe-inline/unsafe-eval/ワイルドカード" || ok "CSP: no unsafe-inline/eval/wildcard"
else
  ng "dist not found (npm run build を先に実行)"
fi

# 5. コンテンツ（コードブロック・インラインコードは除く）
#   - 共通: 危険なリンク（javascript:/data:/vbscript:）を禁止
#   - weekly（AI が外部情報から生成）: 生 HTML を一切禁止
#   - articles（人が書く）: 生 HTML は許可。ただし実行・読み込み・送信につながるもの、CSP で動かないものは禁止
#       要素: script iframe frame object embed applet form base meta link style svg math template portal
#       属性: on〜（イベントハンドラ） style srcdoc formaction、URL 属性の javascript:/data:/vbscript:
bad_content=""
for f in $(git ls-files 'src/content/*.md'); do
  prose=$(awk '/^```/{c=!c; next} !c' "$f" | sed -E 's/`[^`]*`//g')
  echo "$prose" | grep -qiE '\]\((javascript|data|vbscript):' && bad_content+="$f: dangerous link"$'\n'
  case "$f" in
    src/content/articles/*)
      # タグが複数行にまたがっても見逃さないよう、改行を空白にしてから調べる
      prose=$(echo "$prose" | tr '\n' ' ')
      # もしもアフィリエイトのバナー広告は、規約で広告ソースの変更が禁止されているため、発行されたコードのまま貼る。
      # そのコードの <img>（image.moshimo.com のバナーと i.moshimo.com の計測用画像）に付く style="border:none;" だけは例外として認める（CSP で適用はされない）
      prose=$(echo "$prose" | sed -E 's#(<img src="//(image|i)\.moshimo\.com/[^"<>]*"( (width|height)="[0-9]+")*) style="border:none;"#\1#g')
      echo "$prose" | grep -qiE '<\/?(script|iframe|frame|object|embed|applet|form|base|meta|link|style|svg|math|template|portal)([[:space:]/>]|$)' && bad_content+="$f: forbidden HTML element"$'\n'
      echo "$prose" | grep -qiE '<[a-z][^>]*[[:space:]/](on[a-z]+|style|srcdoc|formaction)[[:space:]]*=' && bad_content+="$f: forbidden HTML attribute"$'\n'
      echo "$prose" | grep -qiE '<[a-z][^>]*(href|src|action|data|poster|xlink:href)[[:space:]]*=[[:space:]]*["'"'"']?[[:space:]]*(javascript|data|vbscript):' && bad_content+="$f: dangerous URL in HTML"$'\n'
      ;;
    *)
      echo "$prose" | grep -qE '<\/?[a-zA-Z][^>]*>' && bad_content+="$f: raw HTML"$'\n'
      ;;
  esac
done
[ -z "$bad_content" ] && ok "content: no dangerous HTML / links" || { ng "content"; printf "%s" "$bad_content"; }

# 6. ソースの書き方（CLAUDE.md の「全体に効くルール」のうち、例外を許さないもの）
#   - クライアントの JS で、文字列を HTML として組み立てる API を使わない（textContent を使う）
#   - set:html は、構造化データ（Base.astro）と Weekly の本文（weekly/[...slug].astro）の 2 か所だけ
#   - インラインの style 属性を書かない（CSP で適用されない）
if hits=$(git grep -nE 'innerHTML|outerHTML|insertAdjacentHTML|document\.write' -- 'src/client' 'src/**/*.astro' 2>/dev/null); then
  ng "source: HTML を文字列から組み立てる API（innerHTML など）"; echo "$hits"
else ok "source: no innerHTML-style APIs"; fi
if hits=$(git grep -nE 'set:html=' -- 'src' ':!src/layouts/Base.astro' ':!src/pages/weekly/\[...slug\].astro' 2>/dev/null); then
  ng "source: set:html は許可した 2 か所以外で使えない"; echo "$hits"
else ok "source: set:html only in allowed files"; fi
if hits=$(git grep -nE '<[a-zA-Z][^>]*[[:space:]]style=' -- 'src/**/*.astro' 2>/dev/null); then
  ng "source: インラインの style 属性"; echo "$hits"
else ok "source: no inline style attributes"; fi

# 7. GitHub Actions
wf=.github/workflows
if [ -d $wf ]; then
  unpinned=$(grep -hE '^\s*-?\s*uses:' $wf/*.y*ml | grep -vE '@[0-9a-f]{40}' || true)
  [ -z "$unpinned" ] && ok "actions pinned by SHA" || { ng "actions not pinned by SHA"; echo "$unpinned"; }
  grep -q 'pull_request_target' $wf/*.y*ml && ng "pull_request_target used" || ok "no pull_request_target"
  for f in $wf/*.y*ml; do grep -q '^permissions:\|^\s*permissions:' "$f" || ng "permissions missing: $f"; done
fi

exit $fail
