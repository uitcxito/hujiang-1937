// Preserve the old planting pattern. Position, not construction order, selects a reproducible individual.
const treeTrunks = [];
const samplePlanting = [
  [57.4, -43.3, 0.91, 5],
  [47.4, -44.4, 0.79, 6],
  [39.7, -48.8, 0.84, 1],
];
const studyTrees = new Map([
  ["64.67,-32.33", 0],
  ["64.8,-35.88", 7],
  ["42.47,-46.33", 4],
  ["24.3,-21.3", 7],
  ["18.23,0.43", 2],
  ["44.1,-2.15", 3],
  ["53.96,1.15", 6],
  ["18.19,-17.4", 1],
]);

function individualBranches(shader) {
  shader.vertexShader =
    `
    attribute vec2 branchPose;
    mat2 branchRotation(vec3 p) {
      vec2 axis=normalize(p.xz+vec2(.00001));
      vec2 sectors=vec2(axis.x*axis.x-axis.y*axis.y,2.*axis.x*axis.y);
      float angle=dot(sectors,branchPose)*smoothstep(2.4,9.,p.y)*smoothstep(.4,2.7,length(p.xz));
      vec2 turn=normalize(vec2(1.,angle));
      return mat2(turn.x,turn.y,-turn.y,turn.x);
    }
  ` +
    shader.vertexShader
      .replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nobjectNormal.xz=branchRotation(position)*objectNormal.xz;\n#ifdef USE_TANGENT\nobjectTangent.xz=branchRotation(position)*objectTangent.xz;\n#endif",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed.xz=branchRotation(position)*position.xz;",
      );
}

function markInstanceRange(attr, first, last) {
  // Merge unconsumed edits when this batch was empty or culled on the previous draw.
  const pending = attr.updateRanges[0];
  const start = Math.min(first * attr.itemSize,pending?.start ?? Infinity);
  const end = Math.max((last+1)*attr.itemSize,pending ? pending.start+pending.count : 0);
  attr.clearUpdateRanges();
  attr.addUpdateRange(start,end-start);
  attr.needsUpdate = true;
}

function makeTreeSlots(capacity, accept, copy, markDirty) {
  const slots = new Int32Array(capacity).fill(-1);
  return order => {
    let count = 0, first = Infinity, last = -1;
    for (const index of order) {
      if (accept && !accept(index)) continue;
      if (slots[count] !== index) {
        copy(index, count);
        slots[count] = index;
        first = Math.min(first, count);
        last = count;
      }
      count++;
    }
    if (last >= first) markDirty(first, last);
    return count;
  };
}

// A pass owns its compacted instance attributes. Keep existing slots when the visible order is stable.
function treeInstances(trees) {
  const matrices = new T.InstancedBufferAttribute(new Float32Array(trees.length * 16), 16).setUsage(T.DynamicDrawUsage);
  const poses = new T.InstancedBufferAttribute(new Float32Array(trees.length * 2), 2).setUsage(T.DynamicDrawUsage);
  const compact = makeTreeSlots(trees.length, null, (index, slot) => {
    const tree = trees[index];
    tree.transform.toArray(matrices.array, slot * 16);
    poses.setXY(slot, tree.bendX, tree.bendZ);
  }, (first, last) => {
    markInstanceRange(matrices, first, last);
    markInstanceRange(poses, first, last);
  });
  const order = [];
  return {
    matrices, poses, count: 0,
    select(frustum, eye, accept) {
      order.length = 0;
      for (let i = 0; i < trees.length; i++) {
        const tree = trees[i];
        if (frustum.intersectsSphere(tree.bounds) && (!accept || accept(tree))) order.push(i);
      }
      if (eye) order.sort((a,b) => trees[a].bucket - trees[b].bucket);
      this.count = compact(order);
    },
  };
}

