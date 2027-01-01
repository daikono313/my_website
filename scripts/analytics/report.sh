#!/usr/bin/env bash
# ページ表示の記録（Workers Analytics Engine）から、直近 7 日の要約を Markdown で出す
# 使い方: npm run pv:report            （bot を除く。前の 7 日との比較・よく見られたページ・流入元・端末・日別）
# 認証は query.sh と同じ（CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID。読み取り専用トークン）
set -euo pipefail
: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN が未設定です（docs/analytics.md）}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID が未設定です}"
dir=$(dirname "$0")
view=$(grep -v '^\s*--' "$dir/view.sql" | tr '\n' ' ')

# SQL を実行して、行の配列（JSON）を返す。FROM pageviews は query.sh と同じ仮想ビューに展開する
q() {
  local sql
  sql=$(VIEW="$view" perl -0pe 's/\bpageviews\b/($ENV{VIEW})/g' <<<"$1")
  curl -sS --fail-with-body "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/analytics_engine/sql" \
    -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" --data-binary "$sql FORMAT JSON" | jq -c '.data'
}

# 表のセルに入れる文字列。パスと流入元は誰でも /api/pv に送れる値なので、Markdown として解釈されないようにする
# （改行・制御文字を除き、バッククォートと縦棒を置き換え、長さを切って、コードとして表示する）
cell='def cell: tostring | gsub("[\u0000-\u001f\u007f]"; " ") | gsub("`"; "'"'"'") | gsub("\\|"; "/") | .[0:80] | if . == "" then "-" else "`" + . + "`" end;'

recent="time > NOW() - INTERVAL '7' DAY"
prev="time <= NOW() - INTERVAL '7' DAY AND time > NOW() - INTERVAL '14' DAY"
human="device != 'bot'"

total=$(q "SELECT SUM(weight) AS views FROM pageviews WHERE $recent AND $human" | jq -r '.[0].views // 0 | tonumber')
before=$(q "SELECT SUM(weight) AS views FROM pageviews WHERE $prev AND $human" | jq -r '.[0].views // 0 | tonumber')
pages=$(q "SELECT path, SUM(weight) AS views FROM pageviews WHERE $recent AND $human GROUP BY path ORDER BY views DESC LIMIT 10")
refs=$(q "SELECT referrer, SUM(weight) AS views FROM pageviews WHERE $recent AND $human AND referrer != '' GROUP BY referrer ORDER BY views DESC LIMIT 10")
devices=$(q "SELECT device, SUM(weight) AS views FROM pageviews WHERE $recent GROUP BY device ORDER BY views DESC")
days=$(q "SELECT day, SUM(weight) AS views FROM pageviews WHERE $recent AND $human GROUP BY day ORDER BY day")

table() { # $1 = 見出し 1 列目, $2 = 行の配列（JSON）, $3 = 1 列目のキー
  if [ "$(jq 'length' <<<"$2")" = "0" ]; then echo "記録なし"; return; fi
  printf '| %s | 表示数 |\n|---|---:|\n' "$1"
  jq -r --arg k "$3" "$cell"' .[] | "| \(.[$k] | cell) | \(.views) |"' <<<"$2"
}

diff=$((total - before))
[ "$diff" -ge 0 ] && sign="+" || sign=""
cat <<MD
## アクセスの要約（直近 7 日）

bot を除いた表示数は **${total}**（前の 7 日は ${before}、差は ${sign}${diff}）。

### 日別

$(table 日付 "$days" day)

### よく見られたページ（上位 10）

$(table ページ "$pages" path)

### 流入元（サイト内の移動と直接のアクセスを除く）

$(table 流入元 "$refs" referrer)

### 端末（bot を含む）

$(table 端末 "$devices" device)

数値は傾向を見るためのもので、厳密ではない（JavaScript を実行しないアクセスは記録されず、自分のアクセスも含む）。
MD
