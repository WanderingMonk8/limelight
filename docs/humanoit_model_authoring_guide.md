# AI Agent Guide: Authoring Limelight-Compatible Models (Humanoit & VRoid / VRM)

This runbook instructs an AI agent paired with **Humanoit** (`azakhary/humanoit`) via its local MCP server — or preparing **VRoid Studio (`.vrm`)** anime/VTuber exports — to author, verify, and export rigged models that meet every runtime requirement in **Limelight PRD v1.2** (`limelight_prd_v1_2.md`).

> **Scope Note:** Humanoit and VRoid Studio are offline authoring tools. Limelight's runtime stage consumes exported `.glb`, `.gltf`, and **`.vrm`** models through `ActorNormalizer` (Tier 2) and split Head/Body templates (Tier 1), and supports switching any actor live between **`PBR`** and **`Anime Toon`** cel-shading. **Always prioritize clean rigging, naming, material/alpha hygiene, and export licenses over hyper-detail.**

---

## 1. Prerequisites & Pairing Protocol

1. **Humanoit Companion** must be running locally (`Humanoit Companion ready at http://127.0.0.1:5868`).
2. **MCP Server Config** must match the exact Companion script path, editor origin (`https://humanoit.dev` or local `http://127.0.0.1:5848`), and `--profile=<uuid>`.
3. **Never save or persist a one-time pairing code** to disk, logs, or committed files.
4. **Required Editor Permissions** (set in *Settings → Integrations → AI assistant (MCP)*):
   - **Allow editor control** (required for all edits and `humanoit_capture`).
   - **Allow viewport captures** (required to visually verify head/body renders against references).
   - **Allow project file access** (required for `humanoit_list_hairstyles`, `humanoit_apply_hairstyle`, and `humanoit_save_project`).
5. **First Calls Every Session:**
   1. Call `humanoit_pair` (only when given a fresh one-time code + port).
   2. Call `humanoit_inspect` — verify `busy: false`, `access: "control"`, `capture: true`, `files: true`.
      - If `busyReason` says `"Close Settings before requesting edits."`, ask the user to close Settings and stop editing until cleared.

---

## 2. Limelight PRD v1.2 Technical Requirements

Every model destined for Limelight must satisfy the following runtime contracts.

### 2.1 Performance & Mobile WebGL Budgets
| Budget | Target | Why |
| :--- | :--- | :--- |
| **Runtime VRAM** | `< 150–200 MB` active stage | Mobile WebGL + local LLM coexistence |
| **Draw Calls** | `< 100 / frame` | Smooth 30–60 fps on mobile & laptop GPUs |
| **Textures** | `512px–1024px` (WebP / KTX2 / compact PNG) | Avoid 4K maps unless desktop `Ultra` only |
| **Skinning Weights** | `4 weights per vertex` (`Portable · 4 weights`) | WebGL / Three.js portability |
| **License Check** | `researchOnly: false` | Never export research-only/restricted hair or assets for distribution |

### 2.2 Skeleton & Bone Contract (Canonical Rig)
`ActorNormalizer` maps Humanoit, Mixamo (`mixamorig:*`), and VRM bones onto Limelight's canonical skeleton:

- **Core:** `Hips`, `Spine`, `Spine1`, `Chest`, `Neck`, `Head`, `Jaw`
- **Arms:** `LeftShoulder`, `LeftArm`, `LeftForeArm`, `LeftHand`, `RightShoulder`, `RightArm`, `RightForeArm`, `RightHand`
- **Legs:** `LeftUpLeg`, `LeftLeg`, `LeftFoot`, `LeftToeBase`, `RightUpLeg`, `RightLeg`, `RightFoot`, `RightToeBase`
- **Secondary / Physics / Anatomical Bones:** Keep intact — `ActorNormalizer` automatically preserves all unrecognized bones in `rig.secondaryBones`.
- **Lip-Sync Requirement:** Include either **ARKit 52 / VRM facial blendshapes** (preferred) **or** a functional **`Jaw` bone** (automatic RMS rotation fallback).
  - **Supported VRM 0.x / 1.0 aliases:** `Fcl_MTH_A`, `Fcl_MTH_I`, `Fcl_MTH_U`, `Fcl_MTH_E`, `Fcl_MTH_O`, `aa`/`ih`/`ou`/`ee`/`oh`, `vrm_aa`, `Fcl_EYE_Close_L/R`, `blink`/`blinkLeft`/`blinkRight`, `Fcl_ALL_Joy`/`Fun`/`Sorrow`/`Angry`/`Surprised`, `happy`, `sad`, `angry`, `relaxed`, `surprised`.
