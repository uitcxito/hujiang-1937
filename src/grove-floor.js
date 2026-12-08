// Three different sprays of arching strap leaves share one texture and material.
function groveSedgeGeometry(random) {
  const width = 256, height = 160, c = canvas(3 * width, height), ctx = c.getContext("2d");
  const positions = [], normals = [], uv = [], indices = [];
  for (let strip = 0; strip < 3; strip++) {
    // Distribute the roots across a small swath. Short leaning leaves fill the space
    // between the taller arching ones, including the otherwise bare gap at soil level.
    ctx.save();
    ctx.translate(strip * width, 0);
    const lean = (random() - 0.5) * 45;
    for (let i = 0; i < 195; i++) {
      const root = 28 + random() * 200;
      const reach = (random() - 0.5) * 118 + lean + (root - 128) * 0.32;
      const tip = Math.max(4, Math.min(width - 4, root + reach));
      const edge = Math.abs(root - 128) / 128;
      const rise = (0.54 + random() * 0.46) * (111 - edge * 42);
      const tipY = height - rise * (1 - Math.abs(reach) / 188);
      const kneeX = root + (tip - root) * 0.4, kneeY = height - rise * 1.58;
      const bladeWidth = 1.0 + 1.35 * random();
      const shade = 26 + random() * 10;
      const ink = ctx.createLinearGradient(0, height, 0, tipY);
      ink.addColorStop(0, 'hsl(116, 17%, ' + (shade - 7) + '%)');
      ink.addColorStop(0.65, 'hsl(111, 19%, ' + shade + '%)');
      ink.addColorStop(1, 'hsl(96, 18%, ' + (shade + 2) + '%)');
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.moveTo(root - bladeWidth, height);
      ctx.quadraticCurveTo(kneeX - bladeWidth, kneeY, tip, tipY);
      ctx.quadraticCurveTo(kneeX + bladeWidth, kneeY, root + bladeWidth, height);
      ctx.fill();
    }
    ctx.restore();
    const a = strip * Math.PI / 3, dx = Math.cos(a), dz = Math.sin(a);
    const base = positions.length / 3;
    for (const [t, y, bend] of [[0, 0, 0], [1, 0.39, 0.15]]) {
      for (const side of [-1, 1]) {
        positions.push(side * dx * 0.55 - dz * bend, y, side * dz * 0.55 + dx * bend);
        normals.push(dx * side * 0.19, 0.98, dz * side * 0.19);
        uv.push((strip + (side + 1) / 2) / 3, t);
      }
    }
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshLambertMaterial({ map, alphaTest: 0.28, side: T.DoubleSide });
  material.onBeforeCompile = lightPlantCards;
  return { geometry, material };
}

function groveFanPalmGeometry(random) {
  const positions = [], colors = [], indices = [];
  function vertex(x, y, z, rgb, light) {
    positions.push(x, y, z);
    colors.push(rgb[0] * light, rgb[1] * light, rgb[2] * light);
    return positions.length / 3 - 1;
  }
  const bark = [0.085, 0.058, 0.032], frond = [0.054, 0.15, 0.069];
  // Rough leaf bases wrap a slender trunk just below the fan.
  for (let k = 0; k <= 32; k++) {
    const y = 3.2 * k / 32;
    const radius = 0.105 + 0.018 * (k % 2) + 0.03 * Math.pow(k / 32, 2);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const base = vertex(Math.cos(a) * radius + 0.13 * (k / 32) ** 2, y,
        Math.sin(a) * radius, bark, 0.67 + 0.37 * (k % 2) + 0.2 * random());
      if (k > 0) {
        const next = i === 7 ? base - 7 : base + 1;
        indices.push(base - 8, base, next - 8, next - 8, base, next);
      }
    }
  }
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4 + random() * 0.17, dx = Math.cos(a), dz = Math.sin(a);
    const lift = (i / 17) * 1.5 - 0.51;
    const reach = 0.59 + random() * 0.24, spread = 0.59 + random() * 0.21;
    const centerY = 2.96 + i * 0.015;
    const hubX = 0.13 + dx * reach, hubZ = dz * reach, hubY = centerY + lift * 0.52;
    const root = vertex(0.13, centerY, 0, bark, 0.86);
    const petioleL = vertex(hubX - dz * 0.027, hubY, hubZ + dx * 0.027, frond, 0.66);
    const petioleR = vertex(hubX + dz * 0.027, hubY, hubZ - dx * 0.027, frond, 0.66);
    indices.push(root, petioleL, petioleR);
    const tilt = 0.22 + lift;
    const fan = vertex(hubX, hubY, hubZ, frond, 0.58);
    const segments = 23;
    // A pleated palmate blade opens into split, dropping points around a single hub.
    function blade(angle, r, yOffset, light) {
      const along = Math.cos(angle) * r, across = Math.sin(angle) * r;
      return vertex(hubX + dx * Math.cos(tilt) * along - dz * across,
        hubY + Math.sin(tilt) * along + yOffset,
        hubZ + dz * Math.cos(tilt) * along + dx * across, frond, light);
    }
    let last = blade(-1.58, spread * 0.52, -0.035, 0.66);
    for (let j = 0; j < segments; j++) {
      const angle = -1.58 + (j + 0.5) * 3.16 / segments;
      const fold = blade(angle, spread * 0.58, 0.065, 1.05);
      const notch = blade(angle + 1.58 / segments, spread * (0.53 + random() * 0.14), 0, 0.66);
      const tip = blade(angle, spread * (0.88 + random() * 0.14), -0.09 - random() * 0.14, 0.86);
      indices.push(fan, last, fold, last, tip, fold, fan, fold, notch, fold, tip, notch);
      last = notch;
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// All coordinates and clearances are in world metres. Palm heights measure to the crown base.
function plantGroveFloor(scene, bounds, canPlant, palms, useCoverage) {
  let seed = 0x54391a;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const [minX, minZ, maxX, maxZ] = bounds;
  const tufts = [], spacing = 0.48;
  for (let rowZ = minZ; rowZ < maxZ; rowZ += spacing) {
    for (let rowX = minX; rowX < maxX; rowX += spacing) {
      const x = rowX + (0.17 + 0.66 * random()) * spacing;
      const z = rowZ + (0.17 + 0.66 * random()) * spacing;
      const s = 0.77 + random() * 0.41 + 0.13 * Math.sin(1.24 * x + 0.57 * z);
      // Allow leaf tips to soften the shoulder, while palm stems use full clearance.
      if (canPlant(x, z, 0.20 * s, 0.78)) tufts.push([x, z, s]);
    }
  }
  const dummy = new T.Object3D();
  if (tufts.length) {
    const { geometry, material } = groveSedgeGeometry(random);
    const fading = material.clone();
    fading.onBeforeCompile = shader => {
      lightPlantCards(shader);
      shader.vertexShader = "varying float bedCoverage;\n" + shader.vertexShader.replace("#include <begin_vertex>",
        `#include <begin_vertex>
         float range=distance(cameraPosition,instanceMatrix[3].xyz);
         bedCoverage=(1.-smoothstep(65.,75.,range))*(1.-smoothstep(30.,38.,cameraPosition.y));`);
      shader.fragmentShader = "varying float bedCoverage;\n" + lodNoise + "\n" + shader.fragmentShader.replace(
        "#include <alphatest_fragment>", "if(bedCoverage<1. && lodNoise()>=bedCoverage) discard;\n#include <alphatest_fragment>");
    };
    const cell = (x,z) => Math.min(3,Math.floor(4*(x-minX)/(maxX-minX))) +
      4*Math.min(3,Math.floor(4*(z-minZ)/(maxZ-minZ)));
    const counts = Array(16).fill(0);
    for (const [x,z] of tufts) counts[cell(x,z)]++;
    const beds = counts.map(count => new T.InstancedMesh(geometry,material,count));
    for (const bed of beds) {
      bed.name = "水杉林 · 林下地被";
      bed.receiveShadow = true;
      bed.count = 0;
      scene.add(bed);
    }
    const shade = new T.Color();
    tufts.forEach(([x, z, s]) => {
      const bed = beds[cell(x,z)], i = bed.count++;
      dummy.position.set(x, groundY(x, z) - 0.013, z);
      dummy.scale.set(s, s * (0.84 + 0.24 * random()), s);
      dummy.rotation.set((random() - 0.5) * 0.13, random() * Math.PI * 2, (random() - 0.5) * 0.13);
      dummy.updateMatrix();
      bed.setMatrixAt(i, dummy.matrix);
      bed.setColorAt(i, shade.setScalar(0.86 + 0.14 * random()));
    });
    const depth = plantCoverageMaterial(material,false), fadingDepth = plantCoverageMaterial(fading,false);
    const color = plantCoverageMaterial(material,true);
    const coverage = beds.map(bed => {
      bed.computeBoundingSphere();
      const mesh = new T.InstancedMesh(geometry,depth,bed.count);
      mesh.name = "Sedge coverage";
      mesh.instanceMatrix = bed.instanceMatrix;
      mesh.boundingSphere = bed.boundingSphere;
      scene.add(mesh);
      return mesh;
    });
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function(renderer,stage,camera) {
      before.call(this,renderer,stage,camera);
      const y = camera.position.y;
      const prepass = useCoverage(camera);
      for (const [i,bed] of beds.entries()) {
        const sphere = bed.boundingSphere, distance = sphere.center.distanceTo(camera.position);
        bed.visible = y < 38 && distance < 75+sphere.radius;
        const close = y <= 30 && distance+sphere.radius <= 65;
        coverage[i].visible = prepass && bed.visible;
        coverage[i].material = close ? depth : fadingDepth;
        bed.material = prepass ? color : close ? material : fading;
        // Render front-to-back after tree coverage and before ground shading.
        coverage[i].renderOrder = 1 + distance/(1+distance);
        bed.renderOrder = prepass ? 4 : coverage[i].renderOrder;
      }
    };
  }
  const available = palms.filter(([x, z, h]) => canPlant(x, z, 1.7 * h / 3.2));
  if (!available.length) return null;
  const fan = new T.InstancedMesh(groveFanPalmGeometry(random),
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), available.length);
  fan.name = "水杉林 · 棕榈";
  available.forEach(([x, z, height], i) => {
    const y = groundY(x, z), s = height / 3.2;
    dummy.position.set(x, y, z);
    dummy.scale.setScalar(s);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    dummy.updateMatrix();
    fan.setMatrixAt(i, dummy.matrix);
    treeTrunks.push({ x, z, r: s * 0.19, crownRadius: s * 1.7,
      top: y + height + s * 1.2, species: "棕榈" });
  });
  fan.castShadow = fan.receiveShadow = true;
  scene.add(fan);
  return fan;
}
