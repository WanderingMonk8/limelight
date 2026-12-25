# Limelight Animation Inspection Criteria (v2 — TD-Reviewed)

A generalized, measurable rubric used to evaluate every Animation Gauntlet suite before shipping changes. All criteria must pass across **diverse VRM rigs** (VRM 0.x, VRM 1.0, custom GLBs) and **height disparities** (equal height and large disparities such as `1.694m` vs. `1.433m`) with zero model-specific or pose-specific hacks.

---

## 1. Cross-VRM & Rig Independence
- [ ] **No hardcoded bone-sign assumptions:** Arm lowering (`LeftArm`/`RightArm`), knee flexion (`LeftLeg`/`RightLeg`), thigh swing (`LeftUpLeg`/`RightUpLeg`), and head pitch directions are derived from per-rig probing or normalized world-space targets.
- [ ] **Rest-pose-relative offsets & ROM:** Joint limits and procedural animation deltas are measured **relative to each rig's captured bind/rest pose**, never assuming raw `(0, 0, 0)` equals neutral across VRM 0.x, VRM 1.0, and custom GLBs.
- [ ] **Consistent across VRM versions:** Identical poses and scripts behave identically on VRM 0.x, VRM 1.0, and placeholder/custom GLB rigs.
- [ ] **Height-adaptive geometry:** Reach, interpersonal spacing, head pitch, and posture compensation scale dynamically from live rig heights and bone lengths rather than fixed meter constants.

## 2. Anatomical & Physical Realism
- [ ] **One-way hinge enforcement:**
  - Knees **never** bend forward / hyper-extend (`0°` minimum flexion in the anatomical backward direction).
  - Elbows **never** bend backward / hyper-extend or flip across the spine.
- [ ] **Joint ROM limits:** Every controlled bone (`Hips`, `Spine`, `Chest`, `Neck`, `Head`, shoulders, elbows, wrists, thighs, knees, ankles) stays within natural human range of motion relative to rest pose — except when a full-body orientation posture (`prone`, `supine`, `side_lying`) legitimately rotates `Hips`.
- [ ] **Zero self-collision:** No action, IK target, or paired interaction drives an actor's arm, elbow, or hand through their own torso.
- [ ] **Inter-character & environment clearance:** Pairwise clearance prevents Character A's limbs/head from clipping through Character B's torso, bust, or head, and prevents hands/feet from clipping through tables, floors, or props.
- [ ] **Body integrity:** No joint dislocation, stretched limb segments, or backward shoulder twists.
- [ ] **Support-surface grounding & foot locking:**
  - When stationary (`standing`, `crouching`, `kneeling`, `sitting`, `prone`, `supine`, `side_lying`), the lowest anatomical support point rests on `y = 0` within **±15mm** (never floating or sinking).
  - Planted stance feet do **not** ice-skate horizontally: horizontal drift **≤ 5 mm/frame** while stationary or during stance phase.
  - During solo leg actions (`stretch_leg`, `kick`), the standing leg remains planted firmly on the floor as the base.
- [ ] **Center of Mass (CoM) & counter-balance:** Actions that shift weight (high kicks, deep leans, crouching, heavy reaches) apply subtle pelvic shift / torso counter-lean so the projected CoM stays plausibly balanced over the support foot(s).
- [ ] **Height-difference posture:** Taller characters lower their **head/neck** (and gently bend knees/upper body only when required for physical contact) — **never** leaning backward at the spine/chest to look at a shorter character.
- [ ] **Natural hands & fingers:** Hands involved in gestures, contact, or idle poses have soft, relaxed or context-appropriate finger curl — never rigidly flat unless specified.

## 3. Contact Accuracy, Hand Orientation & Fallback Policy
- [ ] **Palm/fingertip measurement (not wrist only):** Hand contacts are evaluated from the **palm / fingertip offset**, not the raw wrist joint.
- [ ] **Palm-normal orientation:**
  - Cheek/shoulder/back touches orient the **palm** toward the surface (never back-of-hand or twisted wrist).
  - `handshake` aligns **palm-to-palm** across the midline.
  - `pick_up_cup` / `drink_cup` wraps fingers around the cylinder with the thumb oriented naturally.
