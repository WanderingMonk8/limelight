# Agent Directive: Limelight Tech Switch to Anime / VRM (`@pixiv/three-vrm`)

**Target Repository:** `WanderingMonk8/limelight`  
**Supersedes / Amends:** Actor rendering, shading, and Quick Cast face-mapping sections of `limelight_prd.md` (v1.2)  
**Status:** Active Implementation Directive

---

## 1. Objective & Rationale

Limelight is pivoting its 3D character rendering style from realistic WebGL PBR models (Humanoit) to an **anime / VRM visual pipeline** powered by **`@pixiv/three-vrm`** and **MToon cel-shading**.

* **Why:** Realistic WebGL skin, eyes, and 2D photo face-projection consistently fall into the uncanny valley. Anime cel-shading and stylized VRM proportions deliver clean, appealing visuals on both desktop and mobile WebGL while reducing shader complexity.
* **Constraint:** This is a **visual, rig, and casting pipeline switch—NOT a feature reduction**. All core Limelight systems remain mandatory and unchanged in scope.

---

## 2. Systems That MUST Remain Intact

Do **not** remove, stub out, or regress any of the following systems during the VRM migration:
1. **Anatomically Complete Base & Modular Wardrobe:** Split Head/Body base templates, CPU-baked `bodyMorphs` at load time, 7-slot mix-and-match tintable clothing (`outerwear`, `top`, `bottom`, `full_body`, `underwear`, `legwear`, `shoes` with `heelHeightMeters` grounding), and animated undressing (clip + timed occlusion dissolve + discarded clothes `propsPatch`).
2. **Full Physical Contact & Procedural Posture Adaptation:** Synchronized `PairAnchor` clips, distributed spine/neck pitch, overflow hip drop + 2-Bone Leg IK, contact-root socket alignment, and proximity-driven corrective morphs. **Never artificially scale actor heights to force alignment.**
3. **Persistent Physical Spaces (`LocationRegistry`):** 3-state resolution (`continue`, `revisit`, `new_location`), pre-authored 3D room templates with named prop slots, and async 360° `GroundedSkybox` / 2D flat backdrops.
4. **Water & Wetness Interactions:** Material wetness/soapiness parameters, bath water planes, and instanced shower/steam particles persisted in `StageState`.
5. **Bridge & Pacing:** `WanderingMonk8/custom_voice` event bridge (`ctx.events`, `skipNarrator: true`, RMS lip-sync) and full-scene pacing (no artificial scene time caps).
6. **Performance & UX:** On-demand render loop (`wake`/`sleep`), 4 graphical presets (`Lite`, `Balanced`, `High`, `Ultra`), explicit GPU `.dispose()` cleanup, `yomotsu/camera-controls` 3-tier hierarchy, and the slim 5-control playback widget.

---

## 3. Technical Stack & Engine Changes

### 3.1 Dependencies
* Install and integrate **`@pixiv/three-vrm`** (supporting both VRM 0.x and VRM 1.0 models via `VRMLoaderPlugin`).
* Register `VRMLoaderPlugin` on the Three.js `GLTFLoader` instance so `.vrm` files load natively alongside standard `.glb` props/rooms.

### 3.2 Actor Loader & Normalizer (`ActorNormalizer`)
* **Unified `ActorRig` Interface:** Both `.vrm` (Tier 1 Quick Cast & Tier 2 VRM imports) and standard `.glb` imports must resolve to the same `ActorRig` contract.
* **VRM Humanoid Bone Mapping:**
  * Use `vrm.humanoid.getNormalizedBoneNode(VRMHumanBoneName.*)` to map canonical bones (`hips`, `spine`, `chest`, `neck`, `head`, `leftHand`, `rightHand`, etc.).
  * Apply `VRMUtils.rotateVRM0(vrm)` automatically for VRM 0.x assets so all actors face `+Z` consistently.
  * Preserve all non-humanoid secondary bones (hair, clothing, anatomical bone chains).
* **Grounding & Scale:** Ground every loaded VRM to `y = 0` at its target `heightMeters` using `THREE.Box3().setFromObject(vrm.scene, true)`.
* **SpringBone Gating:**
  * Call `vrm.update(delta)` (or `vrm.springBoneManager?.update(delta)`) inside the active render loop on **`High`** and **`Ultra`** presets.
  * Disable SpringBone updates on **`Lite`** (mobile) to protect frame rate.
* **Cleanup:** Use `VRMUtils.deepDispose(vrm.scene)` on actor/scene unload and verify zero leaked geometries, textures, or MToon shaders.

### 3.3 MToon Cel-Shading & Stage Lighting
* **Material Handling:** Preserve `MToonMaterial` on imported VRMs. For modular wardrobe `.glb`s and Quick Cast base templates, use `MToonMaterial` (or toon-tuned materials) so clothing and skin share consistent cel-shaded lighting and rim highlights.
* **Anime-Friendly Lighting Rig:**
  * Replace harsh high-contrast PBR shadows on character faces with a soft directional key light (casting grounded shadows onto the `ShadowMaterial` floor and room props), a balanced `HemisphereLight` for clean skin tones, and a subtle rim light.
* **Wetness on MToon:** Adapt `WaterAndWetnessSystem` to drive MToon specular/matcap intensity and roughness/sheen overlays for wet skin, hair, and clothes without breaking the cel-shaded look.

