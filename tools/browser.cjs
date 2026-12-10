const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

function launchBrowser(adapter = process.env.CAMPUS_ADAPTER) {
  const args = adapter ? ["--use-angle=d3d11", "--use-adapter-luid=" + adapter] : [];
  return chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined, args });
}

function watchErrors(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  return errors;
}

async function openCampus(page, file, timeout) {
  await page.goto(pathToFileURL(path.resolve(file)).href);
  await page.waitForFunction(() => window.hujiang, null, { timeout });
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const quality = document.getElementById("quality");
    quality.value = "2";
    quality.dispatchEvent(new Event("change"));
  });
}

const poses = {
  auditorium: [[21, 1.73, -3], [32, 3, -16]],
  yates: [[120.8, 3.8, -60.3], [103, 7.55, -65.3]],
  gate: [[-317.4, 1.8, -4.9], [-306.45, 2.1, -9.5]],
  grove: [[71, 1.73, -39.8], [40, 3.8, -34]],
  aerial: [[-155, 246, 300], [-12, 0, -26]],
};
async function pose(page, name) {
  await page.evaluate(([eye, at]) => {
    const vector = new THREE.Vector3(...eye).sub(new THREE.Vector3(...at));
    hujiang.setView(...at, vector.length(), Math.atan2(vector.x, vector.z), Math.acos(vector.y / vector.length()));
  }, poses[name]);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
async function captureViews(page, output, type) {
  const hidden = await page.addStyleTag({ content: "body > :not(#view), #pins { visibility: hidden!important }" });
  const jpeg = type === "jpeg";
  try {
    for (const name of Object.keys(poses)) {
      await pose(page, name);
      const file = path.join(output, name + (jpeg ? ".jpg" : ".png"));
      await page.screenshot({ path: file, type, ...(jpeg ? { quality: 92 } : {}) });
    }
  } finally {
    await hidden.evaluate(node => node.remove());
  }
}

module.exports = { launchBrowser, openCampus, watchErrors, captureViews, poses, pose };
