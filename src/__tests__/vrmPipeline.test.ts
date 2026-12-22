import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import { ExpressionMixer } from '../animation/ExpressionMixer';
import { applyWetnessToActor, computeWetnessMaterialParams } from '../effects/WaterAndWetnessSystem';
import { inferAutoCastFromDescription } from '../quickcast/AutoCast';

describe('VRM / Anime pipeline (v0.2.0)', () => {
  it('computes and applies MToon-aware wetness rim sheen without breaking cel-shading', () => {
    const dry = computeWetnessMaterialParams({ wetness: 0, soapiness: 0, liquidType: 'water' });
    const wet = computeWetnessMaterialParams({ wetness: 0.9, soapiness: 0.2, liquidType: 'water' });
    const oil = computeWetnessMaterialParams({ wetness: 0.9, soapiness: 0, liquidType: 'oil' });

    expect(wet.mtoonRimLift).toBeGreaterThan(dry.mtoonRimLift);
    expect(wet.mtoonRimPower).toBeLessThan(dry.mtoonRimPower);
    expect(oil.mtoonRimLift).toBeGreaterThanOrEqual(wet.mtoonRimLift);

    // Mock MToon material to verify non-destructive rim updates
    const fakeMToon = Object.assign(new THREE.MeshBasicMaterial(), {
      isMToonMaterial: true,
      parametricRimLiftFactor: 0,
      parametricRimFresnelPowerFactor: 5,
      parametricRimColorFactor: new THREE.Color('#ffffff'),
    });
    const actor = createPlaceholderActor({ actorId: 'mtoon_test' });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), fakeMToon);
    actor.model.add(mesh);

    applyWetnessToActor(actor, { wetness: 0.85, soapiness: 0, liquidType: 'oil' });
    expect(fakeMToon.parametricRimLiftFactor).toBeGreaterThan(0.5);
    expect(fakeMToon.parametricRimFresnelPowerFactor).toBeLessThan(4);
    expect(fakeMToon.parametricRimColorFactor.getHexString()).toBe('ffe8c2');

    actor.dispose();
  });

  it('infers Vision-to-VRM anime palette and modularPicks from description', () => {
    const profile = inferAutoCastFromDescription({
      actorId: 'sakura',
      description: 'A petite pale woman with long black hair and crimson eyes.',
    });

    expect(profile.faceMode).toBe('procedural');
    expect(profile.eyeColor).toBe('#b01e32');
    expect(profile.palette?.irisPrimaryHex).toBe('#b01e32');
    expect(profile.palette?.skinHex).toBe('#f1d6c5');
    expect(profile.palette?.blushHex).toBe('#f4a8b4');
    expect(profile.modularPicks?.hair).toBe('hair_long_wavy');
  });

  it('drives subtle ih/ou vowel variation during RMS lip-sync', () => {
    const mixer = new ExpressionMixer();
    mixer.setLipSyncRms(0.8);
    const seen: Record<string, number> = {};
    const mockActor = createPlaceholderActor({ actorId: 'vowel_test' });
    mockActor.setBlendshape = (name, w) => {
      seen[name] = w;
    };

    mixer.update(0.05, mockActor);
    expect((seen.mouthStretchLeft ?? 0) + (seen.mouthPucker ?? 0)).toBeGreaterThan(0);

    mockActor.dispose();
  });
});
