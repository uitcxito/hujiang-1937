// Coordinates in metres, with an inset for plant spread at the four edges.
function insideGrove(x, z, inset = 0) {
  return Math.abs(x - redwoodGrove.x) <= redwoodGrove.w / 2 - inset &&
    Math.abs(z - redwoodGrove.z) <= redwoodGrove.d / 2 - inset;
}

function plantCampusGrove(scene, useCoverage) {
  const g = redwoodGrove;
  const bounds = [g.x - g.w / 2, g.z - g.d / 2, g.x + g.w / 2, g.z + g.d / 2];
  const clearGround = (x, z, margin, roadCutoff = 0.08) => {
    if (!insideGrove(x, z, margin) || surf(x, z) > roadCutoff) return false;
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      if (surf(x + margin * Math.cos(angle), z + margin * Math.sin(angle)) > roadCutoff) return false;
    }
    return true;
  };
  const palms = [[1021, 284, 4.2], [1025, 321, 5.1], [1057, 315, 3.3],
    [1068, 281, 4.8], [1070, 308, 5.4], [1098, 319, 4.1], [1090, 270, 3.8]]
    .map(([u, v, h]) => [...point(u, v), h]);
  const sites = [];
  let seed = 1937183;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  // Loose rows let clusters overlap overhead while leaving the brick paths open at eye level.
  const [eyeX, eyeZ] = point(...g.approach), [hallX, hallZ] = point(907, 338);
  const library = byId.get(142), [doorX, doorZ] = point(...library.approach);
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 9; col++) {
      const x = bounds[0] + (col + 0.5 + (random() - 0.5) * 0.63) * g.w / 9;
      const z = bounds[1] + (row + 0.5 + (random() - 0.5) * 0.63) * g.d / 9;
      const size = 0.83 + random() * 0.32;
      if (!clearGround(x, z, 1.05)) continue;
      if (treeTrunks.some(t => Math.hypot(x - t.x, z - t.z) < 3.5) ||
          palms.some(([px, pz]) => Math.hypot(x - px, z - pz) < 2.4)) continue;
      const sightZ = eyeZ + (x - eyeX) * (hallZ - eyeZ) / (hallX - eyeX);
      if (x < eyeX && Math.abs(z - sightZ) < 1.5) continue;
      if (Math.hypot(x - doorX, z - doorZ) < 3.2) continue;
      sites.push([x, z, size]);
    }
  }
  const trunks = plantRedwoods(scene, sites, useCoverage);
  const palmMesh = plantGroveFloor(scene, bounds, clearGround, palms, useCoverage);
  if (palmMesh) trunks.push(palmMesh);
  return trunks;
}
