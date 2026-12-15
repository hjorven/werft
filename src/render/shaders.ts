// GLSL fuer den Kupferstich: Material-Durchgang (Farbindex + Kennung), Wasser, Ausgabe.
// Three.js setzt ohne glslVersion automatisch "#version 300 es" und uebersetzt varying/gl_FragColor.

export const engraveVert = /* glsl */ `
  uniform vec2 uRes;
  uniform float uInstAnchor;
  uniform float uUseAttr;
  uniform vec4 uMat;
  uniform float uIdAttr;
  uniform float uId;
  attribute vec4 aMat;
  attribute float aInstId;
  flat varying float vId;
  varying vec3 vN;
  varying vec3 vLocal;
  varying vec3 vWorld;
  flat varying vec2 vAnchor;
  flat varying vec4 vMat;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    vec4 wp = m * vec4(position, 1.0);
    vWorld = wp.xyz;
    vLocal = position;
    vN = normalize(mat3(m) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
    // Raster-Anker: projizierter Ursprung (je Instanz oder je Objekt), auf Stichpixel gerundet
    vec4 o = projectionMatrix * viewMatrix * (uInstAnchor > 0.5 ? m : modelMatrix) * vec4(0.0, 0.0, 0.0, 1.0);
    vAnchor = floor((o.xy / o.w * 0.5 + 0.5) * uRes + 0.5);
    vMat = uUseAttr > 0.5 ? aMat : uMat;
    vId = uIdAttr > 0.5 ? aInstId : uId;
  }
`;

// vMat: x Grundton, y Lichtgewicht, z Schraffurwinkel, w Modus
// Modus: 0 Schraffur, 1 Plankenfugen, 2 Segeltuch (Bahnen), 3 Rumpf-Gaenge (Hoehenlinien), 4 Boden-Punkte, 5 senkrechte Striche (Wasserfall)
export const engraveFrag = /* glsl */ `
  precision highp float;
  uniform float uSpacing;
  uniform float uId;
  uniform float uAccent;
  uniform float uSketch;
  uniform float uThick;
  uniform float uNight;
  uniform float uPass;
  uniform float uClipY;
  uniform float uStrake;
  uniform float uSnow;
  flat varying float vId;
  varying vec3 vN;
  varying vec3 vLocal;
  varying vec3 vWorld;
  flat varying vec2 vAnchor;
  flat varying vec4 vMat;
  const vec3 L = normalize(vec3(-0.55, 0.8, 0.35));
  float hh(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
  float lines(vec2 p, float ang, float sp, float t) {
    vec2 d = vec2(cos(ang), sin(ang));
    float u = dot(p, vec2(-d.y, d.x));
    return step(fract(u / sp), t);
  }
  void main() {
    if (vWorld.y < uClipY) discard;
    if (uPass > 0.5) {
      gl_FragColor = vec4(0.0, uSketch > 0.5 ? vId / 255.0 : 0.0, 0.0, 1.0);
      return;
    }
    vec2 p = floor(gl_FragCoord.xy) - vAnchor;
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float ndl = max(dot(n, L), 0.0);
    float base = vMat.x, light = vMat.y, dir = vMat.z, mode = vMat.w;
    float tone = clamp(base + (1.0 - ndl) * light - 0.08, 0.0, 0.8);
    if (uNight > 0.5) tone = clamp(ndl * 0.62 - base * 0.35 - 0.04, 0.0, 0.6);
    float sp = uSpacing;
    float ink = 0.0;
    if (tone > 0.04) ink = lines(p, dir, sp, tone);
    if (tone > 0.55) ink = max(ink, lines(p, dir + 1.5708, sp, (tone - 0.55) * 1.6));
    if (mode > 0.5 && mode < 1.5) {
      // Plankenfugen oben und unten
      if (abs(vLocal.y) > 0.34) ink = 1.0;
    } else if (mode > 1.5 && mode < 2.5) {
      // Segeltuch: senkrechte Bahnen und eine Reffreihe
      float u = (vLocal.x + 0.5) * 4.0;
      float wu = fwidth(u) * 1.1;
      float f = fract(u);
      if (f < wu && u > 0.5 && u < 3.5) ink = 1.0;
      float v = (vLocal.y + 0.5);
      float wv = fwidth(v) * 1.1;
      if (abs(v - 0.78) < wv) ink = 1.0;
    } else if (mode > 2.5 && mode < 3.5) {
      // Rumpf als Ganzes: Hoehenlinien der Gaenge
      float u = vLocal.y * uStrake;
      float wu = fwidth(u) * 1.0;
      if (fract(u) < wu) ink = 1.0;
    } else if (mode > 3.5 && mode < 4.5) {
      // Sand: feine, versetzte Punktreihen nur am Ufer, zum Wasser hin dichter (kein Rauschen im Land)
      float shore = clamp((vWorld.z - 0.2) / 3.0, 0.0, 1.0);
      float row = floor(p.y / 3.0);
      float col = floor((p.x + mod(row, 2.0) * 2.0) / 4.0);
      bool dot = mod(p.y, 3.0) < 0.5 && mod(p.x + mod(row, 2.0) * 2.0, 4.0) < 0.5;
      ink = (dot && hh(vec2(col, row)) < shore * shore * 0.9 * (1.0 - uSnow)) ? 1.0 : 0.0;
    } else if (mode > 6.5) {
      // Ferner Hang: weite, gebrochene Diagonalen, Schatten dichter
      float sp2 = sp * 2.0 + 1.0;
      float u = p.x + p.y;
      float rowd = floor(u / sp2);
      float seg = floor((p.x - p.y) / (10.0 + hh(vec2(rowd, 5.0)) * 14.0));
      float keep = step(0.45 - (1.0 - ndl) * 0.6, hh(vec2(seg, rowd)));
      ink = (mod(u, sp2) < 0.5 ? 1.0 : 0.0) * keep;
    } else if (mode > 5.5) {
      // Himmel: waagerechte Linien, am Horizont dicht, nach oben ausduennend, in Stuecken
      float hgt = vWorld.y;
      float fade = clamp(1.0 - (hgt - 2.5) / 7.0, 0.0, 1.0);
      fade *= fade;
      float row = floor(p.y / (sp + 2.0));
      float segL = 18.0 + hh(vec2(row, 3.0)) * 40.0;
      float seg = floor((p.x + hh(vec2(row, 1.0)) * 50.0) / segL);
      float keep = step(1.0 - fade * 0.7, hh(vec2(seg, row)));
      ink = (mod(p.y, sp + 2.0) < 0.5 ? 1.0 : 0.0) * keep;
      ink *= step(0.02, fade);
    } else if (mode > 4.5) {
      vec2 c = floor(gl_FragCoord.xy);
      ink = step(0.45, fract(c.x / 3.0)) * step(0.3, hh(vec2(c.x, floor(c.y / 4.0))));
    }
    float idx = ink > 0.5 ? (uAccent > 0.5 ? 1.0 : 0.5) : 0.0;
    if (uSketch > 0.5) idx = 0.0;
    gl_FragColor = vec4(idx, vId / 255.0, uThick, 1.0);
  }
`;

