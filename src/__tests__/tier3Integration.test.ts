import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import {
  BodyPostureController,
  inferBodyPostureFromText,
} from '../animation/BodyPostureController';
import { ProceduralPoseController } from '../animation/ProceduralPoseController';
import {
  ContactInteractionEngine,
  inferContactInteractionsFromText,
} from '../interaction/ContactInteractionEngine';
import {
  ObjectInteractionEngine,
  inferObjectActionFromText,
  type SceneObject,
  type SupportSurface,
} from '../interaction/ObjectInteractionEngine';
import {
  SpatialChoreographyEngine,
  inferSpatialActionFromText,
} from '../interaction/SpatialChoreographyEngine';

describe('Tier 3 composed engine integration', () => {
  it('infers posture, spatial, object, and contact channels from RP text', () => {
    expect(inferBodyPostureFromText('She kneels down beside her.')).toBe('kneeling');
    expect(inferSpatialActionFromText('She waves at her friend.')).toBe('wave_at');
    expect(inferSpatialActionFromText('She walks toward her.')).toBe('walk_toward');
    expect(inferObjectActionFromText('She picks up the cup and takes a sip.')).toBe('drink_cup');
    expect(inferContactInteractionsFromText('She places a hand on her shoulder.')).toContain(
      'hand_on_shoulder',
    );
  });

  it('hands off limb ownership cleanly between kneeling posture and shoulder touch', () => {
    const actor = createPlaceholderActor({ actorId: 'a', displayName: 'Actor A', skinColor: '#d9a48f', heightMeters: 1.65 });
    const partner = createPlaceholderActor({ actorId: 'b', displayName: 'Actor B', skinColor: '#c4907c', heightMeters: 1.72 });
    partner.root.position.set(0, 0, 0.55);
    partner.root.rotation.y = Math.PI;
    actor.root.position.set(0, 0, 0);
    actor.root.rotation.y = 0;

    const posture = new BodyPostureController({ initialPosture: 'standing' });
    const contact = new ContactInteractionEngine();
    const spatial = new SpatialChoreographyEngine();
    const objectEngine = new ObjectInteractionEngine();

    posture.setPosture('kneeling');
    contact.setInteractions(['hand_on_shoulder'], 'She puts her hand on her shoulder.');

    const dt = 1 / 30;
    for (let i = 0; i < 60; i += 1) {
      const hasContact = Boolean(contact.getActiveInteraction());
      posture.update(actor, dt, {
        skipArms: hasContact,
        skipTorsoHead: hasContact,
      });
      spatial.update(actor, partner, i * dt, dt, { skipArms: hasContact });
      contact.update(actor, partner, i * dt, dt);
      ProceduralPoseController.enforceTorsoSelfCollision(actor, {
        allowFullBodyOrientation: posture.getPosture() !== 'standing',
      });
    }

    expect(posture.getPosture()).toBe('kneeling');
    expect(Number.isFinite(actor.root.position.y)).toBe(true);
    expect(Number.isFinite(actor.bones.LeftLeg?.rotation.x)).toBe(true);

    // Clean reset clears active interactions and driven bone ownership
    contact.reset();
    spatial.setAction(null);
    objectEngine.setAction(null);
    expect(contact.getActiveInteraction()).toBeNull();
    expect(spatial.getAction()).toBeNull();
    expect(objectEngine.getActiveAction()).toBeNull();
  });

  it('grounds released cup props onto room SupportSurface bounds instead of floating', () => {
    const actor = createPlaceholderActor({ actorId: 'a', displayName: 'Actor A', skinColor: '#d9a48f', heightMeters: 1.68 });
    actor.root.position.set(0, 0, 0);
    actor.root.rotation.y = 0;

    const table: SupportSurface = {
      id: 'slot_table_center',
      minX: -0.6,
      maxX: 0.6,
      minZ: 0.1,
      maxZ: 0.9,
      topY: 0.72,
    };
    const cup: SceneObject = {
      id: 'runtime_cup',
      kind: 'cup',
      position: new THREE.Vector3(0, 1.05, 0.42),
      velocity: new THREE.Vector3(),
      radius: 0.042,
      halfHeight: 0.055,
      quaternion: new THREE.Quaternion(),
      heldBy: null,
    };

    const objectEngine = new ObjectInteractionEngine();
    const dt = 1 / 30;
    for (let i = 0; i < 60; i += 1) {
      objectEngine.update(actor, cup, dt, { surfaces: [table] });
    }

    expect(cup.heldBy).toBeNull();
    expect(Math.abs(cup.position.y - (table.topY + 0.055))).toBeLessThan(0.015);
  });
});
