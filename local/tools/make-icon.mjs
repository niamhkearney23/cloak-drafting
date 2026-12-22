#!/usr/bin/env node
// Writes build/icon.png (1024x1024): the Cloak mark on a forest green tile. electron-builder turns it into the
// Windows .ico and the Mac .icns. The same shapes as the #i-logo symbol in app/index.html.
//   node tools/make-icon.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { createCanvas, Path2D } = require('@napi-rs/canvas');

const size = 1024;
const c = createCanvas(size, size);
const g = c.getContext('2d');
g.fillStyle = '#0E2A1C';
g.beginPath();
g.roundRect(0, 0, size, size, size * 0.2237);
g.fill();
// The mark is drawn in a 100 x 100 box, centred on the tile and 70% of its width.
const s = (size * 0.7) / 100;
g.translate(size * 0.15, size * 0.15);
g.scale(s, s);
g.strokeStyle = '#F2F2EE';
g.lineWidth = 17;
g.lineCap = 'butt';
g.stroke(new Path2D('M79.1 25.6A38 38 0 1 0 79.1 74.4'));
g.fillStyle = '#D4FF3A';
g.beginPath();
g.roundRect(47, 44.5, 44, 11, 1.6);
g.fill();

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build', 'icon.png');
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, c.toBuffer('image/png'));
console.log('wrote', out);
