import * as THREE from 'three';
import { loadAndNormalizeGLB } from '../actors/ActorNormalizer';
import {
  ContactInteractionEngine,
  inferContactInteractionsFromText,
  inferContactReleaseFromText,
  resolveSemanticAnchor,
} from '../interaction/ContactInteractionEngine';
import { ProceduralPoseController } from '../animation/ProceduralPoseController';
import type { ActorRig } from '../types/actor';
import { GAUNTLET_SCENARIOS, type GauntletScenario } from './scenarios';

export interface VisualScenarioResult {
  id: string;
  title: string;
  detected: string[];
  finalRootDistMm: number;
  primaryLabel: string;
  primaryGapMm: number | null;
  maxSettleHeadJerkDeg: number;
  floorErrMm: number;
}

const WIDTH = 960;
const HEIGHT = 540;

const hudTitle = document.querySelector('#hud .title') as HTMLDivElement;
const hudMeta = document.getElementById('hud-meta') as HTMLDivElement;

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(WIDTH, HEIGHT);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#1d2028');

// Studio lighting + floor grid for unmistakable contact/depth inspection
const hemi = new THREE.HemisphereLight(0xf6f8ff, 0x3b404c, 1.35);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 1.15);
key.position.set(2.5, 4.0, 3.0);
scene.add(key);
const rim = new THREE.DirectionalLight(0x93c5fd, 0.55);
rim.position.set(-2.5, 2.5, -2.5);
scene.add(rim);

const grid = new THREE.GridHelper(6, 24, 0x4b5563, 0x2c3240);
scene.add(grid);

const camera = new THREE.PerspectiveCamera(36, WIDTH / HEIGHT, 0.05, 30);
camera.position.set(0, 1.28, 2.55);
camera.lookAt(0, 1.12, 0);

// Tiny debug spheres marking target anchors for visual contact verification
const markerGeo = new THREE.SphereGeometry(0.014, 10, 10);
const markerA = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: 0x22c55e }));
const markerB = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
markerA.visible = false;
markerB.visible = false;
scene.add(markerA, markerB);

function enforceFloorContact(rig: ActorRig): number {
  rig.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, rig.heightMeters / 1.7));
  const groundFootY = 0.05 * scale;
  const pos = new THREE.Vector3();
  let lowestY = Infinity;
  if (rig.bones.LeftFoot) {
    rig.bones.LeftFoot.getWorldPosition(pos);
    lowestY = Math.min(lowestY, pos.y);
  }
  if (rig.bones.RightFoot) {
    rig.bones.RightFoot.getWorldPosition(pos);
    lowestY = Math.min(lowestY, pos.y);
  }
  if (!Number.isFinite(lowestY)) return 0;
  const deltaY = groundFootY - lowestY;
  if (Math.abs(deltaY) > 0.004) {
    rig.root.position.y = Math.max(-0.22, Math.min(0.18, rig.root.position.y + deltaY * 0.65));
  }
  rig.root.updateMatrixWorld(true);
  let after = Infinity;
  if (rig.bones.LeftFoot) {
    rig.bones.LeftFoot.getWorldPosition(pos);
    after = Math.min(after, pos.y);
  }
  if (rig.bones.RightFoot) {
    rig.bones.RightFoot.getWorldPosition(pos);
    after = Math.min(after, pos.y);
  }
  return Math.abs(after - groundFootY) * 1000;
}

function enforceSeparation(a: ActorRig, b: ActorRig, engine: ContactInteractionEngine): void {
  const interactionDist = engine.getMinSeparationDistance();
  const minBodyDist =
    interactionDist !== null ? Math.min(0.56, Math.max(0.16, interactionDist - 0.02)) : 0.56;
  const dx = b.root.position.x - a.root.position.x;
  const dz = b.root.position.z - a.root.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist < minBodyDist) {
    const overlap = (minBodyDist - dist) * 0.5;
    const nx = dist > 0.001 ? dx / dist : 1;
    const nz = dist > 0.001 ? dz / dist : 0;
    a.root.position.x -= nx * overlap;
    a.root.position.z -= nz * overlap;
    b.root.position.x += nx * overlap;
    b.root.position.z += nz * overlap;
  }
}

function resetRigPose(rig: ActorRig, restQuats: Map<string, THREE.Quaternion>): void {
  for (const [k, q] of restQuats.entries()) {
    const b = rig.bones[k as keyof ActorRig['bones']];
    if (b) b.quaternion.copy(q);
  }
  rig.root.position.y = 0;
  rig.root.updateMatrixWorld(true);
}