export const waterFrag = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uSpacing;
  uniform vec2 uCamOff;
  uniform float uMode;
  uniform float uNight;
  varying vec3 vWorld;
  float h(float n) { return fract(sin(n * 127.1) * 43758.5); }
  float h2(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 p = floor(gl_FragCoord.xy) + uCamOff;
    float sp = uSpacing * (uMode > 0.5 && uMode < 1.5 ? 1.5 : 1.0);
    float row = floor(p.y / sp);
    float fy = fract(p.y / sp);
    float segLen = uMode > 0.5 && uMode < 1.5 ? 40.0 : (uMode > 1.5 && uMode < 2.5 ? 6.0 : 10.0);
    float seg = floor((p.x + h(row) * 40.0 + sin(row * 1.7 + uTime) * 3.0) / (segLen + h(row + 3.0) * 14.0));
    float density = clamp(0.75 - (vWorld.z - 3.0) * 0.012, 0.45, 0.75);
    float on = step(density, h(seg * 3.1 + row * 7.7)) * step(0.5, fract(row * 0.5));
    float wav = sin(p.x * 0.18 + row * 2.1 + uTime * 1.3) * 0.5;
    float ink = on * step(abs(fy - 0.5 - wav * 0.3), 0.12);
    if (uMode > 2.5 && uMode < 3.5) {
      // Riff: Punktmuster unter den Strichen
      vec2 c = floor(gl_FragCoord.xy + uCamOff);
      float reef = smoothstep(0.0, 1.0, sin(vWorld.x * 0.35) * sin(vWorld.z * 0.5));
      if (reef > 0.4 && h2(c) > 0.93) ink = 1.0;
    }
    gl_FragColor = vec4(ink * 0.5, 2.0 / 255.0, 0.0, 1.0);
  }
