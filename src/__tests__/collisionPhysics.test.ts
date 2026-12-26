import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import {
  CollisionPhysicsEngine,
  closestPointsBetweenSegments,
} from '../interaction/CollisionPhysicsEngine';

describe('CollisionPhysicsEngine', () => {
  it('computes accurate closest points between parallel segments', () => {
    const outA = new THREE.Vector3();
    const outB = new THREE.Vector3();
    closestPointsBetweenSegments(
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0.25, 0, 0),
      new THREE.Vector3(0.25, 1, 0),
      outA,
      outB,
    );
    expect(outA.distanceTo(outB)).toBeCloseTo(0.25, 4);
  });

  it('auto-fits proxy capsules and separates overlapping actors unless exempt', () => {
    const a = createPlaceholderActor({ actorId: 'a', displayName: 'Alice', skinColor: '#d9a48f', heightMeters: 1.65 });
    const b = createPlaceholderActor({ actorId: 'b', displayName: 'Bob', skinColor: '#c4907c', heightMeters: 1.78 });
    const engine = new CollisionPhysicsEngine();

    expect(engine.buildActorProxies(a).length).toBeGreaterThanOrEqual(12);

    // Place overlapping horizontally
    a.root.position.set(0, 0, 0);
    b.root.position.set(0.1, 0, 0);

    // Exempt pair skips separation (e.g. hug/kiss managed by ContactInteractionEngine)
    const exemptRes = engine.step([a, b], 1 / 30, {
      exemptActorPairs: [['a', 'b']],
    });
    expect(exemptRes.contacts.length).toBe(0);

    // Non-exempt pair detects overlap and separates horizontally
    const startDist = a.root.position.distanceTo(b.root.position);
    const res = engine.step([a, b], 1 / 30);
    const endDist = a.root.position.distanceTo(b.root.position);
    expect(res.contacts.length).toBeGreaterThan(0);
    expect(res.maxPenetration).toBeGreaterThan(0);
    expect(endDist).toBeGreaterThan(startDist);

    engine.dispose();
  });

  it('slides actors out of static obstacle AABBs', () => {
    const a = createPlaceholderActor({ actorId: 'a', displayName: 'Alice', skinColor: '#d9a48f', heightMeters: 1.7 });
    a.root.position.set(0, 0, 0);
    const wall = {
      id: 'wall_back',
      box: new THREE.Box3(new THREE.Vector3(-1, 0, -0.2), new THREE.Vector3(1, 2, 0.05)),
    };
    const engine = new CollisionPhysicsEngine();
    const res = engine.step([a], 1 / 30, { obstacles: [wall] });
    expect(res.contacts.length).toBeGreaterThan(0);
    expect(a.root.position.z).toBeGreaterThan(0);
    engine.dispose();
  });

  it('applies damped recoil impulse and toggles wireframe debug visuals cleanly', () => {
    const a = createPlaceholderActor({ actorId: 'a', displayName: 'Alice', skinColor: '#d9a48f', heightMeters: 1.7 });
    const b = createPlaceholderActor({ actorId: 'b', displayName: 'Bob', skinColor: '#c4907c', heightMeters: 1.7 });
    a.root.position.set(0, 0, 0);
    b.root.position.set(0.12, 0, 0);

    const engine = new CollisionPhysicsEngine();
    engine.setDebugEnabled(true);
    expect(engine.isDebugEnabled()).toBe(true);
    expect(engine.getDebugObject().visible).toBe(true);

    engine.applyImpulse('a', new THREE.Vector3(-1, 0, 0), 1.5);
    const res = engine.step([a, b], 1 / 30, { debug: true });
    expect(engine.getDebugObject().children.length).toBeGreaterThan(0);
    expect(res.contacts.length).toBeGreaterThan(0);
    expect(a.root.position.x).toBeLessThan(0);

    engine.setDebugEnabled(false);
    expect(engine.getDebugObject().children.length).toBe(0);
    engine.dispose();
  });
});
