import { around } from '@/lib/whiteboards/loose.mjs';
import { say } from '../words';
import type { BoardMap } from './store';

// An open whiteboard saved as a PNG (#5052): what the canvas shows, drawn again by the browser itself in an SVG picture that
// holds a copy of the nodes with the page's styles, its loaded fonts and the board's images inside it, so the letters, Arabic
// among them, are shaped as they are on the page. No library: the page is the drawing.
const scale = 2; const room = 32;
/** What one picture may measure in the browsers gtmworks runs in: each side, and all of it, in the picture's own pixels. */
const longest = 16000; const most = 120_000_000;
export type Saved = 'saved' | 'large' | 'empty' | 'failed';

export async function savePicture(map: BoardMap, frame?: string): Promise<Saved> {
 map.finish(); map.choose(null);
 const drawn = await pictureOf(map, frame); if (typeof drawn === 'string') return drawn;
 const { state } = map.get(); const own = (id: string) => String(state.things.get(id)?.data.title ?? ''); const name = (frame ? own(frame) || say('untitledFrame') : state.board.title ?? (own(state.board.root) || say('untitled'))).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 100);
 const link = document.createElement('a'); link.href = URL.createObjectURL(drawn); link.download = `${name}.png`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 60_000); return 'saved';
}

async function pictureOf(map: BoardMap, frame?: string): Promise<Blob | Exclude<Saved, 'saved'>> {
 const { nodes, shift } = map.get(); const home = document.querySelector<HTMLElement>('.wb'); const view = home?.querySelector<HTMLElement>('.react-flow__viewport'); const all = [...nodes.values()]; const one = frame ? nodes.get(frame) : undefined;
 if (!home || !view || !all.length || frame && !one) return 'empty';
 // A frame with its title over it, or everything.
 const box = one ? { x: one.x, y: one.y - 36, w: one.w, h: one.h + 36 } : around(all.map(node => node.thing.kind === 'frame' ? { ...node, y: node.y - 36, h: node.h + 36 } : node)); const by = one ? 8 : room;
 const at = { x: Math.floor(box.x - by), y: Math.floor(box.y - by), w: Math.ceil(box.w + by * 2), h: Math.ceil(box.h + by * 2) };
 if (at.w * scale > longest || at.h * scale > longest || at.w * at.h * scale * scale > most) return 'large';
 try {
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const copy = view.cloneNode(true) as HTMLElement; copy.style.transform = `translate(${-at.x - shift.x}px, ${-at.y - shift.y}px)`; copy.style.transformOrigin = '0 0';
  // What says a thing is chosen is of the page, not of the board.
  copy.querySelectorAll('.wb-corner, .wb-arrow__press, .wb-frame__edge, .wb-fold:not([data-shut])').forEach(each => each.remove()); copy.querySelectorAll('[data-chosen]').forEach(each => each.removeAttribute('data-chosen'));
  const [styles] = await Promise.all([stylesOf(), ...[...copy.querySelectorAll('img')].map(async image => { image.src = await dataOf(image.src).catch(() => ''); image.removeAttribute('loading'); })]);
  const look = getComputedStyle(home); const paper = document.createElement('div'); paper.className = 'gw'; const inside = document.createElement('div'); inside.className = 'wb'; const flow = document.createElement('div'); flow.className = 'wb-flow react-flow'; flow.dataset.ready = 'true';
  // The page's tokens as this browser works them out, whatever element of the page holds each.
  for (const name of new Set(styles.match(/--[\w-]+/g) ?? [])) { const value = look.getPropertyValue(name); if (value) paper.style.setProperty(name, value); }
  paper.setAttribute('style', `${paper.getAttribute('style') ?? ''};width:${at.w}px;height:${at.h}px;direction:${look.direction}`); inside.setAttribute('style', `width:${at.w}px;height:${at.h}px;font-family:${look.fontFamily};font-size:${look.fontSize};line-height:${look.lineHeight};letter-spacing:${look.letterSpacing}`);
  const sheet = document.createElement('style'); sheet.textContent = styles; flow.append(copy); inside.append(flow); paper.append(sheet, inside);
  const text = new XMLSerializer().serializeToString(paper); const wide = at.w * scale; const high = at.h * scale;
  const picture = new Image(); picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${high}" viewBox="0 0 ${at.w} ${at.h}"><foreignObject width="${at.w}" height="${at.h}">${text}</foreignObject></svg>`)}`;
  await picture.decode();
  const canvas = document.createElement('canvas'); canvas.width = wide; canvas.height = high; const pen = canvas.getContext('2d'); if (!pen) return 'large';
  pen.fillStyle = look.backgroundColor; pen.fillRect(0, 0, wide, high); pen.drawImage(picture, 0, 0, wide, high);
  // A browser that cannot hold one so large gives none.
  return await new Promise<Blob | 'large'>(done => canvas.toBlob(blob => done(blob ?? 'large'), 'image/png'));
 } catch (error) { console.error(error); return 'failed'; }
}
const dataOf = async (address: string) => { const response = await fetch(address); if (!response.ok) throw new Error(`${response.status}`); const file = await response.blob(); return await new Promise<string>((done, wrong) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.onerror = () => wrong(reader.error); reader.readAsDataURL(file); }); };

/** The page's rules as they hold now: those of a width or a pointer it has are kept as rules of any, and a font comes along only when the page has loaded it. */
async function stylesOf() {
 const loaded = [...document.fonts].filter(font => font.status === 'loaded'); const plain = (words: string) => words.replace(/["'\s]/g, '').toLowerCase(); const fonts: Promise<string>[] = [];
 const rulesOf = (rules: CSSRuleList, base: string): string => [...rules].map(rule => {
  if (rule instanceof CSSMediaRule) return window.matchMedia(rule.conditionText).matches ? rulesOf(rule.cssRules, base) : '';
  // The bars alone go by the board's own width, and a picture has none.
  if (rule instanceof CSSContainerRule) return '';
  if (!(rule instanceof CSSFontFaceRule)) return rule instanceof CSSImportRule && rule.styleSheet ? sheetOf(rule.styleSheet) : rule.cssText;
  const of = (name: string) => plain(rule.style.getPropertyValue(name)); const range = of('unicode-range');
  if (loaded.some(font => plain(font.family) === of('font-family') && plain(font.weight) === (of('font-weight') || 'normal') && plain(font.style) === (of('font-style') || 'normal') && (!range || plain(font.unicodeRange) === range))) {
   const address = /url\((["']?)(.*?)\1\)/.exec(rule.style.getPropertyValue('src'))?.[2];
   if (address) fonts.push(dataOf(new URL(address, base).href).then(data => rule.cssText.replace(/src:[^;]*;/, `src: url("${data}");`), () => ''));
  }
  return '';
 }).join('\n');
 const sheetOf = (sheet: CSSStyleSheet): string => { try { return rulesOf(sheet.cssRules, sheet.href ?? location.href); } catch { return ''; } };
 const all = [...document.styleSheets].map(sheetOf).join('\n'); return `${(await Promise.all(fonts)).join('\n')}\n${all}`;
}
