import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { profile } from "../data/profile";
import { OG_WIDTH, OG_HEIGHT } from "./og-path";

// 共有したときに出る画像（OGP 画像。1200×630 の PNG）を、ビルド時に作る。
// ページごとの静的ファイル（/og/….png）になるので、配信に Worker は使わない。
// 文字は sharp（libvips の Pango）で描く。文字に使うのはリポジトリに置いたフォントだけ（src/og/ の BIZ UDPGothic。SIL Open Font License）。


const FONT_DIR = path.resolve("src/og");
const FONT_FILE = path.join(FONT_DIR, "BIZUDPGothic-Bold.ttf");
const FONT_NAME = "BIZ UDPGothic Bold";

// Pango が使う fontconfig に、リポジトリのフォントだけを見せる。
// 設定がないと、その環境に入っているフォントを探しに行くので、環境で見た目が変わる（macOS では描画が終わらないこともある）。
// 絶対パスが要るので、設定ファイルは一時フォルダに作る。最初に文字を描く前に指定しておく必要がある。
// フォルダ名は毎回変える（決まった名前だと、同じマシンの別の利用者が先回りして作れる）
const fcDir = mkdtempSync(path.join(tmpdir(), "og-fontconfig-"));
mkdirSync(path.join(fcDir, "cache"));
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
writeFileSync(
  path.join(fcDir, "fonts.conf"),
  `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n  <dir>${xml(FONT_DIR)}</dir>\n  <cachedir>${xml(path.join(fcDir, "cache"))}</cachedir>\n</fontconfig>\n`,
);
process.env.FONTCONFIG_FILE = path.join(fcDir, "fonts.conf");
// macOS の Pango は、既定では OS のフォント（CoreText）で描き、リポジトリのフォントを使わない。
// 本番のビルド（GitHub Actions の Ubuntu）と同じ fontconfig を使わせて、手元でも同じ画像になるようにする
process.env.PANGOCAIRO_BACKEND = "fc";

// フォントに入っている文字の一覧（cmap テーブル）。入っていない文字は「□」のような記号で描かれてしまうので、描く前に除く
const fontChars = readCmap(readFileSync(FONT_FILE));

/** TrueType / OpenType の cmap テーブルから、文字 → グリフの対応がある文字を調べる関数を作る（形式 4 と 12 に対応） */
function readCmap(font: Buffer): (codePoint: number) => boolean {
  const numTables = font.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (font.toString("latin1", rec, rec + 4) === "cmap") cmap = font.readUInt32BE(rec + 8);
  }
  if (cmap < 0) throw new Error("フォントに cmap テーブルがない");
  const ranges: [number, number][] = []; // [最初の文字, 最後の文字]
  const subtables = font.readUInt16BE(cmap + 2);
  for (let i = 0; i < subtables; i++) {
    const sub = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = font.readUInt16BE(sub);
    if (format === 12) {
      const groups = font.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g++) ranges.push([font.readUInt32BE(sub + 16 + g * 12), font.readUInt32BE(sub + 20 + g * 12)]);
    } else if (format === 4) {
      const segs = font.readUInt16BE(sub + 6) / 2;
      const ends = sub + 14;
      const starts = ends + segs * 2 + 2;
      const deltas = starts + segs * 2;
      const offsets = deltas + segs * 2;
      for (let g = 0; g < segs; g++) {
        const end = font.readUInt16BE(ends + g * 2);
        const start = font.readUInt16BE(starts + g * 2);
        const offset = font.readUInt16BE(offsets + g * 2);
        if (offset === 0) {
          ranges.push([start, end]);
          continue;
        }
        // 範囲の中に、グリフのない文字（0）が混ざることがあるので 1 文字ずつ見る
        for (let c = start; c <= end && c < 0xffff; c++) {
          if (font.readUInt16BE(offsets + g * 2 + offset + (c - start) * 2) !== 0) ranges.push([c, c]);
        }
      }
    }
  }
  if (ranges.length === 0) throw new Error("フォントの cmap テーブルを読めない");
  return (cp) => ranges.some(([a, b]) => cp >= a && cp <= b);
}

const WORD_JOINER = "\u2060"; // 「ここで改行しない」印。幅のない文字で、フォントになくても何も描かれない

/** フォントにない文字を除く（絵文字など）。除いた文字はビルドのログに出す */
function drawable(s: string): string {
  const missing = new Set<string>();
  const out = [...s.normalize("NFC")]
    .filter((ch) => {
      if (ch === WORD_JOINER || /\s/.test(ch) || fontChars(ch.codePointAt(0)!)) return true;
      missing.add(ch);
      return false;
    })
    .join("");
  if (missing.size) console.warn(`[og] フォントにない文字を除いて描きます: ${[...missing].join(" ")}（${s}）`);
  return out.replace(/\s+/g, " ").trim();
}

