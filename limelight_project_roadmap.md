# Project Roadmap: Limelight (`lumiverse-limelight`)

**Based on:** Limelight PRD v1.3 (Anime / VRM Architecture via `@pixiv/three-vrm`)  
**Target:** Lumiverse Spindle Extension (Desktop & Mobile Web)  
**Core Strategy:** Parallel software and lean 3D asset tracks, prioritizing **Tier 2 Custom `.vrm` / `.glb` + Core MToon Stage** first so the runtime engine is testable early without waiting on the full Quick Cast asset pack.

---

## Guiding Milestones & Guardrails

* **Zero Idle GPU:** On-demand render loop sleeps whenever paused, idle, or stationary.
* **Anime / VRM Pipeline (No Feature Reduction):** Use `@pixiv/three-vrm` (`VRMLoaderPlugin`) and **MToon cel-shading** across characters and modular wardrobe while preserving all physical contact, Posture Adaptation, wardrobe, room template, water/wetness, and `custom_voice` features.
* **Mobile VRAM Budget:** Keep active runtime under **150–200 MB VRAM** and **< 100 draw calls/frame** via Draco, WebP/KTX2, CPU-baked `bodyMorphs`, separated ARKit 52 / VRM Head mesh, and preset-gated VRM SpringBones (`High`/`Ultra` on, `Lite` off).
* **Full Narrative Fidelity:** No artificial time caps per scene; dialogue beats follow `custom_voice` audio duration, and action beats play at natural clip length.
* **Explicit Cleanup:** Every scene swap, outfit swap, or idle unload must call `VRMUtils.deepDispose(vrm.scene)` (or traverse removed subtrees) and `.dispose()` geometries, materials, MToon shaders, textures, and PMREM targets.

---

## Phase 1: Foundation, Three.js Stage & Audio Bridge

**Goal:** A working Lumiverse Spindle extension that mounts an on-demand Three.js stage, loads a normalized custom `.glb` actor, plays synced `custom_voice` dialogue with RMS lip-sync, and exposes the slim playback widget and camera controls.

### 1.1 `WanderingMonk8/custom_voice` Event Bridge
- [ ] Add `skipNarrator: boolean` and `manualSegmentAdvance: boolean` options to `custom_voice:play-message`.
- [ ] Add `custom_voice:play-segment` listener (`{ messageId, index }`) so Limelight can hold audio during fade-to-black scene transitions.
- [ ] Emit `custom_voice:cast-updated` (`{ chatId, cast }`) and `custom_voice:playback-plan` (`{ messageId, segments }`) over `ctx.events`.
- [ ] Emit `custom_voice:segment-start` (`{ messageId, index, speaker, emotion, durationMs }`) and `custom_voice:playback-end`.
- [ ] Attach Web Audio `AnalyserNode` to emit throttled `custom_voice:audio-frame` (`{ speaker, rms }` at 20–30 Hz).

### 1.2 Extension Scaffolding & On-Demand Stage
- [ ] Initialize Spindle extension repo (`spindle.json`, `package.json`, TypeScript + Vite/bundler setup, `limelight:*` event namespace).
- [ ] Build `StageRenderer` (Three.js WebGL 2 / WebGPU fallback) with `wake()` / `sleep()` on-demand loop and explicit `.dispose()` subtree helper.
- [ ] Implement the 4 graphical presets (`Lite`, `Balanced`, `High`, `Ultra`) controlling DPR, FPS cap, shadow map size/mode, AA, and backdrop mode.
- [ ] Add `ShadowMaterial` shadow-catcher floor at `y = 0`.

### 1.3 Camera System (`yomotsu/camera-controls`)
- [ ] Build `CameraController` wrapping `camera-controls` with `wake` / `sleep` hooks wired directly to `StageRenderer`.
- [ ] Implement bone-relative framing presets (`wide`, `medium_two_shot`, `closeup`, `over_shoulder`, `low_angle`, `high_angle`) and motion presets (`slow_dolly_in`, `slow_orbit`, `truck_pan`, `handheld_subtle`).
- [ ] Implement the 3-tier override hierarchy: **Auto-Directed (Default)** → **Preset Override** → **Free Movement** (instant yield on drag/zoom/pan with floor and room bounds).
- [ ] Add **Pin Camera** and **Save Angle** persistence.

