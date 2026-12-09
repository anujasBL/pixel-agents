/*
 * Renders the Pixel HQ launch video.
 *
 *   npm install            (once, in this folder)
 *   node render.js         -> docs/media/pixel-hq-launch.mp4   the film, with sound
 *                             docs/media/pixel-hq-launch.gif   a small silent copy that plays in the README
 *                             docs/videos/pixel-hq-launch.png  the poster frame
 *   node render.js --gif   make the GIF again from the film that is already there
 *
 * While working on it:
 *   node render.js --serve                       serve the film; open the printed address to watch it
 *   node render.js --sheet out.jpg               a contact sheet of the whole film, two frames a second
 *                  [--from 7.5 --to 10] [--every 0.25] [--cols 2] [--width 1920]
 *   node render.js --sheet out.jpg --solo team --len 12 [--at -2] [--every 0.5]
 *                                                one take on its own, to tune its script
 *
 * It needs Chrome or Edge. Set CHROME to the browser's path if it is not found.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const puppeteer = require('puppeteer-core');
const ffmpeg = require('ffmpeg-static');

const ROOT = path.resolve(__dirname, '..', '..');
const MEDIA_DIR = path.join(ROOT, 'docs', 'media'); // tracked: what the README shows
const OUT_DIR = path.join(ROOT, 'docs', 'videos'); // not tracked
const FILM = path.join(MEDIA_DIR, 'pixel-hq-launch.mp4');
const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const option = (name, fallback) => (args.includes('--' + name) ? args[args.indexOf('--' + name) + 1] : fallback);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.gif': 'image/gif' };

function serve() {
  const server = http.createServer((req, res) => {
    const file = path.normalize(path.join(ROOT, decodeURIComponent(req.url.split('?')[0])));
    if (!file.startsWith(ROOT)) return res.writeHead(403).end();
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end();
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((done) => server.listen(Number(option('port', 0)), '127.0.0.1', () => done(server)));
}

function findBrowser() {
  const guesses = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = guesses.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('No Chrome or Edge found. Set CHROME to the path of one.');
  return found;
}

function run(cmd, cmdArgs, input) {
  return new Promise((done, fail) => {
    const p = spawn(cmd, cmdArgs, { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    p.on('error', fail);
    p.on('close', (code) => (code === 0 ? done() : fail(new Error(`${path.basename(cmd)} exited with ${code}\n${err}`))));
    if (input) input(p.stdin);
  });
}

// A third of the size, so the office's pixels stay square, and few enough frames and colours to stay near 5 MB.
async function gif() {
  const out = path.join(MEDIA_DIR, 'pixel-hq-launch.gif');
  const filter = 'fps=10,scale=640:-1:flags=area,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  await run(ffmpeg, ['-y', '-i', FILM, '-vf', filter, '-loop', '0', out]);
  console.log(`${(fs.statSync(out).size / 1e6).toFixed(1)} MB -> ${out}`);
}

(async () => {
  if (flag('gif')) return gif();
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/dev/launch-video/index.html`;
  if (flag('serve')) {
    console.log(`Watch it at ${base}?play   (one take: ?play&solo=team&len=12)`);
    return;
  }

  const query = new URLSearchParams();
  for (const name of ['solo', 'len', 'at', 'hour']) if (args.includes('--' + name)) query.set(name, option(name));
  for (const name of ['wide', 'still']) if (flag(name)) query.set(name, '1');
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.error('[page]', e.message));
    page.on('console', (m) => m.type() === 'error' && console.error('[page]', m.text()));
    await page.goto(`${base}?${query}`);
    await page.evaluate(() => window.film.prepare());
    const { frames, fps } = await page.evaluate(() => ({ frames: window.film.frames, fps: window.film.fps }));
    const shoot = () => page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 1920, height: 1080 }, optimizeForSpeed: true });

    // ---- a contact sheet: small pictures of the film, in order
    if (args.includes('--sheet')) {
      const every = Math.max(1, Math.round(Number(option('every', 0.5)) * fps));
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-hq-sheet-'));
      let n = 0;
      const from = Number(option('from', 0)) * fps;
      const to = Math.min(frames, Number(option('to', Infinity)) * fps);
      for (let i = 0; i < to; i++) {
        await page.evaluate((i) => window.film.frame(i), i);
        if (i >= from && (i - from) % every === 0) fs.writeFileSync(path.join(tmp, `${String(n++).padStart(4, '0')}.png`), await shoot());
      }
      const cols = Number(option('cols', 4));
      const width = Number(option('width', 640));
      const out = path.resolve(option('sheet'));
      await run(ffmpeg, ['-y', '-framerate', '1', '-i', path.join(tmp, '%04d.png'), '-vf', `scale=${width}:-1,tile=${cols}x${Math.ceil(n / cols)}:padding=4`, '-frames:v', '1', '-q:v', '3', out]);
      fs.rmSync(tmp, { recursive: true, force: true });
      console.log(`${n} frames -> ${out}`);
      return;
    }

    // ---- the film
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
    const silent = path.join(os.tmpdir(), `pixel-hq-launch-${process.pid}.mp4`);
    const posterAt = Math.round(Number(option('poster', 3.9)) * fps);
    const poster = path.join(OUT_DIR, 'pixel-hq-launch.png');
    const encode = run(ffmpeg, ['-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent], async (stdin) => {
      for (let i = 0; i < frames; i++) {
        await page.evaluate((i) => window.film.frame(i), i);
        const png = await shoot();
        if (i === posterAt) fs.writeFileSync(poster, png);
        if (!stdin.write(png)) await new Promise((r) => stdin.once('drain', r));
        if (i % 60 === 0) process.stdout.write(`\r  frame ${i}/${frames}`);
      }
      process.stdout.write(`\r  frame ${frames}/${frames}\n`);
      stdin.end();
    });
    await encode;

    // ---- the soundtrack: music, plus the office's own chimes at the moments it played them
    const sounds = await page.evaluate(() => window.film.sounds());
    const wav = path.join(os.tmpdir(), `pixel-hq-launch-${process.pid}.wav`);
    fs.writeFileSync(wav, require('./audio.js').soundtrack({ duration: frames / fps, sounds }));
    const out = FILM;
    await run(ffmpeg, ['-y', '-i', silent, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]);
    fs.rmSync(silent, { force: true });
    fs.rmSync(wav, { force: true });
    console.log(`${sounds.length} office sounds mixed in`);
    console.log(`${(fs.statSync(out).size / 1e6).toFixed(1)} MB -> ${out}`);
    console.log(`poster -> ${poster}`);
    await gif();
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
