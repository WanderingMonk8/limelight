# Limelight Animation Inspection Criteria (v3 — Biomechanics & Surface Contact)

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
- [ ] **Center of Mass (CoM) & support polygon:**
  - Actions that shift weight (high kicks, deep leans, crouching, heavy reaches, standing up, kneeling) shift the pelvis horizontally so the projected CoM stays plausibly inside the active **support polygon** (area spanned by grounded feet/knees/hands).
  - *Ground-reaction pelvic stability:* Lateral weight shifts avoid sudden hip snaps or unnatural Trendelenburg roll.
- [ ] **Multi-phase biomechanical posture transitions (zero symmetric drops):**
  - *Standing → Kneeling:* Staggered **3-phase sequence** — (1) **Half-kneel descent** (one leg stays planted upright carrying the CoM while the trailing knee lowers to `y = 0`), (2) **Weight transfer** (pelvis/CoM shifts horizontally over the grounded trailing knee/shin), (3) **Double-kneel settlement** (lead leg brings down beside the trailing knee and CoM re-centers).
  - *Kneeling → Standing:* Exact reverse — plant one foot → shift CoM forward/laterally over planted foot → drive upright → bring trailing foot beside it.
  - *Sitting → Standing:* Brief forward torso hinge ("nose over toes") shifting CoM over the feet *before* lifting hips off the seat.
  - *Standing → Sitting:* Controlled posterior hip shift lowering CoM toward the seat before releasing leg load.
- [ ] **Foot & ankle grounding flatness:** Kneeling shins/insteps and standing soles rest naturally on the support plane without toes pointing straight down under the knees to artificially prop the rig above `y = 0`.
- [ ] **Height-difference posture:** Taller characters lower their **head/neck** (and gently bend knees/upper body only when required for physical contact) — **never** leaning backward at the spine/chest to look at a shorter character.
- [ ] **Natural hands, fingers & bilateral asymmetry:** Hands involved in gestures, contact, or idle poses have soft, relaxed or context-appropriate finger curl — never rigidly flat unless specified. Idle stances, kneels, and dual-arm motions incorporate subtle bilateral asymmetry (offset timing/angles) rather than robotic mirror symmetry.

## 3. Contact Accuracy, Hand Orientation & Fallback Policy
- [ ] **Signed surface-to-surface contact (zero hover AND zero clip):**
  - Contacts are evaluated against the **target's outer surface boundary** (body-shell depth for torso/back/shoulder/cheek, or `object.radius` for props), never bare bone centers.
  - Target signed clearance sits in **`[0 mm, +25 mm]`** (ideally `0–15 mm` on hugs, grips, and cheek/shoulder touches): neither hovering in empty air (`> 40 mm`) nor clipping inside the mesh (`< 0 mm` on solid props / `< -15 mm` on soft skin compression).
- [ ] **Contact persistence without posture distortion:** Holding an upper-body contact (e.g., hand on shoulder/cheek while kneeling) must never lift supporting knees/feet off the floor or pull legs back toward standing rest pose.
- [ ] **Palm/fingertip measurement (not wrist only):** Hand contacts are evaluated from the **palm / fingertip offset**, not the raw wrist joint.
- [ ] **Palm-normal orientation:**
  - Cheek/shoulder/back touches orient the **palm** toward the surface (never back-of-hand or twisted wrist).
  - `handshake` aligns **palm-to-palm** across the midline.
  - `pick_up_cup` / `drink_cup` wraps fingers around the cylinder exterior with the thumb oriented naturally.
