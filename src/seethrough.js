import * as THREE from 'three';

/**
 * See-through ceiling for editing from above, like a third-person camera looking past what is in its way.
 * Seen from below a ceiling is always solid. Seen from above, a round window in the middle of the view thins it out to a
 * fine dither, and clicks go through to whatever is underneath. Shadows are untouched, so the light in the room stays true.
 */
const LOW = 1.9;                    // metres: flat surfaces above this count as ceiling
const INNER = 0.3, OUTER = 0.52;    // radius of the window, in screen heights
const LEFT = 0.14;                  // how much of the ceiling stays in the middle

export const seeUniforms = { uSee: { value: 0 }, uSeeRes: { value: new THREE.Vector2(1, 1) } };

export function patchSeeThrough(material) {
  const prev = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material);
  const was = key();
  material.onBeforeCompile = (s, r) => {
    if (prev) prev(s, r);
    Object.assign(s.uniforms, seeUniforms);
    s.vertexShader = 'varying vec3 vSeeP;\nvarying vec3 vSeeN;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vSeeP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSeeN = mat3(modelMatrix) * normal;`);
    s.fragmentShader = 'uniform float uSee;\nuniform vec2 uSeeRes;\nvarying vec3 vSeeP;\nvarying vec3 vSeeN;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (uSee > 0.001 && vSeeP.y > ${LOW.toFixed(2)} && abs(normalize(vSeeN).y) > 0.5) {
        float seeD = length((gl_FragCoord.xy - 0.5 * uSeeRes) / uSeeRes.y);
        float seeA = 1.0 - uSee * smoothstep(0.1, 0.9, cameraPosition.y - vSeeP.y) * ${(1 - LEFT).toFixed(2)} * (1.0 - smoothstep(${INNER.toFixed(2)}, ${OUTER.toFixed(2)}, seeD));
        if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > seeA) discard;
      }`);
  };
  material.customProgramCacheKey = () => was + '|see';
  return material;
}

const p = new THREE.Vector3(), n = new THREE.Vector3();
/** Is this ray hit on a part of the ceiling that is thinned out right now? */
export function seenThrough(hit, camera) {
  if (seeUniforms.uSee.value < 0.5 || !hit.face || hit.point.y <= LOW || camera.position.y - hit.point.y < 0.5) return false;
  n.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
  if (Math.abs(n.y) <= 0.5) return false;
  p.copy(hit.point).project(camera);
  return Math.hypot(p.x * camera.aspect, p.y) / 2 < (INNER + OUTER) / 2;
}
