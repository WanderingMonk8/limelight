import type { CanonicalBoneName } from '../types/actor';
import type { BoneKeyframe, ClipSpec, EulerTuple } from './BuiltInClipFactory';

/**
 * Generic semantic animation synthesizer for ANY arbitrary roleplay sentence
 * not covered by a `.vrma` clip or the built-in starter pack.
 *
 * Composes layered torso, arm, forearm, head, and energy/tempo primitives into
 * a real multi-keyframe `ClipSpec` (anticipation -> peak -> hold -> settle)
 * played through `MotionPlayer`'s `THREE.AnimationMixer`.
 */
export function synthesizeGenericClipSpec(
  text: string,
  emotion?: string,
  durationSec = 2.2,
): ClipSpec {
  const s = `${text} ${emotion ?? ''}`.toLowerCase();
  const dur = Math.max(1.2, Math.min(4.0, durationSec));

  // Tempo & energy modifiers
  const isQuick = /\b(quickly|suddenly|sharply|fast|jump\w*|startl\w*|flinch\w*|laugh\w*|gasp\w*)\b/.test(s);
  const isSlow = /\b(slowly|gently|softly|hesitant\w*|quietly|soft|tender\w*)\b/.test(s);
  const tAttack = dur * (isQuick ? 0.16 : isSlow ? 0.32 : 0.24);
  const tHold = dur * (isQuick ? 0.68 : isSlow ? 0.78 : 0.72);
  const amp = isQuick ? 1.18 : isSlow ? 0.82 : 1.0;

  const tracks: Partial<Record<CanonicalBoneName, BoneKeyframe[]>> = {};

  const setTrack = (bone: CanonicalBoneName, peak: EulerTuple, anti?: EulerTuple) => {
    const p: EulerTuple = [peak[0] * amp, peak[1] * amp, peak[2] * amp];
    const frames: BoneKeyframe[] = [{ time: 0, euler: [0, 0, 0] }];
    if (anti) {
      frames.push({ time: tAttack * 0.45, euler: anti });
    }
    frames.push({ time: tAttack, euler: p });
    frames.push({ time: tHold, euler: p });
    frames.push({ time: dur, euler: [0, 0, 0] });
    tracks[bone] = frames;
  };

  // --- Torso primitives ---
  if (/\b(bow\w*|bend\w*\s+over|curts\w*)\b/.test(s)) {
    setTrack('Spine', [0.34, 0, 0]);
    setTrack('Chest', [0.22, 0, 0]);
    setTrack('Head', [0.18, 0, 0]);
  } else if (/\b(stretch\w*|arch\w*\s+back|yawn\w*)\b/.test(s)) {
    setTrack('Spine', [-0.12, 0, 0]);
    setTrack('Chest', [-0.14, 0, 0]);
    setTrack('LeftArm', [-0.2, 0, -1.25]);
    setTrack('RightArm', [-0.2, 0, 1.25]);
    setTrack('Head', [-0.16, 0, 0]);
  } else if (/\b(flinch\w*|recoil\w*|pull\w*\s+back|startl\w*)\b/.test(s)) {
    setTrack('Spine', [-0.08, 0, 0]);
    setTrack('Chest', [-0.08, 0, 0]);
    setTrack('LeftArm', [-0.45, 0, 0.25]);
    setTrack('RightArm', [-0.45, 0, -0.25]);
    setTrack('LeftForeArm', [0, -1.2, 0]);
    setTrack('RightForeArm', [0, 1.2, 0]);
  } else if (/\b(laugh\w*|chuckle\w*|giggl\w*)\b/.test(s)) {
    tracks.Chest = [
      { time: 0, euler: [0, 0, 0] },
      { time: dur * 0.2, euler: [0.09, 0, 0] },
      { time: dur * 0.36, euler: [-0.02, 0, 0] },
      { time: dur * 0.52, euler: [0.08, 0, 0] },
      { time: dur * 0.68, euler: [-0.02, 0, 0] },
      { time: dur, euler: [0, 0, 0] },
    ];
    setTrack('Head', [-0.1, 0, 0.08]);
  } else if (/\b(sigh\w*|exhal\w*|slump\w*|droop\w*)\b/.test(s)) {
    setTrack('Spine', [0.1, 0, 0]);
    setTrack('Chest', [0.14, 0, 0]);
    setTrack('Head', [0.16, 0, 0]);
  } else if (/\b(turn\w*\s+left|glanc\w*\s+left)\b/.test(s)) {
    setTrack('Chest', [0, 0.22, 0]);
    setTrack('Head', [0, 0.55, 0]);
  } else if (/\b(turn\w*\s+right|glanc\w*\s+right)\b/.test(s)) {
    setTrack('Chest', [0, -0.22, 0]);
    setTrack('Head', [0, -0.55, 0]);
  } else if (/\b(twist\w*|twirl\w*|spin\w*)\b/.test(s)) {
    setTrack('Hips', [0, 0.32, 0]);
    setTrack('Chest', [0, 0.24, 0]);
    setTrack('LeftArm', [-0.15, 0, 0.55]);
    setTrack('RightArm', [-0.15, 0, -0.55]);
  }

  // --- Arm & hand gesture primitives ---
  if (/\b(clap\w*|applaud\w*)\b/.test(s)) {
    tracks.LeftArm = [
      { time: 0, euler: [0, 0, 0] },
      { time: tAttack, euler: [-0.7, -0.35, -0.1] },
      { time: tHold, euler: [-0.7, -0.35, -0.1] },
      { time: dur, euler: [0, 0, 0] },
    ];
    tracks.RightArm = [
      { time: 0, euler: [0, 0, 0] },
      { time: tAttack, euler: [-0.7, 0.35, 0.1] },
      { time: tHold, euler: [-0.7, 0.35, 0.1] },
      { time: dur, euler: [0, 0, 0] },
    ];
    tracks.LeftForeArm = [
      { time: 0, euler: [0, 0, 0] },
      { time: dur * 0.28, euler: [0, -1.25, 0] },
      { time: dur * 0.44, euler: [0, -0.85, 0] },
      { time: dur * 0.6, euler: [0, -1.25, 0] },
      { time: dur * 0.76, euler: [0, -0.85, 0] },
      { time: dur, euler: [0, 0, 0] },
    ];
    tracks.RightForeArm = [
      { time: 0, euler: [0, 0, 0] },
      { time: dur * 0.28, euler: [0, 1.25, 0] },
      { time: dur * 0.44, euler: [0, 0.85, 0] },
      { time: dur * 0.6, euler: [0, 1.25, 0] },
      { time: dur * 0.76, euler: [0, 0.85, 0] },
      { time: dur, euler: [0, 0, 0] },
    ];
  } else if (/\b(wipe\w*\s+a?\s*tear|touch\w*\s+(?:her|his|their)?\s*(?:face|cheek|eyes?)|rub\w*\s+(?:her|his|their)?\s*eyes?)\b/.test(s)) {
    setTrack('RightArm', [-0.9, 0.32, 0.18]);
    setTrack('RightForeArm', [0, 1.75, 0.45]);
    setTrack('Head', [0.08, -0.1, 0.08]);
  } else if (/\b(point\w*|gestur\w*)\b/.test(s)) {
    setTrack('RightArm', [-0.92, 0.05, -0.08]);
    setTrack('RightForeArm', [0, 0.22, 0]);
  } else if (/\b(hug\w*|embrac\w*)\b/.test(s)) {
    setTrack('LeftArm', [-0.72, -0.25, 0.12]);
    setTrack('RightArm', [-0.72, 0.25, -0.12]);
    setTrack('LeftForeArm', [0, -1.35, 0]);
    setTrack('RightForeArm', [0, 1.35, 0]);
    setTrack('Spine', [0.1, 0, 0]);
  } else if (/\b(hip\w*|akimbo|hands?\s+on\s+(?:her|his|their)?\s*hips?)\b/.test(s)) {
    setTrack('LeftArm', [-0.15, 0.2, 0.55]);
    setTrack('RightArm', [-0.15, -0.2, -0.55]);
    setTrack('LeftForeArm', [0, -1.25, -0.2]);
    setTrack('RightForeArm', [0, 1.25, 0.2]);
  } else if (/\b(hair|tuck\w*\s+(?:a\s+strand|her\s+hair)|brush\w*\s+hair)\b/.test(s)) {
    setTrack('RightArm', [-0.98, 0.25, -0.35]);
    setTrack('RightForeArm', [0, 1.7, 0.4]);
    setTrack('Head', [0.06, -0.14, 0.12]);
  }

  // --- Head direction primitives ---
  if (!tracks.Head) {
    if (/\b(look\w*\s+up|gaz\w*\s+up)\b/.test(s)) {
      setTrack('Head', [-0.22, 0, 0]);
    } else if (/\b(look\w*\s+down|gaz\w*\s+down|cast\w*\s+(?:her|his)?\s*eyes\s+down)\b/.test(s)) {
      setTrack('Head', [0.24, 0, 0]);
    } else if (/\b(tilt\w*\s+(?:her|his|their)?\s*head|curious\w*)\b/.test(s)) {
      setTrack('Head', [0.04, 0, 0.22]);
    }
  }

  // Default subtle expressive gesture if no keyword matched
  if (Object.keys(tracks).length === 0) {
    setTrack('Chest', [0.05, 0.04, 0]);
    setTrack('Head', [0.03, -0.06, 0.04]);
    setTrack('RightArm', [-0.22, 0, -0.08]);
    setTrack('RightForeArm', [0, 0.48, 0]);
  }

  return {
    name: `generic_${Math.abs(hashText(text))}`,
    duration: dur,
    tracks,
  };
}

function hashText(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}
