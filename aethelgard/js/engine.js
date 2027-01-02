// Renderer, quality tiers, post-processing, sky + sun/moon, day/night, height fog with sun scattering, weather, audio.
import * as THREE from 'three';
import { EffectComposer } from '../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/addons/postprocessing/OutputPass.js';
import { ShaderPass } from '../vendor/addons/postprocessing/ShaderPass.js';
import { RGBELoader } from '../vendor/addons/loaders/RGBELoader.js';

export const isPhone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900);
export const QUALITY = {
  low: { name: 'Low', dpr: 1, shadow: 0, post: false, bloom: false, ao: false, outline: false, edges: false, rays: false, leaves: false, grass: 0, trees: 0.45, view: 240, seg: 32, normals: false, hdri: false, rain: 500 },
  med: { name: 'Medium', dpr: 1.25, shadow: 1024, post: true, bloom: true, ao: false, outline: true, edges: true, rays: false, leaves: true, grass: 2600, trees: 0.75, view: 360, seg: 64, normals: true, hdri: true, rain: 1000 },
  high: { name: 'High', dpr: 2, shadow: 2048, post: true, bloom: true, ao: true, outline: true, edges: true, rays: true, leaves: true, grass: 7000, trees: 1, view: 520, seg: 96, normals: true, hdri: true, rain: 1800 },
};
export function autoQuality() {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  if (isPhone) return mem <= 3 || cores <= 4 ? 'low' : 'med'; // unchanged from before the art pass: low-end phones stay on Low (frame time first)
  return cores <= 4 ? 'med' : 'high';
}

// Ink-outline uniforms shared by every character hull (pixel width + drawing-buffer size, set on resize).
export const OUTLINE_U = { olPx: { value: 1.5 }, olRes: { value: new THREE.Vector2(1280, 800) } };
// Shared fog uniforms (plain objects so every material's cloned uniforms keep pointing at the same values).
export const FOGU = { fogSunDir: { value: { x: 0, y: 1, z: 0 } }, fogSunColor: { value: { x: 1, y: 0.9, z: 0.7 } }, fogHeight: { value: { x: 14, y: 0.035, z: 0 } } };
let fogPatched = false;
function patchFog() {
  if (fogPatched) return; fogPatched = true;
  THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogWorld;\n#endif';
  THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z; vFogWorld = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
  THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
 uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld; uniform vec3 fogSunDir; uniform vec3 fogSunColor; uniform vec3 fogHeight;
 #ifdef FOG_EXP2
  uniform float fogDensity;
 #else
  uniform float fogNear; uniform float fogFar;
 #endif
#endif`;
  // Exponential height fog: thick in the valleys, thin on peaks; tinted toward the sun (god-ray glow through haze).
  THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
 float fd = length(vFogWorld);
 #ifdef FOG_EXP2
  float wy = cameraPosition.y + vFogWorld.y * 0.5;
  float hAtt = clamp(exp(-max(0.0, wy - fogHeight.x) * fogHeight.y), 0.18, 1.0);
  float fogFactor = 1.0 - exp(- fogDensity * fogDensity * fd * fd * hAtt);
 #else
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
 #endif
 vec3 fdir = vFogWorld / max(fd, 0.001);
 float sunAmt = pow(max(dot(fdir, fogSunDir), 0.0), 6.0);
 vec3 fcol = mix(fogColor, fogSunColor, sunAmt * 0.45);
 gl_FragColor.rgb = mix(gl_FragColor.rgb, fcol, clamp(fogFactor, 0.0, 1.0));
#endif`;
  for (const k of Object.keys(THREE.ShaderLib)) { const u = THREE.ShaderLib[k].uniforms; if (u && u.fogColor) Object.assign(u, FOGU); }
}

