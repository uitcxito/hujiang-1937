const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

let browser, page;
before(async () => {
  browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
  page = await browser.newPage({ offline: true, viewport: { width: 1000, height: 700 } });
  await page.goto(pathToFileURL(path.resolve(__dirname, "../hujiang.html")).href);
  await page.waitForFunction(() => window.hujiang, null, { timeout: 90000 });
  await page.keyboard.press("Escape");
});
after(async () => { await browser?.close(); });

// Read the actual drawn instances, including the transformation of both the wood and its leaf sprays.
function treeState({ x, z }) {
  const tiers = [], matrix = new THREE.Matrix4();
  const planted = hujiang.treeTrunks.find(t => t.x === x && t.z === z);
  const authored = arborModels.find(t => t.species === planted.species && t.form === planted.form);
  hujiang.scene.traverseVisible(mesh => {
    if (!mesh.name.startsWith("Tree ") || !mesh.isInstancedMesh) return;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i,matrix);
      if (Math.abs(matrix.elements[12]-x)>.002 || Math.abs(matrix.elements[14]-z)>.002) continue;
      const near = mesh.name === "Tree wood" || mesh.name === "Tree foliage";
      if (near) {
        const part = mesh.name === "Tree wood" ? authored.wood : authored.leaves;
        if (mesh.geometry.attributes.position !== part.geometry.attributes.position ||
            mesh.geometry.index !== part.geometry.index || mesh.material.map !== part.material.map ||
            !mesh.geometry.attributes.branchPose) throw Error("Near-field tree differs from authored GLB");
      }
      tiers.push(mesh.name);
    }
  });
  return tiers.sort();
}
test("authored trees remain covered through both transition bands at every quality", async () => {
  const near = ["Tree foliage","Tree wood"], mid = near.map(n=>n+" mid"), far = ["Tree impostor"];
  for (const tree of [{x:57.4,z:-43.3},{x:47.4,z:-44.4},{x:39.7,z:-48.8}]) {
    for (const quality of [0,1,2]) {
      for (const [distance,expected] of [[11,near],[41,near],[48,[...near,...mid]],[55,mid],
          [104,mid],[115,[...mid,...far]],[126,far],[200,far],[11,near]]) {
        await page.evaluate(({x,z,distance,quality}) => {
          const select = document.getElementById("quality");
          if (+select.value!==quality) { select.value=quality; select.dispatchEvent(new Event("change")); }
          hujiang.setView(x,groundY(x,z),z,distance,0,Math.PI/2);
        },{...tree,distance,quality});
        await page.waitForFunction(({x,z,distance})=>Math.abs(hujiang.camera.position.z-z-distance)<.01 &&
          Math.abs(hujiang.camera.position.x-x)<.01,{...tree,distance});
        assert.deepEqual(await page.evaluate(treeState,tree),expected.slice().sort());
      }
    }
  }
});

test("a walking visitor crosses the near transition in both directions", async () => {
  const tree = { x:57.4, z:-43.3 };
  await page.evaluate(({x,z}) => {
    const site=byId.get(121), approach=site.approach;
    try {
      site.approach=[(x+48)/SCALE+780,z/SCALE+370];
      hujiang.focus(121);
      document.getElementById("landHere").click();
    } finally { site.approach=approach; }
  },tree);
  await require("./helpers/scene.cjs").facePoint(page,tree);
  await page.keyboard.down("Shift");
  try {
    for (const [key,near] of [["w",true],["s",false]]) {
      await page.keyboard.down(key);
      try {
        await page.waitForFunction(({tree,near}) => {
          const p=hujiang.camera.position, distance=Math.hypot(p.x-tree.x,p.z-tree.z);
          return near ? distance<40 : distance>47;
        },{tree,near},{timeout:25000});
      } finally { await page.keyboard.up(key); }
      const tiers=await page.evaluate(treeState,tree);
      assert(tiers.includes("Tree wood") && tiers.includes("Tree foliage"));
      assert.equal(tiers.includes("Tree foliage mid"),!near);
    }
  } finally { await page.keyboard.up("Shift"); }
});

