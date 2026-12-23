import * as THREE from 'three';

/**
 * See-through building for editing from outside, like a third-person camera looking past what is in its way.
 * The ceiling thins out when seen from above, and an outside wall when seen from outside, so a whole corner opens up while
 * the far walls stay solid. They fade to a fine dither in a wide round window in the middle of the view, and clicks go
 * through to whatever is behind. Shadows are untouched, so the light in the room stays true.
 */
const LOW = 1.9;                    // metres: flat surfaces above this count as ceiling
const INNER = 0.46, OUTER = 0.8;     // radius of the window, in screen heights
const LEFT = 0.14;                  // how much stays in the middle

export const seeUniforms = { uSee: { value: 0 }, uSeeRes: { value: new THREE.Vector2(1, 1) } };

/** Mark geometry as part of an outside wall: (x, z) points away from the building. */
export function markOut(geo, out) {
  const [x, z] = out || [0, 0], sig = x + ',' + z, n = geo.attributes.position.count;
  if ((geo.userData.out || '0,0') === sig) return;
  geo.userData.out = sig;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = x; a[i * 2 + 1] = z; }
  if (geo.attributes.aOut) { geo.attributes.aOut.array.set(a); geo.attributes.aOut.needsUpdate = true; } else geo.setAttribute('aOut', new THREE.BufferAttribute(a, 2));
}
/** Which way is out for a wall between two bays: null between two rooms. */
export function outOf(axis, before, after) {
  const s = before && !after ? 1 : after && !before ? -1 : 0;
  return s ? (axis === 'x' ? [s, 0] : [0, s]) : null;
}

export function patchSeeThrough(material) {
  const prev = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material);
  const was = key();
  material.onBeforeCompile = (s, r) => {
    if (prev) prev(s, r);
    Object.assign(s.uniforms, seeUniforms);
    s.vertexShader = 'attribute vec2 aOut;\nvarying vec2 vOut;\nvarying vec3 vSeeP;\nvarying vec3 vSeeN;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vSeeP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSeeN = mat3(modelMatrix) * normal; vOut = aOut;`);
    s.fragmentShader = 'uniform float uSee;\nuniform vec2 uSeeRes;\nvarying vec2 vOut;\nvarying vec3 vSeeP;\nvarying vec3 vSeeN;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      bool seeWall = dot(vOut, vOut) > 0.5;
      if (uSee > 0.001 && (seeWall || (vSeeP.y > ${LOW.toFixed(2)} && abs(normalize(vSeeN).y) > 0.5))) {
        float seeF = seeWall ? dot(cameraPosition.xz - vSeeP.xz, vOut) : cameraPosition.y - vSeeP.y;
        float seeD = length((gl_FragCoord.xy - 0.5 * uSeeRes) / uSeeRes.y);
        float seeA = 1.0 - uSee * smoothstep(0.1, 0.9, seeF) * ${(1 - LEFT).toFixed(2)} * (1.0 - smoothstep(${INNER.toFixed(2)}, ${OUTER.toFixed(2)}, seeD));
        if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > seeA) discard;
      }`);
  };
  material.customProgramCacheKey = () => was + '|see';
  return material;
}

const p = new THREE.Vector3(), n = new THREE.Vector3();
/** Is this ray hit on a part of the ceiling or an outside wall that is thinned out right now? */
export function seenThrough(hit, camera) {
  if (seeUniforms.uSee.value < 0.5 || !hit.face) return false;
  const o = hit.object.geometry.attributes.aOut, ox = o ? o.getX(hit.face.a) : 0, oz = o ? o.getY(hit.face.a) : 0;
  if (ox || oz) {
    if ((camera.position.x - hit.point.x) * ox + (camera.position.z - hit.point.z) * oz < 0.5) return false;
  } else {
    if (hit.point.y <= LOW || camera.position.y - hit.point.y < 0.5) return false;
    n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
    if (Math.abs(n.y) <= 0.5) return false;
  }
  p.copy(hit.point).project(camera);
  return Math.hypot(p.x * camera.aspect, p.y) / 2 < (INNER + OUTER) / 2;
}
