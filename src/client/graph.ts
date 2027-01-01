// Topics の「Connections」の図を動かす。ビルド時に出した SVG（点・線・線の上のテーマ名）を読み取り、src/lib/force.ts の計算で位置を更新する。
// - 図が画面に入ったら、円周に並んだ状態から広がって落ち着く（動きを減らす設定の端末では、落ち着いた配置のまま）
// - 点はドラッグで動かせる。点にポインターを載せる・フォーカスすると、その点のつながりだけを残す
// - 上のボタンでテーマを選ぶと、そのテーマのつながりだけを残す
// 位置は SVG の属性（transform・d・x・y）で指定する。文字列を HTML として組み立てる処理はない
import { curve, placeLabels, placeOnCircle, settle, textWidth, tick, type SimLink, type SimNode } from "../lib/force";

const svg = document.querySelector<SVGSVGElement>("svg[data-graph]");
if (svg) start(svg);

function start(svg: SVGSVGElement) {
  const nodeEls = [...svg.querySelectorAll<SVGGElement>(".graph-node")];
  const edgeEls = [...svg.querySelectorAll<SVGPathElement>(".graph-edge")];
  const labelEls = [...svg.querySelectorAll<SVGTextElement>(".graph-label")]; // 線と同じ順に並んでいる
  const size = { width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height };
  const nodes: SimNode[] = nodeEls.map((el) => {
    const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(el.getAttribute("transform") ?? "");
    return { x: Number(m?.[1] ?? 0), y: Number(m?.[2] ?? 0), vx: 0, vy: 0, r: Number(el.dataset.r), pad: Number(el.dataset.pad) };
  });
  const edges = edgeEls.map((el) => ({ a: Number(el.dataset.a), b: Number(el.dataset.b), k: Number(el.dataset.k), n: Number(el.dataset.n), w: Number(el.dataset.w), theme: el.dataset.theme ?? "" }));
  if (nodes.length === 0) return;
  // 引き合う力は、同じ 2 点の間の線を 1 本にまとめて計算する
  const byPair = new Map<string, SimLink>();
  for (const e of edges) {
    const key = `${e.a}-${e.b}`;
    const link = byPair.get(key);
    if (link) link.w += e.w;
    else byPair.set(key, { a: e.a, b: e.b, w: e.w });
  }
  const links = [...byPair.values()];
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 文字の幅は、ビルド時と同じ見積もりを使う（文字の大きさは global.css の .graph-label が 10px、.graph-node text が 11px）
  const labelWidths = labelEls.map((el) => textWidth(el.textContent ?? "", 10));
  const nameWidths = nodeEls.map((el) => textWidth(el.querySelector("text")?.textContent ?? "", 11));
  const primary = edges.map((e, k) => k).filter((k) => edges[k].k === 0); // ふだん出しているテーマ名（2 点の間でいちばん多いもの）

  const render = () => {
    nodeEls.forEach((el, i) => el.setAttribute("transform", `translate(${nodes[i].x.toFixed(1)} ${nodes[i].y.toFixed(1)})`));
    const mids = edges.map((e, k) => {
      const a = nodes[e.a], b = nodes[e.b];
      const c = curve(a.x, a.y, b.x, b.y, e.k, e.n);
      edgeEls[k].setAttribute("d", c.d);
      return c;
    });
    // テーマ名は枠の中に収め、点やほかのテーマ名と重なるものは、ふだんは出さない（is-clash）
    const obstacles = nodes.map((n, i) => ({ x: n.x, y: n.y, r: n.r, nameWidth: nameWidths[i] }));
    const placed = placeLabels(primary.map((k) => ({ x: mids[k].mx, y: mids[k].my, w: labelWidths[k], weight: edges[k].w })), obstacles, size);
    const others = placeLabels(edges.map((_, k) => ({ x: mids[k].mx, y: mids[k].my, w: labelWidths[k], weight: 0 })), [], size);
    edges.forEach((_, k) => {
      const at = primary.indexOf(k);
      labelEls[k]?.setAttribute("x", (at >= 0 ? placed[at].x : others[k].x).toFixed(1));
      labelEls[k]?.setAttribute("y", (mids[k].my + 3).toFixed(1));
      labelEls[k]?.classList.toggle("is-clash", at >= 0 && placed[at].hidden);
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
    const height = width < 520 ? 780 : 660;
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

  // 表示の状態: 選んだテーマ（なければ空）と、注目している点（なければ null）。
  // 残すもの（点・線・テーマ名）に is-on を付け、どちらかが指定されているときは svg に is-dim を付けて、ほかを薄くする
  let theme = "";
  let focused: number | null = null;
  const paint = () => {
    const edgeOn = edges.map((e) => (theme === "" || e.theme === theme) && (focused === null || e.a === focused || e.b === focused));
    const nodeOn = nodes.map((_, i) => i === focused || edges.some((e, k) => edgeOn[k] && (e.a === i || e.b === i)));
    const dim = theme !== "" || focused !== null;
    svg.classList.toggle("is-dim", dim);
    svg.classList.toggle("is-theme", theme !== "" && focused === null); // テーマを選んでいる間は、線の上のテーマ名を出さない（ボタンで分かる）
    nodeEls.forEach((el, i) => el.classList.toggle("is-on", dim && nodeOn[i]));
    edgeEls.forEach((el, k) => el.classList.toggle("is-on", dim && edgeOn[k]));
    labelEls.forEach((el, k) => el.classList.toggle("is-on", dim && edgeOn[k]));
  };
  const focus = (i: number | null) => {
    focused = i;
    paint();
  };

  // テーマでの絞り込み（ボタンは JavaScript が動いたときだけ出す）
  const filter = document.querySelector<HTMLElement>("[data-graph-filter]");
  if (filter) {
    filter.hidden = false;
    const buttons = [...filter.querySelectorAll<HTMLButtonElement>("button[data-theme]")];
    for (const button of buttons) {
      button.addEventListener("click", () => {
        theme = button.dataset.theme ?? "";
        for (const b of buttons) {
          const on = b === button;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", String(on));
        }
        paint();
      });
    }
  }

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
