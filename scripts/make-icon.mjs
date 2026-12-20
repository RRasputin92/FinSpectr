/* ============================================================================
   ФинСпектр · иконка приложения без внешних зависимостей
   ----------------------------------------------------------------------------
   Знак собирается кодом из палитры приложения: тёмная плитка, три восходящих
   столбца с вертикальным градиентом и «спектральная» линия-основание (имя
   FIN-SPECTR). Сглаживание — сверхсэмплинг 4×4. Каждый размер пишется
   отдельной DIB-записью .ico — такой формат понимают все версии Windows.

   npm run icon — записать dist/installer/FinSpectr.ico и корневой
   FinSpectr.ico (иконка dev-окна Electron, см. electron/main.js)
   ========================================================================== */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/* Палитра — из src/styles.css (тёмная тема). */
const BG_TOP = [13, 20, 38];     // верх плитки: чуть светлее фона
const BG = [8, 13, 26];          // --ink-900: низ плитки и приглушение столбцов
const ACCENTS = [
  [34, 211, 238],                // --cyan
  [168, 230, 58],                // --lime
  [167, 139, 250]                // --violet
];

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = t => Math.max(0, Math.min(1, t));

/** Цвет спектральной линии по позиции t 0…1: cyan → lime → violet. */
function spectrum(t) {
  const [p, q, k] = t < 0.5 ? [ACCENTS[0], ACCENTS[1], t * 2]
                            : [ACCENTS[1], ACCENTS[2], (t - 0.5) * 2];
  return [lerp(p[0], q[0], k), lerp(p[1], q[1], k), lerp(p[2], q[2], k)];
}

/* Внутри прямоугольника со скруглением r. Координаты нормализованы в 0…1. */
function inRoundRect(u, v, x0, y0, x1, y1, r) {
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  const dx = u - cx, dy = v - cy;
  return dx * dx + dy * dy <= r * r;
}

/* Цвет одной точки знака: RGBA, alpha 0 — прозрачный угол фона. */
function sample(u, v) {
  if (!inRoundRect(u, v, 0.02, 0.02, 0.98, 0.98, 0.20)) return [0, 0, 0, 0];
  // Фон: вертикальный градиент и мягкое свечение за столбцами
  let r = lerp(BG_TOP[0], BG[0], clamp01(v));
  let g = lerp(BG_TOP[1], BG[1], clamp01(v));
  let b = lerp(BG_TOP[2], BG[2], clamp01(v));
  const gx = u - 0.5, gy = v - 0.62;
  const glow = clamp01(1 - Math.sqrt(gx * gx + gy * gy) / 0.5);
  const gk = glow * glow * 0.10;
  r = lerp(r, ACCENTS[0][0], gk); g = lerp(g, ACCENTS[0][1], gk); b = lerp(b, ACCENTS[0][2], gk);
  // Спектральная линия-основание — имя приложения
  if (inRoundRect(u, v, 0.17, 0.755, 0.83, 0.79, 0.018)) {
    const c = spectrum(clamp01((u - 0.17) / 0.66));
    return [c[0], c[1], c[2], 255];
  }
  // Столбцы роста: вертикальный градиент от приглушённого низа к яркому верху
  const cols = [[0.20, 0.335], [0.40, 0.535], [0.60, 0.735]];
  const tops = [0.555, 0.445, 0.335];
  for (let i = 0; i < 3; i++) {
    if (inRoundRect(u, v, cols[i][0], tops[i], cols[i][1], 0.74, 0.028)) {
      const k = Math.pow(clamp01((0.74 - v) / (0.74 - tops[i])), 0.8);
      return [
        lerp(lerp(BG[0], ACCENTS[i][0], 0.38), ACCENTS[i][0], k),
        lerp(lerp(BG[1], ACCENTS[i][1], 0.38), ACCENTS[i][1], k),
        lerp(lerp(BG[2], ACCENTS[i][2], 0.38), ACCENTS[i][2], k),
        255
      ];
    }
  }
  return [r, g, b, 255];
}

/* Пиксели RGBA построчно сверху вниз. */
export function renderIcon(size) {
  const SS = 4, n = SS * SS;
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size);
          r += c[0]; g += c[1]; b += c[2]; a += c[3];
        }
      }
      const i = (y * size + x) * 4;
      px[i] = Math.round(r / n);
      px[i + 1] = Math.round(g / n);
      px[i + 2] = Math.round(b / n);
      px[i + 3] = Math.round(a / n);
    }
  }
  return px;
}

/* DIB-запись ICO: BITMAPINFOHEADER, BGRA снизу вверх и пустая AND-маска. */
function dib(px, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);          // высота = XOR + AND
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);               // BI_RGB
  header.writeUInt32LE(size * size * 4, 20);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 4;
    for (let x = 0; x < size; x++) {
      const s = srcRow + x * 4, d = (y * size + x) * 4;
      pixels[d] = px[s + 2];
      pixels[d + 1] = px[s + 1];
      pixels[d + 2] = px[s];
      pixels[d + 3] = px[s + 3];
    }
  }
  const maskRow = Math.ceil(size / 32) * 4;
  return Buffer.concat([header, pixels, Buffer.alloc(maskRow * size)]);
}

export function buildIcon(sizes) {
  const list = sizes || [16, 24, 32, 48, 64, 128, 256];
  const images = list.map(s => dib(renderIcon(s), s));
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(list.length, 4);
  const dir = Buffer.alloc(16 * list.length);
  let offset = 6 + dir.length;
  list.forEach(function (size, i) {
    const p = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, p);
    dir.writeUInt8(size >= 256 ? 0 : size, p + 1);
    dir.writeUInt8(0, p + 2);
    dir.writeUInt8(0, p + 3);
    dir.writeUInt16LE(1, p + 4);
    dir.writeUInt16LE(32, p + 6);
    dir.writeUInt32LE(images[i].length, p + 8);
    dir.writeUInt32LE(offset, p + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, dir].concat(images));
}

export function writeIcon(file) {
  mkdirSync(dirname(file), { recursive: true });
  const buf = buildIcon();
  writeFileSync(file, buf);
  return buf.length;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const target = resolve(ROOT, process.argv[2] || 'dist/installer/FinSpectr.ico');
  const size = writeIcon(target);
  console.log('✓ иконка собрана: ' + target + ' (' + size + ' байт)');
  // Корневой FinSpectr.ico — знак dev-окна Electron (electron/main.js ждёт его в корне)
  const dev = resolve(ROOT, 'FinSpectr.ico');
  if (target !== dev) {
    writeIcon(dev);
    console.log('✓ dev-иконка: ' + dev);
  }
}
