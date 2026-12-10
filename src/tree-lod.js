// Projection is shared by atlas baking and sampling. A rotated octahedral diamond
// maps the entire upper hemisphere, including the horizon, onto a square.
const atlasGrid = 7, atlasTile = 64;
function atlasDirection(x, y) {
  const a = (x + y) / (atlasGrid - 1) - 1, b = (x - y) / (atlasGrid - 1);
  return new V(a, Math.max(0, 1 - Math.abs(a) - Math.abs(b)), b).normalize();
}

function updateCameraFrustum(frustum, matrix, camera) {
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}

function sharedTreeGeometry(source) {
  const geometry = new T.BufferGeometry();
  geometry.setIndex(source.index);
  Object.assign(geometry.attributes, source.attributes);
  return geometry;
}

function treeSimplification(part, sprays) {
  const src = part.geometry, idx = src.index, pos = src.attributes.position;
  const geo = sharedTreeGeometry(src), selected = [];
  if (sprays) {
    // Each fan has four triangles. Its five vertices are local to this spray.
    const points = new Float32Array(pos.count * 3), v = new V(), center = new V();
    for (let i = 0; i < idx.count; i += 48) {
      const ids = [];
      for (let j = i; j < Math.min(i + 12, idx.count); j++) ids.push(idx.getX(j));
      const vertices = new Set(ids);
      center.set(0, 0, 0);
      for (const k of vertices) center.add(v.fromBufferAttribute(pos, k));
      center.divideScalar(vertices.size);
      for (const k of vertices)
        v.fromBufferAttribute(pos, k).sub(center).multiplyScalar(1.65).add(center).toArray(points, k * 3);
      selected.push(...ids);
    }
    geo.setAttribute("position", new T.BufferAttribute(points, 3));
  } else {
    // The authored bark UV unwrap advances U once per ring: leaders have 7?12
    // sides, secondary branches six and twigs five. Keep complete scaffold faces.
    const uv = src.attributes.uv;
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i+1), c = idx.getX(i+2);
      const span = Math.max(uv.getX(a),uv.getX(b),uv.getX(c)) - Math.min(uv.getX(a),uv.getX(b),uv.getX(c));
      if (span <= 1/7 + .001) selected.push(a,b,c);
    }
  }
  geo.setIndex(selected);
  return { geometry: geo, material: part.material };
}

const lodNoise = `float lodNoise(){return fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));}`;
function treeTransition(shader, tier, start=42, end=54) {
  shader.vertexShader = "varying float treeRange;\n" + shader.vertexShader.replace("#include <begin_vertex>",
    "#include <begin_vertex>\ntreeRange=distance(cameraPosition,instanceMatrix[3].xyz);");
  shader.fragmentShader = "varying float treeRange;\n" + lodNoise + "\n" +
    shader.fragmentShader.replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\n" + [
      `if(treeRange>${start}. && lodNoise()<smoothstep(${start}.,${end}.,treeRange)) discard;`,
      "if((treeRange<54. && lodNoise()>=smoothstep(42.,54.,treeRange)) || (treeRange>105. && lodNoise()<smoothstep(105.,125.,treeRange))) discard;",
      "if(treeRange<125. && lodNoise()>=smoothstep(105.,125.,treeRange)) discard;",
    ][tier]);
}

