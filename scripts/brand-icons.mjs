// Draws every icon file from one definition: npm run brand:icons
import { writeFileSync } from "node:fs";
import sharp from "sharp";

// The same shapes as src/components/brand.tsx, a little lighter at night so it shows on the dark tile.
const shape = (d, c) => `<path d="${d}" fill="${c}" stroke="${c}"/>`;
const mark = shape("M14.2 7.5H25A16.5 16.5 0 0 1 41.26 21.2H24.83Z", "#a594ff") + shape("M41.26 26.8A16.5 16.5 0 0 1 25 40.5H14.2L24.83 26.8Z", "#6a47ff") + shape("M6.5 11.5 17.5 24 6.5 36.5Z", "#22d3ee");
const svg = (radius, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="${radius}" fill="#0b1024"/><g transform="translate(24 24) scale(${scale}) translate(-23.9 -24)" stroke-width="3" stroke-linejoin="round">${mark}</g></svg>`;
const png = (source, size) => sharp(Buffer.from(source), { density: 1200 }).resize(size, size).png().toBuffer();

const tile = svg(11, 0.78);
writeFileSync("src/app/icon.svg", tile);
writeFileSync("src/app/apple-icon.png", await png(svg(0, 0.68), 180)); // iOS rounds the corners itself
for (const size of [192, 512]) writeFileSync(`public/icon-${size}.png`, await png(tile, size));
writeFileSync("public/icon-maskable.png", await png(svg(0, 0.56), 512)); // Android crops to its own shape

// favicon.ico holding PNGs: a 6-byte header, 16 bytes per image, then the images.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map(s => png(svg(9, 0.94), s)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(s, at); head.writeUInt8(s, at + 1);
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(images[i].length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([head, ...images]));
console.log("Icons written.");