// A vertical rectangle inscribed in a real opaque box covers less than the
// rendered wall. Four planes through the eye and a fifth behind the wall bound
// its occluded volume. Reject a crown only if the whole sphere is inside.
function treeOcclusion(architecture) {
  const walls = [], nearby = [];
  architecture.traverse(mesh => {
    if (mesh.geometry?.type !== "BoxGeometry" || mesh.material.transparent) return;
    const {width,height,depth} = mesh.geometry.parameters;
    const alongX = width * mesh.scale.x >= depth * mesh.scale.z;
    if (height * mesh.scale.y < 4 || Math.max(width*mesh.scale.x,depth*mesh.scale.z) < 6) return;
    const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([side,up]) =>
      new V(alongX ? side*width/2 : 0, up*height/2, alongX ? 0 : side*depth/2).applyMatrix4(mesh.matrixWorld));
    const center = new V().lerpVectors(corners[0],corners[2],.5);
    walls.push({corners,center,planes:Array.from({length:5},()=>new T.Plane())});
  });
  return {
    update(eye) {
      nearby.length = 0;
      for (const {center,corners,planes} of walls) {
        if (center.distanceToSquared(eye)>120*120) continue;
        planes[4].setFromCoplanarPoints(corners[0],corners[1],corners[2]);
        const distance = planes[4].distanceToPoint(eye);
        if (Math.abs(distance)<.01) continue;
        if (distance>0) planes[4].negate();
        for (let i=0;i<4;i++) {
          const edge=planes[i].setFromCoplanarPoints(eye,corners[i],corners[(i+1)%4]);
          if (edge.distanceToPoint(center)<0) edge.negate();
        }
        nearby.push(planes);
      }
    },
    hides(sphere) {
      return nearby.some(planes => planes.every(p => p.distanceToPoint(sphere.center) > sphere.radius));
    },
  };
}
function vegetation(scene, sun, mainCamera, renderer, occluders, walking) {
  const stands = arborModels.map(() => []);
  const dummy = new T.Object3D();
  const walkable = makeWalkSpace(obstacles, [], 0.38);
  const planting = campusTreeSites.concat(
    samplePlanting.filter(([x, z]) => walkable(x, z) && surf(x, z) < 0.1),
  );
  for (const [x, z, size, curated] of planting) {
    let seed = (Math.imul(Math.round(x * 100), 747796405) ^ Math.imul(Math.round(z * 100), 2891336453)) >>> 0;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const index = curated ?? studyTrees.get([x, z].join()) ?? Math.floor(random() * 9);
    const form = arborModels[index];
    const width = size * (0.84 + random() * 0.24), depth = size * (0.87 + random() * 0.21);
    dummy.position.set(x, groundY(x, z), z);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    dummy.scale.set(width, size, depth);
    dummy.updateMatrix();
    const lean = (random() - 0.5) * 0.063;
    const transform = dummy.matrix.clone().multiply(new T.Matrix4().makeShear(0, 0, lean, 0, 0, 0));
    const direction = random() * Math.PI * 2, spread = 0.1 + random() * 0.17;
    // Branch rotation preserves the radial extent. Enclose the sheared, nonuniformly scaled crown.
    const halfHeight = (form.top - form.bottom) / 2;
    const bounds = new T.Sphere(
      new V(0, form.bottom + halfHeight, 0).applyMatrix4(transform),
      Math.hypot((form.radius + Math.abs(lean) * halfHeight) * Math.max(width, depth), halfHeight * size),
    );
    stands[index].push({ transform, bounds, bendX: Math.cos(direction) * spread, bendZ: Math.sin(direction) * spread });
    treeTrunks.push({
      x, z, r: form.trunkRadius * Math.max(width, depth),
      crownRadius: (form.radius + Math.abs(lean) * form.top) * Math.max(width, depth),
      top: dummy.position.y + size * form.top, species: form.species, form: form.form,
    });
  }

  const trunks = [], batches = [], leafPasses = [], woodPasses = [];
  for (const [index, trees] of stands.entries()) {
    const form = arborModels[index], batchBounds = new T.Sphere();
    for (const tree of trees) batchBounds.union(tree.bounds);
    const pick = new T.InstancedMesh(form.wood.geometry, form.wood.material, trees.length);
    trees.forEach((tree,i) => pick.setMatrixAt(i,tree.transform));
    pick.boundingSphere = batchBounds;
    trunks.push(pick);
    const tiers = [
      [form.wood,form.leaves],
      [treeSimplification(form.wood,false),treeSimplification(form.leaves,true)],
      [treeImpostor(renderer,form)],
    ];
    for (const [tier, parts] of tiers.entries()) {
      const main = treeInstances(trees), shadow = tier < 2 ? treeInstances(trees) : null, meshes = [];
      for (const [n,part] of parts.entries()) {
        const geo = sharedTreeGeometry(part.geometry);
        geo.setAttribute("branchPose",main.poses);
        const original = part.material;
        function material(pass) {
          const mat = original.clone();
          mat.customProgramCacheKey = () => "tree-"+tier+"-"+pass+"-"+n;
          mat.onBeforeCompile = shader => {
            original.onBeforeCompile(shader,renderer);
            shader.vertexShader = "invariant gl_Position;\n"+shader.vertexShader;
            if (tier < 2 && pass !== "opaque" && pass !== "color") treeTransition(shader,tier);
            if (pass === "color") {
              for (const chunk of ["alphatest_fragment","alphahash_fragment"])
                shader.fragmentShader = shader.fragmentShader.replace("#include <"+chunk+">","");
            }
            if (pass === "coverage") {
              const end = "#include <alphahash_fragment>";
              shader.fragmentShader = shader.fragmentShader.split(end)[0]+end+"\ngl_FragColor=vec4(0.);}";
            }
          };
          return mat;
        }
        const single = tier === 2 ? original : material("single");
        const mesh = new T.InstancedMesh(geo,single,trees.length);
        mesh.name = tier === 2 ? "Tree impostor" : (n ? "Tree foliage" : "Tree wood")+(tier ? " mid" : "");
        mesh.boundingSphere = batchBounds;
        mesh.frustumCulled = false;
        mesh.instanceMatrix = main.matrices;
        mesh.receiveShadow = true;
        if (shadow) {
          geo.setAttribute("treeShadowMatrix",shadow.matrices);
          geo.setAttribute("treeShadowPose",shadow.poses);
          mesh.castShadow = true;
          const depth = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking, map:original.map,
            alphaTest:original.alphaTest,alphaHash:original.alphaHash,side:original.side});
          depth.onBeforeCompile = shader => {
            individualBranches(shader);
            shader.vertexShader = "attribute mat4 treeShadowMatrix;\n#define instanceMatrix treeShadowMatrix\n#define branchPose treeShadowPose\n"+shader.vertexShader;
          };
          mesh.customDepthMaterial = depth;
          mesh.onBeforeShadow = () => {
            mesh.count = shadow.count;
            depth.alphaTest = original.alphaTest;
          };
          mesh.onAfterShadow = () => { mesh.count = main.count; };
        }
        if (tier === 0 && n === 0) {
          // Only the 42-54 m overlap needs screen-door coverage. Both batches
          // keep the authored bark geometry, transform and individual branch pose.
          const close = treeInstances(trees), band = treeInstances(trees);
          const opaqueGeometry = sharedTreeGeometry(part.geometry);
          opaqueGeometry.setAttribute("branchPose",close.poses);
          const opaque = new T.InstancedMesh(opaqueGeometry,material("opaque"),trees.length);
          opaque.name = mesh.name;
          opaque.instanceMatrix = close.matrices;
          opaque.receiveShadow = true;
          opaque.frustumCulled = false;
          scene.add(opaque);
          geo.setAttribute("branchPose",band.poses);
          mesh.instanceMatrix = band.matrices;
          // This mesh also owns the complete independent light-frustum list.
          mesh.onAfterShadow = () => { mesh.count = band.count; };
          woodPasses.push({close,band,opaque,mesh});
        } else meshes.push(mesh);
        scene.add(mesh);
        if (n === 1) {
          const color = material("color"), depth = material("coverage");
          color.alphaHash = false;
          color.alphaTest = 0;
          color.depthFunc = T.EqualDepth;
          color.depthWrite = depth.colorWrite = false;
          const coverage = new T.InstancedMesh(geo,depth,trees.length);
          coverage.name = "Leaf coverage prepass"+(tier ? " mid" : "");
          coverage.instanceMatrix = main.matrices;
          coverage.frustumCulled = coverage.visible = false;
          coverage.renderOrder = 1;
          scene.add(coverage);
          meshes.push(coverage);
          leafPasses.push({mesh,coverage,color,single});
        }
      }
      batches.push({tier,main,shadow,meshes});
    }
  }
  function shadowInstances(light, frustum) {
    const local = !light.shadow.camera.userData.fullCampus;
    const origin = light.target.position;
    for (const {tier,shadow} of batches) if (shadow) shadow.select(frustum || light.shadow.getFrustum(), null, tree => {
      const close = local && Math.hypot(tree.bounds.center.x-origin.x, tree.bounds.center.z-origin.z) < 48;
      return tier === (close ? 0 : 1);
    });
  }
  const worldEye = new V(), previousEye = new V(Infinity,Infinity,Infinity);
  let wasWalking = false;
  const frustum = new T.Frustum(), viewProjection = new T.Matrix4();
  let highQuality = false;
  // Three calls this before collecting the render list, including once per reflection cube face.
  scene.onBeforeRender = (renderer, _scene, camera) => {
    const pass = camera !== mainCamera ? "reflection" : highQuality ? "prepass" : "single";
    const usePrepass = pass === "prepass";
    for (const {coverage,mesh,color,single} of leafPasses) {
      coverage.visible = usePrepass;
      mesh.material = usePrepass ? color : single;
      mesh.renderOrder = usePrepass ? 4 : 0;
    }
    updateCameraFrustum(frustum, viewProjection, camera);
    const updateShadow = renderer.shadowMap.enabled && (renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate)
      && sun.castShadow && (sun.shadow.autoUpdate || sun.shadow.needsUpdate);
    if (updateShadow) { sun.shadow.updateMatrices(sun); shadowInstances(sun); }
    const eye = camera.getWorldPosition(worldEye), hide = camera === mainCamera && walking?.() && eye.y < 6;
    const moved = !previousEye.equals(eye) || hide !== wasWalking;
    if (moved && hide) occluders.update(eye);
    if (moved) for (const trees of stands) for (const tree of trees) {
      const m = tree.transform.elements;
      tree.range = Math.hypot(m[12]-eye.x,m[13]-eye.y,m[14]-eye.z);
      tree.bucket = Math.floor(tree.range / 16);
      tree.hidden = hide && tree.range > 42 && occluders.hides(tree.bounds);
    }
    previousEye.copy(eye);
    wasWalking = hide;
    for (const {close,band,opaque,mesh} of woodPasses) {
      close.select(frustum,eye,tree => tree.range <= 42);
      band.select(frustum,eye,tree => !tree.hidden && tree.range > 42 && tree.range < 54);
      opaque.count = close.count;
      mesh.count = band.count;
    }
    for (const { tier, main, meshes } of batches) {
      main.select(frustum,eye,tree => !tree.hidden && (tier === 0 ? tree.range < 54 :
        tier === 1 ? tree.range > 42 && tree.range < 125 : tree.range > 105));
      for (const mesh of meshes) mesh.count = main.count;
    }
  };
  return { trunks, shadowInstances, setHighQuality(value) { highQuality = value; } };
}
