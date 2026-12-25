import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const OUT_DIR = path.resolve('gauntlet-out');
const FRAMES_DIR = path.join(OUT_DIR, 'frames');
const SHOTS_DIR = path.join(OUT_DIR, 'shots');
fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(FRAMES_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = process.env.GAUNTLET_URL || 'http://localhost:4173/gauntlet.html?headless=1';

async function main() {
  console.log(`Launching headless Chrome against ${URL}...`);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('[browser error]', msg.text());
  });
  page.on('pageerror', (err) => console.error('[page error]', err.message));

  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__gauntlet && window.__gauntlet.ready), {
    timeout: 60000,
  });

  const meta = await page.evaluate(() => ({
    taller: window.__gauntlet.taller,
    shorter: window.__gauntlet.shorter,
    scenarioCount: window.__gauntlet.scenarioCount,
  }));
  console.log(
    `Loaded real VRMs: taller=${meta.taller.id} (${meta.taller.height.toFixed(3)}m), shorter=${meta.shorter.id} (${meta.shorter.height.toFixed(3)}m), scenarios=${meta.scenarioCount}`,
  );

  let frameNum = 0;
  let scenarioIdx = 0;
  const saveVideo = process.argv.includes('--video');

  while (scenarioIdx < meta.scenarioCount) {
    let done = false;
    let lastShotBuf = null;
    let stepInScenario = 0;

    while (!done) {
      const wantShot = saveVideo && stepInScenario % 10 === 0;
      done = await page.evaluate((renderNow) => window.__gauntlet.stepFrame(renderNow), wantShot);
      if (wantShot && !done) {
        const buf = await page.screenshot({ type: 'png' });
        fs.writeFileSync(path.join(FRAMES_DIR, `f_${String(frameNum).padStart(5, '0')}.png`), buf);
        frameNum += 1;
      }
      stepInScenario += 1;
      if (done) {
        await page.evaluate(() => window.__gauntlet.stepFrame(true));
        lastShotBuf = await page.screenshot({ type: 'png' });
        const idxStr = String(scenarioIdx).padStart(2, '0');
        fs.writeFileSync(path.join(SHOTS_DIR, `s_${idxStr}.png`), lastShotBuf);
        if (saveVideo) {
          fs.writeFileSync(
            path.join(FRAMES_DIR, `f_${String(frameNum).padStart(5, '0')}.png`),
            lastShotBuf,
          );
          frameNum += 1;
        }
      }
    }

    const hasNext = await page.evaluate(() => window.__gauntlet.nextScenario());
    scenarioIdx += 1;
    if (!hasNext) break;
  }

  const results = await page.evaluate(() => window.__gauntlet.getResults());
  console.table(
    results.map((r) => ({
      id: r.id,
      actions: r.detected.join('+'),
      rootMm: r.finalRootDistMm,
      contact: `${r.primaryLabel}=${r.primaryGapMm ?? '-'}mm`,
      headJerkDeg: r.maxSettleHeadJerkDeg,
      floorErrMm: r.floorErrMm,
    })),
  );
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify(results, null, 2));

  await browser.close();

  // Stitch contact sheet (4x4 grid of all settled scenario frames) using ffmpeg
  try {
    const sheetPath = path.join(OUT_DIR, 'sheet.png');
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-pattern_type',
        'sequence',
        '-start_number',
        '0',
        '-i',
        path.join(SHOTS_DIR, 's_%02d.png'),
        '-vf',
        'scale=480:270,tile=3x5',
        '-frames:v',
        '1',
        sheetPath,
      ],
      { stdio: 'pipe' },
    );
    console.log(`Saved contact sheet: ${sheetPath}`);
  } catch (err) {
    console.warn('Could not build contact sheet with ffmpeg:', err.message);
  }

  if (saveVideo && frameNum > 0) {
    const videoPath = path.join(OUT_DIR, 'gauntlet.mp4');
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        '10',
        '-i',
        path.join(FRAMES_DIR, 'f_%05d.png'),
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        videoPath,
      ],
      { stdio: 'pipe' },
    );
    console.log(`Saved video: ${videoPath} (${frameNum} frames)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