### 1.4 Tier 2 Custom `.vrm` / `.glb` Normalizer (`@pixiv/three-vrm`)
- [x] Install `@pixiv/three-vrm` and register `VRMLoaderPlugin` on Three.js `GLTFLoader`.
- [x] Build `ActorNormalizer` to scale and ground any imported `.vrm` / `.glb` to `y = 0` at `heightMeters` via `THREE.Box3().setFromObject(model, true)`.
- [x] Call `VRMUtils.rotateVRM0(vrm)` for VRM 0.x assets so all actors face `+Z` consistently.
- [x] Map VRM humanoid bones (`vrm.humanoid.getNormalizedBoneNode`) plus Mixamo (`mixamorig:*`) and standard aliases to the canonical skeleton while preserving all secondary/physics bones and anatomical sub-meshes.
- [x] Map `vrm.expressionManager` + ARKit/VRM blendshapes to standard channels with `Jaw` bone fallback for RMS lip-sync.
- [ ] Gate `vrm.update(delta)` / `vrm.springBoneManager` updates strictly by preset (`High` / `Ultra` on, `Lite` off) and verify `VRMUtils.deepDispose(vrm.scene)` on unload.
- [x] Support `.vrm` / `.glb` file picker and drag-and-drop upload in the stage widget.
- [ ] Support per-character wardrobe sub-mesh tagging and off-screen `.vrm`/`.glb` variant hot-swapping.

### 1.5 Slim Playback Widget (UI)
- [ ] Build resting state overlay (centered **Play Scene** button + conditional top chapter pills).
- [ ] Build auto-hiding 5-control bottom bar: **Play/Pause/Replay**, **Dynamic Beat Progress Bar**, **Audio/Silent Toggle**, **Expand/Pop-out**, and **Overflow (`⋯`)**.
- [ ] Build contextual top pill (`Auto Camera: Paused · Resume`) visible only in Free Movement.
- [ ] Build **Overflow (`⋯`)** menu (Camera presets, Re-direct, Cast & Wardrobe, Snapshot PNG export, Graphics presets, Performance HUD).

**Phase 1 Exit Criteria:** User can load a custom `.glb` into Lumiverse, click Play on a message, hear `custom_voice` dialogue (skipping narration), see jaw/morph lip-sync, orbit freely with zero idle GPU cost, and export a PNG snapshot.

---

## Phase 2: Multi-Scene Director, Continuity, Spaces & Expressions

**Goal:** Turn raw RP messages into multi-scene cutscenes with persistent physical locations, cross-message continuity, and expressive ARKit 52 micro-expressions.

### 2.1 Multi-Scene LLM Director & Parallel Pipeline
- [ ] Define TypeScript/Zod schemas for the Director beat sheet (`scenes[]` → `beats[]`, `locationId`, `continuity`, `camera`, `actors`, `micros`, `propsPatch`, `undress`, `interaction`).
- [ ] Implement parallel execution of the Director LLM pass and `custom_voice` attribution to minimize turn-to-playback latency.
- [ ] Implement `CutsceneRunner` to step through multi-scene beat sheets, syncing dialogue beats to `custom_voice:segment-start` / completion and action beats to natural clip durations.
- [ ] Add `0.4s` CSS fade-to-black transitions between `new_location` / `revisit` scene swaps.

### 2.2 Continuity (`StageState`) & Persistent `LocationRegistry`
- [ ] Implement `StageState` cache keyed by `(messageId, swipeId)` tracking `locationId`, `lighting`, `propsState`, `propsPatch`, and per-actor state (`outfit`, `visibleLayers`, `wetness`, `soapiness`, `anchor`, `endPose`, `endExpression`, `heldProp`, `pinned`).
- [ ] Build `LocationRegistry` persisting `LocationManifest` records per chat with 3-state resolution (`continue`, `revisit`, `new_location`).
- [ ] Implement **Mode B (Pre-Authored 3D Room Templates)** loader: mount room shell, apply wall/floor material tints, and populate named prop slots (`seating_main`, `table_center`, `bed_center`, etc.) with actor anchors.
- [ ] Support incremental `propsPatch` deltas (`add`, `move`, `remove`) stored in `StageState`.

