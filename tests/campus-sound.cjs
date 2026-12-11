const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { simulateWalkAudio } = require("./helpers/walk-audio.cjs");

const root = path.resolve(__dirname, "..");
const catalog = require("../试听/鸟鸣库/catalog.json");
const garden = { x: 232.053004, z: -70.005896 }, bank = { x: 279.558566, z: -81.778839 };
const face = Math.atan2(0.7984765, -0.6020259);
const pose = (at, point, yaw = face) => ({ at, ...point, yaw });
const rate = 48000;

// The two approved auditions are stereo PCM16. Read the RIFF chunks so metadata
// can change without moving the listening windows.
function readAudition(file) {
  const bytes = fs.readFileSync(path.join(root, "试听/江水调轻", file));
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  for (let p = 12; p + 8 <= bytes.length;) {
    const id = bytes.toString("ascii", p, p + 4), size = bytes.readUInt32LE(p + 4);
    p += 8;
    if (id === "fmt ") {
      assert.equal(bytes.readUInt16LE(p), 1);
      assert.equal(bytes.readUInt16LE(p + 2), 2);
      assert.equal(bytes.readUInt32LE(p + 4), rate);
      assert.equal(bytes.readUInt16LE(p + 14), 16);
    }
    if (id === "data") return bytes.subarray(p, p + size);
    p += size + size % 2;
  }
  throw new Error("Missing PCM in " + file);
}

// Mean square in stereo and after folding both channels to mono.
function referenceLevels(bytes, from, to) {
  let stereo = 0, mono = 0;
  const begin = Math.round(from * rate), end = Math.round(to * rate);
  for (let i = begin; i < end; i++) {
    const l = bytes.readInt16LE(i * 4) / 32768, r = bytes.readInt16LE(i * 4 + 2) / 32768;
    stereo += (l * l + r * r) / 2;
    mono += ((l + r) / 2) ** 2;
  }
  return [stereo, mono].map(v => v / (end - begin));
}

async function checkWater(page) {
  const walking = readAudition("01-生物园到江边.wav"), stations = readAudition("02-蓝线外到红线内.wav");
  const dx = bank.x - garden.x, dz = bank.z - garden.z, length = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, -dz);
  const route = [0, 12, 35.5, 12 + length / 2, 37, 38, 39, 45].map(at => {
    const progress = Math.min(1, Math.max(0, (at - 12) * 2 / length));
    const turn = Math.min(1, Math.max(0, (at - 35.5) / 3.5));
    return pose(at, { x: garden.x + dx * progress, z: garden.z + dz * progress },
      yaw + (face - yaw) * turn ** 2 * (3 - 2 * turn));
  });
  async function render(seconds, poses, windows) {
    await page.evaluate(simulateWalkAudio, { seed: 193706, seconds, poses, render: true, soloWater: true, volumePercent: 70 });
    return page.evaluate(windows => {
      const audio = window.walkAudioRender, l = audio.getChannelData(0), r = audio.getChannelData(1);
      return windows.map(([a, b]) => {
        const start = Math.round(a * audio.sampleRate), end = Math.round(b * audio.sampleRate);
        let stereo = 0, mono = 0;
        for (let i = start; i < end; i++) {
          stereo += (l[i] ** 2 + r[i] ** 2) / 2;
          mono += ((l[i] + r[i]) / 2) ** 2;
        }
        return [stereo, mono].map(v => v / (end - start));
      });
    }, windows);
  }
  const errors = [];
  function compare(levels, file, from, to) {
    referenceLevels(file, from, to).forEach((v, i) => {
      const db = Math.abs(10 * Math.log10(levels[i] / v));
      assert(db <= 1, `Water differs by ${db.toFixed(2)} dB at ${from}–${to} seconds, channel mix ${i}`);
      errors.push(db);
    });
  }
  // These windows contain only the water in the published mixes.
  const windows = [[6, 7.6], [11.7, 14.71], [18.53, 20.96], [25.22, 26.29], [31.25, 35.64], [40.5, 43.7]];
  const walk = await render(45, route, windows);
  windows.forEach(([from, to], i) => compare(walk[i], walking, from, to));
  const road = [{ x: -65.6336, z: 1.4478 }, { x: 32.616255, z: 6.965311 }, { x: 208.088087, z: 13.013586 }];
  const stationLevels = [];
  for (const [i, point] of road.entries()) {
    const [levels] = await render(8, [pose(0, point)], [[5, 7.6]]);
    if (!i) assert.deepEqual(levels, [0, 0]);
    else compare(levels, stations, i * 8 + 5, i * 8 + 7.6);
    stationLevels.push(levels[0]);
  }
  const bandDb = 10 * Math.log10(stationLevels[1] / stationLevels[2]);
  assert(Math.abs(bandDb + 18) < 1);
  console.log(`River vs both WAVs: largest stereo/mono error ${Math.max(...errors).toFixed(3)} dB, midfield ${bandDb.toFixed(2)} dB, outside silent.`);
}

