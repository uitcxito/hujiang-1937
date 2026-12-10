const T = THREE, V = T.Vector3;
// Seed after the retired brick-texture generator; later procedural assets keep their original variation.
function lcg(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const rand = lcg(1888782873);
function between(a, b) {
  return a + (b - a) * rand();
}
function canvas(n, h = n) {
  const c = document.createElement("canvas");
  c.width = n;
  c.height = h;
  return c;
}
function texture(c, colour = true) {
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  if (colour) t.colorSpace = T.SRGBColorSpace;
  return t;
}
function std(color, props = {}) {
  return new T.MeshStandardMaterial({ color, roughness: 0.9, envMapIntensity: .19, ...props });
}
function recolorCanvas(ctx, paintPixel) {
  const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) paintPixel(pixels.data, i);
  ctx.putImageData(pixels, 0, 0);
}
function grain(ctx, amount) {
  recolorCanvas(ctx, (data, i) => {
    const noise = (rand() - 0.5) * amount;
    for (let k = 0; k < 3; k++) data[i + k] += noise;
  });
}
function roofMaterial() {
  const c = canvas(512), g = c.getContext("2d");
  g.fillStyle = "#70564a";
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 8; y++)
    for (let x = -1; x < 8; x++) {
      const xx = x * 64 + (y % 2) * 32, yy = y * 64;
      const grad = g.createLinearGradient(xx, 0, xx + 64, 0);
      const l = between(28, 34);
      for (const [t, v] of [
        [0, -5],
        [0.14, 4],
        [0.38, 0],
        [0.8, -2],
        [1, -7],
      ])
        grad.addColorStop(t, "hsl(19 23% " + (l + v) + "%)");
      g.fillStyle = grad;
      g.fillRect(xx, yy, 63, 61);
      g.fillStyle = "#b88d713f";
      g.fillRect(xx, yy + 58, 63, 3);
    }
  grain(g, 15);
  const t = texture(c);
  return std(0xffffff, { map: t, bumpMap: t, bumpScale: 0.032, side: T.DoubleSide });
}
const brick = std(0xffffff),
  roof = roofMaterial(),
  stone = std(0xcbc1af),
  darkStone = std(0x958e80),
  wood = std(0x594237),
  frame = std(0x6b6254),
  iron = std(0x303b37);
function windowGlass() {
  const c = canvas(96, 192), g = c.getContext("2d"), gradient = g.createLinearGradient(0, 0, 0, 192);
  gradient.addColorStop(0, "#a9b9bc");
  gradient.addColorStop(0.37, "#74898b");
  gradient.addColorStop(0.53, "#80918a");
  gradient.addColorStop(0.68, "#50605a");
  gradient.addColorStop(1, "#34443e");
  g.fillStyle = gradient;
  g.fillRect(0, 0, 96, 192);
  for (let i = 0; i < 200; i++) {
    g.fillStyle = "#384e4130";
    g.beginPath();
    g.ellipse(rand() * 96, 112 + rand() * 63, rand() * 7 + 1, rand() * 8 + 1, rand(), 0, 7);
    g.fill();
  }
  return std(0xffffff, { map: texture(c), roughness: 0.29, metalness: 0.16 });
}
const glass = windowGlass(), boxGeom = new T.BoxGeometry();
function mesh(group, geo, material, x = 0, y = 0, z = 0) {
  const obj = new T.Mesh(geo, material);
  obj.position.set(x, y, z);
  group.add(obj);
  return obj;
}
function box(group, x, y, z, w, h, d, material) {
  let geo = boxGeom;
  if (material === brick || material === roof) {
    geo = boxGeom.clone();
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const f = Math.floor(i / 4);
      uv.setXY(i, (uv.getX(i) * (f < 2 ? d : w)) / 1.93, (uv.getY(i) * (f === 2 || f === 3 ? d : h)) / 1.18);
    }
  }
  const o = mesh(group, geo, material, x, y, z);
  o.scale.set(w, h, d);
  return o;
}
function rod(g, a, b, r1, r2, mat, segments = 7) {
  const delta = new V().subVectors(b, a),
    o = mesh(g, new T.CylinderGeometry(r2, r1, delta.length(), segments), mat);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(new V(0, 1, 0), delta.normalize());
  return o;
}
function makeGeom(positions, indices, attributes = {}) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  for (const [name, values] of Object.entries(attributes))
    geometry.setAttribute(name, new T.Float32BufferAttribute(values, name === "uv" ? 2 : 3));
  geometry.setIndex(indices);
  return geometry;
}
// Combine fixed geometry by material. Buildings also use 65 m cells for frustum culling.
function bake(root, dest) {
  root.updateMatrixWorld(true);
  const batches = new Map();
  const solids = new Set([stone, darkStone, wood, frame, iron]);
  const painted = std(0xffffff, { vertexColors: true });
  root.traverse((o) => {
    if (!o.isMesh) return;
    const center = new V().setFromMatrixPosition(o.matrixWorld);
    const mat = solids.has(o.material) ? painted : o.material;
    const key = [Math.floor(center.x / 65), Math.floor(center.z / 65), mat.uuid].join("/");
    if (!batches.has(key)) batches.set(key, { mat, p: [], n: [], uv: [], ids: [], indices: [], colors: [] });
    const out = batches.get(key);
    let ancestor = o;
    while (ancestor && !ancestor.userData.site) ancestor = ancestor.parent;
    const id = ancestor?.userData.site?.id;
    const geo = o.geometry,
      idx = geo.index,
      pos = geo.attributes.position,
      nor = geo.attributes.normal,
      uv = geo.attributes.uv,
      v = new V(),
      normal = new T.Matrix3().getNormalMatrix(o.matrixWorld);
    const offset = out.p.length / 3;
    for (let i = 0; i < (idx?.count ?? pos.count); i++) out.indices.push(offset + (idx ? idx.getX(i) : i));
    for (let k = 0; k < pos.count; k++) {
      if (mat === painted) o.material.color.toArray(out.colors, out.colors.length);
      if (id) out.ids.push(id);
      v.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld);
      out.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, k).applyMatrix3(normal).normalize();
      out.n.push(v.x, v.y, v.z);
      out.uv.push(uv?.getX(k) || 0, uv?.getY(k) || 0);
    }
  });
  for (const v of batches.values()) {
    const g = makeGeom(v.p, v.indices, { uv: v.uv });
    g.setAttribute("normal", new T.Int16BufferAttribute(v.n.map(n => Math.round(n * 32767)), 3, true));
    if (v.colors.length) g.setAttribute("color", new T.Float32BufferAttribute(v.colors, 3));
    if (v.ids.length) g.setAttribute("siteId", new T.Uint16BufferAttribute(v.ids, 1));
    const o = mesh(dest, g, v.mat);
    o.castShadow = o.receiveShadow = true;
  }
}