### 2.3 Animation & 3-Layer `ExpressionMixer` (`vrm.expressionManager` + ARKit 52)
- [ ] Build 4-layer animation mixer (`THREE.AnimationMixer`: Base Posture, Additive Upper-Body Gestures, Facial Layer, Procedural breathing/look-at).
- [x] Map `custom_voice`'s 24 emotions + common RP moods to weighted base expression recipes (`vrm.expressionManager` presets `happy`, `angry`, `sad`, `relaxed`, `surprised` + individual morphs).
- [x] Implement transient **Micro-Expression Impulses** (`flash_surprise`, `jaw_clench`, `lip_bite`, `gaze_avert`, `nose_scrunch`, `brow_twitch`, `tight_smile`) with asymmetric attack/hold/decay envelopes and graceful fallback to VRM built-in expressions (`blinkLeft`, `blinkRight`, `lookLeft`, `lookRight`, `aa`, `ih`, `ou`, `ee`, `oh`).
- [ ] Wire `vrm.lookAt` for natural eye saccades and partner gaze tracking alongside `custom_voice` RMS lip-sync (`aa` + subtle `ih`/`ou` vowel variation).

**Phase 2 Exit Criteria:** Multi-scene RP messages automatically resolve locations, remember outfits/positions across turns and swipes, play full-length dialogue and narration beats, and display timed micro-expressions on both speakers and listeners.

---

## Phase 3: Quick Cast, CPU-Baked Morphs, Modular Wardrobe & Async Backdrops

**Goal:** Enable zero-friction casting from character/persona avatars and descriptions, modular tintable clothing with animated undressing, and asynchronous AI backdrops.

### 3.1 Quick Cast Parametric Actor Assembly
- [ ] Implement **CPU-Baked `bodyMorphs`** loader: apply morph weights to vertex positions on the CPU once at load time for both the Body mesh and equipped garments, then strip morph attributes before GPU upload.
- [ ] Wire separated **Head mesh** (ARKit 52) + **Body mesh** (anatomical sub-mesh occlusion) + `Head`-bone-parented **Hair** (`mat_hair`).
- [ ] Implement 12–16 named body presets + individual fine-tune morph sliders and `heightMeters` scaling.

### 3.2 Multi-Character Vision-to-VRM Assembler, `ReferenceOverlay` & Confirm Cast Modal
- [x] Update Auto-Cast scanner schema to output an anime recipe: `palette` (`skinHex`, `blushHex`, `lipHex`, `irisPrimaryHex`, `irisHighlightHex`, `hairBaseHex`, `hairSheenHex`), `proportions` (`baseMesh`, `bodyPreset`, `bodyMorphs`, `heightMeters`), and `modularPicks` (`hair`, `eyeStyle`, `browStyle`, starter `wardrobe`).
- [x] Implement per-character **Reference Gallery** (`limelight_ref_{actorId}_{index}`) defaulting to primary avatar (`card_avatar` / `persona_avatar` for `actorId: "user"`) + accepting additional uploaded reference images per `actorId`, passed together into multi-image Auto-Cast scans.
- [x] Implement **2D Canvas Anime Texture Synthesis**: layer base skin + soft cheek blush + lip tint (`mat_skin`) and layered iris base + highlight + pupil tint (`mat_eyes`), cached as `512px–1024px` WebP `CanvasTexture`s keyed by `actorId`.
- [x] Build **Multi-Character Confirm Cast Modal** with Cast Switcher tabs, MToon 3D turntable preview, dressed ↔ underwear toggle, palette swatches, hair swap, reference gallery controls (`Add Reference`, `Remove`, `Re-scan with References`), collapsed Fine-Tune Proportions accordion, and `Confirm & Save` / `Reset to Scan` / `Import Custom .vrm / .glb`.
- [ ] Add **Automated `Scan Card` Import & Guided Character Creation Steps**: one-click scan extracting **all named characters** and **avatar images** from the active card/persona (reusing `custom_voice` cast when available) → import extra reference images → Vision + description auto-recipe → **Skyrim-style slider customization** (body morphs, face-sculpting shape keys on split Head mesh, makeup/scars/tattoos/heterochromia on 2D Canvas, hair/accessories, wardrobe) alongside the click-through `ReferenceOverlay`.
- [x] Build in-app **`ReferenceOverlay`** over the turntable canvas (UI-only, excluded from snapshots): thumbnail switcher, **Lock / Unlock** click-through (`pointer-events: none`), opacity (`10%–100%`, default `40%`), drag/wheel-zoom/rotate/flip H/V/reset/show-hide, per-image transform memory, and objectURL revocation on close.

