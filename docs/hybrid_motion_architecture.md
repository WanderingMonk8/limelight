# Limelight Hybrid Motion Architecture (3-Tier)

Goal: support open-ended roleplay (conversation, intimate scenes, object manipulation, dance, combat, impacts) without hard-coding every human motion in procedural rules.

---

## Tier 1 — LLM Director → Structured Scene Plan
Decomposes each roleplay message into directed beats carrying:
- `motionPrompt`: short natural-language description for retrieval/generation (e.g., `"throws a quick right hook"`, `"staggers back holding shoulder"`, `"slow sway"`).
- `posture`: canonical posture target (`standing`, `crouching`, `kneeling`, `sitting`, `prone`, `supine`, `side_lying`).
- `locomotion`: approach/retreat/turn target & distance.
- `contacts[]`: semantic body-to-body or body-to-object anchors (`hug`, `kiss`, `caress_face`, `hand_holding`, `handshake`, `shoulder_drape`, etc.).
- `props[]`: object interaction lifecycle (`pick_up`, `drink`, `pour`, `place`, `kick`, `hold`, `pass`).
- `gaze`, `energyClass` (`intimate` | `conversational` | `athletic`), and `durationSec`.

---

## Tier 2 — Open, User-Extensible Motion Source Registry
A single unified `MotionProvider` interface with configurable priority order and automatic fallback:

1. **User-Imported Animation Library** *(IndexedDB-cached, tagged, loopable, searchable)*
   - **`.vrma`** via `@pixiv/three-vrm-animation` + `VrmaLoader.ts`
   - **`.bvh`** (mocap / CMU-style skeletons, retargeted via `RigFrame`)
   - **`.glb` / retargeted clips** (e.g., Mixamo / community packs mapped onto canonical VRM bones)
   - User-editable metadata: title, semantic tags/description, energy class, loop flag, root-motion flag.
2. **Text-to-Animation Backends (Local GPU Sidecars & Cloud APIs)** *(user-configurable endpoints)*
   - Generic configurable REST / WebSocket adapter supporting custom **Base URL**, **Auth Mode / API Key** (optional for localhost), **Model/Preset ID**, **Timeout**, **Output Format** (`vrma` | `bvh` | `gltf` | `smpl_json` | `canonical_frames`), **Health Check** (`/health`), and **Async Poll / Job Status** for longer generations.
   - **Local GPU presets** *(zero cloud cost, private, same companion-server pattern as `custom_voice`)*:
     - **Kimodo / `kimodo.cpp`** (local GPU server outputting `.vrma` / `.bvh` / skeleton frames from text + optional duration/constraints).
     - **HY-Motion 1.0 / MoMask / MotionLCM / MDM** (configurable local FastAPI/HTTP sidecar).
   - **Remote GPU Notebook / Tunnel presets** *(Kaggle, Google Colab, RunPod, etc.)*:
     - Same companion-server contract exposed via a session tunnel URL (Cloudflare Tunnel / ngrok) for low-end devices without local GPUs.
     - One-click tunnel URL update (handles rotating URLs), `/health` wake check, automatic fallback to cached/built-in animations when the notebook times out, and personal-use quota awareness.
     - *(Optional future mode:)* remote GPU frame/video streaming (WebRTC/MJPEG) for offloading path-traced lighting, heavy cloth/hair simulation, or ultra-dense 3D scenes.
   - **Cloud Text-to-Motion API presets:**
     - Any REST/WS provider (e.g., Uthana-style or custom hosted endpoint) with user-supplied endpoint + API key.
   - **Cache-First Reuse & API-Cost Guardrails (IndexedDB):**
     - **Normalized exact key:** `(normalizedPrompt, bucketedDuration, provider, model)` — duration bucketed to `0.5s` increments so near-identical requests reuse cached clips.
     - **Tag / alias reuse before API calls:** checks built-in, imported, and cached clips by canonical action/tags before hitting any external API or local GPU sidecar.
     - **In-flight deduplication:** concurrent requests for the same normalized key share one pending promise.
     - **Replay guarantee:** replaying a saved scene always loads from IndexedDB (zero redundant API/GPU calls).
     - **Cache management:** inspect count/size, **promote/tag** favorite generated clips into the permanent User Library, **export** as `.vrma`, or clear unpinned cache entries.
3. **Built-In RP Animation Library** *(works richly out of the box with zero GPU or API setup)*
   - Covers core everyday & roleplay actions right away using Limelight's existing controllers and starter clips (`BuiltInClipFactory.ts` + procedural/IK libraries):
     - **Locomotion & spatial:** idle, walk toward/away, turn, wave, look at, bow/lean in, step back.
     - **Postures & transitions:** standing, crouching, kneeling (3-phase staggered half-kneel), sitting (nose-over-toes), prone, supine, side-lying.
     - **Intimate & social contacts:** hand-holding, handshake, hug, kiss (lips/cheek/forehead/neck/hand), caress face, pat head, hand on shoulder, chin lift, forehead touch, shoulder drape, whisper.
     - **Object manipulation:** pick up, lift/carry, drink/sip (with vessel tilt & upright return), place on surface, reach/pass, kick ball.
4. **Generic Procedural Fallback**
   - When an action isn't in the built-in library, imported packs, or configured API/local GPU provider, blends the closest base pose + gaze + breathing + emotion + Tier 3 constraints so nothing ever freezes or breaks.

