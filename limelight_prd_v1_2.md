# Product Requirements Document: Limelight (v1.3 — Anime / VRM Architecture)

**Project:** Limelight (`limelight` / `lumiverse-limelight`)  
**Platform:** Lumiverse Frontend (Spindle Extension — Desktop & Mobile Web)  
**Core Stack:** Three.js (WebGL 2 / WebGPU fallback), `@pixiv/three-vrm` (VRM 0.x & 1.0, MToon cel-shading), TypeScript, HTML5 Canvas, `yomotsu/camera-controls`  
**Key Integrations:** `WanderingMonk8/custom_voice` (Audio & Attribution Bridge), Lumiverse Decision LLM & Image Generation Connections, VRoid Studio (`VRoid-Reference-Overlay`) / Blender (Offline Authoring; MPFB2 / Humanoit optional legacy)  
**Namespaces:** Events `limelight:*` (listens to `custom_voice:*`) | Assets `limelight_tex_*`, `limelight_ref_*`, `limelight_backdrop_*`

> [!NOTE]
> **Tech Switch Notice (v1.3):** Limelight has pivoted from realistic WebGL PBR characters (Humanoit) to an **anime / VRM visual pipeline** powered by `@pixiv/three-vrm` and **MToon cel-shading** to eliminate the uncanny valley and simplify mobile shaders. This is a **visual, rig, and casting pipeline switch—NOT a feature reduction**. All wardrobe, physical contact, Posture Adaptation, `LocationRegistry`, water/wetness, and `custom_voice` systems remain unchanged in scope.

---

## 1. Executive Summary & Vision

**Limelight** is a Lumiverse Spindle extension that turns text-based roleplay messages into directed 3D cutscenes. Rather than running a heavy, always-on 3D engine or embedding a desktop-only character editor, Limelight separates **offline character authoring** from **on-demand runtime playback**.

Version 1.3 hardens the architecture for solo-developer execution and mobile WebGL budgets with an **anime / VRM visual pipeline** while prioritizing **full narrative fidelity** over artificial time limits:
* **Zero-Friction Casting (Vision-to-VRM Assembler):** Automatically scans character/persona avatars and descriptions to assemble anatomically complete, parametric VRM actors (with CPU-baked body morphs and a separated ARKit 52 / VRM head mesh), clean 2D Canvas-synthesized anime textures (skin/blush/lip/iris palettes—zero uncanny photo projection), and a modular, color-customizable cel-shaded wardrobe—followed by a fast 3D confirmation step.
* **Full Custom Support:** Imports rigged `.vrm` (VRM 0.x & 1.0 via `VRMLoaderPlugin`) and `.glb` models (VRoid Studio, Blender) with non-destructive normalization, native MToon shading, and per-character wardrobes.
* **Persistent Physical Spaces:** Detects and saves locations in a persistent registry—using either 360°/2D AI backdrops with foreground anchors or pre-authored 3D room templates with named prop slots—and reloads them identically whenever the story returns.
* **Expressive, Interactive Storytelling:** Tracks scene continuity across messages, translates narration into timed ARKit 52 micro-expressions, supports synchronized actor-to-actor physical contact with **Procedural Posture Adaptation** (preserving true height differences without scaling), animated undressing, and water/wetness effects, and bridges directly with `custom_voice` for multi-character dialogue and lip-sync.

---

## 2. System Architecture & Separation of Concerns

| Layer | Owner | Responsibility |
| :--- | :--- | :--- |
| **Offline Authoring** | VRoid Studio (`VRoid-Reference-Overlay`) / Blender | Sculpting anime test characters in VRoid Studio; Blender pass for split Head/Body canonical base templates, CPU-bakeable `bodyMorphs`, modular cel-shaded garments, pre-authored 3D room templates, and `.vrm` / `.glb` export. |
| **Audio & Attribution** | `WanderingMonk8/custom_voice` | Character card scanning, cast/alias management, speaker attribution, emotion/vocal cue detection, dialogue-only TTS, and Web Audio RMS analysis. |
| **Scene Direction** | Lumiverse Decision LLM | Distilling RP narration and dialogue into multi-scene JSON beat sheets (`scenes[]` → `beats[]`), 3-state location resolution, room template/slot selection, continuity diffs, camera cues, physical interactions, undressing, and micro-expressions. |
| **Visual Generation** | Lumiverse Image-Gen Connection | 360°/2D empty environment backdrops (generated asynchronously to avoid blocking playback). Optional anime palette/reference assistance for Vision-to-VRM Quick Cast. |
| **Runtime Stage** | Limelight Extension | On-demand Three.js + `@pixiv/three-vrm` rendering, MToon cel-shading & anime-friendly lighting, CPU-baked body morphs, actor/wardrobe loading, Procedural Posture Adaptation + 2-Bone IK, MToon-aware water/wetness shaders, 3-layer `vrm.expressionManager` mixing, `camera-controls` hierarchy, fade transitions, and `VRMUtils.deepDispose()` cleanup. |

---

## 3. Functional Requirements

### 3.1 Two-Tier Actor System
Both tiers resolve to a unified runtime `ActorRig` interface so animations, prop sockets, camera framing, and lip-sync work identically regardless of model source.

#### Tier 1: Quick Cast (Anatomically Complete Parametric VRM Templates + Vision-to-VRM Assembler)
* **Split Head / Body Mesh Architecture (Mobile VRAM Optimization):**
  * Base templates (`fem_base.vrm`, `masc_base.vrm`, `neutral_base.vrm`; **v1.0 ships 1–2 core templates**) use a seamless UV/normal boundary between a **separated Head mesh** (holding ARKit 52 / VRM expressions) and an **anatomically complete Body mesh** (holding body identity morphs, dedicated anatomical bone chains, and MToon runtime material slots `mat_skin`, `mat_eyes`, `mat_hair`).
  * Keeping ARKit 52 strictly on the Head mesh prevents storing 52 empty morph-target delta buffers across torso and limb vertices.