// ---------------- toon / cel shading ----------------
// One patch for every lit (standard/physical) material: direct light goes through a 3-band ramp with a soft terminator and
// a cool lavender shadow band (anime look), and materials that opt in (#define TOON_RIM: characters, creatures) get a
// view-dependent rim light. Shared plain-object uniforms, so day/night/blood-moon tints reach every material at no cost.
export const TOONU = { toonShade: { value: { x: 0.62, y: 0.58, z: 0.95 } }, toonRim: { value: { x: 0.55, y: 0.6, z: 0.75 } }, toonParams: { value: { x: 0.36, y: 0.74, z: 0.0 } } };
let toonPatched = false;
function patchToon() {
  if (toonPatched) return; toonPatched = true;
  const L = THREE.ShaderChunk.lights_physical_pars_fragment;
  THREE.ShaderChunk.lights_physical_pars_fragment = `uniform vec3 toonShade; uniform vec3 toonRim; uniform vec3 toonParams;
vec3 toonRamp(float ndl) {
#ifdef TOON_SOFT
  // heroes: wider terminators, so the many small flat facets of plate armour don't flip between bands (blocky speckle)
  float t1 = smoothstep(-0.16, 0.22, ndl), t2 = smoothstep(0.32, 0.66, ndl);
#else
  float t1 = smoothstep(-0.04, 0.09, ndl), t2 = smoothstep(0.42, 0.56, ndl);
#endif
  vec3 r = mix(toonShade * toonParams.x, vec3(toonParams.y), t1);
  return mix(r, vec3(0.94), t2);
}
` + L.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
    'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = toonRamp( dot( geometryNormal, directLight.direction ) ) * directLight.color;\n\tvec3 specIrr = smoothstep( 0.0, 0.12, dotNL ) * directLight.color;')
    .replace('reflectedLight.directSpecular += irradiance * BRDF_GGX(', 'reflectedLight.directSpecular += specIrr * BRDF_GGX(');
  THREE.ShaderChunk.lights_fragment_end = THREE.ShaderChunk.lights_fragment_end + `
#ifdef TOON_RIM
  { float rimF = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0); rimF = smoothstep(0.35, 0.75, rimF);
    reflectedLight.directDiffuse += toonRim * rimF * material.diffuseColor * 1.6 + toonRim * rimF * 0.12; }
#endif
`;
  for (const k of ['standard', 'physical']) Object.assign(THREE.ShaderLib[k].uniforms, TOONU);
}

