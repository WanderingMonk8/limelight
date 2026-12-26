import * as THREE from 'three';
import type { ActorRig } from '../types/actor';

export type ColliderSegmentId =
  | 'head'
  | 'chest'
  | 'pelvis'
  | 'leftUpperArm'
  | 'leftForeArm'
  | 'leftHand'
  | 'rightUpperArm'
  | 'rightForeArm'
  | 'rightHand'
  | 'leftThigh'
  | 'leftShin'
  | 'leftFoot'
  | 'rightThigh'
  | 'rightShin'
  | 'rightFoot';

export interface CapsuleProxy {
  actorId: string;
  segment: ColliderSegmentId;
  /** World-space start endpoint (matches sphere center when `a.distanceTo(b) === 0`). */
  a: THREE.Vector3;
  /** World-space end endpoint. */
  b: THREE.Vector3;
  /** World-space midpoint (used for velocity tracking). */
  center: THREE.Vector3;
  radius: number;
  isSphere: boolean;
}

export interface StaticBoxCollider {
  id: string;
  box: THREE.Box3;
}

export interface CollisionContact {
  actorA: string;
  segmentA: ColliderSegmentId;
  actorB: string;
  segmentB: ColliderSegmentId | string;
  /** World-space contact point on the midpoint of overlap. */
  point: THREE.Vector3;
  /** Unit normal pointing from B toward A (direction to push A out of B). */
  normal: THREE.Vector3;
  /** Positive overlap depth in meters. */
  penetration: number;
  /** Relative approach speed along normal (m/s, positive when moving together). */
  impactSpeed: number;
  /** Computed impulse magnitude (N·s proxy using unit-normalized mass). */
  impulse: number;
}

export interface RecoilState {
  /** Damped torso tilt offset (radians: x = pitch, z = roll). */
  spineTilt: THREE.Vector2;
  spineTiltVel: THREE.Vector2;
  /** Damped horizontal root stagger velocity (m/s in XZ). */
  staggerVel: THREE.Vector3;
}

export interface CollisionStepOptions {
  /** Static obstacle AABBs (walls, tables, props). */
  obstacles?: StaticBoxCollider[];
  /**
   * Pairs of actorIds allowed to overlap closely without pushing apart
   * (e.g., active hug/kiss managed by ContactInteractionEngine).
   */
  exemptActorPairs?: Array<[string, string]>;
  /** Apply horizontal root separation when torsos/pelvises overlap (default: true). */
  separateActors?: boolean;
  /** Apply damped recoil/stagger impulses on high-speed contacts (default: true). */
  applyRecoil?: boolean;
  /** Minimum closing speed (m/s) required to trigger recoil (default: 0.9). */
  recoilSpeedThreshold?: number;
  /** Minimum closing speed (m/s) required to trigger hit-stop (default: 3.2). */
  hitStopSpeedThreshold?: number;
  /** Hit-stop duration in seconds for heavy impacts (default: 0.045s). */
  hitStopDurationSec?: number;
  /** Enable wireframe debug geometry updates (default: false). */
  debug?: boolean;
}

export interface CollisionStepResult {
  contacts: CollisionContact[];
  maxPenetration: number;
  maxImpactSpeed: number;
  hitStopActive: boolean;
  hitStopRemainingSec: number;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _cA = new THREE.Vector3();
const _cB = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _relVel = new THREE.Vector3();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _closest = new THREE.Vector3();

/** Closest points between segment AB and segment CD (Ericson, Real-Time Collision Detection). */
export function closestPointsBetweenSegments(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  outA: THREE.Vector3,
  outB: THREE.Vector3,
): void {
  const d1x = b.x - a.x;
  const d1y = b.y - a.y;
  const d1z = b.z - a.z;
  const d2x = d.x - c.x;
  const d2y = d.y - c.y;
  const d2z = d.z - c.z;
  const rx = a.x - c.x;
  const ry = a.y - c.y;
  const rz = a.z - c.z;

  const aa = d1x * d1x + d1y * d1y + d1z * d1z;
  const ee = d2x * d2x + d2y * d2y + d2z * d2z;
  const ff = d2x * rx + d2y * ry + d2z * rz;

  let s = 0;
  let t = 0;
  const EPS = 1e-6;

  if (aa <= EPS && ee <= EPS) {
    outA.copy(a);
    outB.copy(c);
    return;
  }

  if (aa <= EPS) {
    s = 0;
    t = THREE.MathUtils.clamp(ff / ee, 0, 1);
  } else {
    const cc = d1x * rx + d1y * ry + d1z * rz;
    if (ee <= EPS) {
      t = 0;
      s = THREE.MathUtils.clamp(-cc / aa, 0, 1);
    } else {
      const bb = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = aa * ee - bb * bb;
      if (denom !== 0) {
        s = THREE.MathUtils.clamp((bb * ff - cc * ee) / denom, 0, 1);
      } else {
        s = 0;
      }
      t = (bb * s + ff) / ee;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-cc / aa, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((bb - cc) / aa, 0, 1);
      }
    }
  }