### 3.3 Modular `WardrobeManager` (Skyrim/Sims-Style Customization) & Cloth Physics
- [ ] Implement **two-track compatibility**: external `.glb` garment mounting/swapping on canonical base templates (transferred CPU-baked `bodyMorphs`, skin-occlusion masks, and fit morphs `under_jacket` / `tucked_in_boot` / `tucked_in_pants`), alongside sub-mesh slot toggling & per-character `.vrm` outfit variants for arbitrary imported `.vrm` avatars.
- [ ] Implement **3-channel mask tinting** (`primary`, `accent`, `trim/hardware`) with MToon shade/rim tuning, **2D Canvas pattern/decal overlays** (stripes, plaid, lace, camo, denim weave, fishnet, leather grain, logos), and expanded fabric finishes (`Cotton`, `Denim`, `Silk`, `Leather`, `Nylon`, metallic, latex, sheer lace).
- [ ] Add **`accessories` slot** (gloves, hat, glasses, scarf, belt, bag, jewelry, horns/ears/tail/wings) and **garment state toggles** (open/zipped, rolled sleeves, unbuttoned, straps down) on hero garments.
- [ ] Implement `legwear` sheer/opacity slider (`0.2–1.0`) and standalone legging occlusion.
- [ ] Implement `shoes` heel grounding (`heelHeightMeters` composed cleanly with `BodyPostureController` floor plane + `footPitchDeg` ankle arch) and `in_shoe` / `tucked_in_boot` occlusion.
- [ ] Implement **v1.0 Animated Undressing**: play reusable reach/pull clips, hide/dissolve garment at `0.70–0.80` arm-occlusion peak, update `StageState.visibleLayers`, and spawn color/pattern-matched `clothes_pile.glb` / `shoes_pair.glb` via `propsPatch`.
- [ ] Implement **preset-gated cloth simulation**: `Lite` off, `Balanced` lightweight VRM SpringBones, **`High` / `Ultra`** VRM SpringBones + capsule-collided Verlet/PBD cloth panels for skirts, coats, capes, and scarves (colliding with `CollisionPhysicsEngine` actor capsules).

### 3.4 Mode A: Async AI Backdrops
- [ ] Implement `GroundedSkybox` (360° equirectangular) and 2D flat backdrop (`Lite` mode) generation via Lumiverse Image-Gen with empty-environment guardrails and `locationId` WebP caching.
- [ ] Implement non-blocking playback: start immediately on a matching room template or neutral/previous backdrop if Image-Gen is pending, and cross-fade once ready.

**Phase 3 Exit Criteria:** New characters and the user's persona auto-cast from avatars/descriptions, confirm in the 3D turntable, wear mix-and-match tinted clothes (including legwear and heels), undress smoothly on cue, and render in cached 3D rooms or AI backdrops.

---

## Phase 4: Physical Contact, Water/Wetness & Mobile Polish

**Goal:** Deliver full actor-to-actor physical interaction preserving true heights, water/liquid effects, privacy controls, and mobile VRAM hardening.

### 4.1 `PairedInteractionController` & Procedural Posture Adaptation
- [ ] Implement synchronized paired clips on shared `PairAnchor` nodes with locked timeline clock and `pace` (`timeScale`) control.
- [ ] Implement **Procedural Posture Adaptation** (preserving true `heightMeters` without scaling):
  - [ ] Distributed additive spine/neck pitch (`Spine`, `Spine1`, `Chest`, `Neck`, `Head`) clamped to ~25°–30°.
  - [ ] Overflow `Hips` drop + **2-Bone Leg IK** (or tiptoe ankle pitch) for large standing height gaps.
  - [ ] Contact-root socket alignment (`pelvis_contact`, `mouth_contact`, `chest_contact`) + **2-Bone Limb IK** for hands, forearms, knees, and feet.
  - [ ] Damped `Head` / `Eyes` aim constraints toward partner sockets.