// Isolate the actual selected instances and compare occupied pixels on both sides of
// each band edge. Other trees, the sky and camera motion cannot mask a missing crown.
test("crossing LOD boundaries preserves the silhouette and mean canopy colour", async () => {
  const samples = await page.evaluate(async () => {
    const {renderer,scene,camera} = hujiang, x=57.4,z=-43.3;
    const rt=new T.WebGLRenderTarget(240,240), pixels=new Uint8Array(240*240*4);
    const saved=renderer.getRenderTarget(), stage=new T.Scene(), m=new T.Matrix4();
    stage.add(new T.HemisphereLight(0xe2efff,0xb7a58b,1.55));
    const sun=new T.DirectionalLight(0xffe4bc,3.95);
    sun.position.set(.89,.43,.4); stage.add(sun);
    const frames=[];
    for (const distance of [41.98,42.02,53.98,54.02,104.98,105.02,124.98,125.02]) {
      const horizontal=Math.sqrt(distance*distance-16);
      hujiang.setView(x,groundY(x,z)+4,z,horizontal,0,Math.PI/2);
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const draw=camera.clone();
      draw.aspect=1; draw.fov=2*Math.atan(13/distance)*180/Math.PI; draw.updateProjectionMatrix();
      // Explicitly select this camera to avoid depending on the display's RAF/GPU queue timing.
      draw.position.set(x,groundY(x,z)+4,z+horizontal); draw.lookAt(x,groundY(x,z)+4,z); draw.updateMatrixWorld();
      scene.onBeforeRender(renderer,scene,draw);
      const selected=[];
      scene.children.filter(o=>o.name.startsWith("Tree ")).forEach(o=>{
        for(let i=0;i<o.count;i++){
          o.getMatrixAt(i,m);
          if(Math.abs(m.elements[12]-x)>.002 || Math.abs(m.elements[14]-z)>.002)continue;
          const geo=new T.BufferGeometry();
          geo.index=o.geometry.index;
          Object.assign(geo.attributes,o.geometry.attributes);
          const pose=o.geometry.attributes.branchPose;
          geo.setAttribute("branchPose",new T.InstancedBufferAttribute(new Float32Array([pose.getX(i),pose.getY(i)]),2));
          const one=new T.InstancedMesh(geo,o.material,1);
          one.setMatrixAt(0,m); one.frustumCulled=false; stage.add(one); selected.push(one);
        }
      });
      stage.background=new T.Color(0xff00ff);
      renderer.setRenderTarget(rt); renderer.render(stage,draw);
      renderer.readRenderTargetPixels(rt,0,0,240,240,pixels);
      let occupied=0;const rgb=[0,0,0],mask=[];
      for(let i=0;i<pixels.length;i+=4) {
        if(pixels[i]>200 && pixels[i+1]<30 && pixels[i+2]>200)continue;
        mask.push(i/4);occupied++;
        for(let c=0;c<3;c++)rgb[c]+=pixels[i+c];
      }
      frames.push({mask,rgb:rgb.map(n=>n/occupied)});
      for(const o of selected){stage.remove(o);o.dispose();}
    }
    renderer.setRenderTarget(saved);rt.dispose();
    return frames;
  });
  for(let i=0;i<samples.length;i+=2){
    const a=samples[i],b=samples[i+1], left=new Set(a.mask);
    assert(a.mask.length>200 && b.mask.length>200,"Missing tree silhouette");
    const shared=b.mask.filter(k=>left.has(k)).length;
    assert(shared/(a.mask.length+b.mask.length-shared)>.89,"Silhouette jumped at band edge");
    assert(a.rgb.every((v,c)=>Math.abs(v-b.rgb[c])<9),"Canopy colour jumped at band edge");
  }
});