  outA.set(a.x + d1x * s, a.y + d1y * s, a.z + d1z * s);
  outB.set(c.x + d2x * t, c.y + d2y * t, c.z + d2z * t);
}

function makePairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function makeSegKey(actorId: string, segment: ColliderSegmentId): string {
  return `${actorId}:${segment}`;
}

/**
 * Lightweight analytical collision detection, solid separation, impact recoil,
 * hit-stop, and toggleable wireframe debug rendering for Limelight actors & props.
 *
 * Designed as the Phase B foundation of Tier 3 (before optional Rapier WASM plugins).
 */
export class CollisionPhysicsEngine {
  private readonly prevCenters = new Map<string, THREE.Vector3>();
  private readonly velocities = new Map<string, THREE.Vector3>();
  private readonly recoils = new Map<string, RecoilState>();
  private readonly debugGroup = new THREE.Group();
  private debugEnabled = false;
  private hitStopRemainingSec = 0;

  private readonly sphereMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    wireframe: true,
    transparent: true,
    opacity: 0.55,
    depthTest: false,
  });
  private readonly contactMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  });
  private readonly normalMat = new THREE.LineBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  });

  constructor() {
    this.debugGroup.name = 'limelight_collision_debug';
    this.debugGroup.visible = false;
  }

  /** Returns the toggleable wireframe debug overlay group to mount inside the scene. */
  getDebugObject(): THREE.Group {
    return this.debugGroup;
  }

  setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    this.debugGroup.visible = enabled;
    if (!enabled) {
      this.clearDebugGroup();
    }
  }

  isDebugEnabled(): boolean {
    return this.debugEnabled;
  }

  isHitStopActive(): boolean {
    return this.hitStopRemainingSec > 0;
  }

  getRecoilState(actorId: string): RecoilState | null {
    return this.recoils.get(actorId) ?? null;
  }

  /** Clears velocity history, recoil springs, hit-stop timer, and debug meshes. */
  reset(): void {
    this.prevCenters.clear();
    this.velocities.clear();
    this.recoils.clear();
    this.hitStopRemainingSec = 0;
    this.clearDebugGroup();
  }

  /**
   * Auto-fits a capsule/sphere proxy rig from the actor's live bone world positions
   * and height scale so it works uniformly across VRM 0.x, 1.0, and placeholder rigs.
   */
  buildActorProxies(actor: ActorRig): CapsuleProxy[] {
    actor.root.updateMatrixWorld(true);
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
    const b = actor.bones;
    const proxies: CapsuleProxy[] = [];

    const posOf = (bone: THREE.Bone | undefined): THREE.Vector3 | null => {
      if (!bone) return null;
      const v = new THREE.Vector3();
      bone.getWorldPosition(v);
      return v;
    };

    const addSphere = (
      segment: ColliderSegmentId,
      bone: THREE.Bone | undefined,
      radius: number,
      yOffset = 0,
    ): void => {
      const p = posOf(bone);
      if (!p) return;
      p.y += yOffset;
      proxies.push({
        actorId: actor.actorId,
        segment,
        a: p.clone(),
        b: p.clone(),
        center: p.clone(),
        radius: radius * scale,
        isSphere: true,
      });
    };

    const addCapsule = (
      segment: ColliderSegmentId,
      boneA: THREE.Bone | undefined,
      boneB: THREE.Bone | undefined,
      radius: number,
    ): void => {
      const a = posOf(boneA);
      const c = posOf(boneB);
      if (!a || !c) return;
      const center = new THREE.Vector3().addVectors(a, c).multiplyScalar(0.5);
      proxies.push({
        actorId: actor.actorId,
        segment,
        a,
        b: c,
        center,
        radius: radius * scale,
        isSphere: false,
      });
    };

    addSphere('head', b.Head, 0.115, 0.05 * scale);
    addCapsule('chest', b.Spine ?? b.Hips, b.Neck ?? b.Chest, 0.145);
    addSphere('pelvis', b.Hips, 0.14);

    addCapsule('leftUpperArm', b.LeftArm, b.LeftForeArm, 0.052);
    addCapsule('leftForeArm', b.LeftForeArm, b.LeftHand, 0.044);
    addSphere('leftHand', b.LeftHand, 0.048);

    addCapsule('rightUpperArm', b.RightArm, b.RightForeArm, 0.052);
    addCapsule('rightForeArm', b.RightForeArm, b.RightHand, 0.044);
    addSphere('rightHand', b.RightHand, 0.048);

    addCapsule('leftThigh', b.LeftUpLeg, b.LeftLeg, 0.072);
    addCapsule('leftShin', b.LeftLeg, b.LeftFoot, 0.056);
    addSphere('leftFoot', b.LeftFoot, 0.058);

    addCapsule('rightThigh', b.RightUpLeg, b.RightLeg, 0.072);
    addCapsule('rightShin', b.RightLeg, b.RightFoot, 0.056);
    addSphere('rightFoot', b.RightFoot, 0.058);

    return proxies;
  }

  /**
   * Advances collision detection, solid separation, impact recoil springs,
   * hit-stop timer, and optional wireframe debug visualization.
   */
  step(
    actors: ActorRig[],
    dt: number,
    options: CollisionStepOptions = {},
  ): CollisionStepResult {
    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    const separateActors = options.separateActors ?? true;
    const applyRecoil = options.applyRecoil ?? true;
    const recoilSpeedThreshold = options.recoilSpeedThreshold ?? 0.9;
    const hitStopSpeedThreshold = options.hitStopSpeedThreshold ?? 3.2;
    const hitStopDurationSec = options.hitStopDurationSec ?? 0.045;
    const showDebug = options.debug ?? this.debugEnabled;

    if (this.hitStopRemainingSec > 0) {
      this.hitStopRemainingSec = Math.max(0, this.hitStopRemainingSec - safeDt);
    }

    const exemptPairs = new Set<string>();
    if (options.exemptActorPairs) {
      for (const [a, b] of options.exemptActorPairs) {
        exemptPairs.add(makePairKey(a, b));
      }
    }

    const actorMap = new Map<string, ActorRig>();
    const allProxies = new Map<string, CapsuleProxy[]>();
    for (const actor of actors) {
      actorMap.set(actor.actorId, actor);
      const list = this.buildActorProxies(actor);
      allProxies.set(actor.actorId, list);
      for (const proxy of list) {
        const key = makeSegKey(proxy.actorId, proxy.segment);
        const prev = this.prevCenters.get(key);
        let vel = this.velocities.get(key);
        if (!vel) {
          vel = new THREE.Vector3();
          this.velocities.set(key, vel);
        }
        if (prev) {
          vel.subVectors(proxy.center, prev).divideScalar(safeDt);
        } else {
          vel.set(0, 0, 0);
        }
        this.prevCenters.set(key, proxy.center.clone());
      }
    }

    const contacts: CollisionContact[] = [];
    let maxPenetration = 0;
    let maxImpactSpeed = 0;

    // Pairwise actor-vs-actor capsule/sphere detection
    for (let i = 0; i < actors.length; i += 1) {
      for (let j = i + 1; j < actors.length; j += 1) {
        const actorA = actors[i];
        const actorB = actors[j];
        if (exemptPairs.has(makePairKey(actorA.actorId, actorB.actorId))) continue;

        const proxiesA = allProxies.get(actorA.actorId) ?? [];
        const proxiesB = allProxies.get(actorB.actorId) ?? [];

        let deepestCoreContact: CollisionContact | null = null;

        for (const pA of proxiesA) {
          for (const pB of proxiesB) {
            closestPointsBetweenSegments(pA.a, pA.b, pB.a, pB.b, _cA, _cB);
            const distSq = _cA.distanceToSquared(_cB);
            const minDist = pA.radius + pB.radius;
            if (distSq >= minDist * minDist) continue;

            const dist = Math.sqrt(Math.max(0, distSq));
            const penetration = minDist - dist;
            if (dist > 1e-5) {
              _normal.subVectors(_cA, _cB).divideScalar(dist);
            } else {
              _normal.set(
                actorA.root.position.x - actorB.root.position.x,
                0,
                actorA.root.position.z - actorB.root.position.z,
              );
              if (_normal.lengthSq() < 1e-6) _normal.set(1, 0, 0);
              else _normal.normalize();
            }

            _vA.copy(this.velocities.get(makeSegKey(pA.actorId, pA.segment)) ?? _pA.set(0, 0, 0));
            _vB.copy(this.velocities.get(makeSegKey(pB.actorId, pB.segment)) ?? _pB.set(0, 0, 0));
            _relVel.subVectors(_vB, _vA);
            const impactSpeed = Math.max(0, _relVel.dot(_normal));
            const impulse = impactSpeed * (penetration > 0 ? 1 : 0);

            const contact: CollisionContact = {
              actorA: pA.actorId,
              segmentA: pA.segment,
              actorB: pB.actorId,
              segmentB: pB.segment,
              point: new THREE.Vector3().addVectors(_cA, _cB).multiplyScalar(0.5),
              normal: _normal.clone(),
              penetration,
              impactSpeed,
              impulse,
            };
            contacts.push(contact);
            if (penetration > maxPenetration) maxPenetration = penetration;
            if (impactSpeed > maxImpactSpeed) maxImpactSpeed = impactSpeed;

            const isCoreA = pA.segment === 'chest' || pA.segment === 'pelvis';
            const isCoreB = pB.segment === 'chest' || pB.segment === 'pelvis';
            if (
              isCoreA &&
              isCoreB &&
              (!deepestCoreContact || penetration > deepestCoreContact.penetration)
            ) {
              deepestCoreContact = contact;
            }

            // Trigger recoil on sharp limb/torso strikes
            if (applyRecoil && impactSpeed >= recoilSpeedThreshold) {
              const hitTarget = isCoreA ? actorA : isCoreB ? actorB : actorA;
              const hitNormal = isCoreA ? contact.normal : _pB.copy(contact.normal).negate();
              this.applyImpulse(hitTarget.actorId, hitNormal, impactSpeed * 0.45);
              if (impactSpeed >= hitStopSpeedThreshold && this.hitStopRemainingSec <= 0) {
                this.hitStopRemainingSec = hitStopDurationSec;
              }
            }
          }
        }

        // Solid horizontal separation for overlapping actor cores
        if (separateActors && deepestCoreContact && deepestCoreContact.penetration > 0.002) {
          const push = deepestCoreContact.penetration * 0.5;
          const nx = deepestCoreContact.normal.x;
          const nz = deepestCoreContact.normal.z;
          const lenXZ = Math.hypot(nx, nz);
          if (lenXZ > 1e-4) {
            const ux = nx / lenXZ;
            const uz = nz / lenXZ;
            actorA.root.position.x += ux * push;
            actorA.root.position.z += uz * push;
            actorB.root.position.x -= ux * push;
            actorB.root.position.z -= uz * push;
          }
        }
      }
    }

    // Actor-vs-static obstacle AABB sliding separation
    if (options.obstacles && options.obstacles.length > 0) {
      for (const actor of actors) {
        const proxies = allProxies.get(actor.actorId) ?? [];
        for (const obs of options.obstacles) {
          for (const p of proxies) {
            if (p.segment !== 'chest' && p.segment !== 'pelvis') continue;
            obs.box.clampPoint(p.center, _closest);
            const distSq = p.center.distanceToSquared(_closest);
            if (distSq >= p.radius * p.radius) continue;
            const dist = Math.sqrt(Math.max(0, distSq));
            const pen = p.radius - dist;
            if (dist > 1e-5) {
              _normal.subVectors(p.center, _closest).divideScalar(dist);
            } else {
              _normal.set(0, 0, 1);
            }
            const lenXZ = Math.hypot(_normal.x, _normal.z);
            if (separateActors && lenXZ > 1e-4) {
              actor.root.position.x += (_normal.x / lenXZ) * pen;
              actor.root.position.z += (_normal.z / lenXZ) * pen;
            }
            contacts.push({
              actorA: actor.actorId,
              segmentA: p.segment,
              actorB: obs.id,
              segmentB: obs.id,
              point: _closest.clone(),
              normal: _normal.clone(),
              penetration: pen,
              impactSpeed: 0,
              impulse: 0,
            });
            if (pen > maxPenetration) maxPenetration = pen;
          }
        }
      }
    }

    // Integrate damped spring-damper recoil & root stagger
    if (applyRecoil) {
      this.integrateRecoils(actorMap, safeDt);
    }

    if (showDebug) {
      this.rebuildDebugVisuals(allProxies, contacts);
    } else if (this.debugGroup.children.length > 0) {
      this.clearDebugGroup();
    }

    return {
      contacts,
      maxPenetration,
      maxImpactSpeed,
      hitStopActive: this.hitStopRemainingSec > 0,
      hitStopRemainingSec: this.hitStopRemainingSec,
    };
  }

  /** Injects an external recoil impulse (e.g., from a kick, shove, or punch). */
  applyImpulse(actorId: string, worldNormal: THREE.Vector3, strength: number): void {
    let state = this.recoils.get(actorId);
    if (!state) {
      state = {
        spineTilt: new THREE.Vector2(),
        spineTiltVel: new THREE.Vector2(),
        staggerVel: new THREE.Vector3(),
      };
      this.recoils.set(actorId, state);
    }
    const clamped = Math.min(2.5, Math.max(0, strength));
    state.staggerVel.x += worldNormal.x * clamped * 0.35;
    state.staggerVel.z += worldNormal.z * clamped * 0.35;
    state.spineTiltVel.x += -worldNormal.z * clamped * 1.4;
    state.spineTiltVel.y += worldNormal.x * clamped * 1.2;
  }

  private integrateRecoils(actorMap: Map<string, ActorRig>, dt: number): void {
    const stiffness = 42;
    const damping = 9.5;
    for (const [actorId, state] of this.recoils.entries()) {
      const actor = actorMap.get(actorId);
      if (!actor) continue;

      // Damped harmonic spring for spine tilt
      const ax = -stiffness * state.spineTilt.x - damping * state.spineTiltVel.x;
      const ay = -stiffness * state.spineTilt.y - damping * state.spineTiltVel.y;
      state.spineTiltVel.x += ax * dt;
      state.spineTiltVel.y += ay * dt;
      state.spineTilt.x = THREE.MathUtils.clamp(state.spineTilt.x + state.spineTiltVel.x * dt, -0.35, 0.35);
      state.spineTilt.y = THREE.MathUtils.clamp(state.spineTilt.y + state.spineTiltVel.y * dt, -0.35, 0.35);

      if (actor.bones.Spine && (Math.abs(state.spineTilt.x) > 1e-4 || Math.abs(state.spineTilt.y) > 1e-4)) {
        actor.bones.Spine.rotation.x += state.spineTilt.x * dt * 8;
        actor.bones.Spine.rotation.z += state.spineTilt.y * dt * 8;
      }

      // Exponentially damped horizontal stagger
      const decay = Math.exp(-7.5 * dt);
      state.staggerVel.multiplyScalar(decay);
      if (state.staggerVel.lengthSq() > 1e-6) {
        actor.root.position.x += state.staggerVel.x * dt;
        actor.root.position.z += state.staggerVel.z * dt;
      }
    }
  }

  private clearDebugGroup(): void {
    while (this.debugGroup.children.length > 0) {
      const child = this.debugGroup.children[0];
      this.debugGroup.remove(child);
      if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
        child.geometry.dispose();
      }
    }
  }

  private rebuildDebugVisuals(
    allProxies: Map<string, CapsuleProxy[]>,
    contacts: CollisionContact[],
  ): void {
    this.clearDebugGroup();
    for (const proxies of allProxies.values()) {
      for (const p of proxies) {
        const len = p.a.distanceTo(p.b);
        const geo = p.isSphere || len < 1e-4
          ? new THREE.SphereGeometry(p.radius, 8, 6)
          : new THREE.CapsuleGeometry(p.radius, len, 4, 8);
        const mesh = new THREE.Mesh(geo, this.sphereMat);
        mesh.position.copy(p.center);
        if (!p.isSphere && len >= 1e-4) {
          _dir.subVectors(p.b, p.a).divideScalar(len);
          _tmpQuat.setFromUnitVectors(_up, _dir);
          mesh.quaternion.copy(_tmpQuat);
        }
        this.debugGroup.add(mesh);
      }
    }

    for (const c of contacts) {
      const marker = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 6), this.contactMat);
      marker.position.copy(c.point);
      this.debugGroup.add(marker);

      const end = c.point.clone().addScaledVector(c.normal, Math.max(0.12, c.penetration * 2));
      const lineGeo = new THREE.BufferGeometry().setFromPoints([c.point, end]);
      this.debugGroup.add(new THREE.Line(lineGeo, this.normalMat));
    }
  }

  dispose(): void {
    this.reset();
    this.debugGroup.parent?.remove(this.debugGroup);
    this.sphereMat.dispose();
    this.contactMat.dispose();
    this.normalMat.dispose();
  }
}
