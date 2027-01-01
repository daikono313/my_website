// Topics の「Connections」の図を動かす。ビルド時に出した SVG（点と線）を読み取り、src/lib/force.ts の計算で位置を更新する。
// - 図が画面に入ったら、円周に並んだ状態から広がって落ち着く（動きを減らす設定の端末では、落ち着いた配置のまま）
// - 点はドラッグで動かせる。点にポインターを載せる・フォーカスすると、その点のつながりだけを残す
// 位置は SVG の属性（transform・x1 など）で指定する。文字列を HTML として組み立てる処理はない
import { placeOnCircle, settle, tick, type SimLink, type SimNode } from "../lib/force";

const svg = document.querySelector<SVGSVGElement>("svg[data-graph]");
if (svg) start(svg);

function start(svg: SVGSVGElement) {
  const nodeEls = [...svg.querySelectorAll<SVGGElement>(".graph-node")];
  const lineEls = [...svg.querySelectorAll<SVGLineElement>(".graph-edges line")];
  const size = { width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height };
  const nodes: SimNode[] = nodeEls.map((el) => {
    const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(el.getAttribute("transform") ?? "");
    return { x: Number(m?.[1] ?? 0), y: Number(m?.[2] ?? 0), vx: 0, vy: 0, r: Number(el.dataset.r), pad: Number(el.dataset.pad) };
  });
  const links: SimLink[] = lineEls.map((el) => ({ a: Number(el.dataset.a), b: Number(el.dataset.b), w: Number(el.dataset.w) }));
  if (nodes.length === 0) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const render = () => {
    nodeEls.forEach((el, i) => el.setAttribute("transform", `translate(${nodes[i].x.toFixed(1)} ${nodes[i].y.toFixed(1)})`));
    lineEls.forEach((el, k) => {
      const a = nodes[links[k].a], b = nodes[links[k].b];
      el.setAttribute("x1", a.x.toFixed(1));
      el.setAttribute("y1", a.y.toFixed(1));
      el.setAttribute("x2", b.x.toFixed(1));
      el.setAttribute("y2", b.y.toFixed(1));
    });
  };

  // 動きの強さ（alpha）が残っている間だけ、画面の更新に合わせて計算を進める。落ち着いたら止まる
  let alpha = 0;
  let running = false;
  const loop = () => {
    if (alpha < 0.01) {
      running = false;
      return;
    }
    tick(nodes, links, size, alpha);
    alpha *= 0.985;
    render();
    requestAnimationFrame(loop);
  };
  const heat = (value: number) => {
    alpha = Math.max(alpha, value);
    if (!running) {
      running = true;
      requestAnimationFrame(loop);
    }
  };

  // 図の大きさを、置かれている枠の幅に合わせる（狭い画面では縦長にする）。文字の大きさは変えない
  const wrap = svg.parentElement as HTMLElement;
  const fit = () => {
    const width = Math.max(320, Math.round(wrap.clientWidth));
    const height = width < 520 ? 640 : 540;
    if (width === size.width && height === size.height) return;
    const sx = width / size.width, sy = height / size.height;
    for (const n of nodes) {
      n.x *= sx;
      n.y *= sy;
    }
    size.width = width;
    size.height = height;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    if (reduced) {
      settle(nodes, links, size, 200);
      render();
    } else {
      heat(0.4);
    }
  };
  fit();
  new ResizeObserver(fit).observe(wrap);

  // 図が画面に入ったら、円周に並べ直してから広げる（1 回だけ）
  if (!reduced) {
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        placeOnCircle(nodes, size);
        render();
        heat(1);
      },
      { threshold: 0.3 },
    );
    seen.observe(svg);
  }

  // 点にポインターを載せる・フォーカスすると、その点と、つながった点・線だけを残す
  const focus = (i: number | null) => {
    svg.classList.toggle("is-dim", i !== null);
    nodeEls.forEach((el, j) => el.classList.toggle("is-on", i !== null && (j === i || links.some((l) => (l.a === i && l.b === j) || (l.b === i && l.a === j)))));
    lineEls.forEach((el, k) => el.classList.toggle("is-on", i !== null && (links[k].a === i || links[k].b === i)));
  };

  // ドラッグ: つかんだ点をポインターの位置に固定し、ほかの点は計算に任せる。
  // ポインターの動きは window で受ける（点の要素に固定すると、動かさずに離したときのクリックがリンクに届かない）
  let drag: { i: number; x: number; y: number; moved: boolean } | null = null;
  let suppressClick = false;
  const point = (e: PointerEvent) => {
    const rect = svg.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) * size.width) / rect.width, y: ((e.clientY - rect.top) * size.height) / rect.height };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    const p = point(e);
    if (Math.hypot(p.x - drag.x, p.y - drag.y) > 4) drag.moved = true;
    if (!drag.moved) return;
    const n = nodes[drag.i];
    n.x = Math.min(size.width - n.pad, Math.max(n.pad, p.x));
    n.y = Math.min(size.height - n.r - 22, Math.max(n.r + 6, p.y));
    render();
    heat(0.5);
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (!drag) return;
    // 動かしたあとは、離したときのクリックでリンクを開かない（クリックが起きなかった場合に備えて、すぐ元に戻す）
    suppressClick = drag.moved;
    setTimeout(() => {
      suppressClick = false;
    }, 0);
    nodes[drag.i].fixed = false;
    nodeEls[drag.i].classList.remove("is-dragging");
    drag = null;
    focus(null);
    heat(0.3);
  };
  nodeEls.forEach((el, i) => {
    el.addEventListener("pointerenter", () => !drag && focus(i));
    el.addEventListener("pointerleave", () => !drag && focus(null));
    el.addEventListener("focusin", () => focus(i));
    el.addEventListener("focusout", () => !drag && focus(null));
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = { i, ...point(e), moved: false };
      nodes[i].fixed = true;
      el.classList.add("is-dragging");
      focus(i);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  });
  svg.addEventListener(
    "click",
    (e) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  // リンクの画像としてのドラッグ（ブラウザの既定の動き）を止める
  svg.addEventListener("dragstart", (e) => e.preventDefault());
}