async function checkChorus(page) {
  const woods = { x: 137, z: -34 }, shade = { x: -294, z: -9 };
  const listen = options => page.evaluate(simulateWalkAudio, { seed: 193706, traceBirds: true, ...options });
  const species = bird => bird.name.split("-")[0];
  const siteKey = p => [p.x, p.z].join(",");
  const { birds } = await listen({ seconds: 1200, poses: [
    pose(0, woods), pose(590, woods), pose(660, garden), pose(960, garden), pose(990, bank),
  ] });
  const takes = new Set(birds.map(b => b.name));
  assert.equal(takes.size, 31);
  assert.deepEqual(takes, new Set(catalog.clips.map(c => c.id)));
  const last = new Map();
  for (const bird of birds) {
    const kind = species(bird);
    assert.notEqual(bird.name, last.get(kind), "Immediate repeat of " + bird.name);
    last.set(kind, bird.name);
    if (bird.layer === "distant") {
      assert(bird.hz > 0 && bird.hz <= 4150 && bird.rate >= 0.96 && bird.rate <= 1.04);
    } else {
      assert.equal(bird.layer, "foreground");
      assert(bird.rate >= 0.985 && bird.rate <= 1.015);
    }
  }
  assert.equal(last.size, 7);
  const trees = new Set(await page.evaluate(() => hujiang.treeTrunks.map(t => [t.x, t.z].join(","))));
  const leads = birds.filter(b => b.role === "lead");
  const bouts = new Set();
  for (const [i, bird] of leads.entries()) {
    const kind = species(bird);
    if (kind === "swallow" || kind === "parrotbill") continue;
    const perch = siteKey(bird.perch);
    assert(trees.has(perch), "Tree-dwelling lead sang away from a campus tree");
    if (i && species(leads[i - 1]) === kind && siteKey(leads[i - 1].perch) === perch) bouts.add(perch);
  }
  assert(bouts.size > 1, "Multi-phrase lead bouts on several different real trees");

  const dense = await listen({ seconds: 180, poses: [pose(0, woods)] });
  const scattered = await listen({ seconds: 180, poses: [pose(0, shade)] });
  for (const layer of ["foreground", "distant"]) {
    const count = scene => scene.birds.filter(b => b.layer === layer).length;
    assert(count(scattered) > 0 && count(dense) >= count(scattered) * 1.5, layer + " density contrast");
    console.log(layer + " calls in 3 minutes: woods " + count(dense) + ", shade " + count(scattered));
  }

  // Cross the reset threshold in one mixer update, mid-phrase in both layers.
  const jump = await listen({ seconds: 12, poses: [pose(0, woods), pose(4.6, woods),
    pose(4.61, { x: woods.x + 18.1, z: woods.z })], probes: [4.6, 4.78] });
  const crossing = jump.birds.filter(b => b.start <= 4.6 && b.end > 4.78);
  assert.deepEqual(new Set(crossing.map(b => b.layer)), new Set(["foreground", "distant"]));
  assert(jump.samples[0].birds.length >= 2);
  assert.deepEqual(jump.samples[1].birds, [], "Old sources stopped before their natural ends");
  assert(jump.birds.some(b => b.start > 4.78), "Birds resume at the new location");

  // Turn during a single audible phrase and check the actual rendered stereo mix.
  const gate = { x: -300, z: 0 }, tree = { x: gate.x + 10, z: gate.z };
  const preview = await listen({ seed: 5, seconds: 8, trees: [tree], shrubs: [], poses: [pose(0, gate, 0)] });
  const call = preview.birds[0];
  assert.deepEqual(call.perch, tree);
  const mid = call.start + Math.min(1.1, (call.end - call.start) * 0.42);
  const turn = await listen({ seed: 5, seconds: Math.ceil(call.end + 0.5), trees: [tree], shrubs: [], render: true,
    poses: [pose(0, gate, 0), pose(mid, gate, 0), pose(mid + 0.3, gate, Math.PI)],
    probes: [mid - 0.15, mid + 0.55] });
  const [before, after] = turn.samples.map(s => s.birds[0]);
  assert.equal(before[0], after[0]);
  assert(before[1] > 0.42 && after[1] < -0.42);
  const sides = await page.evaluate(([a0, a1, b0, b1]) => {
    const a = walkAudioRender;
    return [[a0, a1], [b0, b1]].map(([t0, t1]) => [0, 1].map(c => {
      const samples = a.getChannelData(c).subarray(Math.round(t0 * a.sampleRate), Math.round(t1 * a.sampleRate));
      return samples.reduce((sum, v) => sum + v * v, 0);
    }));
  }, [call.start + 0.25, mid - 0.05, mid + 0.45, Math.min(call.end - 0.2, mid + 1.1)]);
  assert(sides[0][1] > 1.8 * sides[0][0] && sides[1][0] > 1.8 * sides[1][1], "Audible stereo image follows the turn");
  const sparse = await listen({ seconds: 120, poses: [pose(0, shade)], trees: [], shrubs: [] });
  assert(sparse.birds.length > 1 && sparse.birds.every(b => species(b) === "swallow" && b.layer === "foreground"));
  console.log("20 minutes: 31 takes, 7 species, " + bouts.size + " distinct trees with repeated lead phrases.");
}

