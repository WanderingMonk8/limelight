import { describe, expect, it, vi } from 'vitest';
import { inferAutoCastFromDescription } from '../quickcast/AutoCast';
import {
  analyzeReferencesWithVisionLlm,
  buildVisionProfilePrompt,
  mergeVisionResultIntoProfile,
} from '../quickcast/VisionProfileAnalyzer';

describe('VisionProfileAnalyzer', () => {
  it('includes every body, breast, buttock, stomach, face, skin, hair, and palette option in the prompt', () => {
    const prompt = buildVisionProfilePrompt('aria');
    for (const key of [
      'baseMesh',
      'bodyPreset',
      'heightMeters',
      'hairAsset',
      'chest_size',
      'breast_size',
      'breast_firmness',
      'breast_spacing',
      'breast_shape',
      'stomach_size',
      'stomach_firmness',
      'buttock_size',
      'buttock_firmness',
      'buttock_shape',
      'eye_size',
      'jaw_width',
      'chin_length',
      'freckles',
      'moles',
      'browThickness',
      'skinHex',
      'irisPrimaryHex',
      'hairBaseHex',
      'Ponytail01',
    ]) {
      expect(prompt).toContain(key);
    }
  });

  it('clamps and merges all returned Vision LLM fields safely', () => {
    const base = inferAutoCastFromDescription({
      actorId: 'aria',
      description: 'A woman',
    });
    const { profile, appliedFields } = mergeVisionResultIntoProfile(base, {
      baseMesh: 'fem_base',
      bodyPreset: 'hourglass',
      heightMeters: 2.5,
      hairAsset: 'hair_Long01',
      palette: {
        skinHex: '#e8c4a8',
        irisPrimaryHex: '#2e8b57',
        hairBaseHex: '#5a3222',
        badColor: 'not-a-hex',
      },
      bodyMorphs: {
        chest_size: -0.5,
        breast_size: 1.4,
        breast_shape: 0.7,
        stomach_size: 0.3,
        buttock_size: 1.2,
        buttock_firmness: 0.8,
      },
      faceMorphs: {
        eye_size: 0.45,
        nose_length: -0.2,
        jaw_width: 3.0,
      },
      skinDetails: {
        freckles: 0.65,
        moles: 0.2,
        browThickness: 0.85,
      },
    });

    expect(appliedFields).toBeGreaterThan(15);
    expect(profile.baseMesh).toBe('fem_base');
    expect(profile.bodyPreset).toBe('hourglass');
    expect(profile.heightMeters).toBe(2.15);
    expect(profile.hairAsset).toBe('Long01');
    expect(profile.palette?.irisPrimaryHex).toBe('#2e8b57');
    expect(profile.bodyMorphs.chest_size).toBe(0);
    expect(profile.bodyMorphs.breast_size).toBe(1.4);
    expect(profile.bodyMorphs.buttock_size).toBe(1.2);
    expect(profile.faceMorphs.eye_size).toBe(0.45);
    expect(profile.faceMorphs.jaw_width).toBe(1);
    expect(profile.skinDetails?.freckles).toBe(0.65);
    expect(profile.skinDetails?.browThickness).toBe(0.85);
  });

  it('calls injected visionLlm with data URLs and returns merged profile', async () => {
    const base = inferAutoCastFromDescription({
      actorId: 'kael',
      description: 'A man',
    });
    const visionLlm = vi.fn(async () =>
      JSON.stringify({
        baseMesh: 'masc_base',
        hairAsset: 'Short02',
        palette: { irisPrimaryHex: '#3366cc' },
        bodyMorphs: { shoulder_width: 0.7, stomach_size: -0.3 },
        faceMorphs: { jaw_width: 0.6 },
        skinDetails: { scars: 0.5 },
      }),
    );

    const res = await analyzeReferencesWithVisionLlm({
      baseProfile: base,
      imageUrls: ['data:image/jpeg;base64,AAAA'],
      visionLlm,
      connectionId: 'conn-1',
    });

    expect(visionLlm).toHaveBeenCalledTimes(1);
    expect(res.usedVision).toBe(true);
    expect(res.profile.hairAsset).toBe('Short02');
    expect(res.profile.palette?.irisPrimaryHex).toBe('#3366cc');
    expect(res.profile.bodyMorphs.shoulder_width).toBe(0.7);
    expect(res.profile.faceMorphs.jaw_width).toBe(0.6);
    expect(res.profile.skinDetails?.scars).toBe(0.5);
  });

  it('recovers valid fields from truncated JSON or <think> wrapped Vision LLM output', async () => {
    const base = inferAutoCastFromDescription({ actorId: 'aria', description: 'A woman' });
    const visionLlm = vi.fn(
      async () =>
        `<think>Analyzing hair and eyes...</think>
        \`\`\`json
        {
          "baseMesh": "fem_base",
          "hairAsset": "Long01",
          "palette": { "irisPrimaryHex": "#2288aa", "hairBaseHex": "#331100" },
          "bodyMorphs": { "breast_size": 0.9, "waist_width": -0.3`,
    );
    const res = await analyzeReferencesWithVisionLlm({
      baseProfile: base,
      imageUrls: ['data:image/jpeg;base64,AAAA'],
      visionLlm,
    });
    expect(res.usedVision).toBe(true);
    expect(res.profile.hairAsset).toBe('Long01');
    expect(res.profile.palette?.irisPrimaryHex).toBe('#2288aa');
    expect(res.profile.bodyMorphs.breast_size).toBe(0.9);
  });
});
