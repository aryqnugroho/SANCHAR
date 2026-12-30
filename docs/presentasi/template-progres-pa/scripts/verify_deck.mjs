// Automated headless Chromium CDP QA for offline PENS HTML presentation template.
// Zero third-party packages; opens index.html directly via file:/// protocol.
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const deckDir = path.resolve(here, "..");
const indexUrl = pathToFileURL(path.join(deckDir, "index.html")).href;
const outDir =
  process.env.DECK_QA_OUTPUT ||
  "C:\\Users\\aryqn\\.gemini\\antigravity\\brain\\22b4a98c-a20f-4b9c-84fb-7b9f6177e0fe\\scratch\\deck_qa";
await mkdir(outDir, { recursive: true });

const chrome = process.env.DECK_QA_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const debugPort = Number(process.env.DECK_QA_PORT || 19331);
const child = spawn(
  chrome,
  [
    "--headless",
    "--disable-gpu",
    "--in-process-gpu",
    "--no-sandbox",
    "--disable-gpu-compositing",
    "--no-first-run",
    "--disable-extensions",
    "--disable-background-networking",
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${path.join(outDir, "browser-profile")}`,
    "about:blank",
  ],
  { windowsHide: true, stdio: "ignore" }
);

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let socket;

try {
  let target;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      target = list.find((t) => t.type === "page");
      if (target) break;
    } catch {}
    await pause(200);
  }
  if (!target) throw new Error("Chromium DevTools endpoint unavailable");

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    socket.addEventListener("open", res, { once: true });
    socket.addEventListener("error", rej, { once: true });
  });

  let counter = 0;
  const waiting = new Map();
  const errors = [];
  socket.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = waiting.get(msg.id);
      if (p) {
        waiting.delete(msg.id);
        msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
      }
    }
    if (msg.method === "Runtime.exceptionThrown") {
      errors.push("EXCEPTION: " + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errors.push("CONSOLE_ERROR: " + msg.params.args.map((a) => a.value || a.description).join(" "));
    }
  });

  const call = (method, params = {}, timeoutMs = 20000) =>
    new Promise((resolve, reject) => {
      const id = ++counter;
      const timer = setTimeout(() => {
        if (waiting.has(id)) {
          waiting.delete(id);
          reject(new Error(`CDP call timed out after ${timeoutMs}ms: ${method}`));
        }
      }, timeoutMs);
      waiting.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const res = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || "Eval failed");
    }
    return res.result.value;
  };
  const waitFor = async (expr) => {
    for (let i = 0; i < 80; i++) {
      if (await evaluate(expr)) return;
      await pause(100);
    }
    throw new Error("Timed out waiting for: " + expr);
  };

  await call("Page.enable");
  await call("Runtime.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: indexUrl });
  await waitFor("!!window.__DECK_API__ && document.querySelectorAll('.slide').length > 0");
  await evaluate("document.fonts.ready");
  await pause(300);

  // Check fonts loaded
  const fontsLoaded = await evaluate(`
    [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family)
  `);
  const uniqueFonts = [...new Set(fontsLoaded.map((f) => f.replace(/"/g, "")))];
  console.log("Loaded fonts:", uniqueFonts.join(", "));
  for (const required of ["Inter", "JetBrains Mono"]) {
    if (!uniqueFonts.some((f) => f.toLowerCase().includes(required.toLowerCase()))) {
      throw new Error(`Required font not loaded: ${required} (got: ${uniqueFonts.join(", ")})`);
    }
  }

  // Sweep all 3 decks & every slide at 1280x720 and 1920x1080
  const deckIds = await evaluate("window.__DECK_API__.deckIds()");
  console.log("Decks:", deckIds.join(", "));
  const issues = [];
  let slidesChecked = 0;

  for (const vp of [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
  ]) {
    await call("Emulation.setDeviceMetricsOverride", { ...vp, deviceScaleFactor: 1, mobile: false });
    await pause(150);

    for (const deckId of deckIds) {
      await evaluate(`window.__DECK_API__.loadDeck(${JSON.stringify(deckId)}, 0)`);
      await pause(150);
      const total = await evaluate("window.__DECK_API__.getState().total");

      for (let i = 0; i < total; i++) {
        await evaluate(`window.__DECK_API__.goTo(${i}, { revealAll: true, instant: true })`);
        await pause(40);

        const check = await evaluate(`(() => {
          const slide = document.querySelector('.slide.is-active');
          const main = slide.querySelector('.slide-main');
          const imgs = [...slide.querySelectorAll('img')].map(img => ({
            src: img.getAttribute('src'),
            ok: img.complete && img.naturalWidth > 0,
            nw: img.naturalWidth,
            nh: img.naturalHeight,
          }));
          const sancharLogo = imgs.some(x => /sanchar-logo|asset\\/logo|logo&typo|logo-geometric/i.test(x.src || ''));
          const pensLogo = imgs.some(x => /logo-pens\\.png/i.test(x.src || ''));
          const badWord = /goodput/i.test(slide.innerText || '');
          // Check inner children overflow inside .slide-main (allow 3px subpixel rounding)
          const mainRect = main.getBoundingClientRect();
          const slideRect = slide.getBoundingClientRect();
          const overflowY = main.scrollHeight > main.clientHeight + 3;
          const overflowX = main.scrollWidth > main.clientWidth + 3;
          const footerRect = slide.querySelector('.slide-footer')?.getBoundingClientRect();
          const clipsFooter = footerRect ? main.getBoundingClientRect().bottom > footerRect.top + 2 : false;
          // Also inspect cards inside main for clipping
          const clippedCards = [];
          slide.querySelectorAll('.card, .milestone-item, .roadmap-row, .conclusion-card, .table-card').forEach(el => {
            if (el.scrollHeight > el.clientHeight + 4) {
              clippedCards.push(el.className + ':' + el.scrollHeight + '>' + el.clientHeight);
            }
          });
          return {
            layout: slide.getAttribute('data-layout'),
            imgs,
            sancharLogo,
            pensLogo,
            badWord,
            overflowY,
            overflowX,
            mainScrollH: main.scrollHeight,
            mainClientH: main.clientHeight,
            mainScrollW: main.scrollWidth,
            mainClientW: main.clientWidth,
            clipsFooter,
            clippedCards,
            docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          };
        })()`);

        slidesChecked++;
        const tag = `${vp.width}x${vp.height} ${deckId} #${i + 1} (${check.layout})`;
        for (const img of check.imgs) {
          if (!img.ok) issues.push(`${tag}: broken image ${img.src}`);
        }
        if (check.sancharLogo) issues.push(`${tag}: forbidden SANCHAR logo referenced`);
        if (!check.pensLogo) issues.push(`${tag}: missing PENS logo`);
        if (check.badWord) issues.push(`${tag}: forbidden term 'goodput' found`);
        if (check.overflowY) issues.push(`${tag}: vertical overflow (${check.mainScrollH} > ${check.mainClientH})`);
        if (check.overflowX) issues.push(`${tag}: horizontal overflow (${check.mainScrollW} > ${check.mainClientW})`);
        if (check.clipsFooter) issues.push(`${tag}: main clips footer`);
        if (check.docOverflowX) issues.push(`${tag}: document horizontal overflow`);
        if (check.clippedCards.length) issues.push(`${tag}: clipped boxes ${check.clippedCards.join(", ")}`);
      }
    }
  }

  // Test interactive controls at 1280x720
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await evaluate("window.__DECK_API__.loadDeck('sidang-progress', 0)");
  await evaluate("window.__DECK_API__.applyTheme('light')");

  // Immediate next() slide advance (no multi-click fragment stepping)
  await evaluate("window.__DECK_API__.goTo(1, { instant: true })");
  await evaluate("window.__DECK_API__.next()");
  const nextIdx = await evaluate("window.__DECK_API__.getState().index");
  if (nextIdx !== 2) issues.push(`Immediate next() failed: expected slide index 2, got ${nextIdx}`);

  // Clickable two-tier top navbar navigation test (Row 2 tab + Row 1 slide jump)
  await evaluate("document.querySelector('.slide.is-active .breadcrumb-item[data-go=\"14\"]').click()");
  const afterTab = await evaluate("window.__DECK_API__.getState().index");
  if (afterTab !== 14) issues.push(`Topbar tab click failed: expected 14 (Lampiran A1), got ${afterTab}`);
  await evaluate("document.querySelector('.slide.is-active .jump-btn[data-go=\"9\"]').click()");
  const afterJump = await evaluate("window.__DECK_API__.getState().index");
  if (afterJump !== 9) issues.push(`Topbar jump click failed: expected 9 (Slide 10), got ${afterJump}`);
  await evaluate("document.querySelector('.slide.is-active .header-brand-btn[data-go=\"0\"]').click()");
  const afterBrand = await evaluate("window.__DECK_API__.getState().index");
  if (afterBrand !== 0) issues.push(`Topbar brand click failed: expected 0 (Cover), got ${afterBrand}`);

  // Transition switcher
  for (const mode of ["fade", "depth", "glide"]) {
    await evaluate(`window.__DECK_API__.applyTransition(${JSON.stringify(mode)})`);
    const got = await evaluate("document.querySelector('#deck-viewport').getAttribute('data-transition')");
    if (got !== mode) issues.push(`Transition switch failed for ${mode}: got ${got}`);
  }

  // Overview, Notes, Zoom
  await evaluate("window.__DECK_API__.setOverview(true)");
  if (await evaluate("document.querySelector('#overview-modal').hidden")) issues.push("Overview modal failed to open");
  await evaluate("window.__DECK_API__.setOverview(false)");

  await evaluate("window.__DECK_API__.setNotes(true)");
  if (await evaluate("document.querySelector('#notes-drawer').hidden")) issues.push("Notes drawer failed to open");
  await evaluate("window.__DECK_API__.setNotes(false)");

  await evaluate("window.__DECK_API__.openZoom('assets/figures/fig4-7-e3-hop2-distance-qos.png', 'Test zoom')");
  if (await evaluate("document.querySelector('#zoom-modal').hidden")) issues.push("Zoom modal failed to open");
  await evaluate("window.__DECK_API__.closeZoom()");

  // Capture representative Light & Dark screenshots (with HUD hidden cleanly for pure slide view)
  const captures = [
    { deck: "sidang-progress", idx: 0, theme: "light", name: "sidang-01-cover-light.png" },
    { deck: "sidang-progress", idx: 0, theme: "dark", name: "sidang-01-cover-dark.png" },
    { deck: "sidang-progress", idx: 2, theme: "light", name: "sidang-03-kpi-light.png" },
    { deck: "sidang-progress", idx: 2, theme: "dark", name: "sidang-03-kpi-dark.png" },
    { deck: "sidang-progress", idx: 3, theme: "light", name: "sidang-04-arch-light.png" },
    { deck: "sidang-progress", idx: 4, theme: "light", name: "sidang-05-pacing-light.png" },
    { deck: "sidang-progress", idx: 5, theme: "light", name: "sidang-06-demo-light.png" },
    { deck: "sidang-progress", idx: 6, theme: "light", name: "sidang-07-table-light.png" },
    { deck: "sidang-progress", idx: 9, theme: "light", name: "sidang-10-e3-light.png" },
    { deck: "sidang-progress", idx: 9, theme: "dark", name: "sidang-10-e3-dark.png" },
    { deck: "sidang-progress", idx: 11, theme: "light", name: "sidang-12-roadmap-light.png" },
    { deck: "sidang-progress", idx: 12, theme: "light", name: "sidang-13-conclusion-light.png" },
    { deck: "sidang-progress", idx: 12, theme: "dark", name: "sidang-13-conclusion-dark.png" },
    { deck: "sidang-progress", idx: 14, theme: "light", name: "sidang-a1-appendix-light.png" },
    { deck: "sidang-progress", idx: 15, theme: "light", name: "sidang-a2-scenarios-light.png" },
    { deck: "bimbingan", idx: 0, theme: "light", name: "bimbingan-01-cover-light.png" },
    { deck: "bimbingan", idx: 4, theme: "dark", name: "bimbingan-05-roadmap-dark.png" },
  ];

  // Wait longer on animated slides (counters + stagger) before capturing
  for (const cap of captures) {
    await evaluate(`window.__DECK_API__.loadDeck(${JSON.stringify(cap.deck)}, ${cap.idx})`);
    await evaluate(`window.__DECK_API__.applyTheme(${JSON.stringify(cap.theme)})`);
    await evaluate(`window.__DECK_API__.goTo(${cap.idx}, { revealAll: true, instant: true })`);
    await pause(650);
    // Keep HUD hidden on all static captures so footer stays unobstructed
    await evaluate("document.querySelector('#deck-hud').classList.add('is-idle')");
    const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(path.join(outDir, cap.name), Buffer.from(shot.data, "base64"));
  }

  // Verify @media print layout via Emulation.setEmulatedMedia + Page.printToPDF (skip when --skip-pdf)
  if (!process.argv.includes("--skip-pdf")) {
    await evaluate("window.__DECK_API__.loadDeck('sidang-progress', 0)");
    await evaluate("window.__DECK_API__.applyTheme('light')");
    await pause(250);
    try {
      await call("Emulation.setEmulatedMedia", { media: "print" });
      await pause(150);
      const pdf = await call(
        "Page.printToPDF",
        {
          landscape: true,
          paperWidth: 13.333,
          paperHeight: 7.5,
          marginTop: 0,
          marginBottom: 0,
          marginLeft: 0,
          marginRight: 0,
          printBackground: true,
          scale: 1,
          preferCSSPageSize: false,
        },
        15000
      );
      await call("Emulation.setEmulatedMedia", { media: "screen" });
      const pdfBuf = Buffer.from(pdf.data, "base64");
      const pdfPath = path.join(outDir, "sidang-progress-test.pdf");
      await writeFile(pdfPath, pdfBuf);
      console.log(`Test PDF exported: ${pdfPath} (${pdfBuf.length.toLocaleString()} B)`);
    } catch (err) {
      console.log("PDF export note:", err.message);
    }
  }

  console.log(`Slides checked: ${slidesChecked} across ${deckIds.length} decks × 2 viewports`);
  console.log(`Console/Runtime errors: ${errors.length}`);
  console.log(`QA issues: ${issues.length}`);
  if (errors.length) console.log(errors.join("\n"));
  if (issues.length) console.log(issues.join("\n"));
  if (errors.length || issues.length) process.exitCode = 1;
  else console.log("ALL AUTOMATED CHECKS PASSED.");
} finally {
  if (socket) socket.close();
  child.kill();
}
