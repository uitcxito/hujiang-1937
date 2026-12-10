// Opposite feather-like shoots on a deciduous conifer bough. The small gaps
// between needles are part of the alpha texture, including in its cast shadow.
function redwoodSprayTexture() {
  const sheet = canvas(256, 384), ink = sheet.getContext("2d");
  function stroke(x, y, endX, endY, width, color) {
    ink.strokeStyle = color;
    ink.lineWidth = width;
    ink.beginPath();
    ink.moveTo(x, y);
    ink.lineTo(endX, endY);
    ink.stroke();
  }
  ink.lineCap = "round";
  const random = lcg(83561);
  const spineX = t => 128 + 15 * Math.sin(t * 4.6) + 12 * t;
  for (let i = 0; i < 22; i++)
    stroke(spineX(i / 22), 382 - i * 17, spineX((i + 1) / 22), 365 - i * 17, 2.3, "#887c59");
  const needles = ["#b4aa79", "#ab9c73", "#c3b588", "#a39e71", "#b4aa80"];
  for (let pair = 0; pair < 14; pair++) {
    const level = (pair + 0.4 + random() * 0.48) / 14;
    for (const side of [-1, 1]) {
      const x = spineX(level), y = 382 - level * 374 + side * random() * 5;
      const dx = side * (11 + 92 * Math.sin(Math.PI * (0.24 + 0.74 * level))) * (0.60 + random() * 0.58);
      const dy = -Math.abs(dx) * (0.32 + random() * 0.68);
      stroke(x, y, x + dx, y + dy, 1.6, "#a3936e");
      for (let n = 1; n <= 18; n++) {
        const t = (n + random() * 0.38) / 19, x0 = x + dx * t, y0 = y + dy * t;
        const length = (4 + 8 * Math.sin(Math.PI * t)) * (0.75 + random() * 0.56) * (1.1 - 0.5 * level);
        const shade = needles[(pair * 3 + n) % needles.length];
        stroke(x0, y0, x0 + side * length * 0.45, y0 - length, 2.2, shade);
        stroke(x0, y0, x0 + side * length, y0 + length * 0.59, 2.1, shade);
      }
    }
  }
  // Give clear texels the local needle colour as well. Otherwise low mip levels
  // average in transparent black and outline each shoot with a dark band.
  const rgba = ink.getImageData(0, 0, sheet.width, sheet.height).data;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) {
      rgba[i] = 178;
      rgba[i + 1] = 164;
      rgba[i + 2] = 119;
    }
  }
  const map = new T.DataTexture(rgba, sheet.width, sheet.height);
  map.flipY = map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.anisotropy = 8;
  map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

