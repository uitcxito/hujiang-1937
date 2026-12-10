const auditoriumLanes = [
  [3.4, [[848, 337], [842, 340], [835, 354], [835, 381]]],
  [2.4, [[892, 293], [891, 282], [908, 264]]],
];
const roadMask = canvas(2048, 1024), mapG = roadMask.getContext("2d", { willReadFrequently: true });
const mapWidth = 1600, mapHeight = 800;
function trace(context, pts, closed = false) {
  const smooth = new T.SplineCurve(pts.concat(closed ? [pts[0]] : []).map(([u, v]) => new T.Vector2(u, v)));
  const dots = smooth.getPoints(Math.max(30, pts.length * 10));
  context.beginPath();
  dots.forEach((p, i) => (i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y)));
  if (closed) context.closePath();
}
function paintLand() {
  mapG.scale(roadMask.width / mapWidth, roadMask.height / mapHeight);
  mapG.fillStyle = "#000";
  mapG.fillRect(0, 0, mapWidth, mapHeight);
  mapG.lineJoin = mapG.lineCap = "round";
  function line(pts, width, col, closed = false) {
    trace(mapG, pts, closed);
    mapG.strokeStyle = col;
    mapG.lineWidth = width;
    mapG.stroke();
  }
  function paintRoad([width, pts], center) {
    for (const [extra, c] of [
      [2.4, "#350000"],
      [1.1, "#870000"],
      [0, center],
    ])
      line(pts, width / SCALE + extra, c);
  }
  for (const lane of paths)
    if (!grovePaths.includes(lane)) paintRoad(lane, "#ff0000");
  // At a fork, the softer shoulder of one lane must not erase another lane's paving.
  // Red keeps the routes visible to grass and the map. Blue selects the grove's bricks.
  mapG.save();
  mapG.globalCompositeOperation = "lighten";
  for (const lane of grovePaths) paintRoad(lane, "#ff00ff");
  mapG.restore();
  line(track, 6.8, "#00df00", true);
  for (const s of sites.filter(
    (s) => s.id < 200 && s.style !== "gate" && s.style !== "auditorium" && s.style !== "landmark",
  )) {
    mapG.fillStyle = "#650000";
    mapG.fillRect(s.u - s.w / SCALE / 2 - 1, s.v - s.d / SCALE / 2 - 1, s.w / SCALE + 2, s.d / SCALE + 2);
  }
  // Short approaches from the shaded block on the map to the nearest documented paths.
  for (const [width, points] of auditoriumLanes) line(points, width / SCALE, "#ed0000");
  for (const v of [147, 179, 211]) line([[1252, v], [riverU(v) - 23, v]], 1.25 / SCALE, "#a30000");
  line([[1249, 245], [1252, 209], [1252, 143], [1256, 107]], 1.7 / SCALE, "#b00000");
  mapG.setTransform(1, 0, 0, 1, 0, 0);
}
paintLand();
const maskPixels = mapG.getImageData(0, 0, roadMask.width, roadMask.height).data;
function surf(x, z) {
  const u = x / SCALE + 780, v = z / SCALE + 370;
  if (u < 0 || v < 0 || u >= mapWidth || v >= mapHeight) return 0;
  const k =
    4 *
    (Math.floor((v / mapHeight) * roadMask.height) * roadMask.width +
      Math.floor((u / mapWidth) * roadMask.width));
  return Math.max(maskPixels[k], maskPixels[k + 1]) / 255;
}
function shoreDistance(x, z) {
  return (riverU(z / SCALE + 370) - (x / SCALE + 780)) * SCALE * 0.8;
}
const riverLevel = -1.05;
function groundY(x, z) {
  const shore = shoreDistance(x, z);
  if (shore < -222) return riverLevel + Math.min(4.2, (-shore - 222) * 0.18);
  return (
    -0.06 +
    0.095 * Math.sin(x * 0.047) * Math.sin(z * 0.053) +
    0.055 * Math.sin(x * 0.108 + z * 0.037) -
    Math.min(3.5, Math.max(0, (3.5 - shore) * 0.4))
  );
}
function grovePavingTexture() {
  const tile = canvas(512), ctx = tile.getContext("2d");
  ctx.fillStyle = "#77685a";
  ctx.fillRect(0, 0, tile.width, tile.height);
  // Pairs of 22 × 11 cm pavers run crosswise in alternating squares.
  const random = lcg(142166);
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 8; col++) {
      const horizontal = (row + col) % 2 === 0;
      const w = horizontal ? 64 : 32, h = horizontal ? 32 : 64;
      for (let half = 0; half < 2; half++) {
        const x = col * 64 + (horizontal ? 0 : half * w);
        const y = row * 64 + (horizontal ? half * h : 0);
        ctx.fillStyle = `hsl(${12 + random() * 9} 23% ${46 + random() * 10}%)`;
        ctx.beginPath();
        ctx.roundRect(x + 0.9, y + 0.9, w - 1.8, h - 1.8, 1.2);
        ctx.fill();
        for (let i = 0; i < 40; i++) {
          ctx.fillStyle = i % 2 ? "#51392925" : "#e3c9ae38";
          ctx.fillRect(x + 2 + random() * (w - 5), y + 2 + random() * (h - 5), 1.2, 0.9);
        }
      }
    }
  return texture(tile);
}
function terrain(scene) {
  const mask = new T.CanvasTexture(roadMask);
  mask.flipY = false;
  mask.generateMipmaps = true;
  mask.anisotropy = 8;
  const m = std(0xffffff);
  const contact = groundContact();
  const grovePaving = grovePavingTexture();
  const noise =
    "float hash2(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);} float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+1.),f.x),f.y);}";
  function passGroundCoordinates(shader, varying) {
    const declaration = "varying vec2 " + varying + ";\n";
    shader.vertexShader = declaration + shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n" + varying + "=position.xz;");
  }
  m.onBeforeCompile = (sh) => {
    for (const [name, value] of Object.entries({ roadMask: mask, groundContact: contact, grovePaving,
      soilPhoto: scans.gravel_road_Diffuse, grassPhoto: scans.sparse_grass_Diffuse }))
      sh.uniforms[name] = { value };
    passGroundCoordinates(sh, "terrainXZ");
    sh.fragmentShader =
      "uniform sampler2D roadMask,soilPhoto,grassPhoto,groundContact,grovePaving;varying vec2 terrainXZ;\n" +
      noise +
      "\n" +
      sh.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
 vec2 p=terrainXZ;vec2 uv=(p/${SCALE}+vec2(780.,370.))/vec2(1600.,800.);vec3 mask=texture2D(roadMask,uv).rgb*step(0.,uv.x)*step(0.,uv.y)*step(uv.x,1.)*step(uv.y,1.);
 float grassMix=noise2(p*.13)*.54+noise2(p*.59)*.26+noise2(p*.032)*.2;
 float closeDetail=1.-smoothstep(.1,.8,length(fwidth(p)));float gravel=0.,blade=0.;if(closeDetail>.001){gravel=noise2(p*24.)-.5;blade=noise2(p*vec2(38.,18.))-.5;}
 vec3 meadow=mix(vec3(.057,.106,.033),vec3(.211,.266,.09),grassMix)+closeDetail*blade*.065;
 vec3 path=mix(vec3(.30,.252,.183),vec3(.51,.455,.35),grassMix)+closeDetail*gravel*.14;
 vec3 turf=texture2D(grassPhoto,p*.66).rgb;
 meadow*=clamp(.64+dot(turf,vec3(.28,.58,.14))*5.5,.52,1.46);

 float shelter=1.-texture2D(groundContact,clamp(uv,0.,1.)).r;
 float shoulder=1.-abs(mask.r*2.-1.);
 float breakup=noise2(p*3.1)*.55+noise2(p*.76)*.45;
 float road=smoothstep(.035,.92,mask.r+(breakup-.5)*(.21+shoulder*.42));
 vec2 dx=dFdx(p), dy=dFdy(p);
 if(road>.001){
   vec3 dust=textureGrad(soilPhoto,p*.52,dx*.52,dy*.52).rgb;
   path=mix(path,dust*vec3(1.38,1.45,1.39)+vec3(.070,.065,.050),.77);
   if(mask.b>.01) path=mix(path,textureGrad(grovePaving,p/1.76,dx/1.76,dy/1.76).rgb*(.89+.20*grassMix),smoothstep(.24,.78,mask.b));
 }
 vec3 leafEarth=mix(vec3(.12,.085,.044),vec3(.24,.181,.096),breakup);
 meadow=mix(meadow,leafEarth,smoothstep(.08,.70,shelter)*.78);
 vec2 groveEdge=vec2(${redwoodGrove.w / 2},${redwoodGrove.d / 2})-abs(p-vec2(${redwoodGrove.x},${redwoodGrove.z}));
 float groveBed=smoothstep(.05,1.15,min(groveEdge.x,groveEdge.y)+(breakup-.5)*.65);
 meadow=mix(meadow,mix(vec3(.037,.054,.028),vec3(.088,.111,.065),grassMix),groveBed*.9);
 vec3 ground=mix(meadow,path,road);
 ground=mix(ground,leafEarth,shoulder*(.15+.30*breakup));
 ground*=1.-shelter*.52;
 ground=mix(ground,vec3(.32,.225,.153)+gravel*.04,mask.g);
 float shore=(1456.-((p.y/${SCALE}+370.)-86.)*475./630.-(p.x/${SCALE}+780.))*${SCALE * 0.8};
 diffuseColor.rgb=mix(vec3(.22,.19,.135)+gravel*.035,ground,smoothstep(-.8,3.7,shore));`,
      );
  };
  const geo = new T.PlaneGeometry(1250, 1120, 266, 226);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const extend = (v, edge) => v + Math.sign(v) * Math.max(0, Math.abs(v) - edge) * 14;
    const x = extend(pos.getX(i), 420), z = extend(pos.getZ(i), 212);
    pos.setXYZ(i, x, groundY(x, z), z);
  }
  geo.computeVertexNormals();
  const soilChunks = [];
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x0 = Math.floor(col * 266 / 4), z0 = Math.floor(row * 226 / 4);
    const nx = Math.floor((col + 1) * 266 / 4) - x0, nz = Math.floor((row + 1) * 226 / 4) - z0;
    const tile = new T.PlaneGeometry(1, 1, nx, nz);
    for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) {
      const src = (z0 + z) * 267 + x0 + x, dst = z * (nx + 1) + x;
      for (const attr of ["position", "normal"]) tile.attributes[attr].copyAt(dst, geo.attributes[attr], src);
    }
    const chunk = mesh(scene, tile, m);
    chunk.receiveShadow = true;
    soilChunks.push(chunk);
  }
  geo.dispose();
  // River occupies the part beyond the sloping bank where the ground falls below its level.
  const waterMat = std(0x708986, { roughness: 0.21, metalness: 0.04 });
  waterMat.onBeforeCompile = (sh) => {
    passGroundCoordinates(sh, "rippleXZ");
    sh.fragmentShader =
      "varying vec2 rippleXZ;\n" +
      noise +
      "\n" +
      sh.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float swell = noise2(rippleXZ * 0.16);
          diffuseColor.rgb += vec3(0.033, 0.045, 0.040) * (swell - 0.5);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          vec2 phase = vec2(dot(rippleXZ, vec2(1.7, 6.1)), dot(rippleXZ, vec2(4.3, -2.8)));
          phase += swell * vec2(5.0, 7.0);
          vec2 waves = cos(phase) * (1.0 - smoothstep(vec2(0.6), vec2(3.14), fwidth(phase)));
          vec2 slope = vec2(0.031, 0.11) * waves.x + vec2(0.063, -0.041) * waves.y;
          normal = normalize(mat3(viewMatrix) * vec3(-slope.x, 1.0, -slope.y));`,
        );
  };
  const water = new T.PlaneGeometry(7200, 7200);
  water.rotateX(-Math.PI / 2);
  for (const i of [0, 2]) {
    const z = water.attributes.position.getZ(i);
    water.attributes.position.setX(i, Math.max(-3600, (riverU(z / SCALE + 370) - 780) * SCALE - 40));
  }
  const river = mesh(scene, water, waterMat, 0, riverLevel, 0);
  river.receiveShadow = true;
  return { soilChunks, river };
}
function sky(scene, sunDirection, renderer) {
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    extensions: { derivatives: true },
    uniforms: { sunDirection: { value: sunDirection } },
    vertexShader: `varying vec3 dir;void main(){dir=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=p.xyww;}`,
    fragmentShader: `
      varying vec3 dir;
      uniform vec3 sunDirection;
      float h(vec2 p){return fract(sin(dot(p,vec2(17.37,59.43)))*4257.31);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main() {
        vec3 d = normalize(dir);
        float height = max(0.0, d.y);
        float separation = length(d - sunDirection);
        float sunward = exp(-2.5 * separation);
        vec3 horizon = mix(vec3(0.84, 0.88, 0.89), vec3(1.0, 0.90, 0.75), sunward);
        vec3 col = mix(horizon, vec3(0.28, 0.52, 0.74), sqrt(height));

        vec2 p = d.xz / (height + 0.10) * 2.1;
        float f = 0.52*n(p) + 0.26*n(p*2.04) + 0.135*n(p*4.15) + 0.067*n(p*8.4) + 0.035*n(p*16.);
        float cloud = smoothstep(0.50, 0.76, f) * smoothstep(0.025, 0.16, height);
        vec3 cloudColor = mix(vec3(0.93, 0.95, 0.96), vec3(1.0, 0.93, 0.80), sunward);
        col = mix(col, cloudColor, cloud * 0.80);

        float transmission = 1.0 - 0.82 * cloud;
        float halo = 0.36 * sunward + 0.60 * exp(-16.0 * separation);
        col = mix(col, vec3(1.0, 0.88, 0.66), halo * transmission);
        gl_FragColor = vec4(col,transmission);
      }`,
  });
  const dome = mesh(scene, new T.SphereGeometry(1, 48, 24), mat);
  dome.frustumCulled = false;
  const backdrop = new T.Scene();
  backdrop.add(dome);
  const target = new T.WebGLCubeRenderTarget(512, { depthBuffer: false });
  const probe = new T.CubeCamera(.1, 10, target);
  probe.update(renderer, backdrop);
  const visible = new T.Mesh(dome.geometry, new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, depthFunc: T.LessEqualDepth,
    uniforms: {skyMap: {value:target.texture}, sunDirection:{value:sunDirection}},
    vertexShader: mat.vertexShader,
    fragmentShader: `varying vec3 dir; uniform vec3 sunDirection; uniform samplerCube skyMap;
      void main(){
        vec3 d=normalize(dir); vec4 sky=textureCube(skyMap,d);
        vec3 col=sky.rgb; float transmission=sky.a; float separation=length(d-sunDirection);
        // The solar disc subtends about half a degree. Filter its edge at screen resolution.
        float aa = max(0.0003, 0.5 * fwidth(separation));
        float disc = 1.0 - smoothstep(0.00465 - aa, 0.00465 + aa, separation);
        float core = mix(0.70 * exp(-58.0 * separation), 1.0, disc);
        gl_FragColor = vec4(mix(col, vec3(1.0, 0.992, 0.94), core * transmission), 1.0);

      }`,
  }));
  renderer.domElement.addEventListener("webglcontextrestored", () => probe.update(renderer,backdrop));
  visible.frustumCulled = false;
  visible.renderOrder = 10;
  scene.add(visible);
  return visible;
}

