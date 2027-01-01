// 力学配置（点どうしが反発し、つながった点が引き合う）の計算。ビルド時（静的な SVG の配置）とブラウザ（動かす・ドラッグ）の両方で使う。
// 依存を足さないために自前で書いている。点は 30 個ほどを想定しているので、すべての組を毎回計算する（O(n²)）。

export type SimNode = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number; // 点の半径
  pad: number; // 名前のぶんを含めた、ほかの点と重ならないための半径
  fixed?: boolean; // ドラッグ中は、力で動かさない
};
export type SimLink = { a: number; b: number; w: number }; // a・b は nodes の添字、w はつながりの回数
export type SimSize = { width: number; height: number };

/** 最初の配置: 中心のまわりの円周に、順に並べる（乱数を使わないので、毎回同じ結果になる） */
export function placeOnCircle(nodes: SimNode[], { width, height }: SimSize): void {
  const radius = Math.min(width, height) * 0.36;
  nodes.forEach((n, i) => {
    const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2;
    n.x = width / 2 + radius * Math.cos(angle);
    n.y = height / 2 + radius * Math.sin(angle);
    n.vx = 0;
    n.vy = 0;
  });
}

/** 1 歩ぶん進める。alpha は動きの強さ（1 → 0 に向かって呼び出し側が下げる） */
export function tick(nodes: SimNode[], links: SimLink[], { width, height }: SimSize, alpha: number): void {
  // つながった点は、回数が多いほど近くに寄る
  for (const l of links) {
    const a = nodes[l.a], b = nodes[l.b];
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const rest = Math.max(120, 240 - l.w * 5);
    const pull = ((dist - rest) / dist) * 0.045 * alpha;
    if (!a.fixed) { a.vx += dx * pull; a.vy += dy * pull; }
    if (!b.fixed) { b.vx -= dx * pull; b.vy -= dy * pull; }
  }
  // すべての点は互いに反発する。重なっているときは、その場で押し離す
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      if (dist < 0.01) { dx = (i % 2 ? 1 : -1) * 0.5; dy = 0.5; dist = Math.hypot(dx, dy); }
      const push = (24000 / (dist * dist)) * alpha;
      const ux = dx / dist, uy = dy / dist;
      if (!a.fixed) { a.vx -= ux * push; a.vy -= uy * push; }
      if (!b.fixed) { b.vx += ux * push; b.vy += uy * push; }
      const min = a.pad + b.pad;
      if (dist < min) {
        const shift = (min - dist) / 2;
        if (!a.fixed) { a.x -= ux * shift; a.y -= uy * shift; }
        if (!b.fixed) { b.x += ux * shift; b.y += uy * shift; }
      }
    }
  }
  for (const n of nodes) {
    if (n.fixed) { n.vx = 0; n.vy = 0; continue; }
    // 中心に向かう弱い力（横長の枠に合わせて、縦を少し強くする）
    n.vx += (width / 2 - n.x) * 0.006 * alpha;
    n.vy += (height / 2 - n.y) * 0.011 * alpha;
    n.vx *= 0.82;
    n.vy *= 0.82;
    n.x += n.vx;
    n.y += n.vy;
    // 枠の外に出さない（名前が下に付くので、下は広めに空ける）
    n.x = Math.min(width - n.pad, Math.max(n.pad, n.x));
    n.y = Math.min(height - n.r - 22, Math.max(n.r + 6, n.y));
  }
}

/** 落ち着くまで進める（ビルド時と、動きを減らす設定のときに使う） */
export function settle(nodes: SimNode[], links: SimLink[], size: SimSize, steps = 500): void {
  let alpha = 1;
  for (let i = 0; i < steps; i++) {
    tick(nodes, links, size, alpha);
    alpha *= 0.99;
  }
}

/**
 * 2 点を結ぶ線の形。同じ 2 点の間に線が複数あるときは、重ならないように弓なりにずらす。
 * @param k 同じ 2 点の間の何本目か（0 から）  @param n 同じ 2 点の間の線の数
 * @returns d: SVG の path の d 属性、mx・my: 線のまん中（テーマの名前を置く位置）
 */
export function curve(ax: number, ay: number, bx: number, by: number, k: number, n: number): { d: string; mx: number; my: number } {
  const dx = bx - ax, dy = by - ay;
  const dist = Math.hypot(dx, dy) || 1;
  const offset = (k - (n - 1) / 2) * 24; // まん中を基準に、左右へ 24px ずつずらす
  const cx = (ax + bx) / 2 + (-dy / dist) * offset;
  const cy = (ay + by) / 2 + (dx / dist) * offset;
  const f = (v: number) => v.toFixed(1);
  return { d: `M${f(ax)} ${f(ay)}Q${f(cx)} ${f(cy)} ${f(bx)} ${f(by)}`, mx: (ax + 2 * cx + bx) / 4, my: (ay + 2 * cy + by) / 4 };
}

/** 文字列の幅のおおよそ（px）。全角は文字の大きさ、半角はその 0.58 倍として数える（ビルド時は実際の幅を測れないので、ブラウザでも同じ見積もりを使う） */
export function textWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) width += ch.charCodeAt(0) > 0xff ? fontSize : fontSize * 0.58;
  return width;
}

export type EdgeLabel = { x: number; y: number; w: number; weight: number }; // x・y は文字のまん中、w は文字の幅、weight は回数
export type LabelObstacle = { x: number; y: number; r: number; nameWidth: number }; // 点（円と、その下の名前）

/**
 * 線の上のテーマ名の置き場所を決める。横の位置を枠の中に収め、点（円と名前）や、先に置いたテーマ名と重なるものは hidden にする。
 * 回数の多いものから順に場所を取る。戻り値は labels と同じ順
 */
export function placeLabels(labels: EdgeLabel[], obstacles: LabelObstacle[], { width }: SimSize): { x: number; hidden: boolean }[] {
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const hit = (p: Box, q: Box) => p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1;
  const taken: Box[] = [];
  for (const o of obstacles) {
    taken.push({ x0: o.x - o.r, x1: o.x + o.r, y0: o.y - o.r, y1: o.y + o.r });
    taken.push({ x0: o.x - o.nameWidth / 2, x1: o.x + o.nameWidth / 2, y0: o.y + o.r + 3, y1: o.y + o.r + 17 });
  }
  const out = labels.map((l) => ({ x: Math.min(Math.max(l.x, l.w / 2 + 2), Math.max(l.w / 2 + 2, width - l.w / 2 - 2)), hidden: false }));
  const order = labels.map((_, i) => i).sort((i, j) => labels[j].weight - labels[i].weight || i - j);
  for (const i of order) {
    const l = labels[i];
    const box = { x0: out[i].x - l.w / 2 - 2, x1: out[i].x + l.w / 2 + 2, y0: l.y - 7, y1: l.y + 7 };
    if (taken.some((t) => hit(box, t))) out[i].hidden = true;
    else taken.push(box);
  }
  return out;
}