const PAD = 80; // 左右と上下の余白
const BAR = 16; // 左端の帯の幅
const COLOR = { bg: "#0f172a", accent: "#38bdf8", title: "#f8fafc", muted: "#94a3b8" }; // favicon と同じ配色

// 単語の途中で改行されないように、日本語の単語の文字の間に「改行しない」印（U+2060）を入れる。
// 長い語（9 文字以上）は、1 行に収まらなくなるのを避けるため、そのままにする。
// 漢字とその直後のひらがな（「動かし」の送りがな、「前に」の助詞）の間でも改行しない
const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
const JA = /[\u3040-\u30ff\u3400-\u9fff]/;
const keepWords = (s: string) =>
  [...segmenter.segment(s)]
    .map(({ segment }) => {
      const chars = [...segment];
      return JA.test(segment) && chars.length <= 8 ? chars.join(WORD_JOINER) : segment;
    })
    .join("")
    .replace(/([\u3400-\u9fff])(?=[\u3040-\u309f])/g, `$1${WORD_JOINER}`);

type Rendered = { data: Buffer; width: number; height: number };

/** 文字を透明な背景の画像にする。文字列は Pango のマークアップとして解釈されるので、必ずエスケープして渡す */
async function text(s: string, size: number, color: string, opts: { width?: number; height?: number; spacing?: number } = {}): Promise<Rendered> {
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${color}" size="${size}pt">${xml(drawable(s))}</span>`,
      font: FONT_NAME,
      fontfile: FONT_FILE,
      rgba: true,
      wrap: "word-char",
      // height を渡すと、その枠に収まる大きさに自動で縮む（dpi は指定できない）
      ...(opts.height ? {} : { dpi: 72 }),
      ...opts,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** 枠の高さに収まる、いちばん大きい文字で題を描く */
async function fitTitle(s: string, maxHeight: number): Promise<Rendered> {
  const width = OG_WIDTH - PAD * 2;
  const str = keepWords(s);
  for (const size of [64, 56, 50, 44, 38]) {
    const r = await text(str, size, COLOR.title, { width, spacing: Math.round(size * 0.35) });
    if (r.width <= width && r.height <= maxHeight) return r;
  }
  return text(str, 38, COLOR.title, { width, height: maxHeight, spacing: 13 });
}

export type OgImage = { label: string; title: string; sub?: string };

/** label（種類）・title（題）・sub（補足。任意）から画像を作る */
export async function renderOgImage({ label, title, sub }: OgImage, site: URL): Promise<Buffer> {
  const labelImg = await text(label, 28, COLOR.accent);
  const footImg = await text(`${profile.name} ・ ${site.host}`, 26, COLOR.muted);
  const subImg = sub ? await text(sub, 30, COLOR.muted, { width: OG_WIDTH - PAD * 2 }) : null;

  // 題と補足は、種類（上）と著者名（下）の間の中央に置く
  const areaTop = 70 + labelImg.height + 36;
  const footTop = OG_HEIGHT - 70 - footImg.height;
  const area = footTop - 36 - areaTop;
  const subHeight = subImg ? subImg.height + 32 : 0;
  const titleImg = await fitTitle(title, area - subHeight);
  const titleTop = areaTop + Math.max(0, Math.round((area - titleImg.height - subHeight) / 2));

  const bar = await sharp({ create: { width: BAR, height: OG_HEIGHT, channels: 4, background: COLOR.accent } }).png().toBuffer();
  return sharp({ create: { width: OG_WIDTH, height: OG_HEIGHT, channels: 4, background: COLOR.bg } })
    .composite([
      { input: bar, left: 0, top: 0 },
      { input: labelImg.data, left: PAD, top: 70 },
      { input: titleImg.data, left: PAD, top: titleTop },
      ...(subImg ? [{ input: subImg.data, left: PAD, top: titleTop + titleImg.height + 32 }] : []),
      { input: footImg.data, left: PAD, top: footTop },
    ])
    .png({ compressionLevel: 9, palette: true })
    .toBuffer();
}

/** 種類も題もないページ（トップ・一覧・問い合わせなど）に使う画像 */
export const defaultOgImage = (): OgImage => ({
  label: profile.title,
  title: profile.name,
  sub: profile.topics.join(" ・ "),
});
