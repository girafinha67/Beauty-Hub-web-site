'use strict';
/* Validação estrutural e remoção de metadados (EXIF/GPS, XMP, textos) de JPG, PNG e WebP, sem dependências.
   - Retorna { ext, buf } com a imagem limpa, ou null se a estrutura estiver inválida/corrompida.
   - Não decodifica os pixels: conferência completa (decodificar e recodificar) exige biblioteca nativa (ex.: sharp) e fica para a etapa de armazenamento externo.
   - O JPEG mantém só a orientação do EXIF (sem ela, fotos de celular apareceriam deitadas). */

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function kind(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.subarray(0, 8).equals(PNG_SIG)) return 'png';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/* ---------- JPEG ---------- */
function exifOrientation(seg) { // seg = conteúdo do APP1 (começa em "Exif\0\0")
  try {
    if (seg.length < 14 || seg.toString('latin1', 0, 4) !== 'Exif') return 0;
    const t = seg.subarray(6), le = t.toString('latin1', 0, 2) === 'II';
    if (!le && t.toString('latin1', 0, 2) !== 'MM') return 0;
    const u16 = o => le ? t.readUInt16LE(o) : t.readUInt16BE(o), u32 = o => le ? t.readUInt32LE(o) : t.readUInt32BE(o);
    if (u16(2) !== 42) return 0;
    const ifd = u32(4), n = u16(ifd);
    for (let i = 0; i < n && i < 64; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 2 && v <= 8 ? v : 0; }
    }
  } catch { /* EXIF ilegível: ignora */ }
  return 0;
}
function minimalExif(orientation) {
  const b = Buffer.alloc(36);
  b.writeUInt16BE(0xffe1, 0); b.writeUInt16BE(34, 2); b.write('Exif\0\0', 4, 'latin1');
  b.write('MM', 10, 'latin1'); b.writeUInt16BE(42, 12); b.writeUInt32BE(8, 14);
  b.writeUInt16BE(1, 18); b.writeUInt16BE(0x0112, 20); b.writeUInt16BE(3, 22); b.writeUInt32BE(1, 24); b.writeUInt16BE(orientation, 28);
  return b;
}
function cleanJpeg(b) {
  const out = []; let pos = 2, orient = 0, insertAt = 0, sawSos = false;
  while (pos + 4 <= b.length) {
    if (b[pos] !== 0xff) return null;
    const m = b[pos + 1];
    if (m === 0xff) { pos++; continue; }
    if (m === 0xd9) return null; // EOI antes dos dados da imagem
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { out.push(b.subarray(pos, pos + 2)); pos += 2; continue; }
    const len = b.readUInt16BE(pos + 2);
    if (len < 2 || pos + 2 + len > b.length) return null;
    const seg = b.subarray(pos, pos + 2 + len);
    if (m === 0xda) { out.push(b.subarray(pos)); sawSos = true; break; } // dados da imagem até o fim do arquivo
    if (m === 0xe1) { const o = exifOrientation(seg.subarray(4)); if (o) orient = o; }
    else if (m === 0xfe || (m >= 0xe3 && m <= 0xed) || m === 0xef) { /* comentário, APP3-13, APP15: descarta */ }
    else { out.push(seg); if (m === 0xe0 && !insertAt) insertAt = out.length; }
    pos += 2 + len;
  }
  if (!sawSos) return null;
  if (orient) out.splice(insertAt, 0, minimalExif(orient));
  return Buffer.concat([b.subarray(0, 2), ...out]);
}

/* ---------- PNG ---------- */
const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
function cleanPng(b) {
  const out = [PNG_SIG]; let pos = 8, first = true, sawEnd = false;
  while (pos + 12 <= b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('latin1', pos + 4, pos + 8), end = pos + 12 + len;
    if (end > b.length) return null;
    if (first && (type !== 'IHDR' || len !== 13)) return null;
    first = false;
    if (!PNG_DROP.has(type)) out.push(b.subarray(pos, end));
    pos = end;
    if (type === 'IEND') { sawEnd = true; break; }
  }
  return sawEnd ? Buffer.concat(out) : null;
}

/* ---------- WebP ---------- */
function cleanWebp(b) {
  const riff = b.readUInt32LE(4) + 8;
  if (riff > b.length || riff < 20) return null;
  const chunks = []; let pos = 12, vp8x = -1, hasImage = false;
  while (pos + 8 <= riff) {
    const type = b.toString('latin1', pos, pos + 4), len = b.readUInt32LE(pos + 4), end = pos + 8 + len + (len & 1);
    if (end > riff) return null;
    if (type === 'VP8X') vp8x = chunks.length;
    if (type === 'VP8 ' || type === 'VP8L' || type === 'ANMF') hasImage = true;
    if (type !== 'EXIF' && type !== 'XMP ') chunks.push(Buffer.from(b.subarray(pos, end)));
    pos = end;
  }
  if (!hasImage) return null;
  if (vp8x >= 0 && chunks[vp8x].length > 8) chunks[vp8x][8] &= ~0x0c; // zera as flags de EXIF e XMP
  const body = Buffer.concat(chunks), head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(4 + body.length, 4); head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

function sanitize(buf) {
  const ext = kind(buf);
  if (!ext) return { error: 'format' };
  let clean = null;
  try { clean = ext === 'jpg' ? cleanJpeg(buf) : ext === 'png' ? cleanPng(buf) : cleanWebp(buf); } catch { clean = null; }
  return clean ? { ext, buf: clean } : { error: 'invalid' };
}

/* ---------- Otimização com sharp (pacote opcional) ----------
   Decodifica os pixels de verdade (imagem corrompida ou "bomba" é rejeitada), corrige a orientação, remove todos os metadados,
   limita o lado maior e recomprime em WebP. Sem o pacote, devolve null e o chamador usa só a limpeza estrutural acima. */
const cfg = require('./config');
let sharp;
function loadSharp() {
  if (sharp !== undefined) return sharp;
  try { sharp = require('sharp'); sharp.cache(false); sharp.concurrency(1); } catch { sharp = null; }
  return sharp;
}
let busy = 0; const queue = [];
const slot = () => new Promise(res => { if (busy < cfg.imageConcurrency) { busy++; res(); } else queue.push(res); });
const free = () => { const n = queue.shift(); if (n) n(); else busy--; };
const MAX_PIXELS = 40e6;

/* Tamanho (lado maior, em px) e qualidade por uso. Sem "kind", vale IMAGE_MAX_PX / IMAGE_QUALITY. */
const PRESETS = { avatar: { px: 400, q: 78 }, banner: { px: 1600, q: 78 }, gallery: { px: 1280, q: 75 }, post: { px: 1280, q: 75 } };
const preset = kind => PRESETS[kind] || { px: cfg.imageMaxPx, q: cfg.imageQuality };

async function optimize(buf, kind) {
  const { px, q } = preset(kind);
  const S = loadSharp(); if (!S) return null;
  await slot();
  try {
    const img = S(buf, { limitInputPixels: MAX_PIXELS, failOn: 'error', animated: false });
    const m = await img.metadata();
    if (!m.width || !m.height) return { error: 'invalid' };
    const out = await img.rotate().resize({ width: px, height: px, fit: 'inside', withoutEnlargement: true }).webp({ quality: q, effort: 4 }).toBuffer();
    return { ext: 'webp', buf: out, width: m.width, height: m.height };
  } catch (e) { return { error: /pixel limit|exceeds/i.test(String(e.message)) ? 'toolarge' : 'invalid' }; }
  finally { free(); }
}
module.exports = { sanitize, kind, optimize, preset, hasSharp: () => !!loadSharp() };
