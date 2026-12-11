// GLSL for the GPS globe. Everything is drawn in one world frame where Earth
// is a unit sphere at the origin with +Y north (see src/utils/gnss.ts).

/**
 * The planet, its atmosphere and the star field are ray traced per pixel on a
 * single full-screen triangle: each pixel casts a camera ray, intersects the
 * planet and atmosphere analytically, and marches the atmosphere segment with
 * a second march toward the sun for single scattering.
 */
export const planetVertexShader = /* glsl */ `
in vec3 position;
out vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

export const planetFragmentShader = /* glsl */ `
precision highp float;

in vec2 vNdc;
out vec4 outColor;

uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform vec2 uTan;            // tan(fov / 2) * (aspect, 1)
uniform vec3 uSun;            // unit vector toward the sun
uniform float uTime;          // seconds; frozen when motion is reduced
uniform sampler2D uLand;      // signed distance to the coast, equirectangular
uniform float uLandReady;
uniform int uSteps;           // atmosphere march steps; 0 selects the analytic rim
uniform int uLightSteps;

uniform vec3 uSpace;          // palette, sRGB
uniform vec3 uOcean;
uniform vec3 uLandColor;
uniform vec3 uLine;
uniform vec3 uAtmo;
uniform vec3 uBeacon;

uniform vec3 uReceiver;       // unit vector to the receiver
uniform vec3 uReceiverEast;
uniform vec3 uReceiverNorth;
uniform float uReceiverOn;    // 0 none, 1 fix, 0.5 approximate position
uniform float uFootprint;     // angular radius of the visible-sky footprint, radians

const float PI = 3.14159265359;
const float ATMO_RADIUS = 1.085;
const float RAYLEIGH_HEIGHT = 0.018;
const float MIE_HEIGHT = 0.006;
const float SDF_SPREAD = 0.10472;   // 6 degrees: the distance one unit of the land texture spans
const vec3 RAYLEIGH_PHYSICAL = vec3(3.3, 7.75, 19.0);
const float MIE = 4.0;
const float SUN_POWER = 17.0;

vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

// Near and far distances along a ray to a sphere at the origin; x > y on a miss.
vec2 sphere(vec3 ro, vec3 rd, float radius) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - radius * radius;
  float h = b * b - c;
  if (h < 0.0) return vec2(1.0e9, -1.0e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

float ringMask(float value, float centre, float halfWidth, float aa) {
  return 1.0 - smoothstep(halfWidth, halfWidth + aa, abs(value - centre));
}

float gridLine(float value, float spacing, float aa) {
  float f = abs(fract(value / spacing - 0.5) - 0.5) * spacing;
  return 1.0 - smoothstep(aa * 0.6, aa * 1.6, f);
}

vec3 rayleighCoefficient() {
  vec3 tint = toLinear(uAtmo);
  tint /= max(max(tint.r, tint.g), max(tint.b, 1.0e-3));
  return mix(RAYLEIGH_PHYSICAL, tint * 19.0, 0.55);
}

// Single scattering along the view ray between t0 and t1.
vec3 scatter(vec3 ro, vec3 rd, float t0, float t1, out vec3 transmittance) {
  vec3 betaR = rayleighCoefficient();
  float dt = (t1 - t0) / float(uSteps);
  float depthR = 0.0;
  float depthM = 0.0;
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= uSteps) break;
    vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
    float height = max(length(p) - 1.0, 0.0);
    float dR = exp(-height / RAYLEIGH_HEIGHT) * dt;
    float dM = exp(-height / MIE_HEIGHT) * dt;
    depthR += dR;
    depthM += dM;

    // Shadow ray: is the planet between this sample and the sun?
    float along = dot(p, uSun);
    float miss = sqrt(max(dot(p, p) - along * along, 0.0));
    float lit = along > 0.0 ? 1.0 : smoothstep(0.985, 1.02, miss);
    if (lit <= 0.0) continue;

    float lightR = 0.0;
    float lightM = 0.0;
    float lightEnd = sphere(p, uSun, ATMO_RADIUS).y;
    float dl = lightEnd / float(uLightSteps);
    for (int j = 0; j < 4; j++) {
      if (j >= uLightSteps) break;
      vec3 q = p + uSun * ((float(j) + 0.5) * dl);
      float h2 = max(length(q) - 1.0, 0.0);
      lightR += exp(-h2 / RAYLEIGH_HEIGHT) * dl;
      lightM += exp(-h2 / MIE_HEIGHT) * dl;
    }
    vec3 attenuation = exp(-(betaR * (depthR + lightR) + MIE * 1.1 * (depthM + lightM))) * lit;
    sumR += dR * attenuation;
    sumM += dM * attenuation;
  }
  transmittance = exp(-(betaR * depthR + MIE * 1.1 * depthM));
  float mu = dot(rd, uSun);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  const float g = 0.76;
  float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu))
    / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  return SUN_POWER * (sumR * betaR * phaseR + sumM * MIE * phaseM);
}

