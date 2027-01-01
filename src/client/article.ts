// 記事ページ: コードブロックの「コピー」ボタンと、目次の現在地の表示

// 1. コードブロックの右上に「コピー」ボタンを付ける。ボタンが横スクロールで流れないよう、pre を枠で包む
document.querySelectorAll<HTMLPreElement>(".prose pre").forEach((pre) => {
  const wrap = document.createElement("div");
  wrap.className = "code-wrap";
  pre.replaceWith(wrap);
  wrap.append(pre);

  const button = document.createElement("button");
  button.type = "button";
  button.className = "code-copy";
  button.textContent = "コピー";
  button.setAttribute("aria-label", "コードをコピー");
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent ?? "");
      button.textContent = "コピーしました";
    } catch {
      button.textContent = "コピーできませんでした";
    }
    setTimeout(() => {
      button.textContent = "コピー";
    }, 2000);
  });
  wrap.append(button);
});

// 2. 目次のうち、いま読んでいる節のリンクに印を付ける（画面の上から 1/3 の位置を過ぎた、いちばん下の見出し）
const links = new Map<string, HTMLAnchorElement>();
document.querySelectorAll<HTMLAnchorElement>(".toc a[href^='#']").forEach((a) => {
  links.set(decodeURIComponent(a.hash.slice(1)), a);
});
const headings = [...links.keys()].map((id) => document.getElementById(id)).filter((h): h is HTMLElement => h !== null);

if (headings.length > 0) {
  let ticking = false;
  const update = () => {
    ticking = false;
    const line = window.innerHeight / 3;
    let current: HTMLElement | null = null;
    for (const h of headings) {
      if (h.getBoundingClientRect().top <= line) current = h;
      else break;
    }
    links.forEach((a, id) => {
      if (current && id === current.id) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
  };
  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    },
    { passive: true },
  );
  update();
}
