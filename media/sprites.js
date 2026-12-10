// Pixel HQ: procedural pixel-art sprites (characters, furniture, icons).
// Everything is drawn with rectangles on small offscreen canvases, then given a
// 1px dark outline automatically, and cached.
(function () {
  'use strict';

  const OUTLINE = '#1d1b2b';
  const EYE = '#24202e';

  const PALETTES = [
    { name: 'Ada', skin: '#f3cfa6', hair: '#6b3f26', style: 'bun', shirt: '#4f86f7', pants: '#33405a', shoes: '#2a2a33', accent: '#ffd45c' },
    { name: 'Ben', skin: '#e3ae80', hair: '#2b2118', style: 'short', shirt: '#e5584f', pants: '#2f3a4c', shoes: '#3b2a20', accent: '#ffffff' },
    { name: 'Cleo', skin: '#8e5a3b', hair: '#1d1512', style: 'curly', shirt: '#f2a33c', pants: '#3a3550', shoes: '#22222a', accent: '#fff3c4' },
    { name: 'Dev', skin: '#c88c5f', hair: '#17171c', style: 'spiky', shirt: '#36b979', pants: '#2b2f3a', shoes: '#1f1f25', accent: '#d9fbe8' },
    { name: 'Eve', skin: '#f6d6ba', hair: '#ece6da', style: 'long', shirt: '#a56ee8', pants: '#3c3350', shoes: '#2a2533', accent: '#efe4ff' },
    { name: 'Finn', skin: '#f1c49c', hair: '#c7592c', style: 'cap', shirt: '#2fb3c4', pants: '#38404f', shoes: '#26262c', accent: '#e8474c' },
    { name: 'Gus', skin: '#5f3b27', hair: '#100d0b', style: 'buzz', shirt: '#e9edf2', pants: '#2c3e57', shoes: '#1c1c22', accent: '#d64545', tie: true },
    { name: 'Hana', skin: '#f4d3b1', hair: '#24202f', style: 'ponytail', shirt: '#ee6fa0', pants: '#40354a', shoes: '#2b2530', accent: '#ffe0ec' },
  ];

  // ------------------------------------------------------------------ colour helpers

  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  /** amt > 0 lightens toward white, < 0 darkens toward black. */
  function shade(hex, amt) {
    const [r, g, b] = hexToRgb(hex);
    if (amt >= 0) return rgbToHex(r + (255 - r) * amt, g + (255 - g) * amt, b + (255 - b) * amt);
    return rgbToHex(r * (1 + amt), g * (1 + amt), b * (1 + amt));
  }
  function mix(a, b, t) {
    const x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
  }

  // ------------------------------------------------------------------ canvas helpers

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  /** Paint OUTLINE on every transparent pixel that touches an opaque one. */
  function outline(canvas, color) {
    const g = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    const img = g.getImageData(0, 0, w, h);
    const d = img.data;
    const [r, gg, b] = hexToRgb(color || OUTLINE);
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 40;
    const mark = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (d[(y * w + x) * 4 + 3] > 40) continue;
        if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) mark.push((y * w + x) * 4);
      }
    }
    for (const i of mark) {
      d[i] = r;
      d[i + 1] = gg;
      d[i + 2] = b;
      d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return canvas;
  }

  function flipped(src) {
    const c = makeCanvas(src.width, src.height);
    const g = c.getContext('2d');
    g.translate(src.width, 0);
    g.scale(-1, 1);
    g.drawImage(src, 0, 0);
    return c;
  }

  /** Build a sprite: draw(R) paints with R(x, y, w, h, colour) inside a 1px margin, then outline. */
  function build(w, h, draw, outlineColor) {
    const c = makeCanvas(w + 2, h + 2);
    const g = c.getContext('2d');
    const R = (x, y, ww, hh, col) => {
      g.fillStyle = col;
      g.fillRect(x + 1, y + 1, ww, hh);
    };
    draw(R, g);
    if (outlineColor !== null) outline(c, outlineColor);
    return c;
  }

  // ------------------------------------------------------------------ characters
  // Logical character box: 16 x 24 (sprite canvas 18 x 26 incl. outline margin).
  // Feet at the bottom centre: (8, 24) in logical coords.

  function hairFront(R, p) {
    const H = p.hair, Hl = shade(p.hair, 0.22);
    switch (p.style) {
      case 'bun':
        R(6, 0, 4, 2, H);
        R(4, 1, 8, 1, H);
        R(3, 2, 10, 2, H);
        R(3, 4, 4, 1, H);
        R(9, 4, 4, 1, H);
        R(3, 5, 1, 3, H);
        R(12, 5, 1, 3, H);
        R(7, 0, 2, 1, Hl);
        break;
      case 'long':
        R(4, 1, 8, 1, H);
        R(3, 2, 10, 2, H);
        R(3, 4, 10, 1, H);
        R(2, 3, 2, 11, H);
        R(12, 3, 2, 11, H);
        R(5, 2, 3, 1, Hl);
        break;
      case 'curly':
        R(3, 0, 10, 1, H);
        R(2, 1, 12, 4, H);
        R(1, 2, 1, 6, H);
        R(14, 2, 1, 6, H);
        R(2, 5, 2, 4, H);
        R(12, 5, 2, 4, H);
        R(4, 1, 2, 1, Hl);
        R(9, 2, 2, 1, Hl);
        R(6, 3, 1, 1, Hl);
        break;
      case 'spiky':
        R(3, 1, 2, 1, H);
        R(6, 0, 2, 2, H);
        R(9, 1, 2, 1, H);
        R(11, 0, 2, 2, H);
        R(3, 2, 10, 2, H);
        R(3, 4, 3, 1, H);
        R(7, 4, 2, 1, H);
        R(10, 4, 3, 1, H);
        R(3, 5, 1, 2, H);
        R(12, 5, 1, 2, H);
        R(7, 2, 2, 1, Hl);
        break;
      case 'cap': {
        const C = p.accent;
        R(4, 1, 8, 1, C);
        R(3, 2, 10, 2, C);
        R(2, 4, 12, 1, shade(C, -0.3));
        R(7, 2, 2, 1, shade(C, 0.45));
        R(3, 5, 1, 2, H);
        R(12, 5, 1, 2, H);
        break;
      }
      case 'buzz':
        R(4, 2, 8, 1, H);
        R(3, 3, 10, 1, H);
        R(3, 4, 1, 2, H);
        R(12, 4, 1, 2, H);
        break;
      case 'ponytail':
        R(4, 1, 8, 1, H);
        R(3, 2, 10, 2, H);
        R(3, 4, 5, 1, H);
        R(10, 4, 3, 1, H);
        R(3, 5, 1, 3, H);
        R(12, 5, 1, 3, H);
        R(13, 3, 2, 2, H);
        R(5, 2, 2, 1, Hl);
        break;
      default: // short
        R(4, 1, 8, 1, H);
        R(3, 2, 10, 2, H);
        R(3, 4, 4, 1, H);
        R(8, 4, 5, 1, H);
        R(3, 5, 1, 2, H);
        R(12, 5, 1, 2, H);
        R(5, 2, 3, 1, Hl);
    }
  }

  function hairBack(R, p) {
    const H = p.hair, Hs = shade(p.hair, -0.18), Hl = shade(p.hair, 0.2);
    switch (p.style) {
      case 'cap': {
        const C = p.accent;
        R(4, 1, 8, 1, C);
        R(3, 2, 10, 3, C);
        R(3, 5, 10, 5, H);
        R(6, 4, 4, 1, shade(C, -0.3));
        return;
      }
      case 'long':
        R(4, 1, 8, 1, H);
        R(3, 2, 10, 10, H);
        R(2, 3, 12, 11, H);
        R(4, 12, 8, 2, Hs);
        R(5, 2, 3, 1, Hl);
        return;
      case 'curly':
        R(3, 0, 10, 1, H);
        R(2, 1, 12, 9, H);
        R(1, 2, 14, 6, H);
        R(4, 2, 2, 1, Hl);
        R(9, 4, 2, 1, Hl);
        return;
      default:
        R(4, 1, 8, 1, H);
        R(3, 2, 10, 8, H);
        if (p.style === 'buzz') R(3, 2, 10, 8, shade(H, 0.1));
        R(5, 2, 3, 1, Hl);
        if (p.style === 'bun') R(6, 0, 4, 3, Hs);
        if (p.style === 'ponytail') {
          R(6, 9, 4, 2, Hs);
          R(7, 11, 2, 4, H);
        }
    }
  }

  function hairSide(R, p) {
    const H = p.hair, Hl = shade(p.hair, 0.22);
    switch (p.style) {
      case 'cap': {
        const C = p.accent;
        R(5, 1, 7, 1, C);
        R(4, 2, 9, 2, C);
        R(10, 4, 5, 1, shade(C, -0.3));
        R(4, 4, 3, 4, H);
        return;
      }
      case 'curly':
        R(4, 0, 8, 1, H);
        R(3, 1, 10, 4, H);
        R(2, 3, 5, 6, H);
        R(5, 1, 2, 1, Hl);
        return;
      case 'buzz':
        R(5, 2, 7, 1, H);
        R(4, 3, 8, 1, H);
        R(4, 4, 3, 3, H);
        return;
      default:
        R(5, 1, 7, 1, H);
        R(4, 2, 9, 2, H);
        R(4, 4, 4, 4, H);
        R(4, 8, 2, 2, H);
        R(10, 4, 3, 1, H);
        R(7, 2, 2, 1, Hl);
        if (p.style === 'long') R(3, 4, 3, 10, H);
        if (p.style === 'bun') R(3, 0, 4, 3, H);
        if (p.style === 'ponytail') {
          R(2, 4, 2, 2, H);
          R(1, 5, 2, 6, H);
        }
        if (p.style === 'spiky') {
          R(5, 0, 2, 1, H);
          R(8, 0, 2, 1, H);
          R(3, 2, 1, 2, H);
        }
    }
  }

  function face(R, p, eyes) {
    R(3, 3, 10, 9, p.skin);
    const ey = eyes === 'down' ? 8 : 7;
    if (eyes === 'blink' || eyes === 'yawn') {
      R(5, 8, 1, 1, EYE);
      R(10, 8, 1, 1, EYE);
    } else {
      R(5, ey, 1, 2, EYE);
      R(10, ey, 1, 2, EYE);
    }
    const blush = mix(p.skin, '#ff6b7a', 0.35);
    R(4, 10, 1, 1, blush);
    R(11, 10, 1, 1, blush);
    if (eyes === 'yawn') R(7, 9, 2, 3, '#6b2b2b'); // wide open mouth: the context window is nearly full
    else R(7, 10, 2, 1, shade(p.skin, -0.3));
  }

  function torsoFront(R, p) {
    R(4, 12, 8, 6, p.shirt);
    R(4, 17, 8, 1, shade(p.shirt, -0.2));
    R(7, 12, 2, 1, p.skin);
    if (p.tie) {
      R(7, 13, 2, 1, p.accent);
      R(7, 14, 2, 3, shade(p.accent, -0.15));
    } else {
      R(6, 12, 1, 1, shade(p.shirt, 0.3));
      R(9, 12, 1, 1, shade(p.shirt, 0.3));
    }
  }

  function drawFront(R, p, v) {
    const f = v.frame | 0;
    // legs
    if (v.pose === 'sofa') {
      R(4, 18, 8, 2, p.pants);
      R(4, 20, 3, 2, p.shoes);
      R(9, 20, 3, 2, p.shoes);
    } else if (v.pose === 'sit') {
      R(4, 18, 8, 3, p.pants);
    } else {
      const lUp = v.pose === 'walk' && f === 1;
      const rUp = v.pose === 'walk' && f === 3;
      R(4, 18, 8, 1, p.pants);
      R(4, 19, 3, lUp ? 2 : 3, p.pants);
      R(4, lUp ? 21 : 22, 3, 2, p.shoes);
      R(9, 19, 3, rUp ? 2 : 3, p.pants);
      R(9, rUp ? 21 : 22, 3, 2, p.shoes);
    }
    torsoFront(R, p);
    // arms
    const S = p.shirt, K = p.skin;
    // Seated poses keep the hands at rows 12-17: the desk hides everything below row 17.
    if (v.arms === 'typeA' || v.arms === 'typeB') {
      const a = v.arms === 'typeA';
      R(2, 12, 2, 3, S);
      R(12, 12, 2, 3, S);
      R(3, a ? 15 : 16, 2, 2, K);
      R(11, a ? 16 : 15, 2, 2, K);
    } else if (v.arms === 'rest') {
      R(2, 12, 2, 3, S);
      R(12, 12, 2, 3, S);
      R(3, 16, 2, 2, K);
      R(11, 16, 2, 2, K);
    } else if (v.arms === 'folder' || v.arms === 'manual') {
      R(2, 12, 2, 3, S); // the folder itself is drawn after the face, below
      R(12, 12, 2, 3, S);
    } else if (v.arms === 'read') {
      R(2, 12, 2, 3, S);
      R(12, 12, 2, 3, S);
      R(4, 12, 8, 5, '#f5f1e6');
      R(5, 13, 5, 1, '#a9b4c9');
      R(5, 15, 6, 1, '#a9b4c9');
      R(3, 14, 2, 2, K);
      R(11, 14, 2, 2, K);
    } else if (v.arms === 'wave') {
      R(2, 12, 2, 4, S);
      R(2, 16, 2, 2, K);
      R(12, 8, 2, 4, S);
      R(12, 6, 2, 2, K);
    } else {
      const lUp = v.pose === 'walk' && f === 3;
      const rUp = v.pose === 'walk' && f === 1;
      R(2, 12, 2, lUp ? 3 : 4, S);
      R(2, lUp ? 15 : 16, 2, 2, K);
      R(12, 12, 2, rUp ? 3 : 4, S);
      R(12, rUp ? 15 : 16, 2, 2, K);
    }
    face(R, p, v.eyes);
    hairFront(R, p);
    if (v.arms === 'folder' || v.arms === 'manual') {
      // A rule folder (manila) or skill manual (gold, with a star) held up to the chin, above any desk edge.
      const folder = v.arms === 'folder';
      R(3, 9, 10, 7, folder ? '#d9a94e' : '#e0a92a');
      R(4, 10, 8, 5, folder ? '#f2d184' : '#ffd166');
      if (folder) {
        R(3, 8, 4, 1, '#d9a94e'); // tab
        R(5, 11, 6, 1, '#b8893a');
        R(5, 13, 5, 1, '#b8893a');
      } else {
        R(7, 10, 2, 4, '#fff6d6');
        R(6, 11, 4, 1, '#fff6d6');
      }
      R(2, 12, 2, 3, K);
      R(12, 12, 2, 3, K);
    }
  }

  function drawBack(R, p, v) {
    const f = v.frame | 0;
    if (v.pose === 'sit' || v.pose === 'sofa') {
      R(4, 18, 8, 3, p.pants);
    } else {
      const lUp = v.pose === 'walk' && f === 1;
      const rUp = v.pose === 'walk' && f === 3;
      R(4, 18, 8, 1, p.pants);
      R(4, 19, 3, lUp ? 2 : 3, p.pants);
      R(4, lUp ? 21 : 22, 3, 2, p.shoes);
      R(9, 19, 3, rUp ? 2 : 3, p.pants);
      R(9, rUp ? 21 : 22, 3, 2, p.shoes);
    }
    R(4, 12, 8, 6, p.shirt);
    R(4, 17, 8, 1, shade(p.shirt, -0.2));
    R(4, 12, 8, 1, shade(p.shirt, -0.1));
    if (['typeA', 'typeB', 'rest', 'read', 'folder', 'manual'].includes(v.arms)) {
      // Seated at a table, seen from behind: forearms reach forward, elbows twitch while typing.
      const a = v.arms === 'typeA';
      const b = v.arms === 'typeB';
      R(2, 12, 2, 3, p.shirt);
      R(12, 12, 2, 3, p.shirt);
      R(2, a ? 14 : 15, 2, 1, shade(p.shirt, -0.15));
      R(12, b ? 14 : 15, 2, 1, shade(p.shirt, -0.15));
    } else if (v.arms === 'wave') {
      R(2, 12, 2, 4, p.shirt);
      R(2, 16, 2, 2, p.skin);
      R(12, 8, 2, 4, p.shirt);
      R(12, 6, 2, 2, p.skin);
    } else {
      const lUp = v.pose === 'walk' && f === 3;
      const rUp = v.pose === 'walk' && f === 1;
      R(2, 12, 2, lUp ? 3 : 4, p.shirt);
      R(2, lUp ? 15 : 16, 2, 2, p.skin);
      R(12, 12, 2, rUp ? 3 : 4, p.shirt);
      R(12, rUp ? 15 : 16, 2, 2, p.skin);
    }
    R(3, 3, 10, 9, p.skin); // neck/ears show at edges
    R(2, 7, 1, 2, p.skin);
    R(13, 7, 1, 2, p.skin);
    hairBack(R, p);
  }

  function drawSide(R, p, v) {
    const f = v.frame | 0;
    const stride = v.pose === 'walk' && (f === 1 || f === 3);
    if (v.pose === 'sit' || v.pose === 'sofa') {
      // seated, knees forward
      R(5, 17, 7, 2, p.pants);
      R(10, 19, 2, 2, p.pants);
      R(10, 21, 4, 2, p.shoes);
    } else if (stride) {
      const near = f === 1;
      R(5, 18, 2, 4, near ? shade(p.pants, -0.18) : p.pants);
      R(4, 22, 3, 2, shade(p.shoes, -0.1));
      R(8, 18, 2, 4, near ? p.pants : shade(p.pants, -0.18));
      R(8, 22, 3, 2, p.shoes);
      R(5, 18, 5, 1, p.pants);
    } else {
      R(6, 18, 4, 4, p.pants);
      R(6, 22, 5, 2, p.shoes);
    }
    R(5, 12, 6, 6, p.shirt);
    R(5, 17, 6, 1, shade(p.shirt, -0.2));
    if (p.tie) R(10, 13, 1, 3, p.accent);
    // near arm swings
    if (v.pose === 'walk' && f === 1) {
      R(8, 12, 2, 4, p.shirt);
      R(9, 16, 2, 2, p.skin);
    } else if (v.pose === 'walk' && f === 3) {
      R(6, 12, 2, 4, p.shirt);
      R(5, 16, 2, 2, p.skin);
    } else {
      R(7, 12, 2, 4, p.shirt);
      R(7, 16, 2, 2, p.skin);
    }
    // head
    R(4, 3, 9, 9, p.skin);
    R(13, 7, 1, 2, p.skin);
    const ey = v.eyes === 'down' ? 8 : 7;
    if (v.eyes === 'blink' || v.eyes === 'yawn') R(10, 8, 1, 1, EYE);
    else R(10, ey, 1, 2, EYE);
    if (v.eyes === 'yawn') R(11, 9, 2, 3, '#6b2b2b');
    else R(11, 10, 1, 1, shade(p.skin, -0.3));
    R(11, 9, 1, 1, mix(p.skin, '#ff6b7a', 0.35));
    R(7, 7, 1, 2, shade(p.skin, -0.12));
    hairSide(R, p);
  }

  const charCache = new Map();

  /**
   * v = { dir: 'down'|'up'|'left'|'right', pose: 'stand'|'walk'|'sit'|'sofa',
   *       frame: 0..3, arms: 'side'|'typeA'|'typeB'|'read'|'wave', eyes: 'open'|'blink'|'down' }
   * Returns an 18x26 canvas; feet are at (9, 25).
   */
  /** Extra shirt / pants colours: palette index 8..31 = the 8 base looks in 3 more outfits. */
  const OUTFITS = [
    ['#8d6e63', '#2f3440'], ['#f2c14e', '#353a4a'], ['#5c6bc0', '#2b2f3a'], ['#26a69a', '#3a3550'],
    ['#d4e157', '#33405a'], ['#ff8a65', '#2c3e57'], ['#78909c', '#3b2f3f'], ['#ba68c8', '#2b3340'],
    ['#4db6ac', '#40354a'], ['#e57373', '#2f3a4c'], ['#90caf9', '#38404f'],
  ];
  const VARIANTS = 4;

  function paletteFor(palIndex) {
    const n = PALETTES.length;
    const i = ((palIndex % (n * VARIANTS)) + n * VARIANTS) % (n * VARIANTS);
    const base = PALETTES[i % n];
    const k = Math.floor(i / n);
    if (!k) return base;
    const [shirt, pants] = OUTFITS[((i % n) * 3 + k - 1) % OUTFITS.length];
    return { ...base, shirt, pants };
  }

  function character(palIndex, v) {
    const p = paletteFor(palIndex);
    const key = [palIndex, v.dir, v.pose, v.frame | 0, v.arms || 'side', v.eyes || 'open'].join('|');
    let c = charCache.get(key);
    if (c) return c;
    const dir = v.dir === 'left' ? 'right' : v.dir;
    c = build(16, 24, (R) => {
      if (dir === 'down') drawFront(R, p, v);
      else if (dir === 'up') drawBack(R, p, v);
      else drawSide(R, p, v);
    });
    if (v.dir === 'left') c = flipped(c);
    charCache.set(key, c);
    return c;
  }

  // ------------------------------------------------------------------ furniture

  const furniture = {};
  function cached(key, w, h, draw, outlineColor) {
    if (!furniture[key]) furniture[key] = build(w, h, draw, outlineColor);
    return furniture[key];
  }

  /** Desk: 32 x 22. Top surface rows 0-5, front panel below. */
  function desk(variant) {
    return cached('desk' + (variant || ''), 32, 22, (R) => {
      const top = '#c98f5a', topL = '#dba575', front = '#9b6438', frontD = '#7d4e2b';
      R(0, 0, 32, 6, top);
      R(0, 0, 32, 1, topL);
      R(0, 5, 32, 1, shade(top, -0.15));
      R(0, 6, 32, 11, front);
      R(0, 6, 32, 1, frontD);
      // drawer
      R(19, 8, 11, 7, shade(front, 0.08));
      R(23, 11, 3, 1, '#e8c37c');
      // legs
      R(1, 17, 3, 5, frontD);
      R(28, 17, 3, 5, frontD);
      // panel lines
      R(3, 9, 13, 1, shade(front, -0.1));
      R(3, 13, 13, 1, shade(front, -0.1));
    });
  }

  /** Monitor seen from behind, 11 x 12; LED colour drawn by caller. */
  function monitorBack() {
    return cached('monitorBack', 11, 12, (R) => {
      R(0, 0, 11, 8, '#3a4052');
      R(1, 1, 9, 6, '#454c61');
      R(2, 2, 3, 1, '#5a627a');
      R(4, 8, 3, 2, '#2f3443');
      R(2, 10, 7, 2, '#3a4052');
    });
  }

  function keyboard() {
    return cached(
      'keyboard',
      12,
      3,
      (R) => {
        R(0, 0, 12, 3, '#cfd5df');
        for (let x = 1; x < 11; x += 2) R(x, 1, 1, 1, '#9aa3b4');
        R(3, 2, 6, 1, '#b5bcc9');
        R(0, 2, 12, 1, '#aeb6c4');
      },
      null,
    );
  }

  function mug(color) {
    return cached('mug' + color, 4, 4, (R) => {
      R(0, 0, 3, 4, color);
      R(0, 0, 3, 1, shade(color, 0.3));
      R(3, 1, 1, 2, color);
    });
  }

  /** Team table, 44 x 24: a deep top surface (rows 0-13) shared by four, front panel, legs. */
  function teamTable() {
    return cached('teamTable', 44, 24, (R) => {
      const top = '#c98f5a', topL = '#dba575', front = '#9b6438', frontD = '#7d4e2b';
      R(0, 0, 44, 14, top);
      R(0, 0, 44, 1, topL);
      R(1, 1, 42, 1, shade(top, 0.06));
      R(0, 13, 44, 1, shade(top, -0.15));
      R(0, 14, 44, 6, front);
      R(0, 14, 44, 1, frontD);
      R(4, 16, 36, 1, shade(front, -0.1));
      R(1, 20, 3, 4, frontD);
      R(40, 20, 3, 4, frontD);
      R(20, 20, 4, 3, shade(frontD, -0.1));
    });
  }

  /** Laptop lid seen from behind, 10 x 5; LED and stickers drawn by the caller. */
  function laptopBack() {
    return cached('laptopBack', 10, 5, (R) => {
      R(0, 0, 10, 4, '#9aa3b4');
      R(1, 1, 8, 2, '#aeb6c4');
      R(4, 1, 2, 2, '#c7cdd8');
      R(0, 4, 10, 1, '#6f7889');
    });
  }

  /** Filing cabinet for rules, 14 x 28: three drawers with handles and label slots. */
  function fileCabinet() {
    return cached('fileCabinet', 14, 28, (R) => {
      const body = '#8a93a6', dark = '#6c7488', light = '#a9b1c2';
      R(0, 0, 14, 28, dark);
      R(0, 0, 14, 2, light);
      for (let i = 0; i < 3; i++) {
        const y = 3 + i * 8;
        R(1, y, 12, 7, body);
        R(1, y, 12, 1, shade(body, 0.12));
        R(4, y + 2, 6, 2, '#e8e2cc'); // label slot
        R(5, y + 2, 2, 1, '#b9b29a');
        R(5, y + 5, 4, 1, '#d8dde6'); // handle
      }
      R(0, 27, 14, 1, '#3d4250');
    });
  }

  /** Skills library bookcase, 16 x 30: binders and manuals on three shelves, a star on top. */
  function skillShelf() {
    return cached('skillShelf', 16, 30, (R) => {
      const wood = '#7a5a40', back = '#4d3a2b';
      R(0, 0, 16, 30, wood);
      R(0, 0, 16, 1, shade(wood, 0.18));
      R(1, 3, 14, 26, back);
      const colors = ['#5b6cd9', '#e0a92a', '#2e9e6a', '#c2473f', '#7d4fc2', '#3fa7d6', '#ee6fa0'];
      for (let s = 0; s < 3; s++) {
        const y = 3 + s * 9;
        let x = 1;
        let k = s * 3;
        while (x < 15) {
          const w = 2 + ((k * 7) % 2);
          const h = 6 + ((k * 5) % 2);
          const col = colors[k % colors.length];
          R(x, y + 8 - h, Math.min(w, 15 - x), h, col);
          R(x, y + 8 - h + 1, 1, 1, shade(col, 0.35)); // spine shine
          x += w;
          k++;
        }
        R(1, y + 8, 14, 1, shade(wood, -0.12)); // shelf board
      }
      // gold star on the top board
      R(7, 0, 2, 1, '#ffd166');
      R(6, 1, 4, 1, '#ffd166');
      R(7, 2, 2, 1, '#ffd166');
    });
  }

  /** Office chair seen from behind, 12 x 8: back rest, stem, base. */
  function chairBack() {
    return cached('chairBack', 12, 8, (R) => {
      R(0, 0, 12, 5, '#3f4a63');
      R(1, 0, 10, 1, '#5d6a8a');
      R(1, 1, 10, 3, '#4c5875');
      R(5, 5, 2, 2, '#2a3142');
      R(1, 7, 10, 1, '#2a3142');
    });
  }

  /** Office chair, 16 x 15, seen from the front (back rest behind the sitter). */
  function chair() {
    return cached('chair', 16, 15, (R) => {
      R(1, 0, 14, 10, '#3f4a63');
      R(2, 1, 12, 8, '#4c5875');
      R(3, 1, 10, 1, '#5d6a8a');
      R(0, 9, 16, 3, '#343d52');
      R(7, 12, 2, 2, '#2a3142');
      R(3, 14, 10, 1, '#2a3142');
    });
  }

  function plant(kind) {
    return cached('plant' + kind, 14, 22, (R) => {
      const G = '#3f9a52', Gd = '#2d7440', Gl = '#62bf6c';
      if (kind === 1) {
        R(6, 0, 2, 4, Gl);
        R(3, 3, 8, 5, G);
        R(1, 6, 12, 6, G);
        R(3, 6, 2, 3, Gl);
        R(9, 4, 2, 3, Gl);
        R(2, 10, 10, 3, Gd);
      } else {
        R(2, 1, 2, 7, G);
        R(10, 0, 2, 8, G);
        R(6, 2, 2, 8, Gl);
        R(0, 6, 4, 2, Gd);
        R(10, 5, 4, 2, Gd);
        R(4, 8, 6, 5, G);
      }
      R(3, 13, 8, 1, '#b8613e');
      R(3, 14, 8, 8, '#c8734a');
      R(4, 14, 2, 8, '#d98b60');
      R(3, 14, 8, 1, '#a85535');
    });
  }

  function bookshelf() {
    return cached('bookshelf', 30, 40, (R) => {
      R(0, 0, 30, 40, '#8a5a35');
      R(2, 2, 26, 36, '#5e3b22');
      const colors = ['#d9534f', '#4f86f7', '#f2c14e', '#36b979', '#a56ee8', '#ee6fa0', '#2fb3c4', '#e9edf2'];
      let ci = 0;
      for (const sy of [2, 14, 26]) {
        R(0, sy + 10, 30, 2, '#9b6a42');
        let x = 3;
        while (x < 27) {
          const w = 2 + ((ci * 7) % 3);
          const h = 7 + ((ci * 5) % 3);
          R(x, sy + 10 - h, w, h, colors[ci % colors.length]);
          R(x, sy + 10 - h, w, 1, shade(colors[ci % colors.length], 0.25));
          x += w + ((ci % 4) === 3 ? 2 : 0);
          ci++;
          if (x > 24 && x < 27 && ci % 2) {
            R(x, sy + 4, 2, 6, '#c9a26b');
            x += 3;
          }
        }
      }
    });
  }

  function coffeeCounter() {
    return cached('coffee', 30, 30, (R) => {
      // counter
      R(0, 12, 30, 18, '#7d8597');
      R(0, 12, 30, 3, '#aab2c2');
      R(2, 17, 12, 11, '#6c7485');
      R(16, 17, 12, 11, '#6c7485');
      R(12, 21, 2, 3, '#c9ced8');
      R(16, 21, 2, 3, '#c9ced8');
      // machine
      R(3, 0, 12, 13, '#2c2f38');
      R(4, 1, 10, 3, '#41454f');
      R(5, 5, 8, 2, '#e05a47');
      R(7, 8, 4, 3, '#1a1c22');
      R(8, 10, 2, 2, '#f5f1e6');
      // cups
      R(19, 8, 3, 4, '#f5f1e6');
      R(23, 8, 3, 4, '#4f86f7');
    });
  }

  function waterCooler() {
    return cached('cooler', 12, 30, (R) => {
      R(2, 0, 8, 11, '#8fd3ff');
      R(3, 1, 2, 8, '#c4ebff');
      R(1, 11, 10, 19, '#e6e9ef');
      R(1, 11, 10, 2, '#c8cdd7');
      R(3, 15, 2, 2, '#4f86f7');
      R(7, 15, 2, 2, '#e5584f');
      R(2, 26, 8, 3, '#c8cdd7');
    });
  }

  function sofa() {
    return cached('sofa', 64, 22, (R) => {
      const C = '#c4574d', Cl = '#d86d62', Cd = '#a3443b';
      R(4, 0, 56, 11, C);
      R(5, 1, 54, 2, Cl);
      R(0, 6, 6, 16, Cd);
      R(58, 6, 6, 16, Cd);
      R(0, 6, 6, 2, C);
      R(58, 6, 6, 2, C);
      R(6, 11, 52, 7, C);
      R(6, 11, 52, 1, Cl);
      R(32, 11, 1, 7, Cd);
      R(19, 11, 1, 7, Cd);
      R(45, 11, 1, 7, Cd);
      R(6, 18, 52, 4, Cd);
    });
  }

  function coffeeTable() {
    return cached('table', 30, 14, (R) => {
      R(0, 0, 30, 7, '#8a5a35');
      R(0, 0, 30, 1, '#a4724a');
      R(0, 7, 30, 2, '#6d4529');
      R(2, 9, 2, 5, '#6d4529');
      R(26, 9, 2, 5, '#6d4529');
      R(6, 2, 8, 3, '#f5f1e6');
      R(7, 3, 6, 1, '#a9b4c9');
      R(19, 1, 3, 4, '#e5584f');
    });
  }

  function door() {
    return cached('door', 20, 31, (R) => {
      R(0, 0, 20, 31, '#6d4529');
      R(2, 2, 16, 29, '#a8703f');
      R(4, 4, 12, 10, '#9a6536');
      R(4, 17, 12, 11, '#9a6536');
      R(5, 5, 10, 8, '#bfe6ff');
      R(6, 6, 3, 2, '#e8f7ff');
      R(14, 17, 2, 2, '#f2c14e');
    });
  }

  function windowSprite() {
    return cached('window', 36, 22, (R) => {
      R(0, 0, 36, 22, '#e9edf2');
      R(2, 2, 32, 18, '#7cc3f0');
      R(2, 12, 32, 8, '#9ad3f5');
      R(6, 5, 8, 3, '#ffffff');
      R(9, 4, 4, 1, '#ffffff');
      R(22, 9, 7, 2, '#eaf6ff');
      R(17, 2, 2, 18, '#e9edf2');
      R(2, 10, 32, 1, '#e9edf2');
      R(0, 20, 36, 2, '#cfd5df');
    });
  }

  function whiteboard() {
    return cached('whiteboard', 46, 24, (R) => {
      R(0, 0, 46, 22, '#c8cdd7');
      R(2, 2, 42, 18, '#fbfcfd');
      R(5, 5, 14, 1, '#4f86f7');
      R(5, 8, 10, 1, '#4f86f7');
      R(5, 11, 16, 1, '#36b979');
      R(25, 5, 6, 6, '#e5584f');
      R(26, 6, 4, 4, '#fbfcfd');
      R(33, 8, 8, 1, '#a56ee8');
      R(31, 12, 2, 2, '#f2c14e');
      R(36, 13, 4, 1, '#2b2f3a');
      R(5, 15, 30, 1, '#d0d5de');
      R(0, 22, 46, 2, '#9aa3b4');
      R(8, 21, 4, 1, '#e5584f');
      R(13, 21, 4, 1, '#4f86f7');
    });
  }

  /** Wall clock face, 12 x 12. The hands are drawn live by the caller (real local time), centred on (5, 5). */
  function clockSprite() {
    return cached('clock', 12, 12, (R) => {
      R(2, 0, 8, 12, '#f5f1e6');
      R(0, 2, 12, 8, '#f5f1e6');
      R(1, 1, 10, 10, '#f5f1e6');
      R(5, 1, 1, 1, '#9aa3b4');
      R(5, 9, 1, 1, '#9aa3b4');
      R(1, 5, 1, 1, '#9aa3b4');
      R(9, 5, 1, 1, '#9aa3b4');
    });
  }

  /** Office printer on a cabinet, 16 x 22. Pages and the status light are drawn live. */
  function printer() {
    return cached('printer', 16, 22, (R) => {
      R(3, 0, 10, 3, '#f5f1e6'); // paper in the feed tray
      R(3, 0, 10, 1, '#ffffff');
      R(0, 2, 16, 8, '#c3c8d4');
      R(0, 2, 16, 1, '#dfe3ea');
      R(1, 3, 9, 2, '#aeb6c4');
      R(11, 3, 4, 2, '#5d6479'); // control panel
      R(2, 6, 12, 1, '#2b2f3a'); // output slot
      R(2, 7, 12, 2, '#aeb6c4'); // output tray
      R(0, 10, 16, 12, '#9aa3b4');
      R(0, 10, 16, 1, '#b5bcc9');
      R(1, 15, 14, 1, '#7d8597');
      R(6, 12, 4, 1, '#5d6479');
      R(6, 17, 4, 1, '#5d6479');
    });
  }

  /** Pedestal for the web globe, 14 x 28; the globe itself (rows 0-9) is drawn live so it can spin. */
  function globeStand() {
    return cached('globeStand', 14, 28, (R) => {
      R(5, 9, 4, 2, '#b0782b'); // brass collar
      R(3, 11, 8, 3, '#6b4a32');
      R(3, 11, 8, 1, '#8a6446');
      R(5, 14, 4, 11, '#5a3d28');
      R(6, 14, 1, 11, '#7a5a40');
      R(2, 25, 10, 3, '#3f2b1d');
      R(2, 25, 10, 1, '#5a3d28');
    });
  }

  /** "Ship it" outbox: an open crate, 16 x 11, with an up arrow. Parcels inside are drawn live behind it. */
  function outbox() {
    return cached('outbox', 16, 11, (R) => {
      R(0, 0, 16, 11, '#b0782b');
      R(0, 0, 16, 1, '#d19a4c');
      R(0, 5, 16, 1, '#8f5f22');
      R(1, 1, 1, 9, '#8f5f22');
      R(14, 1, 1, 9, '#8f5f22');
      R(5, 2, 6, 7, '#f5f1e6');
      R(7, 3, 2, 1, '#e5584f');
      R(6, 4, 4, 1, '#e5584f');
      R(7, 5, 2, 3, '#e5584f');
    });
  }

  function poster(kind) {
    return cached('poster' + kind, 16, 20, (R) => {
      const bg = kind ? '#2b2f45' : '#f2c14e';
      R(0, 0, 16, 20, bg);
      if (kind) {
        // tiny pixel rocket
        R(7, 3, 2, 8, '#e9edf2');
        R(6, 5, 4, 5, '#e9edf2');
        R(7, 6, 2, 2, '#4f86f7');
        R(5, 9, 1, 3, '#e5584f');
        R(10, 9, 1, 3, '#e5584f');
        R(7, 12, 2, 3, '#f2a33c');
        R(2, 3, 1, 1, '#fff');
        R(12, 6, 1, 1, '#fff');
        R(3, 15, 1, 1, '#fff');
      } else {
        // smiling sun
        R(5, 5, 6, 6, '#e5584f');
        R(7, 3, 2, 1, '#e5584f');
        R(7, 12, 2, 1, '#e5584f');
        R(3, 7, 1, 2, '#e5584f');
        R(12, 7, 1, 2, '#e5584f');
        R(6, 7, 1, 1, '#2b2f3a');
        R(9, 7, 1, 1, '#2b2f3a');
        R(7, 9, 2, 1, '#2b2f3a');
        R(3, 15, 10, 1, '#2b2f3a');
        R(4, 17, 8, 1, '#2b2f3a');
      }
    });
  }

  // ------------------------------------------------------------------ lounge & room furniture

  const SOFA = { C: '#b8405a', Cl: '#d0607a', Cd: '#932f47' };

  /** Three-seat sofa facing the viewer, 48 x 22. Seat centres at x = 8, 24, 40. */
  function sofaDown() {
    return cached('sofaDown', 48, 22, (R) => {
      const { C, Cl, Cd } = SOFA;
      R(2, 0, 44, 11, C);
      R(3, 1, 42, 2, Cl);
      R(0, 6, 5, 16, Cd);
      R(43, 6, 5, 16, Cd);
      R(0, 6, 5, 2, C);
      R(43, 6, 5, 2, C);
      R(5, 11, 38, 7, C);
      R(5, 11, 38, 1, Cl);
      R(16, 11, 1, 7, Cd);
      R(32, 11, 1, 7, Cd);
      R(5, 18, 38, 4, Cd);
    });
  }

  /** Three-seat sofa seen from behind (sitters face away from the viewer), 48 x 20. */
  function sofaUp() {
    return cached('sofaUp', 48, 20, (R) => {
      const { C, Cl, Cd } = SOFA;
      R(3, 0, 42, 6, Cl);
      R(16, 0, 1, 6, C);
      R(32, 0, 1, 6, C);
      R(0, 2, 5, 18, Cd);
      R(43, 2, 5, 18, Cd);
      R(4, 6, 40, 14, C);
      R(4, 6, 40, 2, Cl);
      R(4, 18, 40, 2, Cd);
    });
  }

  /** Armchair seen from the side, facing right, 16 x 22. */
  function armchair() {
    return cached('armchair', 16, 22, (R) => {
      const { C, Cl, Cd } = SOFA;
      R(0, 0, 5, 22, Cd);
      R(1, 1, 3, 20, C);
      R(5, 8, 10, 9, C);
      R(5, 8, 10, 1, Cl);
      R(4, 4, 12, 4, Cd);
      R(4, 4, 12, 1, C);
      R(4, 17, 12, 5, Cd);
      R(4, 17, 12, 1, C);
    });
  }

  function loungeTable() {
    return cached('loungeTable', 48, 14, (R) => {
      R(0, 0, 48, 8, '#b0834f');
      R(0, 0, 48, 1, '#c99a63');
      R(0, 8, 48, 2, '#8a6239');
      R(2, 10, 3, 4, '#8a6239');
      R(43, 10, 3, 4, '#8a6239');
      R(9, 2, 3, 4, '#f5f1e6');
      R(12, 3, 1, 2, '#f5f1e6');
      R(19, 2, 10, 5, '#4f86f7');
      R(20, 3, 8, 1, '#cfe0ff');
      R(20, 5, 6, 1, '#cfe0ff');
      R(35, 2, 6, 4, '#e5584f');
      R(36, 1, 4, 1, '#f2c14e');
    });
  }

  /** Kitchen counter seen from the front with a coffee machine and sink, 64 x 34. */
  function kitchenCounter() {
    return cached('kitchen', 64, 34, (R) => {
      R(0, 9, 64, 25, '#7d8597');
      R(0, 9, 64, 4, '#b8c0cf');
      for (const x of [2, 18, 34, 50]) {
        R(x, 15, 12, 17, '#6c7485');
        R(x + 5, 22, 2, 2, '#c9ced8');
      }
      // coffee machine
      R(3, 0, 12, 12, '#2c2f38');
      R(4, 1, 10, 3, '#41454f');
      R(5, 5, 8, 2, '#e05a47');
      R(7, 8, 4, 3, '#1a1c22');
      // mugs
      R(19, 7, 3, 3, '#f5f1e6');
      R(24, 7, 3, 3, '#4f86f7');
      // sink + tap
      R(36, 10, 14, 2, '#8e97a8');
      R(42, 4, 2, 6, '#c8cdd7');
      R(42, 4, 5, 1, '#c8cdd7');
      // fruit bowl
      R(54, 6, 7, 4, '#f2c14e');
      R(55, 5, 2, 2, '#e5584f');
      R(58, 5, 2, 2, '#36b979');
    });
  }

  /** Small gold crown worn by a session's lead agent. 7×4, sits on top of the head. */
  function crown() {
    return cached('crown', 7, 4, (R) => {
      R(0, 0, 1, 1, '#f2c14e');
      R(3, 0, 1, 1, '#f2c14e');
      R(6, 0, 1, 1, '#f2c14e');
      R(0, 1, 2, 1, '#f2c14e');
      R(3, 1, 1, 1, '#f2c14e');
      R(5, 1, 2, 1, '#f2c14e');
      R(0, 2, 7, 2, '#e0a92e');
      R(0, 2, 7, 1, '#ffd66b');
      R(3, 2, 1, 1, '#e5584f');
      R(1, 3, 1, 1, '#4f86f7');
      R(5, 3, 1, 1, '#4f86f7');
    });
  }

  // ------------------------------------------------------------------ lounge games & snacks

  /** Coffee bar against the wall: counter with an espresso machine, grinder and cups, 48 x 30. */
  function coffeeBar() {
    return cached('coffeeBar', 48, 30, (R) => {
      R(0, 12, 48, 18, '#6b4a32');
      R(0, 12, 48, 3, '#8a6344');
      R(0, 27, 48, 3, '#4e3424');
      for (const x of [3, 19, 35]) R(x, 17, 10, 8, '#5a3d29');
      // espresso machine
      R(2, 0, 20, 13, '#c8cdd7');
      R(3, 1, 18, 2, '#e9edf2');
      R(4, 4, 16, 3, '#8e97a8');
      R(6, 5, 2, 1, '#36b979');
      R(10, 5, 2, 1, '#e5584f');
      R(6, 8, 3, 3, '#2c2f38');
      R(14, 8, 3, 3, '#2c2f38');
      R(6, 11, 3, 1, '#f5f1e6');
      // grinder
      R(25, 2, 6, 4, '#4a3426');
      R(24, 6, 8, 7, '#2c2f38');
      R(26, 8, 4, 2, '#8e97a8');
      // cups
      R(35, 8, 4, 4, '#f5f1e6');
      R(36, 6, 3, 2, '#f5f1e6');
      R(41, 8, 4, 4, '#e5584f');
      R(41, 5, 4, 3, '#4f86f7');
    });
  }

  /** Snack vending machine, 28 x 40. */
  function vendingMachine() {
    return cached('vending', 28, 40, (R) => {
      R(0, 0, 28, 40, '#c0392b');
      R(1, 1, 26, 2, '#e05a47');
      R(3, 4, 16, 26, '#1d2230');
      const colors = ['#f2c14e', '#36b979', '#4f86f7', '#ee6fa0', '#f2a33c', '#a56ee8'];
      for (let r = 0; r < 4; r++) {
        R(4, 9 + r * 6, 14, 1, '#59607a');
        for (let c = 0; c < 4; c++) R(5 + c * 3, 6 + r * 6, 2, 3, colors[(r * 4 + c) % colors.length]);
      }
      R(21, 5, 4, 3, '#1a1c22');
      R(22, 6, 2, 1, '#7dff9a');
      for (let i = 0; i < 3; i++) R(21, 10 + i * 3, 4, 2, '#e9edf2');
      R(21, 20, 4, 6, '#8e97a8');
      R(3, 32, 16, 5, '#1a1c22');
      R(0, 38, 28, 2, '#8e2a20');
    });
  }

  /** Arcade cabinet (the screen at x 3..12, y 5..13 is drawn live), 16 x 34. */
  const ARCADE_SCREEN = { x: 3, y: 5, w: 10, h: 8 };
  function arcadeCabinet(color) {
    return cached('arcade' + color, 16, 34, (R) => {
      R(0, 0, 16, 34, '#2a2140');
      R(0, 0, 16, 4, color);
      R(2, 1, 12, 2, mix(color, '#ffffff', 0.45));
      R(2, 4, 12, 11, '#14101f');
      R(3, 5, 10, 8, '#0b0e18');
      R(1, 16, 14, 5, '#3a2f58');
      R(1, 16, 14, 1, '#4c3f70');
      R(4, 17, 1, 2, '#c8cdd7');
      R(3, 17, 3, 1, '#e5584f');
      R(9, 18, 2, 2, '#f2c14e');
      R(12, 18, 2, 2, '#4f86f7');
      R(2, 22, 12, 10, '#231b38');
      R(6, 25, 4, 3, '#14101f');
      R(7, 26, 2, 1, '#f2c14e');
      R(0, 32, 16, 2, '#1a1428');
    });
  }

  /** Wall-mounted TV frame (the screen is drawn live by the office), 44 x 26. */
  function tv() {
    return cached('tv', 44, 26, (R) => {
      R(0, 0, 44, 24, '#1a1c22');
      R(2, 2, 40, 20, '#0f1626');
      R(20, 24, 4, 2, '#2c2f38');
    });
  }

  /** Low TV cabinet with a game console and two controllers, 48 x 14. */
  function tvStand() {
    return cached('tvStand', 48, 14, (R) => {
      R(0, 4, 48, 10, '#5a3d29');
      R(0, 4, 48, 2, '#7a5539');
      R(3, 8, 19, 5, '#4a3222');
      R(26, 8, 19, 5, '#4a3222');
      // console
      R(16, 0, 16, 5, '#e9edf2');
      R(17, 1, 14, 1, '#ffffff');
      R(18, 3, 2, 1, '#4f86f7');
      // controllers
      R(5, 2, 6, 3, '#2c2f38');
      R(6, 3, 1, 1, '#e5584f');
      R(37, 2, 6, 3, '#2c2f38');
      R(41, 3, 1, 1, '#36b979');
    });
  }

  /** Bean bag seen from behind, 16 x 10. */
  function beanBag(color) {
    return cached('beanBag' + color, 16, 10, (R) => {
      R(1, 2, 14, 8, color);
      R(0, 4, 16, 5, color);
      R(3, 0, 10, 3, color);
      R(3, 1, 8, 1, mix(color, '#ffffff', 0.25));
      R(1, 8, 14, 2, shade(color, -0.25));
    });
  }

  /** Pool table, 48 x 30. The felt is x 5..42, y 5..24; the balls are drawn live. */
  const POOL_FELT = { x: 5, y: 5, w: 38, h: 20 };
  function poolTable() {
    return cached('poolTable', 48, 30, (R) => {
      R(0, 0, 48, 30, '#6b3f22');
      R(1, 1, 46, 1, '#8a5530');
      R(3, 3, 42, 24, '#2f7a46');
      R(5, 5, 38, 20, '#2f8f55');
      R(5, 5, 38, 1, '#36a062');
      for (const [x, y] of [[3, 3], [22, 2], [42, 3], [3, 25], [22, 26], [42, 25]]) R(x, y, 3, 2, '#111318');
      R(14, 6, 1, 18, '#36a062');
      R(2, 28, 4, 2, '#4a2a16');
      R(42, 28, 4, 2, '#4a2a16');
    });
  }

  /** Office nameplate: walnut frame, navy plate, brass trim. The name itself is drawn by the webview. */
  const SIGN_W = 70;
  const SIGN_H = 17;
  function officeSign() {
    return cached('officeSign', SIGN_W, SIGN_H, (R) => {
      R(0, 0, SIGN_W, SIGN_H, '#6b4a32');
      R(0, 0, SIGN_W, 1, '#8a6344');
      R(0, SIGN_H - 1, SIGN_W, 1, '#4e3424');
      R(2, 2, SIGN_W - 4, SIGN_H - 4, '#d9b45a');
      R(3, 3, SIGN_W - 6, SIGN_H - 6, '#223152');
      R(3, 3, SIGN_W - 6, 1, '#2c3d63');
      for (const [x, y] of [[1, 1], [SIGN_W - 2, 1], [1, SIGN_H - 2], [SIGN_W - 2, SIGN_H - 2]]) R(x, y, 1, 1, '#f0d78a');
    });
  }

  function wallShelf(kind) {
    return cached('wallShelf' + kind, 30, 12, (R) => {
      const colors = kind
        ? ['#4f86f7', '#e5584f', '#f2c14e', '#36b979', '#a56ee8']
        : ['#ee6fa0', '#2fb3c4', '#e9edf2', '#f2a33c', '#4f86f7'];
      let x = 1;
      colors.forEach((c, i) => {
        const h = 6 + ((i * 3) % 3);
        R(x, 9 - h, 3, h, c);
        R(x, 9 - h, 3, 1, shade(c, 0.25));
        x += 3;
      });
      R(18, 3, 2, 6, '#c9a26b');
      R(23, 6, 5, 3, '#c8734a');
      R(22, 2, 7, 4, '#3f9a52');
      R(24, 1, 2, 2, '#62bf6c');
      R(0, 9, 30, 3, '#7a5230');
      R(0, 9, 30, 1, '#94693f');
    });
  }

  function frame(kind) {
    return cached('frame' + kind, kind === 'wide' ? 30 : 12, kind === 'wide' ? 16 : 14, (R) => {
      const wood = '#a37645';
      if (kind === 'wide') {
        R(0, 0, 30, 16, wood);
        R(2, 2, 26, 12, '#8fd3ff');
        R(2, 9, 26, 5, '#5fae6b');
        R(6, 7, 8, 3, '#4a9a5a');
        R(20, 4, 3, 3, '#ffd166');
        return;
      }
      R(0, 0, 12, 14, wood);
      R(2, 2, 8, 10, kind === 'a' ? '#3a4a6b' : '#f2e3c6');
      if (kind === 'a') {
        R(4, 4, 4, 4, '#f3cfa6');
        R(4, 3, 4, 2, '#6b3f26');
        R(4, 8, 4, 4, '#e5584f');
      } else {
        R(3, 8, 6, 3, '#36b979');
        R(5, 4, 2, 4, '#a56ee8');
      }
    });
  }

  /** Server rack cabinet, 14 x 32. Lights are drawn live by the caller (6 slots, see RACK_LIGHTS). */
  function serverRack() {
    return cached('rack', 14, 32, (R) => {
      R(0, 0, 14, 32, '#23252e');
      R(1, 1, 12, 1, '#3a3e4c');
      for (let i = 0; i < 6; i++) {
        const y = 3 + i * 4;
        R(2, y, 10, 3, '#31343f');
        R(2, y, 10, 1, '#3d4150');
        R(9, y + 1, 2, 1, '#1a1c22');
      }
      R(2, 28, 10, 2, '#1a1c22');
      R(1, 30, 2, 2, '#15161b');
      R(11, 30, 2, 2, '#15161b');
    });
  }
  /** Light positions on the rack, relative to its top-left. */
  const RACK_LIGHTS = [0, 1, 2, 3, 4, 5].map((i) => [3, 4 + i * 4]);

  /** Stack of n rule books, 8 x 3n. */
  function bookStack(n) {
    return cached('books' + n, 8, n * 3, (R) => {
      const colors = ['#5b6cd9', '#c2473f', '#2e9e6a', '#b0782b', '#7d4fc2'];
      for (let i = 0; i < n; i++) {
        const y = (n - 1 - i) * 3;
        const x = i % 2;
        const c = colors[i % colors.length];
        R(x, y, 7, 3, c);
        R(x, y, 7, 1, shade(c, 0.3));
        R(x + 5, y + 1, 2, 2, '#f5f1e6');
      }
    });
  }

  // ------------------------------------------------------------------ bubbles & icons

  const ICONS = {
    edit: ['......#', '.....#.', '....#..', '...#...', '..#....', '.##....', '##.....'],
    read: ['#####..', '#...##.', '#.....#', '#.###.#', '#.....#', '#.###.#', '#######'],
    search: ['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....##.', '.....##'],
    terminal: ['#######', '#.....#', '#.#...#', '#..#..#', '#.#.###', '#.....#', '#######'],
    web: ['..###..', '.#.#.#.', '#..#..#', '#######', '#..#..#', '.#.#.#.', '..###..'],
    agent: ['..##...', '.####..', '..##.##', '.####..', '#.##.##', '..##.##', '.#..#..'],
    list: ['#.####.', '.......', '#.####.', '.......', '#.####.', '.......', '#.###..'],
    tool: ['.#.#.#.', '.#####.', '##...##', '.#...#.', '##...##', '.#####.', '.#.#.#.'],
    alert: ['...#...', '..###..', '..###..', '..###..', '...#...', '.......', '...#...'],
    question: ['.####..', '#....#.', '.....#.', '...##..', '...#...', '.......', '...#...'],
    done: ['.......', '......#', '.....##', '#...##.', '##.##..', '.###...', '..#....'],
    skill: ['##...##', '#.#.#.#', '#..#..#', '#..#..#', '#..#..#', '##.#.##', '..###..'],
    rule: ['..###..', '.#.....', '..##...', '.#..#..', '..##...', '....#..', '.###...'],
    mcp: ['.#...#.', '.#...#.', '#######', '#######', '.#####.', '...#...', '...#...'],
    commit: ['.#####.', '#..#..#', '#######', '#..#..#', '#..#..#', '#..#..#', '#######'],
    push: ['...#...', '..###..', '..#.#..', '..###..', '.#####.', '#.###.#', '..#.#..'],
    compact: ['#######', '#.....#', '#######', '#.....#', '#.###.#', '#.....#', '#######'],
  };

  const BUBBLE_STYLE = {
    skill: { bg: '#ffe08a', fg: '#4a3500' },
    rule: { bg: '#dccbff', fg: '#2e1a5c' },
    alert: { bg: '#ffcc4d', fg: '#3a2a00' },
    question: { bg: '#8fd3ff', fg: '#0c2f4a' },
    done: { bg: '#b6f0c2', fg: '#11401f' },
    commit: { bg: '#f2d9a6', fg: '#4a3000' },
    push: { bg: '#ffc7a8', fg: '#5a1e00' },
    compact: { bg: '#c9e7ff', fg: '#0c2f4a' },
    default: { bg: '#fbfcfd', fg: '#2b2f3a' },
  };

  /**
   * Speech bubble 13 x 14 with tail; icon 'think' draws animated dots (dots = 0..3).
   * tint: optional background colour (used for per-server MCP bubbles).
   */
  function bubble(icon, dots, tint) {
    const key = 'bubble|' + icon + '|' + (icon === 'think' ? dots : '') + '|' + (tint || '');
    return cached(key, 13, 14, (R) => {
      const st = tint ? { bg: mix(tint, '#ffffff', 0.45), fg: shade(tint, -0.72) } : BUBBLE_STYLE[icon] || BUBBLE_STYLE.default;
      R(1, 0, 11, 11, st.bg);
      R(0, 1, 13, 9, st.bg);
      R(5, 11, 3, 1, st.bg);
      R(6, 12, 1, 1, st.bg);
      if (icon === 'think') {
        for (let i = 0; i < 3; i++) if (i < dots) R(3 + i * 3, 5, 2, 2, st.fg);
        return;
      }
      const rows = ICONS[icon] || ICONS.tool;
      rows.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) if (row[x] === '#') R(3 + x, 2 + y, 1, 1, st.fg);
      });
    });
  }

  // ------------------------------------------------------------------ lounge games

  /** Ping-pong table, 48 x 26. The playing surface is x 1..46, y 1..20; the ball is drawn live. */
  const PINGPONG_TOP = { x: 1, y: 1, w: 46, h: 20 };
  function pingPongTable() {
    return cached('pingPongTable', 48, 26, (R) => {
      R(0, 0, 48, 22, '#173a73');
      R(1, 1, 46, 20, '#2a62b8');
      R(1, 1, 46, 1, '#e9edf2');
      R(1, 20, 46, 1, '#e9edf2');
      R(1, 1, 1, 20, '#e9edf2');
      R(46, 1, 1, 20, '#e9edf2');
      R(2, 10, 44, 1, '#4f86d6');
      R(23, 0, 2, 22, '#d9dee8'); // the net
      for (let y = 1; y < 21; y += 2) R(23, y, 2, 1, '#8c93a3');
      R(23, 0, 2, 1, '#ffffff');
      R(3, 22, 3, 4, '#3a3f4d');
      R(42, 22, 3, 4, '#3a3f4d');
      R(0, 21, 48, 2, '#14305f');
    });
  }

  /** Dart board, 14 x 14, hung on the wall. */
  function dartBoard() {
    return cached('dartBoard', 14, 14, (R) => {
      for (let y = 0; y < 14; y++) {
        for (let x = 0; x < 14; x++) {
          const dx = x - 6.5, dy = y - 6.5;
          const d = Math.hypot(dx, dy);
          if (d > 6.9) continue;
          const seg = (Math.floor(((Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * 12) % 2) === 0;
          let c;
          if (d < 1.2) c = '#e5584f';
          else if (d < 2.3) c = '#36b979';
          else if (d < 4.4) c = seg ? '#f1e6c8' : '#26262f';
          else if (d < 5.5) c = seg ? '#e5584f' : '#36b979';
          else if (d < 6.2) c = seg ? '#f1e6c8' : '#26262f';
          else c = '#4a3322';
          R(x, y, 1, 1, c);
        }
      }
    });
  }

  /** Chess table, 30 x 30, seen from above. The board is x 3..26, y 3..26 in 3 px squares; the pieces are drawn live. */
  const CHESS_BOARD = { x: 3, y: 3, cell: 3 };
  function chessTable() {
    return cached('chessTable', 30, 30, (R) => {
      R(0, 0, 30, 30, '#6b4a32');
      R(0, 0, 30, 1, '#8a6344');
      R(0, 28, 30, 2, '#4e3424');
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) R(3 + c * 3, 3 + r * 3, 3, 3, (r + c) % 2 ? '#8a5a36' : '#ecd9a8');
    });
  }

  function stool() {
    return cached('stool', 10, 7, (R) => {
      R(1, 0, 8, 3, '#b07a48');
      R(1, 0, 8, 1, '#c99160');
      R(2, 3, 6, 4, '#6b4a32');
    });
  }

  // ------------------------------------------------------------------ seasonal things

  /** Hats the whole office wears in season; [width, height] in the sprite. */
  function santaHat() {
    return cached('santaHat', 9, 6, (R) => {
      R(3, 1, 4, 1, '#d93a3a');
      R(2, 2, 6, 1, '#d93a3a');
      R(1, 3, 7, 1, '#c22f2f');
      R(7, 0, 2, 2, '#f5f1e6');
      R(0, 4, 9, 2, '#f5f1e6');
    });
  }
  function witchHat() {
    return cached('witchHat', 9, 7, (R) => {
      R(4, 0, 1, 1, '#2b2238');
      R(3, 1, 3, 2, '#2b2238');
      R(2, 3, 5, 1, '#2b2238');
      R(2, 4, 5, 1, '#a56ee8');
      R(0, 5, 9, 2, '#2b2238');
      R(0, 5, 9, 1, '#3b3050');
    });
  }
  function beanie() {
    return cached('beanie', 8, 5, (R) => {
      R(3, 0, 2, 1, '#f5f1e6');
      R(1, 1, 6, 2, '#4f86f7');
      R(2, 1, 1, 2, '#e9edf2');
      R(5, 1, 1, 2, '#e9edf2');
      R(0, 3, 8, 2, '#2f5fb8');
    });
  }
  function strawHat() {
    return cached('strawHat', 9, 5, (R) => {
      R(2, 0, 5, 3, '#e8c36a');
      R(2, 2, 5, 1, '#e5584f');
      R(0, 3, 9, 2, '#d8aa4e');
      R(0, 3, 9, 1, '#f0d27f');
    });
  }
  function flowerPin() {
    return cached('flowerPin', 5, 5, (R) => {
      R(1, 0, 3, 1, '#ff8fb8');
      R(0, 1, 5, 3, '#ff8fb8');
      R(1, 4, 3, 1, '#ff8fb8');
      R(2, 2, 1, 1, '#ffd45c');
    });
  }
  const HATS = { christmas: santaHat, halloween: witchHat, winter: beanie, summer: strawHat, spring: flowerPin };
  function hatFor(season) {
    return HATS[season] ? HATS[season]() : null;
  }

  /** The office plants dressed for the season (same 14 x 22 footprint as plant()). */
  function seasonPlant(season, kind) {
    if (season === 'christmas') {
      return cached('xmasTree' + kind, 14, 22, (R) => {
        R(6, 0, 2, 2, '#ffd45c');
        R(5, 2, 4, 3, '#2d7440');
        R(3, 5, 8, 3, '#2f8048');
        R(1, 8, 12, 4, '#2d7440');
        R(0, 11, 14, 3, '#3f9a52');
        R(6, 14, 2, 2, '#6b4a32');
        R(3, 16, 8, 6, '#a63a3a');
        R(3, 16, 8, 1, '#c24d4d');
        R(6, 16, 2, 6, '#f2c14e');
        for (const [x, y, c] of [[5, 4, '#e5584f'], [8, 7, '#f2c14e'], [3, 10, '#4f86f7'], [10, 10, '#e5584f'], [6, 12, '#ee6fa0'], [2, 13, '#f2c14e'], [11, 13, '#4f86f7']]) R(x, y, 1, 1, c);
      });
    }
    if (season === 'halloween') {
      return cached('pumpkins' + kind, 14, 22, (R) => {
        R(4, 9, 7, 3, '#e07a1f');
        R(2, 11, 11, 11, '#e8861f');
        R(1, 13, 13, 7, '#e8861f');
        R(4, 11, 1, 11, '#c96a14');
        R(9, 11, 1, 11, '#c96a14');
        R(6, 9, 3, 2, '#4f7a2e');
        R(7, 8, 1, 1, '#4f7a2e');
        R(3, 14, 3, 3, '#2b1a0a'); // eyes and grin
        R(9, 14, 3, 3, '#2b1a0a');
        R(4, 18, 7, 2, '#2b1a0a');
        R(5, 18, 1, 1, '#ffd45c');
        R(9, 18, 1, 1, '#ffd45c');
        R(4, 15, 1, 1, '#ffd45c');
        R(10, 15, 1, 1, '#ffd45c');
      });
    }
    if (season === 'summer') {
      return cached('sunflower' + kind, 14, 22, (R) => {
        R(6, 5, 2, 9, '#3f9a52');
        R(3, 9, 3, 2, '#3f9a52');
        R(8, 7, 3, 2, '#2d7440');
        for (const [x, y] of [[5, 0], [8, 0], [3, 2], [10, 2], [3, 5], [10, 5], [5, 7], [8, 7]]) R(x, y, 2, 2, '#ffd23f');
        R(5, 2, 4, 4, '#7a4a1e');
        R(6, 3, 2, 2, '#5a3412');
        R(3, 13, 8, 1, '#b8613e');
        R(3, 14, 8, 8, '#c8734a');
        R(4, 14, 2, 8, '#d98b60');
        R(3, 14, 8, 1, '#a85535');
      });
    }
    const dots = {
      spring: [['#ff8fb8', [[2, 2], [11, 1], [5, 5], [9, 7], [1, 7], [12, 6]]], ['#ffffff', [[3, 0], [10, 4], [6, 8]]]],
      autumn: [['#e8861f', [[2, 2], [11, 1], [5, 4], [9, 6], [1, 7], [12, 5]]], ['#c0392b', [[4, 1], [10, 3], [7, 7]]]],
      winter: [['#f5f9ff', [[2, 1], [10, 0], [11, 5], [0, 6], [6, 2], [4, 8], [9, 9]]]],
    }[season];
    if (!dots) return plant(kind);
    return cached('plant-' + season + kind, 14, 22, (R, g) => {
      g.drawImage(plant(kind), 0, 0);
      for (const [color, pts] of dots) for (const [x, y] of pts) R(x, y, season === 'winter' ? 2 : 1, 1, color);
      if (season === 'spring') for (const [x, y] of [[2, 2], [11, 1], [5, 5]]) R(x, y - 1, 1, 3, '#ff8fb8');
      if (season === 'winter') R(2, 13, 10, 1, '#f5f9ff'); // snow on the pot rim
    });
  }

  /** Wreath for the door (christmas), 12 x 12. */
  function wreath() {
    return cached('wreath', 12, 12, (R) => {
      for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
        const d = Math.hypot(x - 5.5, y - 5.5);
        if (d < 5.9 && d > 2.6) R(x, y, 1, 1, (x + y) % 3 ? '#2f8048' : '#3f9a52');
      }
      R(4, 9, 4, 3, '#d93a3a');
      R(3, 10, 2, 2, '#d93a3a');
      R(7, 10, 2, 2, '#d93a3a');
      for (const [x, y] of [[2, 3], [9, 4], [8, 1], [3, 8]]) R(x, y, 1, 1, '#ffd45c');
    });
  }

  /** Cobweb for a wall corner, 14 x 12 (halloween); drawn hanging from the top-left corner. */
  function cobweb() {
    return cached('cobweb', 14, 12, (R) => {
      const W = '#d8dce8';
      for (let i = 0; i < 14; i++) R(i, 0, 1, 1, W);
      for (let i = 0; i < 12; i++) R(0, i, 1, 1, W);
      for (let i = 0; i < 12; i++) R(i, i, 1, 1, W);
      for (let i = 0; i < 10; i += 1) R(Math.floor(i * 1.3), Math.floor(i * 0.6) + 0, 1, 1, i < 3 ? W : '#00000000');
      for (const r of [4, 8, 12]) for (let a = 0; a <= 90; a += 12) R(Math.min(13, Math.round(Math.cos((a * Math.PI) / 180) * r)), Math.min(11, Math.round(Math.sin((a * Math.PI) / 180) * r)), 1, 1, W);
    }, null);
  }

  window.Sprites = {
    PALETTES,
    VARIANTS,
    paletteFor,
    shade,
    mix,
    character,
    desk,
    monitorBack,
    keyboard,
    mug,
    chair,
    plant,
    bookshelf,
    coffeeCounter,
    waterCooler,
    sofa,
    coffeeTable,
    door,
    windowSprite,
    whiteboard,
    clockSprite,
    poster,
    bubble,
    sofaDown,
    sofaUp,
    armchair,
    loungeTable,
    kitchenCounter,
    wallShelf,
    frame,
    bookStack,
    serverRack,
    RACK_LIGHTS,
    officeSign,
    crown,
    coffeeBar,
    vendingMachine,
    tv,
    tvStand,
    arcadeCabinet,
    ARCADE_SCREEN,
    beanBag,
    poolTable,
    POOL_FELT,
    pingPongTable,
    PINGPONG_TOP,
    dartBoard,
    chessTable,
    CHESS_BOARD,
    stool,
    hatFor,
    seasonPlant,
    wreath,
    cobweb,
    SIGN_W,
    SIGN_H,
    teamTable,
    laptopBack,
    chairBack,
    fileCabinet,
    skillShelf,
    printer,
    globeStand,
    outbox,
  };
})();