function groundContact() {
  const c = canvas(1600, 800), ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  for (const [x, z, size] of campusTreeSites.concat(samplePlanting)) {
    const u = x / SCALE + 780, v = z / SCALE + 370, r = (4.9 * size) / SCALE;
    const gradient = ctx.createRadialGradient(u, v, 0, u, v, r);
    gradient.addColorStop(0, "#343434");
    gradient.addColorStop(0.15, "#777");
    gradient.addColorStop(0.54, "#cdcdcd");
    gradient.addColorStop(1, "#fff0");
    ctx.fillStyle = gradient;
    ctx.fillRect(u - r, v - r, r * 2, r * 2);
  }
  // Soft grounding stays attached to each wing, including the recess in the auditorium plan.
  for (const [id, asset] of landmarkModels) {
    const site = byId.get(id);
    for (const [x, z, w, d] of asset.proxies.walls) {
      const left = (site.x + x - w / 2) / SCALE + 780, top = (site.z + z - d / 2) / SCALE + 370;
      for (const [margin, alpha] of [
        [1.1, 0.045],
        [0.65, 0.085],
        [0.29, 0.16],
      ]) {
        const m = margin / SCALE;
        ctx.fillStyle = "rgba(45,45,45," + alpha + ")";
        ctx.fillRect(left - m, top - m, w / SCALE + 2 * m, d / SCALE + 2 * m);
      }
    }
  }
  const rgba = ctx.getImageData(0,0,c.width,c.height).data;
  const shade = new Uint8Array(c.width*c.height);
  for (let i=0;i<shade.length;i++) shade[i] = rgba[i*4];
  const t = new T.DataTexture(shade,c.width,c.height,T.RedFormat);
  t.generateMipmaps = true;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  t.anisotropy = 8;
  return t;
}