function redwoodGeometry(form) {
  const random = lcg(87219 + form * 4091);
  const wood = { pos: [], uv: [], indices: [] }, sprays = { pos: [], uv: [], indices: [] };
  const tau = Math.PI * 2, h = form ? 20.6 : 19.5, baseOfCrown = form ? 8.9 : 7.4;
  const lean = form ? 0.33 : -0.41;
  const centre = y => new V(lean * (y / h) ** 2, y, 0.16 * (y / h));
  const offset = (a, radius, rise) => new V(Math.cos(a) * radius, rise, Math.sin(a) * radius);

  function limb(path, radii, sides, fluted = false) {
    const first = wood.pos.length / 3;
    const axis = new V().subVectors(path[path.length - 1], path[0]).normalize();
    const across = new V().crossVectors(axis, Math.abs(axis.y) > 0.8 ? new V(0, 0, 1) : new V(0, 1, 0)).normalize();
    const around = new V().crossVectors(axis, across).normalize();
    let length = 0;
    path.forEach((p, ring) => {
      if (ring) length += p.distanceTo(path[ring - 1]);
      for (let s = 0; s <= sides; s++) {
        const a = tau * s / sides;
        const grooves = fluted ? 1 + 0.14 * Math.exp(-Math.max(0, p.y) * 0.65) * Math.cos(6 * a) : 1;
        const r = radii[ring] * grooves;
        const v = p.clone().addScaledVector(across, r * Math.cos(a)).addScaledVector(around, r * Math.sin(a));
        wood.pos.push(v.x, v.y, v.z);
        wood.uv.push(s / sides, length * 0.33);
        if (s < sides && ring) {
          const i = first + (ring - 1) * (sides + 1) + s;
          wood.indices.push(i, i + 1, i + sides + 1, i + 1, i + sides + 2, i + sides + 1);
        }
      }
    });
  }

  function spray(root, a, reach, width, rise, roll) {
    const tip = root.clone().add(offset(a, reach, rise));
    const side = offset(a + Math.PI / 2, Math.cos(roll) * width / 2, Math.sin(roll) * width / 2);
    const mid = root.clone().lerp(tip, 0.5);
    mid.y += width * 0.14;
    const first = sprays.pos.length / 3;
    for (const p of [root.clone().sub(side), root.clone().add(side), tip.clone().add(side), tip.clone().sub(side), mid])
      sprays.pos.push(p.x, p.y, p.z);
    sprays.uv.push(0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5);
    for (let i = 0; i < 4; i++) sprays.indices.push(first + i, first + (i + 1) % 4, first + 4);
  }

  // Fluting at the roots settles into a straight, uninterrupted leader.
  limb([-0.10, 0.25, 1.3, 5.4, 9.2, 14.1, 17.6, h].map(centre),
    [0.55, 0.44, 0.34, 0.285, 0.235, 0.15, 0.072, 0.012], 24, true);
  for (let k = 0; k < 9; k++) {
    const y = 2.9 + k * 0.62, a = k * 2.4 + random();
    limb([centre(y), centre(y).add(offset(a, 0.27 + random() * 0.21, 0.06 + random() * 0.13))], [0.078, 0.031], 5);
  }
  // Opposed limbs turn around the leader as they rise. The bare lower bole
  // opens the walking-height sightline beneath the much wider crown.
  for (let level = 0; level < 29; level++) {
    const t = level / 29, y = baseOfCrown + (t + (random() - 0.5) * 0.026) * (h - baseOfCrown);
    const bearing = level * 1.54 + 0.34 * Math.sin(level * 0.7);
    for (const side of [0, Math.PI]) {
      const a = bearing + side + (random() - 0.5) * 0.45;
      const radius = (0.17 + 2.87 * Math.pow(1 - t, 0.68)) * (0.59 + 0.53 * random());
      const start = centre(y + random() * 0.19);
      const elbow = start.clone().add(offset(a - 0.09, radius * 0.52, -0.14 + 0.71 * random() + 0.20 * t));
      const end = start.clone().add(offset(a, radius, 0.18 + 1.02 * random() + 0.53 * t));
      limb([start, elbow, end], [0.084 * (1 - t) + 0.014, 0.042 * (1 - t) + 0.012, 0.009], 5);
      for (let j = 0; j < 14; j++) {
        const f = 0.14 + 0.06 * (j + random() * 0.7);
        const anchor = f < 0.52 ? start.clone().lerp(elbow, f / 0.52) : elbow.clone().lerp(end, (f - 0.52) / 0.48);
        const angle = a + (j % 2 ? -1 : 1) * (0.32 + random() * 0.99);
        const length = (0.36 + 0.38 * random() + 0.22 * radius) * (1 - 0.39 * f);
        spray(anchor, angle, length, length * (0.52 + 0.34 * random()),
          length * (-0.61 + 1.20 * random() + 0.29 * t), (random() - 0.5) * 2.5);
      }
    }
  }
  function geometry({ pos, uv, indices }) {
    const g = makeGeom(pos, indices, { uv });
    g.computeVertexNormals();
    g.computeBoundingBox();
    return g;
  }
  const foliage = geometry(sprays), branches = geometry(wood);
  // Each little spray receives light like a cluster of differently inclined
  // needles. Continuous crown normals avoid outlining the support triangles.
  const norm = new V(), normals = foliage.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) {
    norm.set(sprays.pos[3 * i], 2.1, sprays.pos[3 * i + 2]).normalize();
    normals.setXYZ(i, norm.x, norm.y, norm.z);
  }
  const bounds = branches.boundingBox.clone().union(foliage.boundingBox);
  let radius = 0;
  for (let i = 0; i < sprays.pos.length; i += 3)
    radius = Math.max(radius, Math.hypot(sprays.pos[i], sprays.pos[i + 2]));
  return { branches, foliage, radius, top: bounds.max.y };
}