- [ ] **Hand-to-body contact:** Hand-to-target gap is **≤ 40mm** at settle for `hand_on_shoulder`, `caress_face`, `chin_lift`, `pat_head`, and `hug` (both taller→shorter and shorter→taller, or equal height).
- [ ] **Hand-to-hand contact:** `hand_holding` and `handshake` meet at a shared midline with **≤ 40mm** gap (no crossing toward opposite hips).
- [ ] **Wrap-around hug:** Arms visibly bend at the elbows and wrap *around* the partner's upper back (not straight out to the sides or poking flat past the back).
- [ ] **Head/face contact (`kiss`, `forehead_touch`):**
  - Target anchor defaults to **`lips`** for kisses unless an alternate target is specified (`cheek`, `forehead`, `neck`, `hand`, `shoulder`, `chest`).
  - Gap between contact anchors is **≤ 40mm** at settle for equal-height pairs and **≤ 60mm** for large height disparities (`> 20cm`).
  - Partner cooperates where physically required (e.g., partner raises hand for `hand_kiss`; shorter partner lifts chin for `lips_kiss`).
- [ ] **Unreachable-target fallback hierarchy:** When a target is outside comfortable arm/neck reach, resolve in strict order:
  1. **Partner cooperation** (taller bends/kneels/leans slightly; partner raises hand)
  2. **Root/pelvis step-in** or gentle spine lean
  3. **Graceful max-reach clamp (`0.97×` limb length)** — never dislocate or snap a joint to hit a millimeter number.
- [ ] **Personal space vs. close contact:** Default conversational spacing (`~0.56m`) applies when idle/talking; active contact interactions smoothly override minimum separation down to the target's safe physical bound without fighting the separation solver.

## 4. Object Manipulation & Physics
- [ ] **Accurate grip (no clipping inside prop):** Held objects sit offset at the palm center with fingers curled *around* the prop — never centered inside the wrist/hand mesh.
- [ ] **Smooth lifecycle:** `pick_up` → lift → `drink`/`use` → `place` smoothly transfers attachment without teleporting or dropping stationary props prematurely.
- [ ] **Prop persistence:** Placed objects remain visible and grounded on their target surface after release (never disappearing or falling through tables).
- [ ] **Realistic strike/kick physics:** For `kick_ball` and similar actions, the actor stops behind the prop, plants the standing leg, swings the kicking leg to make contact (no walking through the object), and imparts velocity on contact with gravity, bounce, and drag.

## 5. Fluidity, Energy Classes & Transitions
- [ ] **Energy-class velocity & acceleration limits (at 30 FPS):**
  - *Intimate / calm* (`caress`, `kiss`, `hug`, `hand_holding`, idle head turns): **≤ 5°/frame** peak rotation, smooth ease-in/ease-out.
  - *Conversational* (`wave`, `handshake`, `pick_up_cup`, `hand_on_shoulder`, posture shifts): **≤ 10°/frame** peak rotation.
  - *Athletic / ballistic* (`kick`, quick turn, flinch): higher mid-swing speed allowed, **no instant step-function snaps**.
  - Settle-phase `Head` oscillation/jitter: **≤ 3°/frame** across all classes.
