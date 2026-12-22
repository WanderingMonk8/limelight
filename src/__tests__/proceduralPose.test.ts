import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { normalizeActorModel } from '../actors/ActorNormalizer';
import { ProceduralPoseController } from '../animation/ProceduralPoseController';

describe('ProceduralPoseController', () => {
  it('relaxes horizontal T-pose arms downward and animates speaking gestures without drift', () => {
    const root = new THREE.Group();
    const chest = new THREE.Bone();
    chest.name = 'Chest';
    const leftArm = new THREE.Bone();
    leftArm.name = 'LeftArm';
    leftArm.position.set(0.2, 0.1, 0);
    const leftFore = new THREE.Bone();
    leftFore.name = 'LeftForeArm';
    // Horizontal T-pose extending along +X
    leftFore.position.set(0.28, 0, 0);
    const leftHand = new THREE.Bone();
    leftHand.name = 'LeftHand';
    leftHand.position.set(0.24, 0, 0);

    leftArm.add(leftFore);
    leftFore.add(leftHand);
    chest.add(leftArm);
    root.add(chest);

    const rig = normalizeActorModel(root, { actorId: 'tpose_test', heightMeters: 1.7 });

    const foreBefore = new THREE.Vector3();
    leftFore.getWorldPosition(foreBefore);
    const armBefore = new THREE.Vector3();
    leftArm.getWorldPosition(armBefore);
    const beforeDotDown = foreBefore.sub(armBefore).normalize().dot(new THREE.Vector3(0, -1, 0));
    expect(beforeDotDown).toBeCloseTo(0, 2); // Pure horizontal T-pose

    const ctrl = new ProceduralPoseController();
    ctrl.bind(rig);
    rig.root.updateMatrixWorld(true);

    const foreAfter = new THREE.Vector3();
    leftFore.getWorldPosition(foreAfter);
    const armAfter = new THREE.Vector3();
    leftArm.getWorldPosition(armAfter);
    const afterDotDown = foreAfter.sub(armAfter).normalize().dot(new THREE.Vector3(0, -1, 0));
    // Arm should now point strongly downward toward the sides
    expect(afterDotDown).toBeGreaterThan(0.8);

    ctrl.update(1.2, true, 0.7);
    ctrl.resetToBindPose();
    rig.root.updateMatrixWorld(true);

    const foreReset = new THREE.Vector3();
    leftFore.getWorldPosition(foreReset);
    const armReset = new THREE.Vector3();
    leftArm.getWorldPosition(armReset);
    expect(foreReset.sub(armReset).normalize().dot(new THREE.Vector3(0, -1, 0))).toBeCloseTo(0, 2);

    rig.dispose();
  });
});
