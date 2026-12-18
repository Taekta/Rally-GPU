// Blender exports use uniformly sampled keys, with just one sample for fixed channels.
// Build one clip per species. All instances share the tracks and use their normal mixer.
import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three/webgpu';

export function motionClip({ name, frames, duration, tracks }) {
  const time = Array.from({ length: frames + 1 }, (_, i) => i * duration / frames);
  return new AnimationClip(name, duration, Object.entries(tracks).map(([key, values]) => {
    const rotation = key.endsWith('.quaternion');
    const Track = rotation ? QuaternionKeyframeTrack : VectorKeyframeTrack;
    return new Track(key, values.length === (rotation ? 4 : 3) ? [0] : time, values);
  }));
}

export async function loadGait(kind) {
  try {
    if (kind === 'baboon') return motionClip((await import('../../wildlife/motion/Stroll.json')).default);
    if (kind === 'leopard') return motionClip((await import('../../wildlife/motion/Gallop.json')).default);
  } catch (error) {
    console.warn('Keeping the original gait for', kind, error);
  }
  return null;
}
