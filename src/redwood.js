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
  let seed = 83561;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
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
  let seed = 87219 + form * 4091;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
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
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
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
    const standsByMesh = [woodMesh,leafMesh,distant].map(mesh => ({ mesh, slots:new Int32Array(plants.length).fill(-1) }));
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
          shadowFrustum.setFromProjectionMatrix(
            shadowVP.multiplyMatrices(shadowCamera.projectionMatrix, shadowCamera.matrixWorldInverse),
          );
          mesh.count = shadowFrustum.intersectsSphere(standBounds) ? plants.length : 0;
        };
        mesh.onAfterShadow = () => { mesh.count = count; };
      }
      scene.add(mesh);
    }
    const frustum = new T.Frustum(), vp = new T.Matrix4(), eye = new V();
    const visible = [], ranges = new Float64Array(plants.length);
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function(renderer,stage,camera) {
      before.call(this,renderer,stage,camera);
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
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
      for (const {mesh,slots} of standsByMesh) {
        let count = 0, first = Infinity, last = -1;
        for (const i of visible) {
          const range = ranges[i];
          if ((mesh===distant && range<=105) || (mesh===leafMesh && range>=125)) continue;
          if (slots[count] !== i) {
            pick.getMatrixAt(i,dummy.matrix);
            mesh.setMatrixAt(count,dummy.matrix);
            if (mesh!==woodMesh) mesh.setColorAt(count,tint.fromBufferAttribute(fullColor,i));
            slots[count] = i;
            first = Math.min(first,count);
            last = count;
          }
          count++;
        }
        mesh.count = count;
        for (const attr of [mesh.instanceMatrix,mesh.instanceColor]) if (attr && last>=first) {
          markInstanceRange(attr,first,last);
        }
      }
      coverage.count = leafMesh.count;
    };
  });
  return pickables;
}