async function check() {
  const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
  try {
    const page = await browser.newPage({ offline: true });
    await page.goto(pathToFileURL(path.resolve(root, process.argv[2] || "hujiang.html")).href);
    await page.waitForFunction(() => window.hujiang);
    const observations = new Set(catalog.clips.map(c => c.observation));
    const credits = page.locator("#birdCredits li");
    assert.equal(await credits.count(), observations.size);
    assert.deepEqual(new Set(await credits.locator("a:first-of-type").evaluateAll(links => links.map(a => a.href))), observations);
    // Sample the hand-drawn lines at several different latitudes. Walk from the
    // campus across both boundaries checking that approaching the river never gets quieter.
    await page.evaluate(() => {
      for (const v of [61, 787]) {
        const u = riverU(v) - 4 / (SCALE * 0.8);
        if (riverSoundProfile(...point(u, v)).level < 0.9999) throw Error("Lost the bank near the tip at " + v);
      }
      for (const v of [142, 219, 351, 391, 506, 627]) {
        const [, blue, red] = riverSoundLines.find(line => line[0] === v);
        const at = u => riverSoundProfile(...point(u, v)).level;
        if (at(blue - 3) !== 0 || Math.abs(at(red) - 0.199526) > 0.0001) throw Error("Mapped boundary at " + v);
        let prev = 0;
        for (let u = blue; u < riverU(v); u += 1) {
          const level = at(u);
          if (level < prev - 0.000001) throw Error("Reversed water gradient at " + v);
          prev = level;
        }
      }
    });
    await checkChorus(page);
    await checkWater(page);
  } finally { await browser.close(); }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