- **Scale & Grounding:** Limelight scales and grounds the exported `.glb` / `.vrm` to `y = 0` at `heightMeters` via `THREE.Box3().setFromObject(model, true)`. Keep the feet flat and symmetrical at the base of the mesh in the neutral pose.
- **T-Pose Relaxation:** Neutral T-pose exports (both Humanoit and VRoid) are automatically relaxed into a natural standing stance with breathing and RMS-reactive speaking gestures by `ProceduralPoseController`.

### 2.2.1 Anime / VTuber Shading (`VRoid .vrm` & `Anime Toon` Mode)
- Limelight accepts **`.vrm`** files directly via **⋯ → Load Custom .glb / .vrm** or drag-and-drop (no renaming to `.glb` required).
- Toggle **⋯ → Graphics & Advanced → Shading Style → `Anime Toon`** to non-destructively convert actor materials to **`THREE.MeshToonMaterial`** with a 3-band nearest-neighbor cel-shading gradient map (preserves original VRoid diffuse textures, alpha cutouts, and emissive maps). Switch back to **`PBR`** anytime without reloading the model.
- When targeting **VRoid Studio** anime/VTuber style:
  - Keep textures stylized/painted with clean flat colors and minimal baked dark shadows so the 3-band cel ramp handles shading crisply.
  - Export as `.vrm` (VRM 0.x or 1.0) with standard `J_Bip_*` bones and facial expression blendshapes enabled.
  - **Native `@pixiv/three-vrm` Support:** `.vrm` files load automatically through `VRMLoaderPlugin`, preserving **native MToon cel-shading & outlines**, routing expressions/lip-sync through `vrm.expressionManager`, rotating VRM 0.x models cleanly to face `+Z`, and updating **VRoid hair/skirt spring-bone physics** live on every frame!

### 2.2.1 Anime / VTuber Shading (`VRoid .vrm` & `Anime Toon` Mode)
- Limelight accepts **`.vrm`** files directly via **⋯ → Load Custom .glb / .vrm** or drag-and-drop (no renaming to `.glb` required).
- Toggle **⋯ → Graphics & Advanced → Shading Style → `Anime Toon`** to non-destructively convert actor materials to **`THREE.MeshToonMaterial`** with a 3-band nearest-neighbor cel-shading gradient map (preserves original VRoid diffuse textures, alpha cutouts, and emissive maps). Switch back to **`PBR`** anytime without reloading the model.
- When targeting **VRoid Studio** anime/VTuber style:
  - Keep textures stylized/painted with clean flat colors and minimal baked dark shadows so the 3-band cel ramp handles shading crisply.
  - Export as `.vrm` (VRM 0.x or 1.0) with standard `J_Bip_*` bones and facial expression blendshapes enabled.
  - **Native `@pixiv/three-vrm` Support:** `.vrm` files load automatically through `VRMLoaderPlugin`, preserving **native MToon cel-shading & outlines**, routing expressions/lip-sync through `vrm.expressionManager`, rotating VRM 0.x models cleanly to face `+Z`, and updating **VRoid hair/skirt spring-bone physics** live on every frame!

### 2.3 Two-Tier Mesh Architecture

#### Tier 2: Full Custom `.glb` Actor (Fastest Path)
- Single exported rigged `.glb` with visible outfit.
- Compatible immediately via drag-and-drop onto Limelight or `loadAndNormalizeGLB()`.
- Clothing sub-meshes should follow the **Wardrobe Slot Naming Convention** (§2.4) so `detectWardrobeSlot()` tags them automatically.

#### Tier 1: Quick Cast Base Template (`fem_base.glb` / `masc_base.glb` / `neutral_base.glb`)
- **Split Head / Body Meshes** (seamless UV/normal boundary at the neck):
  - **Head mesh:** Holds all **52 ARKit blendshapes** (`eyeBlinkLeft`, `mouthSmileLeft`, `browInnerUp`, `jawOpen`, etc.). Do **not** store empty ARKit morph delta buffers across torso/limb vertices.
  - **Body mesh:** Holds anatomical geometry, body identity morph targets, and runtime material slots (`mat_skin`, `mat_eyes`, `mat_hair`).
- **CPU-Bakeable Body Identity Morph Targets** (exact names baked and stripped on CPU by `BodyMorphBaker.ts` before GPU upload):
  - `build_slim`
  - `build_heavy`
  - `muscle_tone`
  - `shoulder_width`
  - `chest_size`
  - `waist_width`
  - `hip_width`
  - `torso_ratio`