function measurePrimary(
  scenario: GauntletScenario,
  initiator: ActorRig,
  partner: ActorRig,
): { label: string; gapMm: number | null } {
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  markerA.visible = false;
  markerB.visible = false;

  if (scenario.expectedInteractions.includes('kiss')) {
    p.copy(resolveSemanticAnchor(initiator, 'lips', null));
    q.copy(resolveSemanticAnchor(partner, 'lips', null));
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'lips-to-lips', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('forehead_touch')) {
    p.copy(resolveSemanticAnchor(initiator, 'forehead', null));
    q.copy(resolveSemanticAnchor(partner, 'forehead', null));
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'forehead-to-forehead', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('caress_face')) {
    initiator.bones.RightHand?.getWorldPosition(p);
    q.copy(resolveSemanticAnchor(partner, 'cheek_left', null));
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'hand-to-cheek', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('hand_on_shoulder')) {
    initiator.bones.RightHand?.getWorldPosition(p);
    q.copy(resolveSemanticAnchor(partner, 'shoulder_left', null));
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'hand-to-shoulder', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('chin_lift')) {
    initiator.bones.RightHand?.getWorldPosition(p);
    q.copy(resolveSemanticAnchor(partner, 'chin', null));
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'hand-to-chin', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('hand_holding')) {
    initiator.bones.RightHand?.getWorldPosition(p);
    partner.bones.LeftHand?.getWorldPosition(q);
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'hands-apart', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('handshake')) {
    initiator.bones.RightHand?.getWorldPosition(p);
    partner.bones.RightHand?.getWorldPosition(q);
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'hands-apart', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  if (scenario.expectedInteractions.includes('hug')) {
    initiator.bones.RightHand?.getWorldPosition(p);
    q.copy(resolveSemanticAnchor(partner, 'upper_back_left', null));
    markerA.position.copy(p);
    markerB.position.copy(q);
    markerA.visible = markerB.visible = true;
    return { label: 'hand-to-back', gapMm: Math.round(p.distanceTo(q) * 1000) };
  }
  return { label: 'solo-leg', gapMm: null };
}

async function main() {
  const melody = await loadAndNormalizeGLB('/gauntlet-models/Melody1.vrm', {
    actorId: 'melody',
    displayName: 'Melody',
  });
  const euphoria = await loadAndNormalizeGLB('/gauntlet-models/Euphoria.vrm', {
    actorId: 'euphoria',
    displayName: 'Euphoria',
  });

  // Sort taller vs shorter automatically regardless of VRM heights
  const taller = melody.heightMeters >= euphoria.heightMeters ? melody : euphoria;
  const shorter = taller === melody ? euphoria : melody;
  scene.add(taller.root, shorter.root);

  const captureRest = (rig: ActorRig) => {
    const m = new Map<string, THREE.Quaternion>();
    for (const [k, b] of Object.entries(rig.bones)) {
      if (b) m.set(k, b.quaternion.clone());
    }
    return m;
  };
  const restTaller = captureRest(taller);
  const restShorter = captureRest(shorter);

  const poseTaller = new ProceduralPoseController();
  const poseShorter = new ProceduralPoseController();
  poseTaller.ensureBound(taller);
  poseShorter.ensureBound(shorter);

  const engine = new ContactInteractionEngine();
  let activeScenarioIdx = 0;
  let stepIdx = 0;
  const results: VisualScenarioResult[] = [];

  const dt = 1 / 30;
  let maxHeadJerk = 0;
  let maxFloorErr = 0;
  const prevInitH = new THREE.Quaternion();
  const prevPartH = new THREE.Quaternion();

  const startScenario = (idx: number) => {
    activeScenarioIdx = idx;
    stepIdx = 0;
    maxHeadJerk = 0;
    maxFloorErr = 0;
    const s = GAUNTLET_SCENARIOS[idx];
    resetRigPose(taller, restTaller);
    resetRigPose(shorter, restShorter);
    poseTaller.applyRelaxedBase();
    poseShorter.applyRelaxedBase();
    taller.root.position.set(-s.startDist * 0.5, 0, 0);
    taller.root.rotation.y = Math.PI / 2;
    shorter.root.position.set(s.startDist * 0.5, 0, 0);
    shorter.root.rotation.y = -Math.PI / 2;

    const detected = inferContactInteractionsFromText(s.text);
    engine.setInteractions(detected, s.text);

    // Frame camera smoothly based on scenario type
    const isLeg = s.expectedInteractions.includes('stretch_leg') || s.expectedInteractions.includes('kick');
    if (isLeg) {
      camera.position.set(0, 0.95, 2.7);
      camera.lookAt(0, 0.85, 0);
    } else if (
      s.expectedInteractions.includes('kiss') ||
      s.expectedInteractions.includes('forehead_touch') ||
      s.expectedInteractions.includes('caress_face') ||
      s.expectedInteractions.includes('chin_lift')
    ) {
      const eyeY = (taller.heightMeters + shorter.heightMeters) * 0.43;
      camera.position.set(0, eyeY, 1.35);
      camera.lookAt(0, eyeY - 0.04, 0);
    } else {
      camera.position.set(0, 1.25, 2.25);
      camera.lookAt(0, 1.1, 0);
    }
  };

  const stepFrame = (renderNow = true) => {
    const s = GAUNTLET_SCENARIOS[activeScenarioIdx];
    const initiator = s.shorterInitiates ? shorter : taller;
    const partner = s.shorterInitiates ? taller : shorter;
    const totalSteps = Math.round(s.durationSec * 30);

    if (
      s.releaseAtRatio !== undefined &&
      s.releaseText &&
      stepIdx === Math.round(totalSteps * s.releaseAtRatio)
    ) {
      if (inferContactReleaseFromText(s.releaseText)) {
        engine.setInteractions([]);
      }
    }

    if (stepIdx > 0) {
      prevInitH.copy(initiator.bones.Head!.quaternion);
      prevPartH.copy(partner.bones.Head!.quaternion);
    }

    engine.update(initiator, partner, stepIdx * dt, dt);
    enforceSeparation(initiator, partner, engine);
    ProceduralPoseController.enforceTorsoSelfCollision(initiator);
    ProceduralPoseController.enforceTorsoSelfCollision(partner);
    const fA = enforceFloorContact(initiator);
    const fB = enforceFloorContact(partner);
    maxFloorErr = Math.max(maxFloorErr, fA, fB);

    initiator.update?.(dt, false);
    partner.update?.(dt, false);

    if (stepIdx > 21 && initiator.bones.Head && partner.bones.Head) {
      const jA = THREE.MathUtils.radToDeg(initiator.bones.Head.quaternion.angleTo(prevInitH));
      const jB = THREE.MathUtils.radToDeg(partner.bones.Head.quaternion.angleTo(prevPartH));
      maxHeadJerk = Math.max(maxHeadJerk, jA, jB);
    }

    const m = measurePrimary(s, initiator, partner);
    const rootDistMm = Math.round(
      Math.hypot(
        partner.root.position.x - initiator.root.position.x,
        partner.root.position.z - initiator.root.position.z,
      ) * 1000,
    );

    hudTitle.textContent = `[${activeScenarioIdx + 1}/${GAUNTLET_SCENARIOS.length}] ${s.title}`;
    hudMeta.textContent = `actions=[${engine.getActiveInteractions().join('+')}]  root=${rootDistMm}mm  ${m.label}=${m.gapMm ?? '-'}mm  jerk=${maxHeadJerk.toFixed(1)}°  floorErr=${Math.round(maxFloorErr)}mm  t=${(stepIdx * dt).toFixed(2)}s`;

    if (renderNow) {
      renderer.render(scene, camera);
    }

    stepIdx += 1;
    if (stepIdx >= totalSteps) {
      if (results.length <= activeScenarioIdx) {
        results.push({
          id: s.id,
          title: s.title,
          detected: inferContactInteractionsFromText(s.text),
          finalRootDistMm: rootDistMm,
          primaryLabel: m.label,
          primaryGapMm: m.gapMm,
          maxSettleHeadJerkDeg: Number(maxHeadJerk.toFixed(2)),
          floorErrMm: Math.round(maxFloorErr),
        });
      }
      return true; // scenario finished
    }
    return false;
  };

  startScenario(0);
  renderer.render(scene, camera);

  // Expose deterministic control hook for headless automation AND manual preview
  (window as unknown as { __gauntlet?: unknown }).__gauntlet = {
    ready: true,
    taller: { id: taller.actorId, height: taller.heightMeters },
    shorter: { id: shorter.actorId, height: shorter.heightMeters },
    scenarioCount: GAUNTLET_SCENARIOS.length,
    getResults: () => results,
    stepFrame,
    nextScenario: () => {
      if (activeScenarioIdx + 1 < GAUNTLET_SCENARIOS.length) {
        startScenario(activeScenarioIdx + 1);
        return true;
      }
      return false;
    },
    startScenario,
  };

  // Auto-play live loop when opened in a normal browser tab
  const params = new URLSearchParams(location.search);
  if (!params.has('headless')) {
    const loop = () => {
      const done = stepFrame();
      if (done) {
        if (activeScenarioIdx + 1 < GAUNTLET_SCENARIOS.length) {
          startScenario(activeScenarioIdx + 1);
        } else {
          startScenario(0);
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

void main();
