// Reproduce the comparison with the same poses, drawing buffer and quality settings on both revisions.
const fs = require("node:fs");
const { launchBrowser, openCampus, watchErrors, captureViews, poses, pose } = require("./browser.cjs");
async function run() {
  const [pageFile, output] = process.argv.slice(2);
  if (!pageFile || !output)
    throw Error("Usage: node tools/art-review.cjs <page.html> <output-dir>");
  fs.mkdirSync(output, { recursive: true });
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const errors = watchErrors(page);
    await openCampus(page, pageFile, 90000);
    const graphics = await page.evaluate(() => {
      const r = hujiang.renderer,
        gl = r.getContext(),
        ext = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        gpu: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        samples: gl.getParameter(gl.SAMPLES),
        width: gl.drawingBufferWidth,
        height: gl.drawingBufferHeight,
        trees: hujiang.treeTrunks.length,
      };
    });
    await captureViews(page, output, "jpeg");
    console.log(JSON.stringify(graphics));
    if (errors.length) throw Error(errors.join("\n"));
  } finally {
    await browser.close();
  }
}
module.exports = { poses, pose };
if (require.main === module) run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