- **Hair & Accessories:** Parented to the `Head` bone (`headBone.add(hairRoot)`) with tintable `mat_hair`.

### 2.4 Wardrobe Slot Naming Convention
To allow automatic slot tagging, undressing toggles, and Privacy/Keep Clothed overrides in `ActorNormalizer.ts` and `WardrobeManager.ts`, name clothing meshes with one of these slot keywords:

| Slot | Recognized Mesh Name Keywords | Layering & Occlusion Rule |
| :--- | :--- | :--- |
| **`outerwear`** | `jacket`, `coat`, `hoodie`, `blazer`, `cardigan`, `outerwear`, `sweater` | Sits over `top` |
| **`top`** | `shirt`, `tshirt`, `tank`, `blouse`, `top`, `vest`, `crop` | Hides upper anatomical sub-meshes |
| **`bottom`** | `pant`, `jean`, `slack`, `short`, `skirt`, `trouser`, `bottom` | Hides lower anatomical sub-meshes |
| **`full_body`** | `dress`, `jumpsuit`, `robe`, `gown`, `onepiece`, `full_body`, `bodysuit` | Automatically hides `top` and `bottom` |
| **`underwear`** | `underwear`, `bra`, `panties`, `briefs`, `boxers`, `lingerie`, `undies` | Base layer kept visible in Privacy mode |
| **`legwear`** | `stocking`, `tight`, `sock`, `legging`, `fishnet`, `legwear` | Supports `0.2–1.0` sheer/opacity slider |
| **`shoes`** | `shoe`, `sneaker`, `boot`, `heel`, `loafer`, `sandal`, `slipper`, `footwear` | Supports `heelHeightMeters` & `footPitchDeg` |

*Anatomical sub-meshes* matching `/anat|genital|nipple|pubic|intimate/i` are automatically registered in `rig.anatomicalMeshes` and occluded when covered.

### 2.5 Material & Alpha Hygiene (Prevents Shadow Acne & Clipping)
- Assign clear material names (`mat_skin`, `mat_eyes`, `mat_hair`, `mat_primary`, `mat_accent`).
- For **modular garments**, use grayscale base textures so Limelight's 2-channel tinting (`mat_primary` + `mat_accent`) and 5 fabric finishes (`cotton`, `denim`, `silk`, `leather`, `nylon`) work cleanly.
- **Hair, bangs, eyelashes, lace, and eye cornea overlays:**
  - Keep them on **separate meshes** from opaque skin/fabric (avoid merging hair or lace into the body mesh).
  - Use recognizable mesh names (`hair`, `bang`, `lash`, `brow`, `lace`, `trim`, `cornea`, `tear`, `glass`, `eye_outer`) so Limelight disables shadow casting/receiving on delicate alpha-cutout overlays and sets `renderOrder = 2` to prevent blocky self-shadow acne.
- **Portrait / Reference Watermarks:** Never project a watermarked reference photo onto the face UV. Use Humanoit's procedural skin/iris/lip/brow controls (or a clean unwatermarked front-facing crop).

---

## 3. Step-by-Step AI Agent Workflow in Humanoit

Execute **one edit batch at a time** and always inspect the live state before applying changes that take a version/revision guard.

### Step 1 — Inspect Baseline & Capture Reference
```json
humanoit_inspect {}
humanoit_list_outfit {}
humanoit_list_hairstyles {}
humanoit_capture { "angle": "triptych", "focus": "head", "width": 1536, "height": 512 }
```
Keep the returned `version` (from `humanoit_list_outfit`) and `current.revision` (from `humanoit_list_hairstyles`).

### Step 2 — Query & Set Pigments, Eyes, Lips, Brows, and Expression
1. Search exact IDs and current values:
   - `humanoit_list_controls { "query": "baseColor" }` (`skin.baseColor.{r,g,b}`)
   - `humanoit_list_controls { "query": "iris" }` (`iris.{left,right}.color.{r,g,b}`, `innerColor.{r,g,b}`, `innerMix`, `appearance.eyeIris`)
   - `humanoit_list_controls { "query": "browColor" }` (`appearance.browColor.{r,g,b}`)
   - `humanoit_list_controls { "query": "lipColor" }` (`appearance.lipColor.{r,g,b}`)
   - `humanoit_list_controls { "query": "expression.smile" }`
2. Pass exact `expected` values in `humanoit_set_controls` so stale batches are safely rejected.
   - Note: Color channels use whole **sRGB bytes (`0–255`)**.
   - Prefer a **neutral or gentle expression** (`smile: 0.0–0.22`) for base rigs so ARKit expression mixing in Limelight doesn't double-apply emotion.

