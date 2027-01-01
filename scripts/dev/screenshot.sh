#!/usr/bin/env bash
# ヘッドレスの Chrome でページのスクリーンショットを撮る（見た目の確認用。macOS の Google Chrome を使う）
# 使い方: bash scripts/dev/screenshot.sh <出力.png> <幅> <高さ> <URL> [Chrome に渡す追加の引数...]
#   例: npm run build && npx wrangler dev --port 8799 &   # 本番と同じ配信（CSP を含む）
#       bash scripts/dev/screenshot.sh /tmp/stats.png 1100 2300 http://127.0.0.1:8799/stats/
#       bash scripts/dev/screenshot.sh /tmp/stats-light.png 1100 2300 http://127.0.0.1:8799/stats/ --blink-settings=preferredColorScheme=1
# 知っておくこと:
#   - 配色は OS の設定に従う。ライトモードで撮るには --blink-settings=preferredColorScheme=1 を足す
#   - 幅は 500px より狭くできない（それより狭い幅を指定しても、右側が切れた画像になるだけ）
#   - ホバーやクリックなどの操作は確認できない（描画された結果だけ）
#   - 撮影後も Chrome が終了しないことがあるので、画像ができたらこのスクリプトが止める
set -uo pipefail
[ "$#" -ge 4 ] || { echo "usage: screenshot.sh <out.png> <width> <height> <url> [chrome flags...]" >&2; exit 2; }
out="$1"; width="$2"; height="$3"; url="$4"; shift 4
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -x "$chrome" ] || { echo "Chrome が見つかりません: $chrome（CHROME で場所を指定できます）" >&2; exit 1; }
[[ "$width" =~ ^[0-9]+$ && "$height" =~ ^[0-9]+$ ]] || { echo "幅と高さは数字で指定してください" >&2; exit 2; }

profile=$(mktemp -d "${TMPDIR:-/tmp}/screenshot-profile.XXXXXX")
rm -f "$out"
"$chrome" --headless=new --disable-gpu --hide-scrollbars --window-size="$width,$height" --user-data-dir="$profile" "$@" --screenshot="$out" "$url" >/dev/null 2>&1 &
pid=$!
for _ in $(seq 1 60); do [ -s "$out" ] && break; sleep 0.5; done
sleep 1
kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null
# この撮影のために起動した Chrome だけを止める（プロファイルの場所で見分ける）
pkill -f "user-data-dir=$profile" 2>/dev/null
rm -rf "$profile"
if [ -s "$out" ]; then echo "ok $out"; else echo "撮影できませんでした: $url" >&2; exit 1; fi