### Dev-Time Library Bootstrapping (Offline Clip Generation)
During development, text-to-animation APIs and local GPU models (`Kimodo`, `HY-Motion`, `MoMask`, etc.) can be used offline to accelerate building the **Built-In RP Animation Library** without hand-authoring every pose:
1. Generate candidate solo/expressive RP clips (e.g., idle shifts, nods/shrugs, laugh/cry/sigh, bow/curtsy, sit lounge, lean, stretch/yawn, slow dance, jog/sneak, stumble, combat strikes/blocks/dodges) via a dev-only batch script.
2. Convert/retarget to lightweight `.vrma` clips so users get zero-latency, zero-GPU, zero-API-cost motion out of the box.
3. Screen and polish every clip through [animation_inspection_criteria.md](file:///d:/Programming/limelight/docs/animation_inspection_criteria.md) (v3) (`knee/elbow hinges`, `floor grounding`, `foot locking`, `velocity smoothness`) plus visual review before bundling.
4. Keep **solo/expressive base clips** cleanly separated from **Tier 3 overlays** (exact two-person contacts, prop grips/tilts, height-disparity compensation, and collisions).
5. **License & redistribution compliance:** verify each model/API used during development permits redistributing generated animation assets with Limelight.
   - **Code vs. asset split:** keep Limelight's source code under its standard open-source license, and place API-generated clips in a dedicated folder (e.g., `assets/motions/`) with a separate `LICENSE-ASSETS.md` instead of bundling them under unrestricted MIT / Apache-2.0 / CC0.
   - **Uthana Terms of Use (v2.0.0, effective Nov 9, 2026):**
     - **Paid account required:** only generate bundled clips under a paying account (at least one credit purchase/subscription). Paying status grants ownership/distribution rights (including animation packs) and removes the attribution requirement, retroactively covering earlier free-credit outputs on the same account. Free-only accounts require attribution (*"Animation generated with Uthana (uthana.com)"*) and do not transfer full output rights.
     - **No competing model training:** outputs may **not** be used to develop, train, fine-tune, or distill competing animation-generation, motion-generation, or motion-extraction models without a separate written agreement.
     - **No AI-training dataset redistribution:** outputs may **not** be sold, licensed, or distributed as AI-training datasets without a separate written agreement.
     - **Mandatory pass-through clause:** `LICENSE-ASSETS.md` must require downstream recipients to honor the same no-competing-training and no-dataset-redistribution restrictions.
     - *(Optional alternative: use open-weights models whose licenses permit unrestricted redistribution if pure MIT/CC0 clips are required.)*

---

## Tier 3 — Biomechanics, Surface Contact & Collision/Physics Layer
Runs deterministically **on top of** any Tier 2 base motion (imported, API-generated, built-in, or procedural):

- **Rig Calibration (`RigFrame.ts`):** per-rig rest pose, probed joint-axis signs (VRM 0.x / 1.0 / custom GLBs), bone lengths, palm offset, angular velocity caps.
- **Weight Distribution & Posture (`BodyPostureController.ts`):** multi-phase transitions (half-kneel → weight shift → double-kneel, nose-over-toes sit-to-stand), flat kneeling insteps, CoM-over-support-polygon balance.
- **Signed Surface Contact (`ContactInteractionEngine.ts`, `ObjectInteractionEngine.ts`):**
  - Body-to-body outer-surface contact `[0, 25 mm]` (zero hover, zero clipping), `hug + kiss` mid-back placement, bilateral asymmetry, gaze-leads-action anticipation.
  - Body-part-to-object outer-surface contact `[0, 25 mm]`, support-surface grounding, vessel drink/pour tilt & upright return, rear-surface strike impulses.
- **Collision Detection, Physics Response & Debug Rendering (`CollisionPhysicsEngine` — Phase B):**
  - **Auto-fitted capsule/sphere proxy rig** per actor from live `RigFrame` bone lengths (head, chest, pelvis, upper/lower arms, hands, thighs, shins, feet) plus prop/furniture/wall colliders.
  - **Solid separation & sliding** so bodies, limbs, props, and walls never pass through each other.
  - **Impact detection & physical reaction:** relative contact velocity × normal → impulse magnitude; damped spring-damper recoil on struck segments/spine/hips, momentum-coupled stagger/step-back (checked against `CoM`/support polygon), optional brief hit-stop (`30–60 ms`) for strikes, and prop knock-over/deflection.
  - **Toggleable wireframe collision renderer:** displays capsules, contact points, and normals in gauntlets and dev staging.
  - *(Optional future adapter)* **Rapier WASM** rigid-body / active-ragdoll plugin kept outside the default bundle.
- **Safety & Life Signs:** `YXZ` elbow hinge clamping, one-way knee hinges, ROM limits, self-collision capsule guards, floor grounding (`y = 0`), foot locking, lip-sync, independent blinking, and gaze.

---

## Phased Implementation Roadmap
- **Phase A — Unified Tier 2 Registry:** Extend `MotionProvider.ts` with user-imported `.vrma` / `.bvh` / `.glb` storage, **configurable external text-to-animation API connector** (REST/WS + polling + IndexedDB prompt cache), and UI panel for managing clips & API connections.
- **Phase B — `CollisionPhysicsEngine` + Debug Renderer + Combat Gauntlet:** Auto-fitted actor/prop capsules, solid separation, impact/recoil spring-dampers, wireframe overlay, and a new combat/impact gauntlet suite (punch/block, shove/stagger, shoulder bump, prop clash, wall slide).
- **Phase C — Live Pipeline Wiring:** Connect Tier 1 (`DirectorService` / `CutsceneRunner`), Tier 2 (registry + API/imports), and Tier 3 (all biomechanics/contact/collision controllers) cleanly inside `LimelightController.ts` and `frontend.ts`.
