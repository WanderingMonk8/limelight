import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VRM } from '@pixiv/three-vrm';
import {
  VRMAnimationLoaderPlugin,
  createVRMAnimationClip,
  type VRMAnimation,
} from '@pixiv/three-vrm-animation';

/**
 * Loads a `.vrma` (VRM Animation) asset from an ArrayBuffer, File, or URL
 * using `@pixiv/three-vrm-animation`'s official `VRMAnimationLoaderPlugin`.
 */
export async function loadVrmAnimation(
  source: ArrayBuffer | File | string,
): Promise<VRMAnimation> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

  if (typeof source === 'string') {
    const gltf = await loader.loadAsync(source);
    const anim = gltf.userData.vrmAnimations?.[0] as VRMAnimation | undefined;
    if (!anim) throw new Error(`No VRMAnimation found in ${source}`);
    return anim;
  }

  const buffer = source instanceof ArrayBuffer ? source : await source.arrayBuffer();
  const gltf = await loader.parseAsync(buffer, '');
  const anim = gltf.userData.vrmAnimations?.[0] as VRMAnimation | undefined;
  if (!anim) throw new Error('No VRMAnimation found in provided .vrma binary.');
  return anim;
}

/**
 * Retargets a parsed `VRMAnimation` onto a specific `@pixiv/three-vrm` rig,
 * returning a standard `THREE.AnimationClip` ready for `THREE.AnimationMixer`.
 */
export function buildClipForVrm(
  vrmAnimation: VRMAnimation,
  vrm: VRM,
  name?: string,
): THREE.AnimationClip {
  const clip = createVRMAnimationClip(vrmAnimation, vrm);
  if (name) clip.name = name;
  return clip;
}