function treeImpostor(renderer, form) {
  const middle = (form.bottom + form.top) * .5;
  const extent = Math.hypot(form.radius, middle - form.bottom) * 1.04;
  const stage = new T.Scene();
  const camera = new T.Camera();
  // Render every orthographic tile in one instanced draw per part. The enclosing
  // sphere leaves padding between tiles, so each tile has independent depth.
  const views = [];
  for (let y=0; y<atlasGrid; y++) for (let x=0; x<atlasGrid; x++) {
    const dir = atlasDirection(x,y);
    const right = dir.y > .9999 ? new V(1,0,0) : new V(dir.z,0,-dir.x).normalize();
    const up = new V().crossVectors(dir,right);
    views.push(new T.Matrix4().set(
      right.x,right.y,right.z,(2*x+1)/atlasGrid-1,
      up.x,up.y,up.z,(2*y+1)/atlasGrid-1,
      dir.x,dir.y,dir.z,0,
      0,0,0,1));
  }
  const restore = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
  const clear = renderer.getClearColor(new T.Color());
  const maps = [];
  const shapeUniform = () => ({ value: new T.Vector2(middle, extent) });
  renderer.setClearColor(0, 0);
  for (const normals of [false, true]) {
    // The smooth crown normals and depth need less resolution than the colour silhouette.
    const size = atlasGrid * (normals ? 40 : atlasTile);
    const neighborOffsets = [-4,4,-size*4,size*4];
    for (const part of [form.wood, form.leaves]) {
      const original = part.material;
      const mat = new T.ShaderMaterial({
        uniforms: { image: { value: original.map }, tint: { value: original.color }, shape: shapeUniform() },
        side: original.side, vertexShader: `varying vec3 n; varying vec2 tex; varying float depth;
          uniform vec2 shape; void main(){
          n=normal;tex=uv;
          vec3 p=mat3(instanceMatrix)*(position-vec3(0.,shape.x,0.))/shape.y;
          depth=.5+.5*p.z;
          gl_Position=vec4(instanceMatrix[3].xy+p.xy/${atlasGrid}.,-p.z,1.);
        }`,
        fragmentShader: `uniform sampler2D image; uniform vec3 tint; varying vec3 n; varying vec2 tex; varying float depth;
          void main(){vec4 c=texture2D(image,tex); if(c.a<.33) discard;gl_FragColor=` +
          (normals ? "vec4(normalize(n)*.5+.5,depth);" : "vec4(sqrt(c.rgb*tint),1.);") + "}",
      });
      const mesh = new T.InstancedMesh(part.geometry,mat,views.length);
      views.forEach((view,i) => mesh.setMatrixAt(i,view));
      mesh.frustumCulled = false;
      stage.add(mesh);
    }
    const rt = new T.WebGLRenderTarget(size,size,{minFilter:T.LinearFilter});
    renderer.setRenderTarget(rt);
    renderer.render(stage,camera);
    // Keep only sampled texels. The depth attachment and framebuffer have no runtime use.
    const bytes = new Uint8Array(size*size*4);
    renderer.readRenderTargetPixels(rt,0,0,size,size,bytes);
    if (!normals) {
      // Extend RGB one texel into transparent edges for straight-alpha bilinear filtering.
      for (let y=1;y<size-1;y++) for (let x=1;x<size-1;x++) {
        const i=(y*size+x)*4;
        if (bytes[i+3]) continue;
        for (const offset of neighborOffsets) {
          const k=i+offset;
          if (!bytes[k+3]) continue;
          bytes[i]=bytes[k]; bytes[i+1]=bytes[k+1]; bytes[i+2]=bytes[k+2]; break;
        }
      }
    }
    // Alpha is binary at bake resolution; retain filtered coverage in mipmaps.
    // Five bits per sqrt-encoded colour channel are sufficient for the distant cards.
    let texture;
    if (normals) {
      texture = new T.DataTexture(bytes,size,size);
      texture.minFilter = T.LinearFilter;
    } else {
      const pixels = new Uint16Array(size*size);
      for (let i=0;i<pixels.length;i++) {
        const k=i*4;
        pixels[i]=(bytes[k]>>3)<<11 | (bytes[k+1]>>3)<<6 | (bytes[k+2]>>3)<<1 | (bytes[k+3]>>7);
      }
      texture = new T.DataTexture(pixels,size,size,T.RGBAFormat,T.UnsignedShort5551Type);
      texture.generateMipmaps = true;
      texture.minFilter = T.LinearMipmapLinearFilter;
    }
    texture.magFilter = T.LinearFilter;
    texture.needsUpdate = true;
    maps.push(texture);
    rt.dispose();
    for (const mesh of stage.children) { mesh.material.dispose(); mesh.dispose(); }
    stage.clear();
  }
  renderer.setRenderTarget(restore);
  renderer.setClearColor(clear,alpha);
  const mat = new T.MeshLambertMaterial();
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      atlasColor: { value: maps[0] }, atlasSurface: { value: maps[1] }, treeShape: shapeUniform(),
    });
    // All four corners share the three atlas frames and their blend weights.
    // Project into each frame in the vertex shader so hidden quad pixels stay cheap.
    const vary = "varying vec4 frameA,frameB,frameC; varying vec3 weights,cells; varying mat3 treeNormal;\n";
    const projection = `vec4 frameUV(vec2 cell,vec3 plane,vec3 eye) {
      vec2 c=cell/${atlasGrid-1}.;
      vec2 p=vec2(c.x+c.y-1.,c.x-c.y);
      vec3 d=normalize(vec3(p.x,max(0.,1.-abs(p.x)-abs(p.y)),p.y));
      vec3 r=d.y>.9999?vec3(1,0,0):normalize(cross(vec3(0,1,0),d));
      vec3 u=cross(d,r);
      vec2 uv=vec2(dot(plane,r),dot(plane,u))*.5+.5;
      return vec4(cell+uv,vec2(dot(eye,r),dot(eye,u)))/${atlasGrid}.;
    }\n`;
    shader.vertexShader = "uniform vec2 treeShape;\n" + vary + projection + shader.vertexShader.replace("#include <begin_vertex>",`
      treeRange=distance(cameraPosition,instanceMatrix[3].xyz);
      vec3 center=vec3(0.,treeShape.x,0.);
      vec3 eyeDir=normalize((inverse(instanceMatrix)*vec4(cameraPosition,1.)).xyz-center);
      vec3 right=abs(eyeDir.y)>.9999?vec3(1,0,0):normalize(cross(vec3(0,1,0),eyeDir));
      vec3 plane=(position.x*right+position.y*cross(eyeDir,right))*2.;
      vec3 transformed=center+plane*treeShape.y;
      vec2 p=eyeDir.xz/(abs(eyeDir.x)+abs(eyeDir.z)+max(.0001,eyeDir.y));
      vec2 grid=clamp(vec2(p.x+p.y,p.x-p.y)*.5+.5,0.,.99999)*${atlasGrid-1}.;
      vec2 cell=floor(grid),f=fract(grid);
      weights=vec3(1.-max(f.x,f.y),abs(f.x-f.y),min(f.x,f.y));
      cells=vec3(cell.x+cell.y*${atlasGrid}.,cell.x+cell.y*${atlasGrid}.+(f.x>f.y?1.:${atlasGrid}.),cell.x+cell.y*${atlasGrid}.+${atlasGrid+1}.);
      frameA=frameUV(cell,plane,eyeDir);
      frameB=frameUV(cell+(f.x>f.y?vec2(1,0):vec2(0,1)),plane,eyeDir);
      frameC=frameUV(cell+1.,plane,eyeDir);
      treeNormal=mat3(viewMatrix)*transpose(inverse(mat3(instanceMatrix)));`);
    shader.fragmentShader = vary + `uniform sampler2D atlasColor,atlasSurface;
      void sampleView(vec4 frame,float cellId,float weight,inout vec4 color,inout vec3 normalSum){
        vec2 tile=vec2(mod(cellId,${atlasGrid}.),floor(cellId/${atlasGrid}.));
        vec2 lo=(tile+.008)/${atlasGrid}.,hi=(tile+.992)/${atlasGrid}.;
        vec4 nd=texture2D(atlasSurface,clamp(frame.xy,lo,hi));
        vec2 coord=frame.xy+frame.zw*(nd.a-.5);
        // Do not let a parallax offset pull pixels from a neighbouring atlas tile.
        coord=clamp(coord,lo,hi);
        vec4 rgba=texture2D(atlasColor,coord);
        color+=weight*vec4(rgba.rgb*rgba.rgb*rgba.a,rgba.a);
        normalSum+=weight*(nd.rgb*2.-1.)*rgba.a;
      }\n` + shader.fragmentShader.replace("#include <color_fragment>",`
        vec4 rgba=vec4(0);vec3 n=vec3(0);
        sampleView(frameA,cells.x,weights.x,rgba,n);
        sampleView(frameB,cells.y,weights.y,rgba,n);
        sampleView(frameC,cells.z,weights.z,rgba,n);
        if(rgba.a<.30)discard;
        diffuseColor.rgb=rgba.rgb/max(.001,rgba.a);`).replace("#include <normal_fragment_maps>",
        "normal=normalize(treeNormal*n);").replace("#include <lights_fragment_end>",`#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*(vec3(.045,.065,.03)+vec3(.13,.18,.06)*pow(clamp(dot(-geometryViewDir,directionalLights[0].direction),0.,1.),3.));
        #endif`);
    treeTransition(shader,2);
  };
  return { geometry:new T.PlaneGeometry(1,1), material:mat };
}
