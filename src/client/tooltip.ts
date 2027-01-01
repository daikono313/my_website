// グラフや表のホバー表示（Stats と、タグ一覧の濃淡の表で使う）。data-tip を持つ要素にポインターを載せる／フォーカスすると、その内容を出す
// 表示する文字列は textContent で入れる（HTML として解釈させない）。表示している値は、画面の数値や「表で見る」でも読める
const tip = document.createElement("div");
tip.className = "chart-tip";
tip.setAttribute("role", "status");
tip.hidden = true;
document.body.append(tip);

function show(el: Element) {
  const text = (el as HTMLElement | SVGElement).dataset.tip;
  if (!text) return;
  tip.textContent = text;
  tip.hidden = false;
  const r = el.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  // 要素の上、中央に置く。画面の端からはみ出さないように寄せる
  const left = Math.min(Math.max(8, r.left + r.width / 2 - t.width / 2), document.documentElement.clientWidth - t.width - 8);
  const above = r.top - t.height - 8;
  tip.style.left = `${left + window.scrollX}px`;
  tip.style.top = `${(above < 8 ? r.bottom + 8 : above) + window.scrollY}px`;
}
const hide = () => {
  tip.hidden = true;
};

document.querySelectorAll("[data-tip]").forEach((el) => {
  el.addEventListener("pointerenter", () => show(el));
  el.addEventListener("pointerleave", hide);
  el.addEventListener("focusin", () => show(el));
  el.addEventListener("focusout", hide);
});
// スマホではタップで出るので、スクロールしたら消す
window.addEventListener("scroll", hide, { passive: true });