- [ ] Implement anatomical bone-chain aim constraints and per-frame proximity-driven corrective morph targets.
- [ ] Wire preset-gated VRM SpringBones (`vrm.springBoneManager?.update(delta)` on `High` / `Ultra` presets only; disabled on `Lite`).
- [ ] Support partner-assisted undressing via `PairAnchor` + 2-Bone IK.

### 4.2 `WaterAndWetnessSystem` (MToon-Aware)
- [ ] Adapt `mat_skin`, `mat_hair`, and `mat_clothes` wetness/soapiness parameters to drive **MToon specular/matcap intensity and sheen overlays** without breaking cel-shading (plus PBR roughness/clearcoat fallback for non-toon materials).
- [ ] Tune anime-friendly lighting rig (soft directional key light, balanced `HemisphereLight`, subtle rim light) for clean cel-shaded faces and grounded floor shadows.
- [ ] Implement bath/pool water-surface planes (dual-scrolling normals, ripples, optional bubble layer).
- [ ] Implement `THREE.InstancedMesh` shower/faucet/rain streak emitters, rising steam billboards, and localized splash/pour bursts.
- [ ] Persist `propsState` (`running`, `filled`, `steam`, `bubbles`) and actor `wetness` / `soapiness` in `StageState`.

### 4.3 Privacy, VRAM Guard & Mobile Profiling
- [ ] Implement **Privacy / Keep Clothed** toggle in Overflow (`⋯`) menu (forces `underwear` visible and non-explicit fallback poses locally without mutating `StageState`).
- [ ] Implement configurable **Auto-Unload Idle Stage** timer to free GPU buffers for local LLMs.
- [ ] Profile on mobile WebGL (`Lite` and `Balanced` presets): verify < 150–200 MB VRAM, < 100 draw calls/frame, and zero memory leaks across 10+ consecutive scene/outfit swaps.

**Phase 4 Exit Criteria:** Two actors of different heights interact naturally across standing, seated, and reclining/intimate poses; baths and showers persist wetness/steam; mobile stays within VRAM/FPS budgets.

---

## Parallel Track: Lean v1.0 3D Asset Pack (Offline Authoring)

*Authoring these assets in VRoid Studio (`VRoid-Reference-Overlay`) → Blender runs in parallel with Phases 1–3 so code is never blocked.*

- [ ] **Base Templates (1–2 for v1.0):** `fem_base.vrm`, `masc_base.vrm` (VRoid Studio sculpt + Blender pass for split ARKit 52 / VRM Head + anatomically complete Body with CPU-bakeable `bodyMorphs` and canonical skeleton).
- [ ] **Raw VRoid Test Character:** Exported via VRoid Studio + `VRoid-Reference-Overlay` for immediate runtime testing (MToon cel-shading, no dark hair-card alpha halos, `y = 0` grounding, lip-sync, SpringBones).
- [ ] **Hair Pack (4–6 starter styles):** Short, medium, long wavy, ponytail, buzz/cropped (`mat_hair` tintable).
- [ ] **Modular Wardrobe (5–6 core garments + basics):** T-shirt/top, jacket/outerwear, jeans/pants, skirt/shorts, dress, underwear set, basic socks/stockings/leggings, sneakers, heels/boots (all with transferred body morphs and grayscale 2-channel tint textures).
- [ ] **Pre-Authored 3D Room Templates (4–6 rooms):** `apartment_living`, `bedroom_modern`, `cafe_corner`, `bathroom_tile` (with bathtub/shower sockets), plus `clothes_pile.glb` and `shoes_pair.glb` drop props.
- [ ] **Animation Library (v1.0 Starter):** 10–15 core single-actor clips (idle, sit, talk, walk, gesture), 4–6 undressing clips, and 3–5 paired contact/embrace clips.