function dressAuditoriumPaths(scene) {
  const random = lcg(1211937);
  const pebble = new T.DodecahedronGeometry(1, 0), stoneMat = std(0xb0a28c);
  const stoneParts = [], herbParts = [];
  const verts = [], colors = [];
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4, h = 0.09 + random() * 0.19, r = random() * 0.062, dx = Math.cos(a), dz = Math.sin(a);
    verts.push(
      r * dx - 0.017 * dz,
      0,
      r * dz + 0.017 * dx,
      r * dx + 0.017 * dz,
      0,
      r * dz - 0.017 * dx,
      (r + 0.072) * dx,
      h,
      (r + 0.072) * dz,
    );
    colors.push(0.049, 0.084, 0.027, 0.07, 0.119, 0.037, 0.23, 0.29, 0.092);
  }
  const herbGeometry = makeGeom(verts, null, { color: colors });
  herbGeometry.computeVertexNormals();
  const dummy = new T.Object3D();
  for (const [width, points] of auditoriumLanes)
    for (let i = 1; i < points.length; i++) {
      const [x0, z0] = point(...points[i - 1]),
        [x1, z1] = point(...points[i]);
      const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
      for (let k = 0; k < len * 19; k++) {
        const t = random(), side = random() < 0.5 ? -1 : 1, herb = k % 4 === 0;
        const off = side * (width / 2 + (herb ? 0.25 : -0.19) + random() * (herb ? 0.93 : 0.59));
        const x = x0 + t * dx - (off * dz) / len, z = z0 + t * dz + (off * dx) / len;
        if (herb && surf(x, z) > 0.22) continue;
        dummy.position.set(x, groundY(x, z) + (herb ? -0.014 : 0.006), z);
        dummy.rotation.set(herb ? 0 : random() * 0.28, random() * 6.28, 0);
        const s = herb ? 0.47 + random() * 0.73 : 0.016 + random() * 0.041;
        dummy.scale.set(s, herb ? s : s * 0.31, s * (0.63 + random() * 0.49));
        dummy.updateMatrix();
        (herb ? herbParts : stoneParts).push(dummy.matrix.clone());
      }
    }
  for (const [geom, mat, poses] of [
    [pebble, stoneMat, stoneParts],
    [herbGeometry, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), herbParts],
  ]) {
    const mesh = new T.InstancedMesh(geom, mat, poses.length);
    poses.forEach((p, i) => mesh.setMatrixAt(i, p));
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}
