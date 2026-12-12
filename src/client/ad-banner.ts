// 広告ブロックなどでバナー広告の画像を読み込めなかったときは、壊れた画像の枠と PR ラベルだけが残らないよう、バナーの段落ごと隠す
// （広告のコード自体は変えない。読み込めたときは何もしない）
for (const img of document.querySelectorAll<HTMLImageElement>('.prose a[href*="af.moshimo.com/"] > img')) {
  const hide = () => img.closest("p")?.setAttribute("hidden", "");
  if (img.complete && img.naturalWidth === 0) hide();
  else img.addEventListener("error", hide, { once: true });
}