test("the cached campus shadow target contains both clear and occluded texels", async () => {
  const result=await page.evaluate(async () => {
    const {scene,renderer}=hujiang, gl=renderer.getContext();
    const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    hujiang.fullView(); await frame();
    const light=scene.children.find(o=>o.isDirectionalLight), map=light.shadow.map;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(map);
    const complete=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    const rgba=new Uint8Array(map.width*map.height*4);
    gl.readPixels(0,0,map.width,map.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    renderer.setRenderTarget(previous);
    let clear=0,cast=0;
    for(let i=0;i<rgba.length;i+=64) {
      if(rgba[i]===255 && rgba[i+1]===255)clear++;
      else if(rgba[i+1]>0 && rgba[i+1]<255)cast++;
    }
    hujiang.gateView(); await frame(); hujiang.fullView(); await frame();
    return {complete,clear,cast,reused:map===light.shadow.map};
  });
  assert(result.complete && result.clear>100 && result.cast>100 && result.reused,JSON.stringify(result));
});

test("auditorium window returns meet the glazing and both occupied wings have a floor", async () => {
  const report = await page.evaluate(() => {
    const site = byId.get(121), base = groundY(site.x, site.z), meshes = [];
    hujiang.scene.traverse(o => { if (o.isMesh && o.userData.siteId === 121) meshes.push(o); });
    const ray = new THREE.Raycaster(), leaks = [];
    // Window centre, outward normal, sill elevation, width and height in the authored metres.
    const windows = [
      ["west aisle", -15.5, 12.85, -1, 0, 1.20, 1.19, 1.55],
      ["west tracery", -15.5, 7.5, -1, 0, 4.45, 6.05, 5.30],
      ["south aisle", 0, 15, 0, 1, 1.08, 2.10, 1.58],
      ["east tracery", 15.5, 7.5, 1, 0, 4.25, 5.65, 5.76],
      ["chapel north", 13.43, -14.875, 0, -1, 1.13, 2.14, 1.40],
      ["chapel flank", 2.055, -7.35, -1, 0, 1.14, 1.87, 1.42],
    ];
    function probe(name, x, z, nx, nz, u, y, d, sideways, rise) {
      const target = new THREE.Vector3(site.x + x + u * nz + d * nx, base + y,
        site.z + z - u * nx + d * nz);
      const dir = new THREE.Vector3(-nx + sideways * nz, rise, -nz - sideways * nx).normalize();
      ray.set(target.addScaledVector(dir, -1.75), dir);
      // Stop within the wall thickness. The floor and the far wall cannot hide a gap.
      ray.far = 2.03;
      if (!ray.intersectObjects(meshes, false).length) leaks.push([name, u, y, d, sideways, rise]);
    }
    for (const [name, x, z, nx, nz, sill, width, height] of windows) {
      for (const u of [-0.37, 0.17, 0.40]) for (const d of [-0.17, -0.197, -0.233]) {
        for (const sideways of [-0.55, 0.55]) {
          probe(name, x, z, nx, nz, u * width, sill, d, sideways, -0.82);
        }
      }
      for (const side of [-1, 1]) {
        probe(name, x, z, nx, nz, side * width / 2, sill + 0.41 * height, -0.20, side * 0.75, 0.1);
        probe(name, x, z, nx, nz, side * 0.015, sill + height, -0.20, 0.09, 1.12);
      }
    }
    for (let i = 0; i < 8; i++) {
      const dx = Math.cos(i * Math.PI / 4), dy = Math.sin(i * Math.PI / 4);
      probe("south oculus", -12.6, 15, 0, 1, 0.6004 * dx, 7.44 + 0.6004 * dy,
        -0.213, 0.75 * dx, 0.75 * dy);
    }
    ray.far = 2.1;
    const floors = [[0, 7.5], [8.78, -7.35], [-7, -8]].map(([x, z]) => {
      ray.set(new THREE.Vector3(site.x + x, base + 2, site.z + z), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObjects(meshes, false)[0];
      return hit ? +(hit.point.y - base).toFixed(2) : null;
    });
    return { leaks, floors };
  });
  assert.deepEqual(report.leaks, []);
  assert.deepEqual(report.floors, [0.58, 0.32, null], "Expected a floor in each wing and an open courtyard");
});