---

## Post-v1.0 Backlog (Future Enhancements)

* **Multi-Stage Sequential Undressing Morphs:** Add `bunch` → `lift` → `off` shape-key chains to hero garments for close-up undressing shots.
* **Expanded Asset Packs:** Add `neutral_base.glb`, full 20–25 garment wardrobe, additional 3D room templates (`office_desk`, `bar_lounge`, outdoor patios), and expanded paired interaction library.
* **Cross-Chat Location Library:** Allow exporting and reusing saved `LocationManifest` blueprints across different chats with the same character card.
* **Optional Remote GPU Frame/Video Streaming:** Explore offloading full 3D rendering (path-traced lighting, dense rooms, heavy cloth/hair simulation) to a remote GPU via WebRTC/MJPEG for thin/mobile devices.

---

## Hybrid Motion, Surface Contact & Collision Milestones (`v0.9.x+`)

**Reference Docs:** [hybrid_motion_architecture.md](file:///d:/Programming/limelight/docs/hybrid_motion_architecture.md) · [animation_inspection_criteria.md](file:///d:/Programming/limelight/docs/animation_inspection_criteria.md) (v3)

### Completed Foundation (`v0.9.0`–`v0.9.6`)
- [x] **Architecture & v3 Rubric:** Documented 3-tier hybrid architecture and biomechanical/surface-contact inspection criteria (`P0 7/7 | P1 8/8` gate passing across 23+ fresh scenarios).
- [x] **Tier 3 Core Engines:** Implemented `RigFrame.ts` (per-rig axis probing + energy caps), `BodyPostureController.ts` (3-phase staggered half-kneel, nose-over-toes sit-to-stand, flat insteps, CoM/support-polygon checks), `ContactInteractionEngine.ts` (signed outer-surface contact, `hug + kiss` mid-back placement, release ramp, bilateral asymmetry, gaze-leads-action), `ObjectInteractionEngine.ts` (outer-surface grip, `SupportSurface` placement, vessel drink/pour tilt & upright return, rear-surface kick), `SpatialChoreographyEngine.ts` (`skipArms` ownership), and `YXZ` elbow hinge clamping in `ProceduralPoseController.ts`.
- [x] **Initial `.vrma` & Provider Scaffolding:** Installed `@pixiv/three-vrm-animation` and created `VrmaLoader.ts`, `MotionPlayer.ts`, `MotionProvider.ts` (`LibraryMotionProvider`, `SidecarTextToMotionProvider`, `HybridMotionProvider`), and `BuiltInClipFactory.ts`.

### Phase A — Unified Tier 2 Registry, Imports & External Providers
- [ ] Extend `MotionProvider` with user-imported **`.vrma`**, **`.bvh`**, and **retargeted `.glb`/Mixamo** clip storage in IndexedDB (editable tags, `energyClass`, `loop`, `rootMotion` metadata), plus a canonical **`ActorRig` retargeter** for non-VRM `.glb` models (e.g., Humanoit exports).
- [ ] Add **local GPU sidecar & remote GPU notebook presets** (`/health` check, quick rotating tunnel URL update for **Kaggle / Colab / RunPod**, silent fallback when offline): **Kimodo / `kimodo.cpp`**, **HY-Motion 1.0**, **MoMask**, **MotionLCM**, and **MDM**.
- [ ] Add **configurable cloud text-to-animation API connector** (REST/WebSocket URL, API key/auth header, model/preset ID, output format adapter, async job polling) + **cache-first IndexedDB store** (`normalizedPrompt + 0.5s bucketedDuration + provider + model`, tag/alias reuse before API calls, in-flight deduplication, replay-from-cache guarantee, promote/export `.vrma`, clear unpinned entries).
- [ ] Add UI management panel for importing/tagging clips and configuring local GPU or cloud API providers.
- [ ] **Dev-Time Library Expansion:** Build a dev-only batch script to generate, screen via the v3 gauntlet, license-verify, and bundle reusable solo/expressive `.vrma` clips into the Built-In RP Animation Library.

### Phase B — `CollisionPhysicsEngine`, Wireframe Renderer & Combat Gauntlet
- [ ] Build auto-fitted **capsule/sphere collider proxy rig** per actor from live `RigFrame` bone lengths plus prop/furniture/wall colliders.
- [ ] Implement solid separation & sliding, impact velocity × normal detection, damped spring-damper hit recoil, momentum-coupled stagger/step-back (tied to `CoM`/support polygon), optional brief hit-stop (`30–60 ms`), and prop deflection/knock-over.
- [ ] Add toggleable **wireframe collision debug renderer** (capsules, contact points, normals) for gauntlets and dev staging.
- [ ] Create a **combat/impact gauntlet suite** (punch/block, shove/stagger, shoulder bump, prop clash, wall slide) and iterate until passing v3 criteria.
- [ ] *(Optional future adapter)* **Rapier WASM** plugin for full rigid-body debris / active ragdoll (kept outside default bundle).

### Phase B2 — Procedural 3D Rooms, Prop Library & Custom Environment Imports
- [ ] Implement the **5-tier environment ladder** (`2D flat` → `360° GroundedSkybox` → **Procedural 3D Room** → `Authored 3D Room Template` → `User-Imported .glb Scene`).
- [ ] Build the **`RoomRecipe` deterministic Three.js solver**: parametric shell (`rectangle`, `L_shape`, `corridor`, `nook`), materials/tints, openings (doors/windows/archways), relational furniture placement with 2D AABB footprint & doorway-clearance checks, `{ roomRecipe, seed }` persistence in `LocationRegistry`, and auto-emitted `roomBounds`, `Collider[]`, `SupportSurface[]`, and `anchors[]`.
- [ ] Build the **3D Props Library** (IndexedDB): starter tintable pack (handhelds, furniture/surfaces, continuity/physics drops), **user-imported `.glb` props** (tags, normalized scale, `graspable` / `supportSurface` / `physicsDynamic` flags), **user-imported `.glb` environments**, and stylized primitive fallback for unknown props.
- [ ] Add **external 3D prop download & optional Text-to-3D connectors** (cache-first IndexedDB, auto-scaled to meters): **Poly Haven** (CC0, no key), **Poly Pizza** (free API key, native low-poly `.glb`), **Sketchfab Download API** (OAuth), and optional **Meshy / Tripo AI / Hyper3D Rodin** (direct or via Fal.ai / Replicate).
- [ ] Feed generated/imported `SupportSurface[]` → `ObjectInteractionEngine`, `Collider[]` → `CollisionPhysicsEngine` & `CameraController` wall bounds, and named anchors → Director LLM.

### Phase C — Live Pipeline Wiring, Short-Film Mode & Polish
- [ ] Wire Tier 1 (`DirectorService` / `CutsceneRunner`), Tier 2 (unified `MotionProvider` registry), and Tier 3 (`BodyPostureController`, `ContactInteractionEngine`, `ObjectInteractionEngine`, `SpatialChoreographyEngine`, `CollisionPhysicsEngine`) end-to-end into `LimelightController.ts` and `frontend.ts`.
- [ ] Implement **Short-Film / Multi-Message Lookback Mode**: `lookbackMessages` (`1` default, `2–N` reel) + `includeUserMessages` toggle, per-message sequential directing with running `StageState` continuity, chained cached `custom_voice` playback (silent fallback for unvoiced user messages), chapter-pill message jump/scrub markers, and zero-cost cached replay.
- [ ] Implement **Action-Synced SFX Pipeline** ([custom_voice_bridge.md](file:///d:/Programming/limelight/docs/custom_voice_bridge.md)): pass `disableAutoSfx: true` to `custom_voice:play-message`, emit velocity/material-scaled `custom_voice:play-sfx` directly from rendered footsteps, object landings/strikes, cloth rustles, and `CollisionPhysicsEngine` impacts (with subtle pitch variation & screen-space stereo pan), and swap `custom_voice:set-ambience` on location transitions.
- [ ] Resolve remaining gauntlet polish items: trail-leg-first half-kneel clearance near partners, deeper crouch for floor-level pickups (`y < 0.05m`), and smooth `walkBlend` deceleration on walk-halt frames.
