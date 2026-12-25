import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ContactInteractionEngine,
  inferContactInteractionFromText,
  inferContactInteractionsFromText,
  inferContactReleaseFromText,
  inferKissTargetFromText,
} from '../interaction/ContactInteractionEngine';
import {
  computeAnalyticalMidJoint,
  getDefaultLimbPoleWorld,
} from '../interaction/TwoBoneIKSolver';
import type { ActorRig } from '../types/actor';

function makeMockActor(actorId: string, x: number, z: number, yaw = 0): ActorRig {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.rotation.y = yaw;

  const hips = new THREE.Bone();
  hips.position.set(0, 0.9, 0);
  root.add(hips);

  const spine = new THREE.Bone();
  spine.position.set(0, 0.15, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.position.set(0, 0.2, 0);
  spine.add(chest);

  const head = new THREE.Bone();
  head.position.set(0, 0.25, 0);
  chest.add(head);

  const leftArm = new THREE.Bone();
  leftArm.position.set(0.18, 0.12, 0);
  chest.add(leftArm);
  const leftForeArm = new THREE.Bone();
  leftForeArm.position.set(0.28, 0, 0);
  leftArm.add(leftForeArm);
  const leftHand = new THREE.Bone();
  leftHand.position.set(0.25, 0, 0);
  leftForeArm.add(leftHand);

  const rightArm = new THREE.Bone();
  rightArm.position.set(-0.18, 0.12, 0);
  chest.add(rightArm);
  const rightForeArm = new THREE.Bone();
  rightForeArm.position.set(-0.28, 0, 0);
  rightArm.add(rightForeArm);
  const rightHand = new THREE.Bone();
  rightHand.position.set(-0.25, 0, 0);
  rightForeArm.add(rightHand);

  const rightUpLeg = new THREE.Bone();
  rightUpLeg.position.set(-0.1, -0.05, 0);
  hips.add(rightUpLeg);
  const rightLeg = new THREE.Bone();
  rightLeg.position.set(0, -0.42, 0);
  rightUpLeg.add(rightLeg);
  const rightFoot = new THREE.Bone();
  rightFoot.position.set(0, -0.42, 0);
  rightLeg.add(rightFoot);

  root.updateMatrixWorld(true);

  return {
    actorId,
    displayName: actorId,
    heightMeters: 1.7,
    root,
    bones: {
      Hips: hips,
      Spine: spine,
      Chest: chest,
      Head: head,
      LeftArm: leftArm,
      LeftForeArm: leftForeArm,
      LeftHand: leftHand,
      RightArm: rightArm,
      RightForeArm: rightForeArm,
      RightHand: rightHand,
      RightUpLeg: rightUpLeg,
      RightLeg: rightLeg,
      RightFoot: rightFoot,
    },
    blendShapes: {},
    materials: [],
    dispose: () => {},
    setLipSync: () => {},
    setBlink: () => {},
    setExpression: () => {},
    resetExpressions: () => {},
  } as unknown as ActorRig;
}

describe('TwoBoneIKSolver & ContactInteractionEngine', () => {
  it('clamps reach to 0.97 * (lenUpper + lenLower) and bends toward the pole vector', () => {
    const upper = new THREE.Vector3(0, 1.3, 0);
    const farTarget = new THREE.Vector3(0, 1.3, 5); // unreachable
    const pole = new THREE.Vector3(-0.35, 0.95, -0.2);

    const res = computeAnalyticalMidJoint(upper, farTarget, pole, 0.3, 0.3);
    expect(res.wasClamped).toBe(true);
    expect(res.clampedDistance).toBeCloseTo(0.6 * 0.97, 4);

    // Mid-joint must bend toward the pole (negative X & below shoulder Y)
    expect(res.midJointTarget.x).toBeLessThan(upper.x);
    expect(res.midJointTarget.y).toBeLessThan(upper.y);
  });

  it('places default knee pole forward in character facing direction', () => {
    const actor = makeMockActor('elena', 0, 0, 0); // facing +Z
    const kneePole = getDefaultLimbPoleWorld(actor, 'rightLeg');
    const hipPos = new THREE.Vector3();
    actor.bones.RightUpLeg!.getWorldPosition(hipPos);
    expect(kneePole.z).toBeGreaterThan(hipPos.z);

    const elbowPole = getDefaultLimbPoleWorld(actor, 'rightArm');
    const shoulderPos = new THREE.Vector3();
    actor.bones.RightArm!.getWorldPosition(shoulderPos);
    expect(elbowPole.y).toBeLessThan(shoulderPos.y);
    expect(elbowPole.z).toBeLessThan(shoulderPos.z);
  });

  it('infers all declarative arm and leg contact interactions from RP text', () => {
    expect(inferContactInteractionFromText('Elena offers a warm handshake.')).toBe('handshake');
    expect(inferContactInteractionFromText('They lace fingers, holding hands softly.')).toBe('hand_holding');
    expect(inferContactInteractionFromText('She gently caresses her cheek.')).toBe('caress_face');
    expect(inferContactInteractionFromText('Maya pats her head with a grin.')).toBe('pat_head');
    expect(inferContactInteractionFromText('She places a hand on her shoulder.')).toBe('hand_on_shoulder');
    expect(inferContactInteractionFromText('They pull each other into a hug.')).toBe('hug');
    expect(inferContactInteractionFromText('She stretches her leg out to relax.')).toBe('stretch_leg');
    expect(inferContactInteractionFromText('Maya throws a sharp high kick.')).toBe('kick');
  });

  it('stages paired handshake and solves arm and leg bones without throwing', () => {
    const maya = makeMockActor('maya', -0.6, 0, Math.PI / 2);
    const elena = makeMockActor('elena', 0.6, 0, -Math.PI / 2);
    const engine = new ContactInteractionEngine();

    engine.setInteraction('handshake');
    const initialDist = Math.hypot(
      elena.root.position.x - maya.root.position.x,
      elena.root.position.z - maya.root.position.z,
    );
    const ranHandshake = engine.update(maya, elena, 1.0, 0.2);
    expect(ranHandshake).toBe(true);
    const afterDist = Math.hypot(
      elena.root.position.x - maya.root.position.x,
      elena.root.position.z - maya.root.position.z,
    );
    expect(afterDist).toBeLessThan(initialDist);

    const beforeRightArm = maya.bones.RightArm!.quaternion.clone();
    engine.setInteraction('caress_face');
    expect(engine.update(maya, elena, 1.2, 0.05)).toBe(true);
    expect(maya.bones.RightArm!.quaternion.equals(beforeRightArm)).toBe(false);

    const beforeLeg = maya.bones.RightUpLeg!.quaternion.clone();
    engine.setInteraction('kick');
    expect(engine.update(maya, null, 0.5, 0.05)).toBe(true);
    expect(maya.bones.RightUpLeg!.quaternion.equals(beforeLeg)).toBe(false);
  });

  it('lowers allowed personal space separation during close contact hug', () => {
    const engine = new ContactInteractionEngine();
    expect(engine.getMinSeparationDistance()).toBeNull();
    engine.setInteraction('hug');
    const minHugDist = engine.getMinSeparationDistance();
    expect(minHugDist).not.toBeNull();
    expect(minHugDist!).toBeLessThan(0.45);
  });

  it('brings hand_on_shoulder within arm reach and grounds standing leg on stretch/kick', () => {
    const engine = new ContactInteractionEngine();
    engine.setInteraction('hand_on_shoulder');
    expect(engine.getMinSeparationDistance()!).toBeLessThanOrEqual(0.48);

    engine.setInteraction('stretch_leg');
    expect(engine.isSoloLegAction()).toBe(true);
    engine.setInteraction('kick');
    expect(engine.isSoloLegAction()).toBe(true);
    engine.setInteraction('handshake');
    expect(engine.isSoloLegAction()).toBe(false);
  });

  it('infers kiss defaulting to lips and supporting alternate targets', () => {
    expect(inferContactInteractionFromText('They close the gap and kiss softly.')).toBe('kiss');
    expect(
      inferContactInteractionsFromText(
        'They kiss softly as Elena wraps her arms around her in a warm hug.',
      ),
    ).toEqual(['kiss', 'hug']);
    const comboEngine = new ContactInteractionEngine();
    comboEngine.setInteractions(
      ['kiss', 'hug'],
      'They kiss softly as Elena wraps her arms around her in a warm hug.',
    );
    expect(comboEngine.getActiveInteractions()).toEqual(['kiss', 'hug']);
    expect(comboEngine.getMinSeparationDistance()).toBeCloseTo(0.18, 2);
    const mHead = makeMockActor('maya', -0.4, 0, Math.PI / 2);
    const eHead = makeMockActor('elena', 0.4, 0, -Math.PI / 2);
    const prevLeftArm = mHead.bones.LeftArm!.quaternion.clone();
    expect(comboEngine.update(mHead, eHead, 1.0, 0.1)).toBe(true);
    expect(mHead.bones.Head!.quaternion.z).not.toBe(0);
    expect(mHead.bones.LeftArm!.quaternion.equals(prevLeftArm)).toBe(false);
    expect(inferKissTargetFromText('They close the gap and kiss softly.')).toBe('lips');
    expect(inferKissTargetFromText('She places a soft kiss on her forehead.')).toBe('forehead');
    expect(inferKissTargetFromText('She kisses her cheek gently.')).toBe('cheek_left');
    expect(inferKissTargetFromText('She kisses along her neck.')).toBe('neck_left');
    expect(inferKissTargetFromText('She raises and kisses her hand.')).toBe('palm_left');
    expect(inferKissTargetFromText('She kisses her shoulder.')).toBe('shoulder_left');
    expect(inferKissTargetFromText('She kisses her collarbone.')).toBe('chest');

    const maya = makeMockActor('maya', -0.4, 0, Math.PI / 2);
    const elena = makeMockActor('elena', 0.4, 0, -Math.PI / 2);
    const engine = new ContactInteractionEngine();
    engine.setInteraction('kiss', 'Elena kisses Maya softly.');
    expect(engine.getKissTarget()).toBe('lips');
    expect(engine.getMinSeparationDistance()).toBeCloseTo(0.18, 2);
    expect(engine.update(maya, elena, 1.0, 0.1)).toBe(true);
    expect(maya.bones.Head!.quaternion.z).not.toBe(0);
  });

  it('lingers contact poses like caress/hug across beats while clearing transient ones', () => {
    const engine = new ContactInteractionEngine();
    engine.setInteractions(['caress_face', 'pat_head']);
    engine.retainLingeringOnly();
    expect(engine.getActiveInteractions()).toEqual(['caress_face']);

    expect(inferContactReleaseFromText('She lowers her hand and steps back.')).toBe(true);
    expect(inferContactReleaseFromText('"I missed you today."')).toBe(false);
  });
});
