import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { normalizeActorModel } from '../actors/ActorNormalizer';
import {
  ProceduralPoseController,
  inferActionSequenceFromBeat,
} from '../animation/ProceduralPoseController';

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

  it('infers and blends expressive scene actions using renderer elapsed time', () => {
    const root = new THREE.Group();
    const chest = new THREE.Bone();
    chest.name = 'Chest';
    const rightArm = new THREE.Bone();
    rightArm.name = 'RightArm';
    const rightFore = new THREE.Bone();
    rightFore.name = 'RightForeArm';
    const head = new THREE.Bone();
    head.name = 'Head';

    rightArm.add(rightFore);
    chest.add(rightArm);
    chest.add(head);
    root.add(chest);

    const rig = normalizeActorModel(root, { actorId: 'action_test', heightMeters: 1.65 });
    const ctrl = new ProceduralPoseController();
    ctrl.bind(rig);

    ctrl.update(2.0, false, 0);
    expect(ctrl.setActionFromBeat('Elena waves warmly.')).toBe('wave');
    ctrl.update(2.2, false, 0, 0.2);
    const waveQ1 = rightFore.quaternion.clone();
    ctrl.update(2.4, false, 0, 0.2);
    const waveQ2 = rightFore.quaternion.clone();
    // Forearm should actively animate over elapsed time, not stay frozen at actionT=0
    expect(waveQ1.equals(waveQ2)).toBe(false);
    expect(ctrl.getActionBlend()).toBeGreaterThan(0.2);

    expect(ctrl.setActionFromBeat('She shrugs lightly.')).toBe('shrug');
    expect(ctrl.setActionFromBeat('Elena nods slowly and leans in.')).toBe('nod');
    expect(
      inferActionSequenceFromBeat('Elena steps closer and waves warmly, a soft smile lighting up her face.'),
    ).toEqual(['step_forward', 'wave']);
    expect(
      inferActionSequenceFromBeat('She shrugs lightly, then presses a hand over her chest.'),
    ).toEqual(['shrug', 'shy_chest']);
    expect(
      inferActionSequenceFromBeat('Elena nods slowly and leans in a little closer.'),
    ).toEqual(['nod', 'lean_in']);

    // Verify step_forward actually moves actor.root.position.z forward
    const zBefore = rig.root.position.z;
    ctrl.setActionPose('step_forward');
    ctrl.update(2.6, false, 0, 0.2);
    ctrl.update(2.8, false, 0, 0.2);
    expect(rig.root.position.z).toBeGreaterThan(zBefore + 0.05);
    rig.dispose();
  });

  it('preserves non-identity bind rotations (Mixamo/Humanoit/MPFB2) during ROM clamping', () => {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'mixamorigHips';
    hips.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0, 'XYZ'));
    const leftUpLeg = new THREE.Bone();
    leftUpLeg.name = 'mixamorigLeftUpLeg';
    leftUpLeg.quaternion.setFromEuler(new THREE.Euler(0, 0, Math.PI, 'XYZ'));
    const leftLeg = new THREE.Bone();
    leftLeg.name = 'mixamorigLeftLeg';
    leftLeg.position.set(0, -0.45, 0);
    leftUpLeg.add(leftLeg);
    hips.add(leftUpLeg);
    root.add(hips);

    const rig = normalizeActorModel(root, { actorId: 'mixamo_rig', heightMeters: 1.7 });
    const hipsRest = hips.quaternion.clone();
    const thighRest = leftUpLeg.quaternion.clone();

    ProceduralPoseController.clampAllJointLimits(rig);

    expect(hips.quaternion.angleTo(hipsRest)).toBeLessThan(1e-4);
    expect(leftUpLeg.quaternion.angleTo(thighRest)).toBeLessThan(1e-4);
    rig.dispose();
  });
});