### 3.4 ExpressionMixer → `vrm.expressionManager`
* **Layer 1 (Sustained Base Expression):** Map `custom_voice`'s 24 emotions and Director moods to `vrm.expressionManager` presets (`happy`, `angry`, `sad`, `relaxed`, `surprised`) plus weighted combinations of individual VRM/ARKit blendshapes.
* **Layer 2 (Micro-Expression Impulses):** Keep the asymmetric envelope (`80–150ms` attack → `150–400ms` hold → `300–600ms` decay). Map cues (`flash_surprise`, `jaw_clench`, `lip_bite`, `gaze_avert`, `brow_twitch`) to ARKit 52 morphs when present on the Head mesh, with graceful fallback to VRM's built-in eye/brow/mouth expressions (`blinkLeft`, `blinkRight`, `lookLeft`, `lookRight`, `aa`, `ih`, `ou`, `ee`, `oh`).
* **Layer 3 (Procedural):**
  * Drive RMS lip-sync from `custom_voice:audio-frame` into `vrm.expressionManager.setValue('aa', rmsWeight)` (with subtle vowel variation `ih`/`ou` if desired).
  * Drive eye saccades and partner look-at via `vrm.lookAt` (or damped `Head`/`Eye` bone constraints).

---

## 4. Quick Cast Pivot: Vision-to-VRM Assembler

Replace raw 2D photo projection onto 3D head UVs with a **Vision-to-VRM Assembler** that composites clean anime textures onto pre-rigged VRM base templates:

1. **Vision + Description Scan:**
   * Extract a structured anime recipe from the character/persona avatar and text description:
     * `palette`: `skinHex`, `blushHex`, `lipHex`, `irisPrimaryHex`, `irisHighlightHex`, `hairBaseHex`, `hairSheenHex`.
     * `proportions`: `baseMesh`, `bodyPreset`, `bodyMorphs`, `heightMeters`.
     * `modularPicks`: closest `hair` asset ID, `eyeStyle`, `browStyle`, and starter `wardrobe` slot recipes.
2. **2D Canvas Anime Texture Synthesis (Zero Uncanny Projection):**
   * Instead of warping a 2D photo onto the face mesh, composite clean, layered anime textures on an offscreen HTML5 Canvas:
     * Base skin tone + soft cheek blush + lip tint → `mat_skin` map.
     * Layered iris base + highlight + pupil tint → `mat_eyes` map.
   * Cache synthesized textures as `512px–1024px` WebP `CanvasTexture`s keyed by `actorId`.
3. **CPU-Baked `bodyMorphs`:**
   * Apply `bodyMorphs` on the CPU once at load time to the Body mesh and equipped modular garments, then delete those morph attributes before GPU upload.
4. **Confirm Cast Modal:**
   * Render the assembled VRM in the interactive 3D turntable with MToon lighting.
   * Expose quick controls for body preset, height, palette swatches (skin, eyes, blush, hair), hair asset swap, clothing toggle (dressed ↔ underwear/base), and `Import Custom .vrm / .glb`.

---

## 5. Offline Asset & Human-in-the-Loop Workflow

The human developer will author test characters and canonical base templates offline using this pipeline:
1. **VRoid Studio + `VRoid-Reference-Overlay`:** Trace reference art in click-through overlay mode to sculpt anime face proportions, eyes, and hair strands, then export `.vrm`.
2. **Blender Pass (For Canonical Base Templates):** Split the Head mesh (ARKit 52 / VRM expressions) from the anatomically complete Body mesh, add CPU-bakeable `bodyMorphs`, rig modular clothing layers, and export `.vrm` / `.glb`.
3. **Agent Responsibility:** The agent does **not** need to generate `.vrm` meshes procedurally; it must ensure the runtime cleanly loads, normalizes, tints, animates, and disposes both raw VRoid Studio `.vrm` exports (for immediate testing) and Blender-enhanced canonical `.vrm` templates.

---

## 6. Agent Execution Checklist

Execute in the following order and verify each step before moving to the next:

- [ ] **Step 1 — Dependency & Loader Setup:** Add `@pixiv/three-vrm`, register `VRMLoaderPlugin` on `GLTFLoader`, and add a `.vrm` file upload/load path in the stage and Cast modal.
- [ ] **Step 2 — VRM Normalization & Lifecycle:** Update `ActorNormalizer` to handle VRM 0.x/1.0 humanoid bones, `Box3` grounding at `heightMeters`, preset-gated `vrm.update(delta)` (SpringBones), and `VRMUtils.deepDispose()`.
- [ ] **Step 3 — MToon Lighting & Wetness:** Tune the Three.js lighting rig for MToon cel-shading and update `WaterAndWetnessSystem` to support `MToonMaterial` wetness/sheen.
- [ ] **Step 4 — ExpressionMixer VRM Adapter:** Wire `vrm.expressionManager` and `vrm.lookAt` into the 3-layer `ExpressionMixer` (base emotions, micro-expression envelopes with VRM fallbacks, and `custom_voice` RMS lip-sync).
- [ ] **Step 5 — Vision-to-VRM Assembler:** Update Quick Cast Auto-Cast schema and replace 2D photo projection with the 2D Canvas anime texture compositor (skin/blush/lip/iris tinting) while keeping CPU-baked `bodyMorphs`.
- [ ] **Step 6 — Verification:** Load a raw VRoid Studio `.vrm` test character into the Limelight viewport and verify:
  - Clean MToon cel-shading with no dark hair-card alpha halos.
  - Accurate `y = 0` grounding and `heightMeters` scaling.
  - Working idle/talk animation retargeting, RMS lip-sync, blinking, and micro-expressions.
  - Zero idle GPU usage when paused and zero VRAM leaks on reload/dispose.