// Both passes use the same vertex transform. The depth pass reproduces the
// original opaque material's alpha test and final alpha for MSAA coverage.
function plantCoverageMaterial(single, colorPass) {
  const mat = single.clone();
  mat.customProgramCacheKey = () => single.customProgramCacheKey() + (colorPass ? "-color" : "-coverage");
  mat.onBeforeCompile = shader => {
    if (colorPass) lightPlantCards(shader);
    else single.onBeforeCompile(shader);
    shader.vertexShader = "invariant gl_Position;\n" + shader.vertexShader;
    if (colorPass) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <alphatest_fragment>", "");
    } else {
      const end = "#include <alphatest_fragment>";
      shader.fragmentShader = shader.fragmentShader.split(end)[0] + end +
        "\nvec3 outgoingLight=vec3(0.);\n#include <opaque_fragment>\n}";
    }
  };
  if (colorPass) {
    mat.depthFunc = T.EqualDepth;
    mat.depthWrite = mat.alphaToCoverage = false;
    // Keep the threshold on the material for Three's shadow caster setup.
  } else mat.colorWrite = false;
  return mat;
}

function plantRedwoods(scene, sites, useCoverage) {
  if (!sites.length) return [];
  const bark = arborModels[0].wood.material.clone();
  bark.color.multiply(new T.Color(0xd8b69c));
  const leaves = new T.MeshLambertMaterial({
    color: 0xc5c4b0, map: redwoodSprayTexture(), side: T.DoubleSide, alphaTest: 0.23, alphaToCoverage: true,
  });
  leaves.onBeforeCompile = lightPlantCards;
  const stands = [[], []];
  for (const [x, z, size = 1] of sites) {
    const hash = (Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663)) >>> 0;
    stands[hash >>> 31].push({ x, z, size, hash });
  }
  const pickables = [], dummy = new T.Object3D(), tint = new T.Color();
  const tones = [0xe6c5a2, 0xcaba99, 0xa4b78b, 0xe7b293, 0xbec099];
  stands.forEach((plants, form) => {
    if (!plants.length) return;
    const { branches, foliage, radius, top } = redwoodGeometry(form);
    const woodMesh = new T.InstancedMesh(branches, bark, plants.length);
    const leafMesh = new T.InstancedMesh(foliage, leaves, plants.length);
    woodMesh.name = "Dawn redwood trunks";
    leafMesh.name = "Dawn redwood sprays";
    plants.forEach(({ x, z, size, hash }, i) => {
      const width = size * (0.86 + (hash % 29) * 0.01);
      const height = size * (0.89 + ((hash >>> 8) % 27) * 0.01);
      dummy.position.set(x, groundY(x, z), z);
      dummy.rotation.y = (hash / 4294967296) * Math.PI * 2;
      dummy.scale.set(width, height, width);
      dummy.updateMatrix();
      woodMesh.setMatrixAt(i, dummy.matrix);
      leafMesh.setMatrixAt(i, dummy.matrix);
      leafMesh.setColorAt(i, tint.setHex(tones[hash % tones.length]));
      treeTrunks.push({ x, z, r: 0.41 * width, crownRadius: radius * width,
        top: dummy.position.y + top * height, species: "metasequoia", form });
    });
    const pick = new T.InstancedMesh(branches,bark,plants.length);
    pick.instanceMatrix.copy(woodMesh.instanceMatrix);
    pickables.push(pick);
    const fullColor = leafMesh.instanceColor.clone(), standBounds = new T.Sphere(), bounds = plants.map((plant,i) => {
      const matrix = new T.Matrix4();
      pick.getMatrixAt(i,matrix);
      const sphere = new T.Sphere(new V(0,top/2,0),Math.hypot(radius,top/2)).applyMatrix4(matrix);
      standBounds.union(sphere);
      return sphere;
    });
    const shadowFrustum = new T.Frustum(), shadowVP = new T.Matrix4();
    const distant = new T.InstancedMesh(treeSimplification({geometry:foliage,material:leaves},true).geometry,
      leaves.clone(),plants.length);
    distant.name = "Dawn redwood distant sprays";
    for (const [mesh,far] of [[leafMesh,false],[distant,true]]) {
      mesh.renderOrder = 1;
      mesh.material = leaves.clone();
      mesh.material.customProgramCacheKey = () => "redwood-"+far;
      mesh.material.onBeforeCompile = shader => {
        lightPlantCards(shader);
        treeTransition(shader,far ? 2 : 0,105,125);
      };
    }
    const single = leafMesh.material, color = plantCoverageMaterial(single,true);
    const coverage = new T.InstancedMesh(foliage,plantCoverageMaterial(single,false),plants.length);
    coverage.name = "Dawn redwood spray coverage";
    coverage.instanceMatrix = leafMesh.instanceMatrix;
    coverage.frustumCulled = false;
    coverage.visible = false;
    coverage.renderOrder = 1;
    scene.add(coverage);
    const visible = [], ranges = new Float64Array(plants.length);
    const standsByMesh = [woodMesh, leafMesh, distant].map(mesh => {
      const accept = i => !(mesh === distant && ranges[i] <= 105 || mesh === leafMesh && ranges[i] >= 125);
      const compact = makeTreeSlots(plants.length, accept, (i, slot) => {
        pick.getMatrixAt(i, dummy.matrix);
        mesh.setMatrixAt(slot, dummy.matrix);
        if (mesh !== woodMesh) mesh.setColorAt(slot, tint.fromBufferAttribute(fullColor, i));
      }, (first, last) => {
        markInstanceRange(mesh.instanceMatrix, first, last);
        // setColorAt creates the distant stand's colour attribute on its first visible slot.
        if (mesh.instanceColor) markInstanceRange(mesh.instanceColor, first, last);
      });
      return { mesh, compact };
    });
    for (const {mesh} of standsByMesh) {
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      if (mesh !== distant) {
        mesh.geometry.setAttribute("redwoodShadowMatrix",pick.instanceMatrix);
        mesh.customDepthMaterial = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,
          ...(mesh === leafMesh ? {map:leaves.map, alphaTest:leaves.alphaTest, side:leaves.side} : {})});
        mesh.customDepthMaterial.onBeforeCompile = shader => {
          shader.vertexShader="attribute mat4 redwoodShadowMatrix;\n#define instanceMatrix redwoodShadowMatrix\n"+shader.vertexShader;
        };
        mesh.castShadow = true;
        let count = 0;
        mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => {
          count = mesh.count;
          updateCameraFrustum(shadowFrustum, shadowVP, shadowCamera);
          mesh.count = shadowFrustum.intersectsSphere(standBounds) ? plants.length : 0;
        };
        mesh.onAfterShadow = () => { mesh.count = count; };
      }
      scene.add(mesh);
    }
    const frustum = new T.Frustum(), vp = new T.Matrix4(), eye = new V();
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function(renderer,stage,camera) {
      before.call(this,renderer,stage,camera);
      updateCameraFrustum(frustum, vp, camera);
      camera.getWorldPosition(eye);
      coverage.visible = useCoverage(camera);
      leafMesh.material = coverage.visible ? color : single;
      leafMesh.renderOrder = coverage.visible ? 4 : 1;
      visible.length = 0;
      for (const [i,bound] of bounds.entries()) {
        if (!frustum.intersectsSphere(bound)) continue;
        dummy.position.fromArray(pick.instanceMatrix.array,i*16+12);
        ranges[i] = dummy.position.distanceTo(eye);
        visible.push(i);
      }
      visible.sort((a,b) => Math.floor(ranges[a]/4) - Math.floor(ranges[b]/4));
      for (const { mesh, compact } of standsByMesh) mesh.count = compact(visible);
      coverage.count = leafMesh.count;
    };
  });
  return pickables;
}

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
  const geometry = makeGeom(positions, indices, { normal: normals, uv });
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
  const geometry = makeGeom(positions, indices, { color: colors });
  geometry.computeVertexNormals();
  return geometry;
}

// All coordinates and clearances are in world metres. Palm heights measure to the crown base.
function plantGroveFloor(scene, bounds, canPlant, palms, useCoverage) {
  const random = lcg(0x54391a);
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
  const random = lcg(1937183);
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