// Screen-space outlines for props and the world (Medium/High): depth discontinuities drawn as soft ink lines.
const EDGES = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2(1, 1) }, near: { value: 0.1 }, far: { value: 1000 }, ink: { value: new THREE.Color(0x2a2038) }, amt: { value: 0.45 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse, tDepth; uniform vec2 res; uniform float near, far, amt; uniform vec3 ink; varying vec2 vUv;
    float lin(vec2 uv){ float d = texture2D(tDepth, uv).x; float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 px = 1.0 / res;
      float d0 = lin(vUv); float dl = lin(vUv - vec2(px.x, 0.0)), dr = lin(vUv + vec2(px.x, 0.0)), du = lin(vUv + vec2(0.0, px.y)), dd = lin(vUv - vec2(0.0, px.y));
      float lap = abs(dl + dr + du + dd - 4.0 * d0) / max(d0, 0.5);
      float e = smoothstep(0.18, 0.5, lap) * smoothstep(1.5, 4.0, d0) * (1.0 - smoothstep(60.0, 140.0, d0)) * step(d0, far * 0.9);
      c.rgb = mix(c.rgb, c.rgb * ink * 2.2, e * amt);
      gl_FragColor = c; }`,
};

const GRADE = {
  uniforms: { tDiffuse: { value: null }, sat: { value: 1.18 }, vig: { value: 0.26 }, tint: { value: new THREE.Vector3(1.0, 1.0, 1.0) }, lift: { value: 0.0 },
    sunUv: { value: new THREE.Vector2(0.5, 0.8) }, rays: { value: 0 }, rayCol: { value: new THREE.Color(1.0, 0.86, 0.62) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  // "LUT" toward a vibrant anime palette: saturation with a skin/foliage-friendly curve, soft S contrast, lavender shadows,
  // warm highlights, teal-lifted greens; optional screen-space god rays from the sun (High)
  fragmentShader: `uniform sampler2D tDiffuse; uniform float sat; uniform float vig; uniform vec3 tint; uniform float lift; uniform vec2 sunUv; uniform float rays; uniform vec3 rayCol; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv);
      if (rays > 0.001) { vec2 dir = (sunUv - vUv) / 20.0; vec2 uv = vUv; float acc = 0.0, w = 1.0;
        for (int i = 0; i < 20; i++) { uv += dir; vec3 s = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb; acc += smoothstep(0.82, 1.0, max(s.r, max(s.g, s.b))) * w; w *= 0.93; }
        c.rgb += rayCol * acc * 0.045 * rays * (1.0 - smoothstep(0.0, 0.9, distance(vUv, sunUv))); }
      float l = dot(c.rgb, vec3(0.299,0.587,0.114));
      vec3 g = mix(vec3(l), c.rgb, sat);
      g = mix(g, g * g * (3.0 - 2.0 * clamp(g, 0.0, 1.0)), 0.3);                         // soft S curve
      g += vec3(-0.012, -0.004, 0.035) * (1.0 - smoothstep(0.0, 0.45, l)); // lavender shadows
      g += vec3(0.03, 0.014, -0.018) * smoothstep(0.45, 1.0, l);          // warm highlights
      float green = clamp(g.g - max(g.r, g.b), 0.0, 1.0); g += vec3(-0.02, 0.02, 0.03) * green * 2.0;  // teal-lifted foliage
      c.rgb = g * tint + lift;
      float d = distance(vUv, vec2(0.5)); c.rgb *= 1.0 - vig * smoothstep(0.4, 0.9, d);
      gl_FragColor = c; }`,
};

export class Engine {
  constructor(canvas, qualityKey) {
    patchFog(); patchToon();
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping; // keeps hue + saturation in bright skies (ACES washed the anime palette toward white)
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false; // counted per frame across post passes (render() resets it)
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 1400);
    this.clock = new THREE.Clock();
    this.time = 9; // hours
    this.daySpeed = 24 / (24 * 60); // game hours per real second (1 day = 24 min)
    this.weather = 'clear'; this.rainAmt = 0;
    this.indoor = false;
    this.frames = 0;
    this.buildLights(); this.buildSky(); this.buildRain();
    this.scene.fog = new THREE.FogExp2(0xbfd8ee, 0.0045);
    this.setQuality(qualityKey || autoQuality());
    addEventListener('resize', () => this.resize());
  }
  setQuality(key) {
    this.qKey = QUALITY[key] ? key : 'med'; this.q = QUALITY[this.qKey];
    const cap = isPhone ? Math.min(1.5, this.q.dpr) : this.q.dpr;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, cap));
    this.renderer.shadowMap.enabled = this.q.shadow > 0;
    this.sun.castShadow = this.q.shadow > 0;
    if (this.q.shadow) { this.sun.shadow.mapSize.set(this.q.shadow, this.q.shadow); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.camera.far = this.q.view * 2.4; this.camera.updateProjectionMatrix();
    this.rain.geometry.setDrawRange(0, this.q.rain * 2);
    this.composer = null;
    if (this.q.post) this.buildPost();
    this.resize();
    this.onQuality && this.onQuality(this.q);
  }
  buildPost() {
    let rt;
    if (this.q.edges) { rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType }); rt.depthTexture = new THREE.DepthTexture(256, 256); }
    const c = new EffectComposer(this.renderer, rt);
    if (rt) c.renderTarget2.depthTexture = new THREE.DepthTexture(256, 256); // a clone would share the GL texture (feedback loop)
    c.addPass(new RenderPass(this.scene, this.camera));
    this.edges = null;
    if (this.q.edges) {
      const ep = this.edges = new ShaderPass(EDGES); const base = ep.render.bind(ep);
      ep.render = (r, w, rd, dt, m) => { ep.uniforms.tDepth.value = rd.depthTexture; ep.uniforms.res.value.set(rd.width, rd.height); ep.uniforms.near.value = this.camera.near; ep.uniforms.far.value = this.camera.far; base(r, w, rd, dt, m); };
      c.addPass(ep);
    }
    if (this.q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.45, 0.97); c.addPass(this.bloom); }
    if (this.q.ao) {
      import('../vendor/addons/postprocessing/GTAOPass.js').then(({ GTAOPass }) => {
        if (this.composer !== c) return;
        const ao = new GTAOPass(this.scene, this.camera, 256, 256); ao.output = GTAOPass.OUTPUT.Default; ao.blendIntensity = 0.7;
        ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1 });
        c.insertPass(ao, this.edges ? 2 : 1); this.resize();
      }).catch(() => {});
    }
    c.addPass(new OutputPass());
    this.grade = new ShaderPass(GRADE); c.addPass(this.grade);
    this.composer = c;
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio(); OUTLINE_U.olRes.value.set(w * pr, h * pr); OUTLINE_U.olPx.value = 1.35 * pr;
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); if (this.bloom) this.bloom.resolution.set(w / 2, h / 2); }
  }
  buildLights() {
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x4a5a3a, 0.6); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    this.sun.shadow.camera.left = -34; this.sun.shadow.camera.right = 34; this.sun.shadow.camera.top = 34; this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 260; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6; this.sun.shadow.radius = 3;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
  }
  buildSky() {
    const u = { sunDir: { value: new THREE.Vector3(0, 1, 0) }, moonDir: { value: new THREE.Vector3(0, -1, 0) }, top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, night: { value: 0 }, cloud: { value: 0.3 }, t: { value: 0 }, blood: { value: 0 } };
    this.skyU = u;
    const mat = new THREE.ShaderMaterial({
      uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; gl_Position.z = p.w * 0.99995; }',
      // painted anime sky: 3-stop gradient with a bright horizon band, big soft sun glow, cel-shaded cumulus (lit tops,
      // lavender/peach undersides, bright rims toward the sun), thin cirrus streaks, twinkling stars + a faint star band.
      fragmentShader: `varying vec3 vDir; uniform vec3 sunDir, moonDir, top, hor; uniform float night, cloud, t, blood;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*n(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
        void main(){ vec3 d = normalize(vDir); float y = max(d.y, 0.0);
          vec3 mid = mix(hor, top, 0.55);
          vec3 col = mix(hor, mid, smoothstep(0.0, 0.18, y)); col = mix(col, top, smoothstep(0.15, 0.75, y));
          col += (vec3(1.0) - col) * 0.1 * (1.0 - smoothstep(0.0, 0.05, y)) * (1.0 - night * 0.8); // luminous horizon band
          col = mix(col, hor * 0.55, smoothstep(0.0, -0.25, d.y));
          float sd = max(dot(d, sunDir), 0.0);
          vec3 sunC = mix(vec3(1.0, 0.82, 0.55), vec3(1.0, 0.55, 0.3), smoothstep(0.35, 0.0, sunDir.y));
          col += sunC * (pow(sd, 6.0) * 0.32 + pow(sd, 48.0) * 0.5) * (1.0 - night);
          col += vec3(1.0, 0.97, 0.9) * smoothstep(0.9990, 0.9995, sd) * 14.0 * (1.0 - night * 0.9);
          float md = max(dot(d, moonDir), 0.0);
          vec3 moonC = mix(vec3(0.8, 0.86, 1.0), vec3(1.0, 0.16, 0.08), blood);
          col += moonC * smoothstep(0.9985 - blood * 0.0015, 0.9993 - blood * 0.001, md) * (3.0 + blood * 3.0) * night;
          col += mix(vec3(0.45, 0.5, 0.95), vec3(0.9, 0.1, 0.05), blood) * pow(md, 40.0 - blood * 30.0) * (0.3 + blood * 0.6) * night;
          if (d.y > -0.02) {
            vec2 sp = d.xz / (max(d.y, 0.0) + 0.2);
            // stars + star band
            vec2 cell = floor(sp * 160.0); float r = h(cell); vec2 fp = fract(sp * 160.0) - 0.5;
            float star = step(0.992, r) * smoothstep(0.32, 0.0, length(fp)) * (0.55 + 0.45 * sin(t * (1.5 + r * 3.0) + r * 60.0));
            float band = smoothstep(0.55, 0.0, abs(dot(d, normalize(vec3(0.6, 0.55, -0.58))))) * fbm(sp * 3.0);
            vec3 nightAdd = vec3(0.92, 0.95, 1.0) * star * 1.4 + mix(vec3(0.35, 0.3, 0.6), vec3(0.5, 0.08, 0.06), blood) * band * 0.18;
            // clouds
            vec2 cp = d.xz / (d.y + 0.12) * 1.25 + vec2(t * 0.006, t * 0.002);
            vec2 warp = vec2(fbm(cp * 0.7 + 3.1), fbm(cp * 0.7 - 5.3));
            float dens = fbm(cp * 0.9 + warp * 0.9);
            float cov = 0.63 - cloud * 0.33;
            float body = smoothstep(cov, cov + 0.06, dens);
            float core = smoothstep(cov + 0.07, cov + 0.2, dens);
            float lightSide = clamp(0.5 + (fbm(cp * 0.9 + warp * 0.9 + normalize(sunDir.xz + 1e-4) * 0.08) - dens) * -9.0, 0.0, 1.0);
            vec3 cLit = mix(vec3(0.97, 0.96, 0.95), sunC * 1.0, 0.25 + 0.5 * smoothstep(0.3, 0.0, sunDir.y));
            vec3 cShade = mix(mix(hor, top, 0.35) * vec3(0.92, 0.88, 1.08), vec3(0.78, 0.74, 0.92), 0.45);
            vec3 cc = mix(cShade, cLit, smoothstep(0.35, 0.65, mix(core * 0.4 + 0.3, lightSide, 0.6)));
            cc += sunC * pow(sd, 10.0) * (body - core) * 0.9 * (1.0 - night);  // silver lining toward the sun
            cc *= 1.0 - night * 0.86; cc = mix(cc, cc * vec3(1.2, 0.35, 0.3), blood * night * 0.7);
            float cir = smoothstep(0.55, 0.9, fbm(vec2(cp.x * 0.35, cp.y * 2.6) + t * 0.004)) * 0.35 * (1.0 - body);
            float fade = smoothstep(-0.02, 0.16, d.y);
            col += nightAdd * night * (1.0 - body) * fade;
            col = mix(col, mix(vec3(1.0), cLit, 0.4) * (1.0 - night * 0.85), cir * fade);
            col = mix(col, cc, body * fade * 0.9);
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.scene.add(this.sky);
  }
  buildRain() {
    const n = 1800, pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60; pos.set([x, y, z, x + 0.05, y - 0.7, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rainU = { t: { value: 0 }, amt: { value: 0 }, center: { value: new THREE.Vector3() } };
    const m = new THREE.ShaderMaterial({ uniforms: this.rainU, transparent: true, depthWrite: false,
      vertexShader: 'uniform float t; uniform vec3 center; void main(){ vec3 p = position; p.y = mod(p.y - t * 26.0, 30.0) - 8.0; p.xz += center.xz; p.y += center.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform float amt; void main(){ gl_FragColor = vec4(0.75, 0.82, 0.95, 0.35 * amt); }' });
    this.rain = new THREE.LineSegments(g, m); this.rain.frustumCulled = false; this.rain.visible = false;
    this.scene.add(this.rain);
  }
  loadEnv(url, onDone) {
    if (!this.q.hdri) { onDone && onDone(); return; }
    new RGBELoader().load(url, (tex) => {
      const pm = new THREE.PMREMGenerator(this.renderer); const env = pm.fromEquirectangular(tex).texture;
      tex.dispose(); pm.dispose(); this.envTex = env; if (!this.indoor) this.scene.environment = env; onDone && onDone();
    }, undefined, () => onDone && onDone());
  }
  daylight() { const a = ((this.time - 6) / 12) * Math.PI; return Math.sin(a); } // >0 day
  updateSky(dt, focus) {
    this.time = (this.time + dt * this.daySpeed) % 24;
    // blood moon grade (Demon Lord arc): eases in/out
    this.blood = this.blood || 0; this.blood += ((this.bloodTarget || 0) - this.blood) * Math.min(1, dt * 0.8); const bl = this.blood;
    const a = ((this.time - 6) / 24) * Math.PI * 2; // 6h sunrise east, 12h zenith, 18h sunset west
    const sunDir = new THREE.Vector3(Math.cos(a), Math.sin(a), -0.35).normalize();
    const el = sunDir.y;
    const day = THREE.MathUtils.smoothstep(el, -0.12, 0.25), dusk = Math.max(0, 1 - Math.abs(el) / 0.3) * (el > -0.2 ? 1 : 0);
    const night = 1 - THREE.MathUtils.smoothstep(el, -0.25, 0.02);
    const rain = this.rainAmt;
    const top = new THREE.Color(0x1a5de0).lerp(new THREE.Color(0x27356f), dusk * 0.6).lerp(new THREE.Color(0x040714), night).lerp(new THREE.Color(0x4a5566), rain * 0.7 * (1 - night));
    const hor = new THREE.Color(0xa8dcff).lerp(new THREE.Color(0xff9a62), dusk * 0.85).lerp(new THREE.Color(0x141a3c), night).lerp(new THREE.Color(0x8a94a2), rain * 0.7 * (1 - night));
    if (bl > 0.001) { top.lerp(new THREE.Color(0x2a0306), bl * 0.85); hor.lerp(new THREE.Color(0x8a1410), bl * 0.75); }
    const u = this.skyU; u.blood.value = bl; u.sunDir.value.copy(sunDir); u.moonDir.value.copy(sunDir).negate(); u.top.value.copy(top); u.hor.value.copy(hor); u.night.value = night; u.cloud.value = 0.3 + rain * 0.7; u.t.value += dt;
    if (focus) this.sky.position.copy(this.camera.position);
    // lights
    const lightDir = el > -0.05 ? sunDir : sunDir.clone().negate(); // the moon lights the night
    const f = focus || new THREE.Vector3();
    this.sun.position.copy(f).addScaledVector(lightDir, 120); this.sun.target.position.copy(f);
    this.sun.color.set(0xfff1d6).lerp(new THREE.Color(0xffa45c), dusk * 0.7).lerp(new THREE.Color(0x8fa6ff), night).lerp(new THREE.Color(0xff3a2a), bl * 0.8);
    this.sun.intensity = (el > -0.05 ? 0.3 + 2.6 * day : 0.35 * night) * (1 - rain * 0.55);
    this.hemi.color.copy(hor).lerp(new THREE.Color(0xcfe8ff), 0.4); this.hemi.groundColor.set(0x3e4a30).lerp(new THREE.Color(0x0a0c18), night);
    this.hemi.intensity = (0.25 + 0.5 * day + 0.12 * night) * (this.q.hdri ? 1 : 1.6);
    this.scene.environmentIntensity = 0.12 + 0.75 * day * (1 - rain * 0.4);
    const fogC = hor.clone().lerp(top, 0.26).lerp(new THREE.Color(0x98a6e6), 0.14 * (1 - night) * (1 - bl)).lerp(new THREE.Color(0x2a2452), 0.25 * night * (1 - bl)); // soft blue-lavender haze
    this.scene.fog.color.copy(fogC);
    const baseD = 1.15 / this.q.view;
    this.scene.fog.density = baseD * (1 + rain * 1.4 + night * 0.3 + bl * 0.9);
    FOGU.fogSunDir.value.x = sunDir.x; FOGU.fogSunDir.value.y = sunDir.y; FOGU.fogSunDir.value.z = sunDir.z;
    const sc = new THREE.Color(0xffd9a0).lerp(new THREE.Color(0xff8a50), dusk).multiplyScalar(1 - night);
    FOGU.fogSunColor.value.x = sc.r; FOGU.fogSunColor.value.y = sc.g; FOGU.fogSunColor.value.z = sc.b;
    this.renderer.toneMappingExposure = 0.86 + night * 0.4;
    TOONU.toonShade.value.x = 0.62 + dusk * 0.2 + bl * 0.35; TOONU.toonShade.value.y = 0.58 - bl * 0.3; TOONU.toonShade.value.z = 0.95 - dusk * 0.2 - bl * 0.5;
    TOONU.toonRim.value.x = (0.55 + dusk * 0.3) * (1 - night * 0.5) + bl * 0.5; TOONU.toonRim.value.y = 0.6 * (1 - night * 0.5) * (1 - bl * 0.7); TOONU.toonRim.value.z = (0.75 - dusk * 0.2) * (1 - bl * 0.7);
    if (this.grade) { this.grade.uniforms.sat.value = 1.16 - rain * 0.22 - night * 0.1;
      if (this.q.rays) { const sp = this.tmpSun = (this.tmpSun || new THREE.Vector3()).copy(this.camera.position).addScaledVector(sunDir, 500).project(this.camera); const vis = sp.z < 1 && Math.abs(sp.x) < 1.6 && Math.abs(sp.y) < 1.6 ? 1 : 0; this.grade.uniforms.sunUv.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5); this.grade.uniforms.rays.value = vis * day * (1 - rain) * (1 - bl) * (this.indoor ? 0 : 1); }
      this.grade.uniforms.tint.value.set(1 + dusk * 0.04 + bl * 0.28, 1 - bl * 0.12, 1 + night * 0.08 - bl * 0.1); }
    this.sunDir = sunDir; this.night = night; this.dayAmt = day;
  }
  setWeather(w) { this.weather = w; }
  updateWeather(dt, focus) {
    const target = this.weather === 'rain' && !this.indoor ? 1 : 0;
    this.rainAmt += (target - this.rainAmt) * Math.min(1, dt * 0.4);
    this.rain.visible = this.rainAmt > 0.02; this.rainU.amt.value = this.rainAmt; this.rainU.t.value += dt;
    if (focus) this.rainU.center.value.copy(focus);
  }
  setIndoor(on, { fog = 0x140a26, density = 0.03 } = {}) {
    this.indoor = on;
    this.sky.visible = !on; this.scene.environment = on ? null : this.envTex || null;
    if (on) { this.scene.fog.color.set(fog); this.scene.fog.density = density; }
  }
  render() {
    this.frames++; this.renderer.info.reset();
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
}

// ---------------- ambient audio (generated, no files) ----------------
export class Ambience {
  constructor() { this.ctx = null; this.on = false; }
  start() {
    if (this.ctx) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC(); this.master = ctx.createGain(); this.master.gain.value = 0.0; this.master.connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = (f, q, type = 'lowpass') => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.master); s.start(); return g; };
    this.wind = src(380, 0.6); this.rain = src(2400, 0.3, 'highpass'); this.water = src(900, 0.8, 'bandpass');
    this.on = true; this.master.gain.setTargetAtTime(0.5, ctx.currentTime, 1.5);
  }
  setMuted(m) { if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.3); }
  chirp(night) {
    const ctx = this.ctx; if (!ctx) return; const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
    if (night) { o.frequency.setValueAtTime(4200, t); g.gain.setValueAtTime(0, t); for (let i = 0; i < 6; i++) { g.gain.setValueAtTime(0.03, t + i * 0.05); g.gain.setValueAtTime(0, t + i * 0.05 + 0.025); } }
    else { const f = 2200 + Math.random() * 1800; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.08); o.frequency.exponentialRampToValueAtTime(f * 0.9, t + 0.16); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.04, t + 0.02); g.gain.linearRampToValueAtTime(0, t + 0.18); }
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.4);
  }
  update(dt, { wind = 0.3, rain = 0, water = 0, night = 0, indoor = false }) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.wind.gain.setTargetAtTime(indoor ? 0.05 : wind * 0.25, t, 0.5); this.rain.gain.setTargetAtTime(rain * 0.18, t, 0.5); this.water.gain.setTargetAtTime(water * 0.2, t, 0.5);
    if (!indoor && rain < 0.5 && Math.random() < dt * (night ? 0.5 : 0.35)) this.chirp(night > 0.5);
  }
}
