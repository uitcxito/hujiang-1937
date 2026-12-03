// Exercise the photo viewpoint and the paths in the standalone tour.
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

async function check() {
  const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 800, height: 600 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const tour = pathToFileURL(path.join(__dirname, "..", "hujiang.html"));
    tour.hash = "redwood-grove";
    await page.goto(tour.href);
    await page.waitForFunction(() => window.hujiang, null, { timeout: 90000 });
    await page.keyboard.press("Escape");

    function viewpoint() {
      const { camera, player } = hujiang;
      const hall = byId.get(121);
      const facade = new THREE.Vector3(hall.x + 15.5, 5.8, hall.z + 7.5);
      const projected = facade.project(camera);
      return {
        mode: hujiang.mode, floor: surf(player.x, player.z), position: player.toArray(),
        legal: hujiang.legal(player.x, player.z), hallOnScreen: projected.toArray(),
      };
    }
    const initial = await page.evaluate(viewpoint);
    assert.equal(initial.mode, "walk");
    assert(initial.legal && initial.floor > 0.5, "The grove entrance must be on a walkable path");
    const [screenX, screenY, depth] = initial.hallOnScreen;
    assert(Math.abs(screenX) < 0.4 && Math.abs(screenY) < 0.7 && depth > 0 && depth < 1,
      "The auditorium's east facade should be in view from the landing");

    const report = await page.evaluate(() => {
      const dorm = byId.get(166), library = byId.get(142), science = byId.get(141), yates = byId.get(153);
      const trees = hujiang.treeTrunks.filter((t) => t.species === "metasequoia");
      const withinQuadrangle = trees.every((t) =>
        t.z > dorm.z + dorm.d / 2 && t.z < library.z - library.d / 2 &&
        t.x > Math.max(science.x + science.w / 2, yates.x + yates.w / 2) &&
        t.x < library.x + library.w / 2);
      // Measure the planting itself. A square landmark outline alone cannot catch a narrow stand.
      const xs = trees.map(t => t.x), zs = trees.map(t => t.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const centreX = (minX + maxX) / 2, centreZ = (minZ + maxZ) / 2;
      const footprint = [maxX - minX, maxZ - minZ];
      const quadrants = new Set(trees.map(t => (t.x > centreX ? 2 : 0) + (t.z > centreZ ? 1 : 0)));
      const spansBuildings = minX < dorm.x && minX < library.x && maxX > dorm.x && maxX > library.x;
      // Sample the painted spline, including the southern and northern connections to the original roads.
      const blocked = [];
      let dormEntrance = false, libraryEntrance = false;
      for (const [, points] of grovePaths) {
        for (const end of [points[0], points[points.length - 1]]) {
          const [x, z] = point(...end);
          // Both access roads lie just outside their respective buildings.
          dormEntrance ||= Math.hypot(x - dorm.x, z - dorm.z) < 16 && z > dorm.z;
          libraryEntrance ||= Math.hypot(x - library.x, z - library.z) < 16 && z < library.z;
        }
        const path = new THREE.SplineCurve(points.map(([u, v]) => new THREE.Vector2(u, v)));
        for (const { x: u, y: v } of path.getPoints(240)) {
          const [x, z] = point(u, v);
          if (surf(x, z) < 0.45 || !hujiang.legal(x, z)) blocked.push([u, v]);
        }
      }
      return { trees: trees.length, withinQuadrangle, blocked, dormEntrance, libraryEntrance,
        footprint, quadrants: quadrants.size, spansBuildings,
        colliding: trees.every(({ x, z }) => !hujiang.legal(x, z)),
        palm: hujiang.treeTrunks.some(t => t.species === "棕榈") };
    });
    assert(report.trees > 12 && report.withinQuadrangle && report.colliding && report.palm);
    const [width, depthInMetres] = report.footprint;
    assert(Math.min(width, depthInMetres) > 32 && Math.max(width, depthInMetres) / Math.min(width, depthInMetres) < 1.2,
      "Expected an approximately square stand, measured " + report.footprint.join(" × ") + " m");
    assert.equal(report.quadrants, 4);
    assert(report.spansBuildings, "Planting should straddle the line from the dormitory to the library");
    assert(report.dormEntrance && report.libraryEntrance, "Expected access from both sides of the grove");
    assert.deepEqual(report.blocked, [], "A trunk or a gap interrupts a grove path");

    const title = await page.evaluate(() => {
      document.getElementById("home").click();
      document.getElementById("guide").click();
      const query = document.getElementById("placeQuery");
      query.value = "水杉林";
      query.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("#placeList button").click();
      const title = document.getElementById("placeTitle").textContent;
      document.getElementById("landHere").click();
      return title;
    });
    assert.equal(title, "水杉林");
    assert.deepEqual((await page.evaluate(viewpoint)).position, initial.position);
    assert.deepEqual(errors, []);
    console.log("Grove deep link, guide landing, auditorium view, planting and walkable paths passed.");
  } finally {
    await browser.close();
  }
}
check().catch((error) => { console.error(error); process.exitCode = 1; });