vec3 shadeSurface(vec3 n, vec3 rd, float pixelAngle) {
  float lat = asin(clamp(n.y, -1.0, 1.0));
  float lon = atan(-n.z, n.x);
  float aa = max(pixelAngle, 2.0e-4);

  // Signed angular distance to the nearest coast: positive inland.
  float sd = (texture(uLand, vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5)).r - 0.5) * 2.0;
  float coastDistance = sd * SDF_SPREAD;
  float land = smoothstep(-aa, aa, coastDistance) * uLandReady;
  float coast = (1.0 - smoothstep(0.0012, 0.0012 + aa * 1.5, abs(coastDistance))) * uLandReady;
  float shelf = exp(-max(-coastDistance, 0.0) / 0.03) * (1.0 - land) * uLandReady;
  // Contour lines that follow the coast inland and fade out.
  float bandDistance = abs(fract(coastDistance / 0.014 - 0.5) - 0.5) * 0.014;
  float contours = (1.0 - smoothstep(aa * 0.5, aa * 1.5, bandDistance))
    * exp(-max(coastDistance, 0.0) / 0.035) * land;

  float cosLat = max(cos(lat), 1.0e-3);
  float spacing = PI / 12.0;
  float graticule = max(
    gridLine(lat, spacing, aa),
    gridLine(lon, spacing, aa / cosLat) * smoothstep(0.03, 0.3, cosLat)
  );

  float ndl = dot(n, uSun);
  float day = smoothstep(-0.1, 0.22, ndl);
  float diffuse = max(ndl, 0.0);

  vec3 ocean = toLinear(uOcean);
  vec3 landColor = toLinear(uLandColor);
  vec3 line = toLinear(uLine);

  vec3 albedo = mix(ocean * 0.8, landColor * 1.7, land);
  vec3 color = albedo * (0.035 + 1.15 * diffuse);

  // Sun glint and sky reflection on water.
  vec3 halfVector = normalize(uSun - rd);
  float glint = pow(max(dot(n, halfVector), 0.0), 260.0) * (1.0 - land) * day * smoothstep(0.0, 0.25, dot(n, -rd));
  float fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
  color += mix(vec3(1.0, 0.96, 0.9), rayleighCoefficient() / 19.0, 0.35) * glint * 0.42;
  color += rayleighCoefficient() / 19.0 * fresnel * 0.35 * day * (1.0 - land);

  // Linework glows on the night side and sits back in daylight.
  float lineGain = mix(1.0, 0.45, day);
  color += line * lineGain * (coast * 0.95 + contours * 0.34 + shelf * 0.07 + graticule * 0.1);
  color += landColor * land * 0.05 * (1.0 - day);

  if (uReceiverOn > 0.0) {
    vec3 beacon = toLinear(uBeacon);
    float angle = acos(clamp(dot(n, uReceiver), -1.0, 1.0));
    float bearing = atan(dot(n, uReceiverEast), dot(n, uReceiverNorth));
    float approximate = step(uReceiverOn, 0.75);
    float core = 1.0 - smoothstep(0.011, 0.011 + aa, angle);
    float inner = ringMask(angle, 0.03, 0.0022, aa);
    // An approximate position is drawn dashed.
    inner *= mix(1.0, step(0.5, fract(bearing * 8.0 / (2.0 * PI))), approximate);
    float phase = fract(uTime * 0.3);
    float pulse = ringMask(angle, 0.03 + phase * 0.24, 0.003, aa * 1.5) * (1.0 - phase) * (1.0 - phase);
    float pulse2 = ringMask(angle, 0.03 + fract(phase + 0.5) * 0.24, 0.003, aa * 1.5)
      * (1.0 - fract(phase + 0.5)) * (1.0 - fract(phase + 0.5));
    float footprint = ringMask(angle, uFootprint, 0.0016, aa)
      * step(0.5, fract(bearing * 36.0 / (2.0 * PI)));
    color = mix(color, beacon * 1.4, core);
    color += beacon * (inner * 0.9 + (pulse + pulse2) * 0.7 * (1.0 - approximate * 0.6) + footprint * 0.3);
  }
  return color;
}