### Step 3 — Sculpt Face & Body Proportions
1. Read current measurements with `humanoit_measurements {}`.
2. Search `face.`, `proportion.`, and `contour.` sliders with `humanoit_list_controls`.
3. Adjust in small, reversible batches (`expected` guarded).
4. Re-capture `triptych` (`head`, `1536×512`) and `front` (`full`, `768×1024`) to verify silhouettes across front, 3/4, and profile views.

### Step 4 — Apply & Tint Hairstyle
1. **Re-read `humanoit_list_hairstyles {}` right before applying** (any outfit/control change can invalidate the revision UUID).
2. Prefer **non-restricted** styles (`researchOnly: false`).
   - Built-in presets (`preset:tail`, `preset:bob`, `preset:lob`, `preset:waves`, etc.) are fast.
   - Package styles (e.g., `package:shadow-blonde`) provide higher-detail strands, bangs, and framing waves, but take ~1–2 minutes to apply.
3. Call `humanoit_apply_hairstyle { "id": "<style_id>", "expected": "<revision>" }`.
4. Tint with 6-digit hex via `humanoit_set_hair_color { "color": "#RRGGBB" }`.

### Step 5 — Assemble & Dye Wardrobe
1. **Re-read `humanoit_list_outfit {}` right before every add/remove** (applying hair or removing a garment changes `version`).
2. Remove conflicting defaults using `humanoit_remove_garment { "id": "<instanceId>", "version": "<version>" }`.
3. Add desired garments using `humanoit_wear_garment { "preset": "<presetId>", "version": "<version>" }`.
4. Dye whole garments with `humanoit_set_garment_color { "garment": "<instanceId>", "color": "#RRGGBB" }`.
5. Keep visible outfit minimal and layered cleanly (e.g., `slipDress` or `top` + `bottom` + optional `outerwear`) to stay well under mobile draw-call budgets.

### Step 6 — Visual Verification Gate (Before Asking User to Export)
Capture and inspect **all three** views:
1. `humanoit_capture { "angle": "triptych", "focus": "head", "width": 1536, "height": 512 }` — check eyes, brows, hairline, bangs, lips, and skin tone across front / 3/4 / left profile.
2. `humanoit_capture { "angle": "front", "focus": "full", "width": 768, "height": 1024 }` — check height/build proportions, garment fit, symmetry, and feet planted flat.
3. `humanoit_capture { "angle": "threeQuarter", "focus": "full", "width": 768, "height": 1024 }` — check depth, hair volume, and clipping around shoulders/waist/hips.

### Step 7 — Save & Export Handoff
1. Attempt `humanoit_save_project { "name": "<character_slug>" }`.
   - If Humanoit replies `"Choose and authorize a Projects folder in Open or Save As."`, ask the user to click **Save As** once to authorize the folder.
2. Instruct the user to export from Humanoit's top bar:
   - **Export → Rigged model (GLB)** for immediate Tier 2 runtime testing (`Portable · 4 weights`), **or**
   - **Export → Animation rig (GLB)** for a neutral rig with animation clips.
3. Drop the exported `.glb` onto Limelight's stage (either Lumiverse drawer/pop-out or `http://localhost:5173/`) to verify:
   - Grounding (`y = 0` at feet) and scale (`heightMeters`).
   - Bone mapping & jaw/morph lip-sync during **Play Scene**.
   - Soft shadows without hair/lace acne.
   - Draw calls and idle `SLEEP (0 GPU)` inside **⋯ → Performance HUD**.

---

## 4. Known Pitfalls & Lessons Learned

- **Stale version/revision guards:** Always re-read `humanoit_list_outfit` before `wear`/`remove` and `humanoit_list_hairstyles` before `apply_hairstyle` when another tool ran in between.
- **Package hair takes time:** Applying high-strand package styles (like `package:shadow-blonde`, 20k strands) can take 60–90 seconds. Wait for completion and don't issue conflicting edits concurrently.
- **Alpha-blended hair & lace shadows:** Never merge hair or lace into the skin mesh. Limelight's `ActorNormalizer` automatically skips shadow casting/receiving on translucent/named overlay meshes to avoid forehead and neckline shadow clipping.
- **Watermarked reference images:** Skip face-photo UV projection if the source image contains watermarks, heavy bangs across the eyes, or strong 3/4 angles. Match pigments and proportions procedurally instead.
- **Research-only flag:** Always confirm `researchOnly: false` before recommending a hairstyle or asset for export or redistribution.
