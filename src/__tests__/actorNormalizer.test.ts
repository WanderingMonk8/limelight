import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  detectWardrobeSlot,
  normalizeActorModel,
  resolveCanonicalBlendshapeName,
  resolveCanonicalBoneName,
} from '../actors/ActorNormalizer';

describe('ActorNormalizer', () => {
  it('maps Mixamo, VRM, and standard bone names to canonical skeleton', () => {
    expect(resolveCanonicalBoneName('mixamorig:Hips')).toBe('Hips');
    expect(resolveCanonicalBoneName('mixamorig:LeftUpLeg')).toBe('LeftUpLeg');
    expect(resolveCanonicalBoneName('mixamorig:RightHand')).toBe('RightHand');
    expect(resolveCanonicalBoneName('J_Bip_C_Head')).toBe('Head');
    expect(resolveCanonicalBoneName('J_Bip_L_UpperArm')).toBe('LeftArm');
    expect(resolveCanonicalBoneName('jaw')).toBe('Jaw');
    expect(resolveCanonicalBoneName('hair_strand_physics_01')).toBeNull();
  });

  it('maps ARKit and VRM blendshape names to canonical channels', () => {
    expect(resolveCanonicalBlendshapeName('jawOpen')).toBe('jawOpen');
    expect(resolveCanonicalBlendshapeName('Fcl_MTH_A')).toBe('jawOpen');
    expect(resolveCanonicalBlendshapeName('mouthOpen')).toBe('jawOpen');
    expect(resolveCanonicalBlendshapeName('Blink_L')).toBe('eyeBlinkLeft');
  });

  it('detects modular wardrobe slots by mesh name', () => {
    expect(detectWardrobeSlot('Denim_Jacket_Mesh')).toBe('outerwear');
    expect(detectWardrobeSlot('cotton_tshirt')).toBe('top');
    expect(detectWardrobeSlot('pleated_skirt')).toBe('bottom');
    expect(detectWardrobeSlot('silk_dress')).toBe('full_body');
    expect(detectWardrobeSlot('lace_bra_set')).toBe('underwear');
    expect(detectWardrobeSlot('sheer_stockings')).toBe('legwear');
    expect(detectWardrobeSlot('leather_boots_pair')).toBe('shoes');
    expect(detectWardrobeSlot('F00_000_00_Onepiece_00_CLOTH')).toBe('full_body');
    expect(detectWardrobeSlot('F00_000_00_Tops_01_CLOTH')).toBe('top');
    expect(detectWardrobeSlot('F00_000_00_Bottoms_01_CLOTH')).toBe('bottom');
    expect(detectWardrobeSlot('F00_000_00_Shoes_01_CLOTH')).toBe('shoes');
    expect(detectWardrobeSlot('F00_000_00_Socks_01_CLOTH')).toBe('legwear');
    expect(detectWardrobeSlot('body_skin')).toBeNull();
  });

  it('scales and grounds model to y = 0 while preserving secondary bones', () => {
    const group = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'mixamorig:Hips';
    const head = new THREE.Bone();
    head.name = 'mixamorig:Head';
    const jaw = new THREE.Bone();
    jaw.name = 'Jaw';
    const physBone = new THREE.Bone();
    physBone.name = 'coat_tail_spring_01';
    hips.add(head, jaw, physBone);
    group.add(hips);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 2.0, 0.3),
      new THREE.MeshBasicMaterial(),
    );
    body.name = 'casual_jacket';
    // Offset vertically so grounding must adjust y to 0
    body.position.y = 1.5;
    group.add(body);

    const rig = normalizeActorModel(group, {
      actorId: 'test_actor',
      heightMeters: 1.6,
    });

    expect(rig.heightMeters).toBeCloseTo(1.6, 4);
    expect(rig.bones.Hips).toBe(hips);
    expect(rig.bones.Head).toBe(head);
    expect(rig.bones.Jaw).toBe(jaw);
    expect(rig.secondaryBones).toContain(physBone);
    expect(rig.lipSyncMode).toBe('jaw');
    expect(rig.wardrobeMeshes.get('outerwear')).toContain(body);

    // Grounded box min.y should be ~0 and max.y ~1.6
    const box = new THREE.Box3().setFromObject(rig.root, true);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeCloseTo(1.6, 3);

    // Jaw lip-sync fallback should rotate Jaw X
    const baseX = jaw.rotation.x;
    rig.setLipSync(0.75);
    expect(jaw.rotation.x).toBeGreaterThan(baseX);

    // Wardrobe toggle
    rig.setWardrobeSlotVisible('outerwear', false);
    expect(body.visible).toBe(false);

    rig.dispose();
  });
});