- [ ] **Anticipation, ease-in/out & follow-through:** Avoid linear velocity ramps and brick-wall stops. Ballistic actions include brief anticipation/wind-up; contacts and gestures settle smoothly with subtle damping/follow-through.
- [ ] **Yaw turn rate:** Body turning is velocity-capped (**≤ 3.2 rad/s**, **≤ 6.5°/frame** at 30 FPS) — zero instant 180° flips.
- [ ] **Gait termination:** Walking/stepping halts immediately once within target distance — **zero** stepping in place when already close or during close contact.
- [ ] **Support-plane transition:** Transitions such as `standing → kneeling` or `kneeling → prone` blend smoothly with **no vertical jump > 25mm/frame**.
- [ ] **Linger vs. transient semantics:**
  - Intimate/holding contacts (`hug`, `hand_holding`, `caress_face`, `hand_on_shoulder`, `chin_lift`, `forehead_touch`, `kiss`) persist across subsequent dialogue beats until replaced or contextually released (`"lets go"`, `"steps back"`, `"lowers her hand"`, `"breaks the kiss"`).
  - Transient actions (`handshake`, `pat_head`, `stretch_leg`, `kick`, `wave`) finish cleanly and return limbs to relaxed resting pose — **never** freezing outstretched after the partner leaves.

## 6. Gaze, Attention & Expression
- [ ] **Default gaze:** Actors look at the person they are talking to/touching, or the object they are manipulating, unless the narration explicitly directs their gaze elsewhere.
- [ ] **Neck/head comfort limits:** Gaze uses clamped `Neck`/`Head` yaw (`±55°`) and pitch (`±25°`), gently rotating `Hips`/`root` when the target falls outside neck comfort range.
- [ ] **Natural life signs:** Independent blinking per actor and strict speaker-only lip-sync during dialogue.

## 7. Multi-Engine Ownership & Architecture
- [ ] **Unified coordinate & floor-plane convention:** All engines (`BodyPostureController`, `SpatialChoreographyEngine`, `ContactInteractionEngine`, `ObjectInteractionEngine`, `ProceduralPoseController`) share one exact axis sign convention and one exact floor-plane definition (`y = 0` for lowest support surface).
- [ ] **Exclusive per-channel ownership:** No two engines write the same bone or `root.position.y` on the same frame without explicit handoff (e.g., `lookAt` yields `Head` during `kiss`/`forehead_touch`; `BodyPostureController` yields `RightArm` during active `ObjectInteractionEngine` reach; `ContactInteractionEngine` relaxes released arms back to rest).
- [ ] **Composable multi-channel actions:** Simultaneous compatible actions (e.g. `hug` + `kiss`, `sitting` + `drink_cup`, `kneeling` + `caress_face`) compose cleanly across non-conflicting channels without dropping either action.

## 8. Camera Readability (Gauntlet & Live Staging)
- [ ] **Unoccluded contact sightline:** In gauntlet videos and live scenes, the primary contact point (hands, lips, cup, ball) is visible inside the frame and not hidden behind a character's torso or furniture.

---

## Verification Gate (P0 Hard Gates vs. P1 Quality Targets)

### P0 — Hard Fail (Never Ship)
| Metric | Gate |
|---|---|
| Backward knee / hyper-extended elbow | `0` occurrences |
| Joint dislocation / extreme limb stretch | `0` occurrences |
| Self / partner / prop clipping | `0` occurrences |
| Floor floating / sinking (stationary) | `≤ 15 mm` |
| Planted-foot horizontal ice-skating | `≤ 5 mm/frame` |
| Stuck outstretched limbs after release | `0` occurrences |
| Settle-phase `Head` oscillation / jitter (30 FPS) | `≤ 3°/frame` |
| Stepping in place after arrival | `false` |

### P1 — Quality Targets (Iterate Until Met)
| Metric | Target |
|---|---|
| Hand / touch contact gap (palm/fingertip at settle) | `≤ 40 mm` |
| Palm-normal alignment on contact / grip | Visually facing target surface |
| Head / lip contact gap (equal height / `> 20cm` disparity) | `≤ 40 mm` / `≤ 60 mm` |
| Intimate/calm peak rotation (30 FPS) | `≤ 5°/frame` |
| Conversational peak rotation (30 FPS) | `≤ 10°/frame` |
| Peak yaw turn rate (30 FPS) | `≤ 6.5°/frame` |
| Pre-clamp support-plane jump on transition | `≤ 25 mm/frame` |
| Real-VRM visual check (mixed `.mp4` videos) | Clean across **≥ 2 distinct VRM base rigs** |