* **CPU-Baked Parametric Body Granularity:**
  * Driven by **Body Identity Morph Targets** (`build_slim`, `build_heavy`, `muscle_tone`, `shoulder_width`, `chest_size`, `waist_width`, `hip_width`, `torso_ratio`) plus bone-level `heightMeters` scaling.
  * **Load-Time CPU Bake:** When an actor is assembled, Limelight applies `bodyMorphs` to vertex positions on the CPU once and **deletes those morph attributes before uploading to the GPU**, keeping runtime VRAM and shader-compile times minimal.
  * Exposed as **12–16 curated presets** (`petite_slim`, `tall_athletic`, `curvy`, `broad_muscular`, `lanky`, `stocky`, etc.) and individual fine-tune sliders.
* **Swappable Hair & Accessories:** Parented directly to the `Head` bone (`headBone.add(hairRoot)`) with tintable MToon `mat_hair`.
* **Multi-Character Vision-to-VRM Auto-Cast (Per-Character Reference Gallery):**
  * Every character in the cast (AI characters, NPCs, and `actorId: "user"`) maintains its own persisted `references` collection keyed by `actorId`:
    * **Primary Reference (Default):** Character card avatar (`source: "card_avatar"`) or active Lumiverse persona avatar (`source: "persona_avatar"` for `actorId: "user"`, auto-updating on persona switch).
    * **Additional References:** Users can upload/attach extra reference images per character (full-body art, side/3/4 profile, outfit sheet, hair back-view), stored as compressed WebP assets (`limelight_ref_{actorId}_{index}`).
  * Auto-Cast passes **all active reference images for that character** alongside the text description to the vision-capable Lumiverse connection. Explicit text traits take priority for unseen proportions and `heightMeters`; falls back cleanly to description-only inference if vision is unavailable.
  * Outputs a structured anime recipe:
    * **`palette`:** `skinHex`, `blushHex`, `lipHex`, `irisPrimaryHex`, `irisHighlightHex`, `hairBaseHex`, `hairSheenHex`.
    * **`proportions`:** `baseMesh`, `bodyPreset`, `bodyMorphs`, `heightMeters`.
    * **`modularPicks`:** closest `hair` asset ID, `eyeStyle`, `browStyle`, and starter `wardrobe` slot recipes.
* **2D Canvas Anime Texture Synthesis (Zero Uncanny Projection):**
  * Replaces raw 2D photo projection onto 3D head UVs with clean, layered anime textures composited on an offscreen HTML5 Canvas:
    * Base skin tone + soft cheek blush + lip tint → `mat_skin` map.
    * Layered iris base + highlight + pupil tint → `mat_eyes` map.
  * Synthesized textures are cached as `512px–1024px` WebP `CanvasTexture`s keyed by `actorId`.