`;

export const outVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const outFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tSrc;
  uniform sampler2D tPrev;
  uniform sampler2D tSk;
  uniform vec2 uRes;
  uniform vec3 cPaper;
  uniform vec3 cInk;
  uniform vec3 cAcc;
  uniform float uMix;
  uniform float uFog;
  uniform float uSketchOn;
  float bayer(vec2 g) {
    // 4x4 Bayer, auf 8x8 erweitert
    vec2 a = mod(g, 4.0);
    float i = a.x + a.y * 4.0;
    float m[16];
    m[0]=0.0; m[1]=8.0; m[2]=2.0; m[3]=10.0; m[4]=12.0; m[5]=4.0; m[6]=14.0; m[7]=6.0;
    m[8]=3.0; m[9]=11.0; m[10]=1.0; m[11]=9.0; m[12]=15.0; m[13]=7.0; m[14]=13.0; m[15]=5.0;
    int k = int(i);
    float v = 0.0;
    for (int j = 0; j < 16; j++) if (j == k) v = m[j];
    float b = mod(floor(g.x / 4.0) + floor(g.y / 4.0) * 2.0, 4.0);
    return (v * 4.0 + b + 0.5) / 64.0;
  }
  float idAt(vec2 uv) { return texture2D(tSrc, uv).g; }
  void main() {
    vec2 px = 1.0 / uRes;
    vec2 g = floor(vUv * uRes);
    vec4 c = texture2D(tSrc, vUv);
    if (uMix < 1.0 && bayer(g) > uMix) c = texture2D(tPrev, vUv);
    vec4 r = texture2D(tSrc, vUv + vec2(px.x, 0.0));
    vec4 u = texture2D(tSrc, vUv + vec2(0.0, px.y));
    float idx = c.r;
    bool edge = (abs(c.g - r.g) > 0.001 && max(c.g, r.g) > 0.0) || (abs(c.g - u.g) > 0.001 && max(c.g, u.g) > 0.0);
    // Rumpf: Umriss 2 Stichpixel
    if (!edge) {
      vec4 l = texture2D(tSrc, vUv - vec2(px.x, 0.0));
      vec4 d = texture2D(tSrc, vUv - vec2(0.0, px.y));
      vec4 r2 = texture2D(tSrc, vUv + vec2(2.0 * px.x, 0.0));
      vec4 u2 = texture2D(tSrc, vUv + vec2(0.0, 2.0 * px.y));
      float thick = max(max(c.b, r.b), max(u.b, max(l.b, d.b)));
      if (thick > 0.5) {
        edge = (abs(c.g - l.g) > 0.001 && max(c.g, l.g) > 0.0) || (abs(c.g - d.g) > 0.001 && max(c.g, d.g) > 0.0)
          || (abs(c.g - r2.g) > 0.001 && max(c.b, r2.b) > 0.5) || (abs(c.g - u2.g) > 0.001 && max(c.b, u2.b) > 0.5);
      }
    }
    vec3 col = idx > 0.75 ? cAcc : (idx > 0.25 ? cInk : cPaper);
    if (edge) col = cInk;
    if (uSketchOn > 0.5) {
      float s0 = texture2D(tSk, vUv).g;
      float s1 = texture2D(tSk, vUv + vec2(px.x, 0.0)).g;
      float s2 = texture2D(tSk, vUv + vec2(0.0, px.y)).g;
      float s3 = texture2D(tSk, vUv - vec2(px.x, 0.0)).g;
      float s4 = texture2D(tSk, vUv - vec2(0.0, px.y)).g;
      bool sedge = (abs(s0 - s1) > 0.001 || abs(s0 - s2) > 0.001 || abs(s0 - s3) > 0.001 || abs(s0 - s4) > 0.001)
        && max(max(s0, s1), max(s2, max(s3, s4))) > 0.0;
      if (sedge && mod(g.x + g.y, 5.0) < 3.0) col = cInk;
    }
    if (uFog > 0.0) {
      // Nebel als Papier-Schleier: ferne (obere) Bildteile zur Haelfte ausgeblendet
      float far = clamp((vUv.y - 0.35) / 0.5, 0.0, 1.0) * uFog;
      if (bayer(g) < far * 0.55) col = cPaper;
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;