vec3 stars(vec3 rd) {
  vec3 scaled = rd * 110.0;
  vec3 cell = floor(scaled);
  vec3 local = fract(scaled) - 0.5;
  float seed = hash13(cell);
  float present = step(0.972, seed);
  float size = mix(0.1, 0.24, fract(seed * 91.7));
  float twinkle = 0.75 + 0.25 * sin(uTime * (0.6 + fract(seed * 17.3) * 1.6) + seed * 40.0);
  return vec3(present * smoothstep(size, 0.0, length(local)) * twinkle * 0.8);
}

void main() {
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamFwd + vNdc.x * uTan.x * uCamRight + vNdc.y * uTan.y * uCamUp);

  vec3 color = toLinear(uSpace);
  // A faint lift toward the bottom of the frame keeps the void from reading as flat.
  color *= 0.85 + 0.3 * (0.5 - 0.5 * vNdc.y);

  vec2 planet = sphere(ro, rd, 1.0);
  bool hit = planet.x < planet.y && planet.x > 0.0;

  if (hit) {
    vec3 p = ro + rd * planet.x;
    vec3 n = normalize(p);
    float pixelAngle = length(fwidth(n));
    color = shadeSurface(n, rd, pixelAngle);
  } else {
    color += stars(rd);
    float sunAmount = max(dot(rd, uSun), 0.0);
    // A small hot disc, a tight corona and a wide, faint veil.
    color += vec3(1.0, 0.95, 0.86)
      * (pow(sunAmount, 9000.0) * 14.0 + pow(sunAmount, 700.0) * 0.32 + pow(sunAmount, 48.0) * 0.035);
  }

  if (uSteps > 0) {
    vec2 shell = sphere(ro, rd, ATMO_RADIUS);
    if (shell.x < shell.y && shell.y > 0.0) {
      float t0 = max(shell.x, 0.0);
      float t1 = hit ? planet.x : shell.y;
      vec3 transmittance;
      vec3 inscatter = scatter(ro, rd, t0, t1, transmittance);
      color = color * transmittance + inscatter;
    }
  } else {
    // Analytic rim for low-power GPUs: no marching.
    float along = -dot(ro, rd);
    vec3 nearest = ro + rd * max(along, 0.0);
    float nearestDistance = length(nearest);
    float lit = smoothstep(-0.25, 0.3, dot(normalize(nearest), uSun));
    vec3 tint = rayleighCoefficient() / 19.0;
    if (hit) {
      vec3 n = normalize(ro + rd * planet.x);
      float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
      color += tint * rim * 0.55 * smoothstep(-0.2, 0.3, dot(n, uSun));
    } else {
      color += tint * exp(-max(nearestDistance - 1.0, 0.0) / 0.03) * 0.6 * lit;
    }
  }

  color = 1.0 - exp(-color * 1.25);
  color = pow(color, vec3(1.0 / 2.2));
  color += (hash13(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
  outColor = vec4(color, 1.0);
}
`;

/** Satellites: one point each. Filled means used in the fix, hollow means in view only. */
export const satelliteVertexShader = /* glsl */ `
attribute vec3 aColor;
attribute vec4 aLook;   // size in CSS px, style (0 hollow, 1 filled, 2 unknown, 3 ground point), alpha, selected
uniform float uPixelRatio;
varying vec3 vColor;
varying vec4 vLook;
void main() {
  vColor = aColor;
  vLook = aLook;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aLook.x * uPixelRatio;
}
`;

export const satelliteFragmentShader = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying vec4 vLook;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float aa = fwidth(r) * 1.2;
  float style = vLook.y;
  float alpha = vLook.z;

  float solid;
  float halo;
  if (style > 2.5) {
    // Ground point under a satellite.
    solid = 1.0 - smoothstep(0.5 - aa, 0.5, r);
    halo = 0.0;
  } else if (style > 1.5) {
    // Membership unknown: a plain dot.
    solid = 1.0 - smoothstep(0.26 - aa, 0.26, r);
    halo = exp(-r * r * 5.0) * 0.3;
  } else if (style > 0.5) {
    solid = 1.0 - smoothstep(0.36 - aa, 0.36, r);
    halo = exp(-r * r * 3.2) * 0.6;
  } else {
    solid = smoothstep(0.2 - aa, 0.2, r) * (1.0 - smoothstep(0.34 - aa, 0.34, r));
    halo = exp(-r * r * 4.5) * 0.3;
  }
  float selection = vLook.w * smoothstep(0.7 - aa, 0.7, r) * (1.0 - smoothstep(0.82 - aa, 0.82, r));
  solid = max(solid, selection);
  // Premultiplied: the body covers, the halo adds light.
  vec3 body = mix(vColor, vec3(1.0), style > 0.5 && style < 1.5 ? 0.22 : 0.0);
  gl_FragColor = vec4((body * solid + vColor * halo) * alpha, solid * alpha);
}
`;

/** Sightlines: camera-facing ribbons, one instance each, from satellite to receiver. */
export const beamVertexShader = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute vec3 aColor;
attribute vec4 aLook;   // strength 0..1, style (0 dashed, 1 flowing), phase, alpha
uniform vec2 uResolution;
uniform float uPixelRatio;
varying vec3 vColor;
varying vec4 vLook;
varying float vAlongPx;
varying float vAlong;
varying float vSide;
void main() {
  mat4 viewProjection = projectionMatrix * viewMatrix;
  vec4 a = viewProjection * vec4(aStart, 1.0);
  vec4 b = viewProjection * vec4(aEnd, 1.0);
  vec2 sa = a.xy / max(a.w, 1.0e-4) * uResolution * 0.5;
  vec2 sb = b.xy / max(b.w, 1.0e-4) * uResolution * 0.5;
  vec2 delta = sb - sa;
  float lengthPx = max(length(delta), 1.0e-3);
  vec2 normal = vec2(-delta.y, delta.x) / lengthPx;
  float halfWidth = (aLook.y > 0.5 ? 2.2 + 2.6 * aLook.x : 1.6) * uPixelRatio;
  vec4 clip = mix(a, b, position.x);
  clip.xy += normal * position.y * halfWidth / (uResolution * 0.5) * clip.w;
  gl_Position = clip;
  vColor = aColor;
  vLook = aLook;
  vAlong = position.x;
  vAlongPx = position.x * lengthPx / uPixelRatio;
  vSide = position.y;
}
`;

export const beamFragmentShader = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vColor;
varying vec4 vLook;
varying float vAlongPx;
varying float vAlong;
varying float vSide;
void main() {
  float strength = vLook.x;
  // A fine bright core inside a soft sleeve of light.
  float profile = exp(-vSide * vSide * 70.0) * 0.85 + exp(-vSide * vSide * 5.0) * 0.4;
  float intensity;
  if (vLook.y > 0.5) {
    // Pulses run from the satellite down to the receiver.
    float f = fract(vAlongPx / 72.0 - uTime * 0.55 + vLook.z);
    float pulse = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.12, 0.5, f));
    intensity = (0.2 + 0.9 * pulse) * (0.3 + 0.7 * strength);
  } else {
    intensity = 0.22 * step(0.5, fract(vAlongPx / 9.0));
  }
  // Ease in at the satellite so the line does not cut into its marker.
  intensity *= smoothstep(0.0, 0.05, vAlong);
  gl_FragColor = vec4(vColor * profile * intensity * vLook.w, 0.0);
}
`;