* **Guided 4-Step Character Creation Flow (Card Scan → Reference Images → Vision Scan → Slider Customization):**
  1. **Automated Character Import (`Scan Card` Button):** One-click scan reads the active character card (and active persona) to discover **all named characters** (primary character + supporting cast/NPCs) and automatically imports **any available avatar images** (reusing `custom_voice`'s cast roster when connected).
  2. **Import Reference Images:** Users can attach or drag-and-drop additional reference images per character (full-body art, side/3/4 profile, outfit sheet, hair back-view) into the character's `ReferenceGallery` (`limelight_ref_{actorId}_{index}`).
  3. **Vision + Description Auto-Scan (Face & Body Shape):** Passes all active references (portrait, full-body, side/3/4 profile) + text description to generate a starter **`CharacterRecipe`** estimating both **face** (face-sculpting sliders, skin/blush/lip/makeup/scars/iris/hair palette) and **body shape** (`bodyPreset`, silhouette/proportion `bodyMorphs` such as build, muscle tone, shoulder/chest/waist/hip width, torso-to-leg ratio, and `heightMeters`), plus hair/accessories and starter wardrobe.
  4. **Customize with Sliders + Click-Through `ReferenceOverlay` (Head & Full-Body):** Users fine-tune the final model directly with Skyrim-style sliders (**body shape**, **face sculpting** on the split Head mesh, **palette/makeup/scars/tattoos**, **hair & accessories**, and **modular wardrobe**) while aligning both head portraits and full-body silhouettes through the locked, click-through `ReferenceOverlay` on the 3D turntable.
* **Post-Scan Multi-Character Confirm Cast Modal & In-App `ReferenceOverlay`:**
  * Includes a **Cast Switcher** strip at the top to inspect, edit, and confirm multiple chat characters without leaving the modal.
  * Opens with an interactive, rotatable **3D MToon turntable preview** and a quick **Clothing Toggle** (dressed ↔ underwear/base).
  * **Quick Adjustments (Visible):** Body preset, height slider, **palette swatches** (`skin`, `eyes`, `blush`, `hair`), hair asset swap, clothing toggle, and per-character reference gallery (`Add Reference`, `Remove`, `Re-scan with References`).
  * **In-App `ReferenceOverlay` (Click-Through Reference Tracing):** Pure web UI floating `<img>` layered directly over the turntable `<canvas>` (never rendered into the 3D scene or PNG snapshots). Features thumbnail switching, **Lock / Unlock** click-through (`pointer-events: none`), opacity slider (`10%–100%`, default `40%`), free transform when unlocked (drag, wheel/pinch zoom, rotate, flip H/V, reset, show/hide), and **per-image transform memory** during the modal session. Revokes temporary object URLs on close.
  * **Fine-Tune Proportions (Collapsed Accordion):** Individual body and anatomical morph sliders.
  * **Actions:** `Confirm & Save` (caches synthesized WebP textures, sets `autoCast.confirmed: true`), `Reset to Scan`, or `Import Custom .vrm / .glb`.
* **Offline Base Model Authoring Route (Blender + MPFB2 Primary · Optional Photo-to-3D Note):**
  * **Primary bundled base pipeline (`fem_base`, `masc_base`, `neutral_base`):** **Blender 4.5 LTS + MPFB2 (CC0)** — bald, clean neutral skin (no baked freckles/scars/modesty bodysuit; skin details are added during character customization), seamless full-body UVs, 52 Mixamo deform bones (normalized to 4 weights/vertex), opaque solid materials, and reusable hygiene exporter (`scripts/export-mpfb-glb.py`).
  * **Optional photo-to-3D likeness route (`TENSORA 3D Studio` / `google/GNM`):** Documented as a future optional offline or local photo-to-head/character pathway. `DOGMA-Js/tensora-3d-studio` runs on CPU using **Google GNM (`Apache-2.0`)** and grants permissive rights over exported `.glb` outputs (`OUTPUT-LICENSE.md`; include MIT notice if GNM tongue mesh is present), though Studio's wrapper itself is source-available (Community License v1.1 — offline authoring or user-installed tool only, not embedded in a commercial product). Raw outputs (`88` joints, `735` morphs, baked clothing) require Blender retargeting/pruning; upstream `google/GNM` (`Apache-2.0`) is viable if an in-app open-source head fitter is ever built later.
  * **Third-party EULA boundary:** **DAZ 3D** assets cannot be bundled in open-source repos (Standard/Interactive EULA forbids public raw 3D redistribution); end-users may still import personal exports locally via Tier 2.

#### Tier 2: Full Custom `.vrm` / `.glb` Import & Per-Character Wardrobe
* **Native `@pixiv/three-vrm` Loader & Non-Destructive Normalizer:**
  * Registers `VRMLoaderPlugin` on Three.js `GLTFLoader` so `.vrm` files (both **VRM 0.x** and **VRM 1.0**) load natively alongside standard `.glb` props/rooms.
  * Automatically calls `VRMUtils.rotateVRM0(vrm)` for VRM 0.x assets so all actors face **`+Z`** consistently.
  * Scales and grounds every imported `.vrm` / `.glb` to `y = 0` at `heightMeters` via `THREE.Box3().setFromObject(vrm.scene, true)`.
  * Maps VRM humanoid bones via `vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.*)` (and Mixamo `mixamorig:*` / standard aliases for `.glb`) to the canonical skeleton (`Hips`, `Spine`, `Chest`, `Neck`, `Head`, `RightHand`, `LeftHand`) while **preserving all non-humanoid secondary/physics bones and anatomical sub-meshes**.
  * Maps `vrm.expressionManager` and ARKit blendshapes to expression/lip-sync channels, falling back to `Jaw` bone rotation if morph targets are absent.
  * Preserves native `MToonMaterial` shaders and outlines on imported VRMs.
  * **SpringBone Gating:** Calls `vrm.update(delta)` (or `vrm.springBoneManager?.update(delta)`) on **`High`** and **`Ultra`** presets; disables SpringBone updates on **`Lite`** (mobile) to protect frame rate.
  * **Cleanup:** Calls `VRMUtils.deepDispose(vrm.scene)` on actor/scene unload.
* **Wardrobe & Disrobing Support:** Supports both **sub-mesh toggling** (tagging exported clothing child meshes to slots) and **wardrobe variant swaps** (mapping outfit tags like `casual`, `formal`, `undressed` to separate `.vrm`/`.glb`s, hot-swapped off-screen with full state preservation and GPU `.dispose()` cleanup).

---

### 3.2 Modular Wardrobe, Customization, Footwear & Cloth Physics

* **Two-Track Compatibility (Honest Scope):**
  * **Canonical Quick-Cast Base Templates (`fem_base` / `masc_base`):** Full **Skyrim / Sims-style modular interchangeability** — external `.glb` garments rigged to the canonical skeleton carry transferred **body identity morph targets** (CPU-baked at load time and stripped before GPU upload), **body skin-occlusion masks** (prevents skin poking through tight clothes), and **fit morphs** (`under_jacket`, `tucked_in_boot`, `tucked_in_pants`).
  * **Arbitrary Imported `.vrm` Avatars:** Uses **sub-mesh slot toggling**, **per-character `.vrm` outfit variants**, and **material tint/wetness** (does not attempt brittle real-time auto-fitting of unrelated internet garments across mismatched skeletons).
* **Multi-Channel Tinting, Patterns & Finishes (2D Canvas Compositor):**
  * **3-Channel Mask Tinting:** `primary`, `accent`, and `trim/hardware` channels using MToon-consistent shade/rim tuning (plus PBR roughness/metalness fallback).
  * **Pattern & Decal Overlays:** Runtime 2D Canvas compositing for stripes, plaid, lace, camo, denim weave, fishnet, leather grain, and chest/back decals.
  * **Fabric Finishes:** `Cotton`, `Denim`, `Silk`, `Leather`, `Nylon`, plus metallic armor, glossy latex/vinyl, and sheer lace.
  * **Per-Garment Surface State:** Wetness/darkening, dirt/scuff masks, and optional emissive trim.
* **Mix-and-Match Slots, Sub-Slots & Accessories:**

| Slot | Examples | Layering & Occlusion Rules |
| :--- | :--- | :--- |
| **`outerwear`** | Jacket, blazer, hoodie, cardigan, coat | Sits over `top`; optionally triggers `under_jacket` shrink morph on `top`. |
| **`top`** | T-shirt, tank, button-down, sweater | Hides upper anatomical sub-meshes + masks covered torso skin. |
| **`bottom`** | Jeans, slacks, shorts, skirt | Hides lower anatomical sub-meshes + masks covered leg/hip skin. |
| **`full_body`** | Dress, jumpsuit, robe | Automatically unequips/hides `top` and `bottom` while active. |
| **`underwear`** | Briefs/boxers, bra, panties, lingerie | Base layer; stays visible if **Privacy / Keep Clothed** is enabled. |
| **`legwear`** | Socks, sheer/opaque stockings & tights, fishnets, leggings | Independent layer tucked under `bottom`/`shoes` with a `sheer`/`opacity` slider (`0.2–1.0`). Full leggings cover lower anatomical sub-meshes when worn standalone. |
| **`shoes`** | Sneakers, boots, loafers, flats, pumps/stilettos, sandals, slippers | Stores `heelHeightMeters` and `footPitchDeg` (composed cleanly with posture grounding so soles stay planted at `y = 0`). Closed shoes hide/shrink sock toes (`in_shoe`); tall boots trigger `tucked_in_boot` on pants. |
| **`accessories`** | Gloves, hat, glasses, scarf, belt, bag, jewelry, horns/ears/tail/wings | Attached to canonical bone sockets or modular slots without replacing core clothing. |

* **Garment State Toggles & Animated Undressing:**
  * **State Variants:** Optional mesh/shape-key states on hero garments (zipped/open jacket, rolled sleeves, unbuttoned top, hiked skirt, pulled-down strap/stocking).
  * **v1.0 Animated Undressing (Clip + Timed Occlusion Dissolve):** Plays reusable undressing reach/pull clips and dissolves the garment mesh at the `0.70–0.80` arm-occlusion peak.
  * **Partner-Assisted Undressing:** Uses `PairAnchor` + 2-Bone IK so Actor A's hands track garment sockets (`collar_left`, `waistband_front`, `strap_right`) on Actor B during the clip.
  * **Discarded Clothes Continuity:** Spawns a color/pattern-matched `clothes_pile.glb` or `shoes_pair.glb` near the actor's feet or nearby furniture as a `propsPatch` in `StageState`.
* **Preset-Gated Cloth & Secondary Physics:**
  * **`Lite` (Mobile):** Static/baked cloth pose (SpringBones paused).
  * **`Balanced` (Default):** Lightweight VRM SpringBones on hair, tails, and skirt/coat hems.
  * **`High` / `Ultra` (Desktop):** VRM SpringBones **plus** optional **capsule-collided secondary cloth simulation** (lightweight Verlet / position-based cloth panels for skirts, coats, capes, scarves, and loose fabric colliding against actor leg/torso capsules from `CollisionPhysicsEngine`).

---

### 3.3 Persistent Physical Spaces, Pre-Authored 3D Templates & Props

* **Location Registry & 3-State Physical Space Resolution:** On every message, Limelight injects the previous `StageState` and a compact index of known chat locations (`locationId`, `name`, `aliases`, `summary`) into the Director LLM. Every scene resolves to:
  1. **`continue`:** Same physical space as the previous turn—zero reload, keeps live scene and actors in place.
  2. **`revisit`:** Matches an existing `locationId`—reloads the exact saved `LocationManifest` (backdrop/room template, slot props, actor anchors, and saved camera angles). Time-of-day changes swap only the lighting rig or cached time-of-day backdrop variant.
  3. **`new_location`:** Unseen space—runs the **Layout Builder** and saves a new `LocationManifest` to the chat's Location Registry.
* **5-Tier Environment & Backdrop Ladder (Zero Freehand LLM XYZ Math):**
  1. **2D Flat Backdrop** *(Default for `Lite` mobile, one-off scenes)*: Async AI-generated empty backdrop + `ShadowMaterial` floor (`y = 0`).
  2. **360° AI `GroundedSkybox`** *(`Balanced` default, outdoors, vistas)*: Async equirectangular skybox with strict empty-environment guardrails + 1–3 grounded foreground props.
  3. **Procedural 3D Rooms (`RoomRecipe` → Deterministic Solver)** *(Unique indoor scenes)*: Director emits a compact JSON recipe (`shape`, clamped `dimensions`, `materials`, `openings[]`, `lighting`, and relational `furniture[]` rules such as `against_wall:north`, `under_window`, `facing:table_center`, `beside:bed_main`). A deterministic Three.js builder extrudes walls/floor/ceiling/baseboards/doors/windows, populates built-in **and user-imported `.glb` props** with 2D footprint collision and doorway-clearance checks, persists `{ roomRecipe, seed }` in `LocationRegistry` for exact deterministic revisits, and auto-emits `roomBounds`, `Collider[]`, `SupportSurface[]`, and named `anchors[]`.
  4. **Pre-Authored 3D Room Templates** *(Polished hero rooms for recurring settings)*: Ships **6–8** templates (`apartment_living`, `bedroom_modern`, `cafe_corner`, `bathroom_tile`, `office_desk`, `bar_lounge`) with named prop slots (`seating_main`, `table_center`, `bed_center`), tintable walls/floors, and pre-authored colliders/surfaces.
  5. **User-Imported `.glb` / `.gltf` Environments** *(IndexedDB)*: Custom complete rooms with auto-grounding (`y = 0`), optional wall bounds, and auto-detected or editable `SupportSurface[]` and named anchors.
* **3D Props Library (Built-In + External APIs + User-Imported + Fallback):**
  * **Built-In Starter Pack** *(reusable, tintable, normalized to real-world meters)*: handhelds (cup/mug, bottle/glass, book, phone, generic prop/weapon), furniture/surfaces (table, coffee table, desk, chair, sofa, bed, counter), and continuity/physics props (ball, clothes pile, shoes pair, towel, pillow).
  * **External 3D Prop Download APIs (Cache-First IndexedDB):**
    * **Poly Haven API** *(100% CC0 public domain, no API key required; custom `User-Agent` header)* — high-quality `.glb`/`.gltf` props, textures, and HDRIs via `api.polyhaven.com`.
    * **Poly Pizza API** *(free API key via `x-auth-token`; CC0 / CC-BY attribution)* — lightweight, low-poly native `.glb` props ideal for mobile WebGL budgets.
    * **Sketchfab Download API** *(user OAuth token)* — huge catalog of `.glb`/`.gltf` props and environments.
    * **Optional Text-to-3D Generation APIs** *(user-supplied key, async task/poll, cached in IndexedDB)*: **Meshy**, **Tripo AI**, and **Hyper3D Rodin** (direct or via aggregators like **Fal.ai** / **Replicate**).
    * Every downloaded/generated asset is auto-normalized to real-world scale, cached locally in IndexedDB by normalized query/tag, and checked for `SupportSurface` / collider metadata so repeated scenes never re-download or re-bill.
  * **User-Imported `.glb` Props (IndexedDB):** User-editable tags, auto-normalized real-world size, and metadata flags (`graspable`, `supportSurface`, `physicsDynamic`) so the Director LLM and procedural room solver can cast them seamlessly alongside built-in props.
  * **Graceful Fallback:** Unknown props fall back to tinted stylized primitives with valid colliders and `SupportSurface` heights; every prop/room feeds exact `SupportSurface[]` → `ObjectInteractionEngine`, `Collider[]` → `CollisionPhysicsEngine` & `CameraController` wall bounds, and named anchors → Director LLM.
* **Living Spaces (`propsPatch`):** Mid-RP room changes (dropping clothes, setting down a cup, toggling a fixture) emit incremental `propsPatch` deltas stored in `StageState`, keeping the base `LocationManifest` clean for swipes/rerolls.

---

### 3.4 Animation, Physical Contact & Procedural Posture Adaptation

* **Shared Animation Library:** Reusable humanoid clips retargeted to the canonical skeleton, blended across Base Posture, Additive Upper-Body Gestures, Facial Layer, and Procedural Layer (breathing, look-at tracking).
* **Full Physical Contact (`PairedInteractionController` — True Proportions Preserved):**
  * **Synchronized Paired Clips:** Multi-actor contact (embraces, kissing, grappling, intimate positions) snaps both actors to a single shared `PairAnchor` (`bed_center`, `sofa_1`, `wall_1`) and drives matched clips (`roleA` / `roleB`) off one locked timeline clock with `pace` (`timeScale`) control.
  * **Procedural Posture Adaptation (No Artificial Scaling):** Rather than scaling characters to match heights, Limelight preserves true `heightMeters` and computes the vertical delta ($\Delta y$) between target sockets (`mouth_contact`, `chest_contact`, `pelvis_contact`), distributing mutual adjustment naturally across both skeletons:
    1. **Distributed Spine & Neck Pitch:** Splits the lean across `Spine`, `Spine1`, `Chest`, `Neck`, and `Head` via weighted additive rotations (clamped to ~25°–30° comfort limits) so the taller actor leans down while the shorter actor tilts up.
    2. **Hip Drop + 2-Bone Leg IK (Overflow):** When $\Delta y$ exceeds comfortable spine pitch (e.g., a 30 cm height gap during a standing kiss), slightly lowers the taller actor's `Hips` while 2-Bone Leg IK keeps feet planted and bends knees—or pitches the shorter actor's ankles onto tiptoes.
    3. **Contact-Root Alignment + Limb IK (Reclining / Intimate Poses):** Aligns the primary contact socket (`pelvis_contact`), then uses spine pitch for chest/mouth alignment and 2-Bone IK for hands, forearms, knees, and feet.
    4. **Damped Head/Eye Aim Constraints:** Keeps gaze and facial orientation locked on the partner's `Head` socket across any height ratio.
  * **Anatomical Rigging & Proximity-Driven Morphs:** Dedicated anatomical bone chains use lightweight aim constraints to prevent clipping, while per-frame distance checks between contact bones and target sockets drive corrective blendshapes (`0.0–1.0`) for tissue compression, parting, and stretch. Spring-bones add rhythm-synced secondary motion on `High`/`Ultra`.
* **3-Layer `ExpressionMixer` (`vrm.expressionManager` + ARKit 52 Fallback):**
  1. **Sustained Base Expression:** Maps `custom_voice`'s 24 emotions and Director moods to `vrm.expressionManager` presets (`happy`, `angry`, `sad`, `relaxed`, `surprised`) plus weighted combinations of individual VRM/ARKit blendshapes.
  2. **Transient Micro-Expression Impulses:** Narration-driven physical tells (`flash_surprise`, `jaw_clench`, `lip_bite`, `gaze_avert`, `nose_scrunch`, `brow_twitch`, `tight_smile`) layered with an **asymmetric envelope** (`80–150ms` attack → `150–400ms` hold → `300–600ms` decay). Uses ARKit 52 morphs when present on the Head mesh, gracefully falling back to built-in VRM expressions (`blinkLeft`, `blinkRight`, `lookLeft`, `lookRight`, `aa`, `ih`, `ou`, `ee`, `oh`).
  3. **Procedural Layer:** Drives RMS lip-sync from `custom_voice:audio-frame` into `vrm.expressionManager.setValue('aa', rmsWeight)` (with optional subtle `ih`/`ou` vowel variation), plus natural blinking and eye saccades/partner look-at via `vrm.lookAt` (or damped `Head`/`Eye` bone constraints).

---

### 3.5 Water, Wetness & Liquid Interactions

* **Actor Wetness Shaders (`mat_skin`, `mat_hair`, `mat_clothes` — MToon-Aware):** Driven by `wetness` (`0.0–1.0`), `soapiness` (`0.0–1.0`), and `liquidType` (`water`, `soapy`, `oil`, `rain`). On **MToon materials**, drives specular/matcap intensity and sheen overlays without breaking the cel-shaded look. On PBR materials, lowers skin roughness (`~0.55 → ~0.12`), boosts `clearcoat` specular sheen, blends optional lather/bubble masks, darkens/clings wet fabric, and (on `High`/`Ultra`) scrolls a lightweight skin-droplet normal map.
* **Water Props & Particle Emitters:** Fitted water-surface planes with dual-scrolling normals and ripples for baths/pools; single `THREE.InstancedMesh` streak emitter + rising steam billboards for showers/faucets/rain; short burst emitters on hand/prop sockets for pouring/splashes.
* **Continuity:** Fixture states (`propsState`: `running`, `filled`, `steam`, `bubbles`) and actor `wetness` / `soapiness` persist in `StageState` across messages until characters towel off or time passes.

---

### 3.6 Multi-Scene Director, Full-Scene Pacing & Parallel Pipeline

* **Full Narrative Fidelity (No Hard Scene Time Cap):**
  * Scenes are **not** constrained to an artificial duration limit. A scene runs for however long is needed to act out every meaningful beat in the message.
  * **Audio-Driven Dialogue Beats:** Strictly governed by `custom_voice`'s actual TTS delivery. Long monologues stay live with natural gesturing, camera cuts, and listener `micros[]` until the segment finishes.
  * **Natural Action & Narration Beats:** Blocking, animated undressing, paired interactions, and silent micro-expression chains play at their natural clip durations rather than being compressed or skipped.
  * **Dynamic Progress Scaling:** The beat progress bar scales dynamically to the total estimated scene duration and updates live as `custom_voice` reports actual segment durations via `custom_voice:segment-start`.
* **No Narrator Audio:** Narration drives blocking, camera cuts, props, water/undressing cues, and `micros[]`; only quoted dialogue is voiced.
* **Low-Latency Parallel Execution:** Run the Director LLM and `custom_voice` attribution in parallel. If a `new_location` requires an AI-generated backdrop that is still pending, begin playback immediately on a matching 3D room template or neutral/previous backdrop and cross-fade the generated backdrop in once cached.
* **Multi-Message "Short-Film" Lookback Mode:**
  * Configurable **`lookbackMessages`** setting (`1` = last message only [default], `2–N` = continuous short-film reel) plus **`includeUserMessages`** toggle (or optional start/end message range).
  * **Per-message directing with continuity:** Directs each message chronologically (passing the previous message's `StageState` forward) and concatenates their `scenes[]` into one continuous timeline—avoiding LLM token limits and reusing already-cached beat sheets.
  * **Chained audio & replay:** Plays each message's cached `custom_voice` audio sequentially (graceful silent action/caption fallback for user messages without a configured persona voice). Replaying a reel reads cached beat sheets, audio, and Tier 2 clips locally with zero redundant LLM, TTS, or motion-API calls.
  * **Navigation:** Chapter pills and beat-bar ticks act as message/scene jump markers for scrubbing or skipping across the reel.
* **Per-Branch `StageState` Cache:** Keyed by `(messageId, swipeId)`. Records `locationId`, `lighting`, `propsState`, `propsPatch`, and per-actor `outfit`, `visibleLayers`, `wetness`, `soapiness`, `anchor`, `endPose`, `endExpression`, `heldProp`, and `pinned` user overrides.

---

### 3.7 Audio, Lip-Sync & Action-Synced SFX Bridge (`custom_voice`)
Communicates with `WanderingMonk8/custom_voice` over Lumiverse's `ctx.events` bus:
* **Limelight → `custom_voice` (Dialogue):** `custom_voice:play-message` (`{ messageId, skipNarrator: true, manualSegmentAdvance: true, disableAutoSfx: true }`), `custom_voice:play-segment` (`{ messageId, index }`).
* **`custom_voice` → Limelight (Dialogue & Sync):** `custom_voice:cast-updated`, `custom_voice:playback-plan`, `custom_voice:segment-start`, `custom_voice:audio-frame` (`{ speaker, rms }` at 20–30 Hz), `custom_voice:playback-end`.
* **Action-Synced Sound Effects Pipeline (Replaces Narration-Text Timing):**
  * Because `custom_voice`'s built-in automatic SFX planner times sounds to narration text, those cues drift or misfire when Limelight suppresses narration and plays rendered cutscenes on its own clock.
  * During Limelight playback, `disableAutoSfx: true` mutes narration-text SFX triggers; instead, Limelight's **Tier 3 engines** emit timed **`custom_voice:play-sfx`** events directly from real rendered events:
    * **Locomotion:** foot-plant events (`footstep_wood` / `stone` / `carpet` scaled by walk/run speed & pitch-varied `0.92–1.08`).
    * **Object interactions:** grasp, sip/gulp, surface impact (`cup_set_down` / `book_drop` scaled by landing velocity), ball kick strike (`ball_kick` / bounce).
    * **Contacts & posture:** cloth rustle (hug, kneel, undress peak), soft brush/kiss, door open/close.
    * **Combat / Collision (`CollisionPhysicsEngine`):** impact velocity × normal triggers hit/block/clash/stagger SFX scaled by impulse magnitude.
  * **Ambience:** Limelight emits **`custom_voice:set-ambience`** on `new_location` / `revisit` transitions with smooth cross-fades.
  * **Asset Reuse & Stereo Panning:** Reuses `custom_voice`'s existing sound asset cache/mixer (zero duplicate audio engine), with optional `-1..1` stereo pan computed from the acting actor's horizontal screen position.
* **Fallback:** Silent cutscenes or `ctx.tts.speak()` if `custom_voice` is absent.

---

### 3.8 Camera System (`yomotsu/camera-controls`)
Framing presets are computed dynamically relative to the target actor's `Head` and `Chest` bones.

| Priority | Mode | Trigger | Behavior |
| :--- | :--- | :--- | :--- |
| **1 (Default)** | **Auto-Directed** | Default / click `Resume` | Automatically picks context-appropriate shots (`wide` on `new_location`/`revisit`, `over_shoulder` / `medium_two_shot` with 180° rule for dialogue, `closeup` + `slow_dolly_in` for `micros[]`, `medium`/`wide` for blocking/undressing). |
| **2** | **Preset Override** | Pick preset (`Wide`, `Medium`, `Close-up`, `OTS`, saved angle) | Locks framing to the chosen preset (still tracks actor height/position) and ignores Director camera cuts. |
| **3 (Highest)** | **Free Movement** | User drags, pans, or zooms viewport | Instantly yields full manual control without interrupting animations or audio; enforces floor (`y > 0`) and room/skybox bounds. |

* **Persistence & On-Demand Sync:** Overrides last for the current playback by default, with **Pin Camera** and **Save Angle** options. `controls` `wake` and `sleep` events drive the render loop so Free Movement costs zero GPU when stationary.

---

## 4. User Experience: Slim, Minimal Playback Widget

* **Resting State (Zero GPU Load):** Holds the last rendered frame with a centered **Play Scene** button (plus compact top chapter pills *only* on multi-scene messages).
* **Active Slim Bottom Bar (5 Controls — Auto-Hides After 1.5s):**
  1. **Play / Pause / Replay**
  2. **Thin Beat Progress Bar** (dynamic duration scaling with subtle beat/dialogue ticks; supports scrub/skip)
  3. **Audio / Silent Toggle**
  4. **Expand / Pop-out** (docked ↔ floating ↔ fullscreen)
  5. **Overflow (`⋯`)**
* **Contextual Top Pill:** Hidden by default; appears *only* in Free Movement (`Auto Camera: Paused · Resume`).
* **Overflow (`⋯`) Menu:**
  * **Camera:** Framing presets, saved angles, `Save Angle`, `Pin Camera`.
  * **Scene & Cast:** `Re-direct` (`↻`), `Cast & Wardrobe` (outfits, mix-and-match colors/layers, reopen Confirm Cast editor), `Snapshot` (`📷` PNG), and **Privacy / Keep Clothed** toggle (forces `underwear` visible and non-explicit fallback poses locally without altering `StageState`).
  * **Graphics & Advanced:** Preset switcher (`Lite` / `Balanced` / `High` / `Ultra`), playback trigger (`Manual` / `Auto-Play` / `Snapshot Only`), `Performance HUD`, and link to full Advanced settings.

---

## 5. Non-Functional Requirements & Performance

* **On-Demand Render Loop & Anime-Friendly Lighting:** Sleeps immediately when idle or paused; wakes only during active cutscenes, turntable editing, or camera damping. Uses a soft directional key light (grounding shadows on the `ShadowMaterial` floor and room props), a balanced `HemisphereLight` for clean anime skin tones, and a subtle rim light—avoiding harsh high-contrast PBR shadows across character faces.
* **Graphical Presets:**

| Setting | **Lite (Mobile)** | **Balanced (Default)** | **High (Desktop)** | **Ultra** |
| :--- | :--- | :--- | :--- | :--- |
| **Pixel Ratio (DPR)** | `1.0` | `1.5` | `min(dpr, 2.0)` | Native (up to `2.0`) |
| **Frame Rate Cap** | 30 fps | 30 fps | 60 fps | 60 fps / Uncapped |
| **Shadows** | Off (blob shadow) | Static / 512px | Soft / 1024px | Soft / 2048px |
| **Antialiasing** | Off | MSAA | MSAA | Post-process SMAA |
| **Backdrop Mode** | 2D Flat | 360° GroundedSkybox | 360° GroundedSkybox | 360° GroundedSkybox |
| **Secondary Physics** | Off (VRM SpringBones paused) | VRM SpringBones (light) | VRM SpringBones + cloth panel sim (capsule-collided) | Full SpringBones + high-res cloth panel sim |
| **Water & Wetness** | Roughness sheen + simple water plane | Clearcoat + animated water + light steam | Scrolling droplet normals + ripples + dense steam | Full droplets + depth-fade water + dense steam |

* **Budgets & Cleanup:** Keep mobile VRAM under **150–200 MB** (Draco + WebP/KTX2 + CPU-baked body morphs + separated ARKit Head mesh) and under **100 draw calls/frame**. Every scene swap, outfit swap, or idle unload must call `VRMUtils.deepDispose(vrm.scene)` (or traverse removed subtrees) to explicitly `.dispose()` geometries, materials, MToon shaders, textures, and PMREM render targets. Includes a configurable **Auto-Unload Idle Stage** timer to protect local LLM VRAM.

---

## 6. Lean v1.0 Scope & Phased Implementation Roadmap

To prevent the 3D asset pipeline from blocking software delivery, v1.0 targets a **lean, functional starter pack** while keeping all modular systems ready for expansion:
* **v1.0 Asset Pack:** Tier 2 Custom `.vrm` / `.glb` import + **1–2** Quick Cast VRM base templates (`fem_base.vrm`, `masc_base.vrm`), **5–6** core tintable MToon garments (plus underwear, basic legwear, 2 shoe types), **10–15** core animation clips, and **4–6** pre-authored 3D room templates.

1. **Phase 1 — Foundation, VRM Pipeline & Audio Bridge:**
   * Add `skipNarrator` and the `ctx.events` bridge to `WanderingMonk8/custom_voice`.
   * Scaffold the `limelight` Spindle extension with the on-demand Three.js stage, slim playback widget, 4 graphical presets, `CameraController` (`camera-controls`), `@pixiv/three-vrm` (`VRMLoaderPlugin`), and Tier 2 `.vrm`/`.glb` normalizer.
2. **Phase 2 — Director, Continuity, Room Templates & Expressions:**
   * Implement parallel Director + `custom_voice` execution, `CutsceneRunner`, `StageState` `(messageId, swipeId)` cache, `LocationRegistry` (`continue` / `revisit` / `new_location` + pre-authored 3D room templates), fade-to-black transitions, starter clips, and 3-layer `ExpressionMixer` (`vrm.expressionManager` + `vrm.lookAt` + ARKit 52 fallback).
3. **Phase 3 — Quick Cast (Vision-to-VRM), CPU-Baked Morphs & Wardrobe:**
   * Ship the lean v1.0 VRM base templates (split Head/Body meshes), CPU-baked `bodyMorphs`, modular MToon tintable wardrobe (with clip + timed occlusion-dissolve undressing), **Vision-to-VRM Assembler** (palette extraction + 2D Canvas anime skin/blush/lip/iris synthesis), **Confirm Cast** MToon turntable modal, and async AI backdrops.
4. **Phase 4 — Physical Contact, MToon Water/Wetness & Mobile Polish:**
   * Build `PairedInteractionController` (synchronized `PairAnchor` clips, **Procedural Posture Adaptation**, 2-Bone IK, proximity-driven corrective morphs), MToon-aware `WaterAndWetnessSystem`, preset-gated SpringBones, Privacy toggle, VRAM auto-unload guard, and mobile profiling.

---

## v1.5 Addendum — 3-Tier Hybrid Motion, Contact & Collision Architecture

To cover the open-ended possibilities of roleplay (conversation, intimate scenes, object manipulation, dance, combat, and impacts) without relying solely on hand-coded rules, Limelight uses a **3-tier hybrid motion architecture** (detailed in [hybrid_motion_architecture.md](file:///d:/Programming/limelight/docs/hybrid_motion_architecture.md)):

1. **Tier 1 — LLM Director → Structured Scene Plan:**
   * Decomposes each roleplay message into beats specifying `motionPrompt`, `posture`, `locomotion`, `contacts[]`, `props[]`, `gaze`, `energyClass` (`intimate` | `conversational` | `athletic`), and `durationSec`.
2. **Tier 2 — Open, User-Extensible Motion Source Registry (`MotionProvider`):**
   * **Built-In RP Animation Library:** Works richly out of the box with zero GPU or API setup (locomotion/spatial, all 7 postures & staged transitions, intimate/social contacts, object manipulation & vessel tilt). During development, text-to-animation APIs or local GPU models may be used offline to accelerate authoring reusable solo/expressive `.vrma` clips (vetted against [animation_inspection_criteria.md](file:///d:/Programming/limelight/docs/animation_inspection_criteria.md) v3 and license-checked for redistribution).
   * **User-Imported Animation Library (IndexedDB):** Allows users to import, tag, loop, and manage **`.vrma`** (`@pixiv/three-vrm-animation` + `VrmaLoader.ts`), **`.bvh`** (mocap/CMU-style), and **retargeted `.glb`/Mixamo** clips with editable metadata (`tags`, `energyClass`, `loop`, `rootMotion`), plus a canonical `ActorRig` retargeter so non-VRM `.glb` rigs (e.g., Humanoit exports) remain fully supported.
   * **Local GPU Text-to-Motion Sidecars (No API Key Required):** Companion-server presets following the same pattern as `custom_voice` — e.g., **Kimodo / `kimodo.cpp`**, **HY-Motion 1.0**, **MoMask**, **MotionLCM**, and **MDM** (with `/health` checks and offline caching).
   * **Remote GPU Notebook / Tunnel Connectors (Kaggle, Colab, RunPod):** Lets users on phones or laptops without local GPUs stream generated motion clips from a remote GPU notebook over a session tunnel URL (Cloudflare Tunnel / ngrok), with quick URL updates, `/health` checks, and silent fallback to cached/built-in motions when asleep. *(Optional future concept: remote GPU frame/video streaming via WebRTC for high-end lighting/cloth/hair realism.)*
   * **Cloud Text-to-Animation API Connectors:** Configurable REST/WebSocket endpoint, API key/auth header, model/preset ID, timeout, output format (`vrma` | `bvh` | `gltf` | `smpl_json` | `canonical_frames`), and async job polling.
   * **Cache-First Reuse & Procedural Fallback:** Generated clips are cached in IndexedDB under `(normalizedPrompt, bucketedDuration [0.5s], provider, model)` with tag/alias lookup before calling any API/GPU, in-flight request deduplication, guaranteed offline replay, and cache controls (promote/tag to permanent User Library, export `.vrma`, clear unpinned entries). Unmatched/offline beats fall back gracefully to the closest built-in pose + Tier 3 constraints.
3. **Tier 3 — Biomechanics, Signed Surface Contact & Collision/Physics Layer:**
   * Runs deterministically **on top of** any Tier 2 base motion (baked, imported, API/GPU-generated, or procedural):
   * **Rig Calibration (`RigFrame.ts`):** Per-rig rest pose, probed axis signs (VRM 0.x / 1.0 / custom GLBs), bone lengths, palm offset, and energy-class slew caps.
   * **Weight Distribution & Posture (`BodyPostureController.ts`):** Staggered multi-phase transitions (3-phase half-kneel → weight shift → double-kneel, nose-over-toes sit-to-stand), flat kneeling insteps, CoM-over-support-polygon balance, and channel yielding (`skipArms` / `skipTorsoHead`).
   * **Signed Surface Contact (`ContactInteractionEngine.ts`, `ObjectInteractionEngine.ts`):** Outer-surface clearances `[0, 25 mm]` (zero hover, zero clipping) across both body-to-body (`hug + kiss` mid-back contact, bilateral asymmetry, gaze-leads-action) and body-part-to-object (outer-wall grip, support-surface placement, vessel drink/pour tilt & upright return, rear-surface kick impulse).
   * **Collision Detection, Response & Debug Rendering (`CollisionPhysicsEngine` — Planned):** Auto-fitted capsule/sphere proxy rigs per actor plus prop/wall colliders, solid separation & sliding, impact velocity → damped spring-damper recoil/stagger/hit-stop for combat and impacts, prop knock-over, toggleable wireframe collision debug renderer, and optional future **Rapier WASM** plugin (kept outside the default bundle).
   * **Safety & Life Signs:** `YXZ` elbow hinge clamping, one-way knee hinges, ROM limits, self-collision guards, floor grounding (`y = 0`), foot locking, lip-sync, independent blinking, and gaze.