- [ ] **Hand-to-body contact:** Hand-to-target outer-surface gap is **≤ 40mm** at settle (aim **≤ 25mm** for hugs/touches) for `hand_on_shoulder`, `caress_face`, `chin_lift`, `pat_head`, and `hug` (both taller→shorter and shorter→taller, or equal height).
- [ ] **Hand-to-hand contact:** `hand_holding` and `handshake` meet at a shared midline with **≤ 40mm** gap (no crossing toward opposite hips).
- [ ] **Wrap-around hug (actual back contact):** Arms visibly bend at the elbows and wrap *around* the partner's upper/mid-back with palms resting **flush against the back surface** — not straight out to the sides, not poking flat past the back, and not hovering off the back in empty air.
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
- [ ] **Body-surface to object-surface contact (no gap, no clipping):**
  - Contacts with physical objects (cups, mugs, bottles, books, phones, balls, tables) are computed from the **actual physical body part making contact** (inner palm pad / fingertips for grips, sole / instep / toe box for kicks) to the **object's outer surface boundary** — never from the bare wrist joint and never to the object's center.
  - Signed clearance between the body-part surface and the object's outer surface must sit tightly at **`[0 mm, +25 mm]`**: **no floating gap** (hovering off the object) and **no penetration** (clipping inside solid props, `< 0 mm`).
- [ ] **Accurate grip (no clipping inside prop):** Held objects sit offset at `object.radius + palmHalfThickness` with fingers curled *around* the prop exterior — never centered inside the wrist/hand mesh.
- [ ] **Smooth lifecycle:** `pick_up` → lift → `drink`/`use` → `place` smoothly transfers attachment without teleporting or dropping stationary props prematurely.
- [ ] **Vessel tilt & upright return (pour / drink physics):** When drinking from or pouring a cup, mug, glass, or bottle, the vessel tilts progressively toward the mouth/target only once raised into drinking position, maintains natural wrist pitch without clipping the rim past the lips, and smoothly **returns upright (`0°` tilt)** as it lowers and before carrying or setting down on a support surface (never setting down or carrying a tilted open vessel).
- [ ] **Prop persistence & support surfaces:** Placed objects remain visible and grounded flush on their supporting surface (`topY + halfHeight`) after release (never hovering, disappearing, or falling through tables).
- [ ] **Realistic strike/kick physics:** For `kick_ball` and similar actions, the actor stops behind the prop, plants the standing leg, swings the kicking leg so the foot surface contacts the ball's outer surface (no walking through or clipping inside the ball), and imparts velocity on contact with gravity, bounce, and drag.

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
- [ ] **Gaze-leads-action anticipation & hierarchy of mass:**
  - Head/eyes begin rotating toward a person or prop `100–250ms` *before* limb reach or body turn peaks.
  - Core mass (hips/pelvis) initiates and brakes first; lighter distal segments (shoulders, forearms, hands, head) trail slightly and settle smoothly with natural damping.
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
| Self / partner / solid-object clipping (`< 0 mm` signed surface clearance) | `0` occurrences |
| Floor floating / sinking (stationary) | `≤ 15 mm` |
| Planted-foot horizontal ice-skating | `≤ 5 mm/frame` |
| Stuck outstretched limbs after release | `0` occurrences |
| Settle-phase `Head` oscillation / jitter (30 FPS) | `≤ 3°/frame` |
| Stepping in place after arrival | `false` |
| Simultaneous symmetric drop on `standing → kneeling` | `false` (must pass through half-kneel phase) |
| Upper-body contact lifting kneeling/seated legs off floor | `0` occurrences |

### P1 — Quality Targets (Iterate Until Met)
| Metric | Target |
|---|---|
| Hand / touch outer-surface contact gap (at settle) | `0–40 mm` (aim `≤ 25 mm` on hug/touch) |
| Physical body-part to object outer-surface gap (grip / strike) | `0–25 mm` (no gap, no clip) |
| Palm-normal alignment on contact / grip | Visually facing target surface |
| Head / lip contact gap (equal height / `> 20cm` disparity) | `≤ 40 mm` / `≤ 60 mm` |
| CoM horizontal offset outside support polygon | `≤ 80 mm` during staged posture transitions |
| Intimate/calm peak rotation (30 FPS) | `≤ 5°/frame` |
| Conversational peak rotation (30 FPS) | `≤ 10°/frame` |
| Peak yaw turn rate (30 FPS) | `≤ 6.5°/frame` |
| Pre-clamp support-plane jump on transition | `≤ 25 mm/frame` |
| Real-VRM visual check (mixed `.mp4` videos) | Clean across **≥ 2 distinct VRM base rigs** |
