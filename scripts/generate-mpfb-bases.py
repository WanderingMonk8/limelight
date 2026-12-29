"""
Generates Limelight's 100% CC0 base models (fem_base_mpfb, masc_base_mpfb, neutral_base_mpfb)
via Blender 4.5+ and MPFB2, complete with:
  - Bald, clean neutral skin (no baked freckles or modesty bodysuit lines)
  - Single-layer Low-poly eyes (no opaque cornea shell hiding pupils)
  - 52 Mixamo deform bones (all non-bone helper groups purged, max 4 weights/vertex)
  - Verified OPAQUE solid materials (body, eyes, teeth, tongue) & alpha brows/lashes
  - Embedded glTF shape keys for all 8 Limelight BodyMorphWeights:
      build_slim, build_heavy, muscle_tone, shoulder_width,
      chest_size, waist_width, hip_width, torso_ratio

Usage:
  "D:\Program Files\Blender\blender.exe" --background --python scripts/generate-mpfb-bases.py -- [fem|masc|neutral|all]
"""

import json
import os
import struct
import sys
import numpy as np
import bpy
from bl_ext.user_default.mpfb.services.assetservice import AssetService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

OUT_DIR = r"D:\Programming\limelight\assets\models"

PRESETS = {
    "fem": {
        "base": "fem_base",
        "gender": 0.0,
        "age": 0.52,
        "muscle": 0.42,
        "weight": 0.48,
        "proportions": 0.55,
        "height": 0.52,
        "cupsize": 0.55,
        "firmness": 0.56,
        "skin": "Young caucasian female",
        "brows": "Eyebrow001",
    },
    "masc": {
        "base": "masc_base",
        "gender": 1.0,
        "age": 0.54,
        "muscle": 0.56,
        "weight": 0.50,
        "proportions": 0.55,
        "height": 0.54,
        "cupsize": 0.50,
        "firmness": 0.50,
        "skin": "Young caucasian male",
        "brows": "Eyebrow002",
    },
    "neutral": {
        "base": "neutral_base",
        "gender": 0.5,
        "age": 0.52,
        "muscle": 0.46,
        "weight": 0.48,
        "proportions": 0.54,
        "height": 0.52,
        "cupsize": 0.48,
        "firmness": 0.52,
        "skin": "Young caucasian female",
        "brows": "Eyebrow001",
    },
}


def smoothstep(edge0, edge1, x):
    if edge0 <= edge1:
        t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    else:
        # Support descending ramps (edge0 > edge1): returns 1.0 at x <= edge1, 0.0 at x >= edge0
        t = np.clip((edge0 - x) / max(1e-6, edge0 - edge1), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def bell(z, center, half_width):
    d = np.abs(z - center) / max(1e-6, half_width)
    return np.clip(1.0 - d * d, 0.0, 1.0) ** 2


def add_body_morph_shape_keys(body_obj, arm_obj, preset_key="fem"):
    """
    Authors Limelight's 8 canonical BodyMorphWeights shape keys directly onto the
    body mesh using smooth, height-normalized anatomical displacement fields.
    Blender Z-up coordinates: X = left/right, Y = front(-)/back(+), Z = up.
    """
    n = len(body_obj.data.vertices)
    basis = np.empty(n * 3, dtype=np.float32)
    body_obj.data.vertices.foreach_get("co", basis)
    co = basis.reshape((n, 3))
    x, y, z = co[:, 0], co[:, 1], co[:, 2]

    z_min = float(z.min())
    z_max = float(z.max())
    h = max(0.5, z_max - z_min)
    zn = (z - z_min) / h  # normalized height [0..1]

    # Mask head/neck top above 0.85 so body morphs never distort the face!
    head_fade = 1.0 - smoothstep(0.81, 0.86, zn)
    feet_fade = smoothstep(0.03, 0.10, zn)

    # Mask hands & fingers completely (plus distal wrists) so stocky/slim/heavy
    # presets NEVER bloat, shrink, or distort hand/finger proportions!
    hand_fade = np.ones(n, dtype=np.float32)
    if arm_obj is not None:
        for bname in ("mixamorig:LeftHand", "mixamorig:RightHand"):
            b = arm_obj.data.bones.get(bname)
            if not b:
                continue
            bx, by, bz = float(b.head_local[0]), float(b.head_local[1]), float(b.head_local[2])
            # Distance from wrist joint; fade smoothly to 0 within 0.22m of hand/fingers
            dist = np.sqrt((x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2)
            hand_fade *= smoothstep(0.12, 0.22, dist)
            # Zero out every vertex more lateral than the wrist joint (all fingers/palms)
            if bx < 0:
                hand_fade *= smoothstep(bx + 0.04, bx + 0.12, x)
            else:
                hand_fade *= smoothstep(bx - 0.04, bx - 0.12, x)
    else:
        hand_fade = 1.0 - smoothstep(0.28, 0.36, np.abs(x))

    body_mask = head_fade * feet_fade * hand_fade

    # Radial horizontal vector from spine midline (X=0, Y=0)
    r_xz = np.sqrt(x * x + y * y) + 1e-6
    rx = x / r_xz
    ry = y / r_xz

    # Also compute vertex normals for clean outward expansion (build_heavy / muscle_tone)
    normals = np.empty(n * 3, dtype=np.float32)
    body_obj.data.vertices.foreach_get("normal", normals)
    nm = normals.reshape((n, 3))

    if not body_obj.data.shape_keys:
        body_obj.shape_key_add(name="Basis", from_mix=False)

    def add_key(name, delta):
        kb = body_obj.shape_key_add(name=name, from_mix=False)
        target = (co + delta).astype(np.float32).ravel()
        kb.data.foreach_set("co", target)

    # 1. build_slim: gentle radial slimming across torso/limbs (preserves height & face)
    torso_lim = body_mask * (1.0 - 0.55 * smoothstep(0.72, 0.82, zn))
    d_slim = -0.012 * nm * torso_lim[:, None]
    d_slim[:, 2] = 0.0
    add_key("build_slim", d_slim)

    # 2. build_heavy: soft outward expansion, strongest around midsection/thighs/hips
    heavy_w = body_mask * (0.45 + 0.65 * bell(zn, 0.56, 0.24))
    d_heavy = 0.022 * nm * heavy_w[:, None]
    d_heavy[:, 2] *= 0.25
    add_key("build_heavy", d_heavy)

    # 3. muscle_tone: subtle expansion on shoulders, upper arms, chest, thighs, calves
    m_w = body_mask * (
        0.85 * bell(zn, 0.77, 0.09)
        + 0.75 * bell(zn, 0.70, 0.08)
        + 0.65 * bell(zn, 0.38, 0.14)
        + 0.55 * bell(zn, 0.19, 0.09)
    )
    d_muscle = 0.011 * nm * m_w[:, None]
    d_muscle[:, 2] *= 0.2
    add_key("muscle_tone", d_muscle)

    # 4. shoulder_width: lateral widening around shoulder line (zn ~ 0.78-0.82)
    sh_w = bell(zn, 0.79, 0.08) * head_fade
    d_sh = np.zeros_like(co)
    d_sh[:, 0] = np.sign(x) * 0.032 * sh_w * smoothstep(0.05, 0.18, np.abs(x))
    add_key("shoulder_width", d_sh)

    # 5. chest_size: ribcage / pectoral breadth & depth (distinct from breast tissue, identical on all bases)
    # Front faces -Y in Blender. Use a wide, soft front mask so the torso sides never crease.
    front_mask = smoothstep(0.02, -0.10, y)
    ax = np.abs(x)
    pec_z = np.exp(-0.5 * ((zn - 0.742) / 0.060) ** 2)
    pec_x = (1.0 - smoothstep(0.11, 0.23, ax)) * (0.35 + 0.65 * smoothstep(0.0, 0.06, ax))
    pec_w = pec_z * pec_x * front_mask * head_fade * hand_fade
    d_chest = np.zeros_like(co)
    d_chest[:, 1] = -0.024 * pec_w
    d_chest[:, 0] = np.sign(x) * 0.008 * pec_w
    add_key("chest_size", d_chest)

    # 5b. breast_size: smooth rounded breast volume (available on fem, masc, and neutral)
    dome = np.exp(-0.5 * (((ax - 0.082) / 0.062) ** 2 + ((zn - 0.722) / 0.052) ** 2))
    breast_w = dome * front_mask * head_fade * hand_fade
    d_breast = np.zeros_like(co)
    d_breast[:, 1] = -0.036 * breast_w
    d_breast[:, 0] = np.sign(x) * 0.006 * breast_w
    d_breast[:, 2] = -0.005 * breast_w
    add_key("breast_size", d_breast)

    # 5c. breast_firmness: vertical lift / perky roundness (+1) vs natural teardrop/relaxed drop (-1)
    bust_zone = (
        np.exp(-0.5 * (((ax - 0.082) / 0.064) ** 2 + ((zn - 0.720) / 0.056) ** 2))
        * front_mask
        * head_fade
        * hand_fade
    )
    d_bfirm = np.zeros_like(co)
    d_bfirm[:, 2] = 0.022 * bust_zone
    d_bfirm[:, 1] = -0.008 * bust_zone * (smoothstep(0.71, 0.76, zn) - smoothstep(0.71, 0.66, zn))
    add_key("breast_firmness", d_bfirm)

    # 5d. breast_spacing: wider lateral separation (+1) vs closer cleavage (-1)
    bspace_zone = (
        np.exp(-0.5 * (((ax - 0.082) / 0.058) ** 2 + ((zn - 0.720) / 0.052) ** 2))
        * smoothstep(0.008, 0.04, ax)
        * front_mask
        * head_fade
        * hand_fade
    )
    d_bspace = np.zeros_like(co)
    d_bspace[:, 0] = np.sign(x) * 0.018 * bspace_zone
    add_key("breast_spacing", d_bspace)

    # 5e. breast_shape: fuller upper rounded dome (+1) vs sleek tapered teardrop (-1)
    upper_dome = np.exp(-0.5 * (((ax - 0.080) / 0.062) ** 2 + ((zn - 0.742) / 0.044) ** 2))
    lower_tear = np.exp(-0.5 * (((ax - 0.084) / 0.058) ** 2 + ((zn - 0.696) / 0.044) ** 2))
    d_bshape = np.zeros_like(co)
    d_bshape[:, 1] = -0.016 * (upper_dome - lower_tear) * front_mask * head_fade * hand_fade
    d_bshape[:, 0] = np.sign(x) * 0.006 * (upper_dome - 0.5 * lower_tear) * front_mask * head_fade * hand_fade
    add_key("breast_shape", d_bshape)

    # 6. waist_width: lateral + subtle depth pinch/expand around waist (zn ~ 0.60-0.67)
    waist_w = bell(zn, 0.635, 0.075) * (1.0 - smoothstep(0.16, 0.26, np.abs(x)))
    d_waist = np.zeros_like(co)
    d_waist[:, 0] = x * 0.24 * waist_w
    d_waist[:, 1] = y * 0.14 * waist_w
    add_key("waist_width", d_waist)

    # 6b. stomach_size: natural rounded belly forward projection (+1.5 full) vs flat/taut (-1)
    stomach_front = smoothstep(0.04, -0.09, y)
    stomach_z = np.exp(-0.5 * ((zn - 0.595) / 0.058) ** 2)
    stomach_x = 1.0 - smoothstep(0.06, 0.17, ax)
    stomach_w = stomach_z * stomach_x * stomach_front * head_fade * feet_fade * hand_fade
    d_stom = np.zeros_like(co)
    d_stom[:, 1] = -0.048 * stomach_w
    d_stom[:, 0] = np.sign(x) * 0.010 * stomach_w * smoothstep(0.01, 0.12, ax)
    # Slight natural downward weight curve as stomach grows
    d_stom[:, 2] = -0.008 * stomach_w * smoothstep(0.62, 0.54, zn)
    add_key("stomach_size", d_stom)

    # 6c. stomach_firmness: toned/flat abdominal lift (+1) vs soft/lower relaxed belly (-1)
    sf_w = (
        np.exp(-0.5 * ((zn - 0.59) / 0.062) ** 2)
        * (1.0 - smoothstep(0.07, 0.18, ax))
        * stomach_front
        * head_fade
        * feet_fade
        * hand_fade
    )
    d_sfirm = np.zeros_like(co)
    # Positive tightens lower belly slightly upward & flattens; negative softens lower curve downward & outward
    d_sfirm[:, 2] = 0.016 * sf_w
    d_sfirm[:, 1] = 0.014 * sf_w * smoothstep(0.61, 0.54, zn)
    add_key("stomach_firmness", d_sfirm)

    # 7. hip_width: lateral + posterior rounding around pelvis/glutes (zn ~ 0.49-0.57)
    hip_w = bell(zn, 0.525, 0.085) * (1.0 - smoothstep(0.20, 0.30, np.abs(x)))
    d_hip = np.zeros_like(co)
    d_hip[:, 0] = x * 0.26 * hip_w
    d_hip[:, 1] = y * 0.12 * hip_w
    add_key("hip_width", d_hip)

    # 7b. buttock_size: smooth rounded glute volume & posterior projection (+Y in Blender)
    back_mask = smoothstep(-0.02, 0.09, y)
    glute_lobe = (
        np.exp(-0.5 * (((ax - 0.082) / 0.072) ** 2 + ((zn - 0.515) / 0.056) ** 2))
        * back_mask
        * head_fade
        * feet_fade
        * hand_fade
    )
    d_bsize = np.zeros_like(co)
    d_bsize[:, 1] = 0.042 * glute_lobe
    d_bsize[:, 0] = np.sign(x) * 0.012 * glute_lobe
    d_bsize[:, 2] = -0.006 * glute_lobe * smoothstep(0.51, 0.46, zn)
    add_key("buttock_size", d_bsize)

    # 7c. buttock_firmness: lifted/perky glute shelf (+1) vs softer/lower relaxed curve (-1)
    d_btfirm = np.zeros_like(co)
    d_btfirm[:, 2] = 0.024 * glute_lobe
    d_btfirm[:, 1] = 0.010 * glute_lobe * (smoothstep(0.51, 0.56, zn) - smoothstep(0.51, 0.46, zn))
    add_key("buttock_firmness", d_btfirm)

    # 7d. buttock_shape: wide rounded heart/peach shelf (+1) vs compact athletic contour (-1)
    upper_glute = np.exp(-0.5 * (((ax - 0.090) / 0.075) ** 2 + ((zn - 0.538) / 0.045) ** 2))
    lower_glute = np.exp(-0.5 * (((ax - 0.072) / 0.065) ** 2 + ((zn - 0.488) / 0.045) ** 2))
    d_btshape = np.zeros_like(co)
    d_btshape[:, 1] = 0.016 * (upper_glute - lower_glute) * back_mask * head_fade * feet_fade * hand_fade
    d_btshape[:, 0] = np.sign(x) * 0.014 * upper_glute * back_mask * head_fade * feet_fade * hand_fade
    add_key("buttock_shape", d_btshape)

    # 8. torso_ratio: shifts waist/hip height up or down smoothly relative to legs (torso/pelvis only, never arms/hands)
    ratio_w = bell(zn, 0.55, 0.24) * head_fade * feet_fade * (1.0 - smoothstep(0.20, 0.30, np.abs(x)))
    d_ratio = np.zeros_like(co)
    d_ratio[:, 2] = -0.035 * ratio_w
    add_key("torso_ratio", d_ratio)

    return [kb.name for kb in body_obj.data.shape_keys.key_blocks[1:]]


def add_face_sculpt_shape_keys(body_obj, arm_obj):
    """
    Authors Limelight's 17 FACE_SCULPT_SLIDERS shape keys directly onto the body/head
    mesh relative to the Head bone position so every slider works identically across
    fem_base, masc_base, and neutral_base.
    Blender Z-up: X = left/right, Y = front(-)/back(+), Z = up.
    """
    head_bone = arm_obj.data.bones.get("mixamorig:Head") if arm_obj else None
    n = len(body_obj.data.vertices)
    basis = np.empty(n * 3, dtype=np.float32)
    body_obj.data.vertices.foreach_get("co", basis)
    co = basis.reshape((n, 3))
    x, y, z = co[:, 0], co[:, 1], co[:, 2]

    z_max = float(z.max())
    if head_bone:
        hz0 = float(head_bone.head_local[2])
    else:
        hz0 = z_max - 0.24

    # Normalized head coordinates: face height ~0.23m
    fh = max(0.18, z_max - hz0)
    # Approximate facial feature planes in normalized [0..1] from neck-base/jaw to crown
    zf = (z - hz0) / fh
    # Front-of-face mask (in Blender, front faces -Y)
    front_y = float(y[zf > 0.35].min()) if np.any(zf > 0.35) else -0.10
    front_mask = smoothstep(front_y + 0.11, front_y + 0.03, y) * smoothstep(0.0, 0.12, zf) * (1.0 - smoothstep(0.95, 1.05, zf))

    def gauss2(x0, z0, sx, sz):
        return np.exp(-0.5 * (((x - x0) / sx) ** 2 + ((zf - z0) / sz) ** 2))

    def sym_gauss(abs_x0, z0, sx, sz):
        return gauss2(abs_x0, z0, sx, sz) + gauss2(-abs_x0, z0, sx, sz)

    if not body_obj.data.shape_keys:
        body_obj.shape_key_add(name="Basis", from_mix=False)

    def add_key(name, delta):
        kb = body_obj.shape_key_add(name=name, from_mix=False)
        target = (co + delta).astype(np.float32).ravel()
        kb.data.foreach_set("co", target)

    # Eyes (zf ~ 0.50, |x| ~ 0.032)
    eye_m = sym_gauss(0.032, 0.50, 0.018, 0.08) * front_mask
    d = np.zeros_like(co)
    d[:, 0] = (x - np.sign(x) * 0.032) * 0.32 * eye_m
    d[:, 2] = (zf - 0.50) * fh * 0.32 * eye_m
    add_key("eye_size", d)

    d = np.zeros_like(co)
    d[:, 0] = np.sign(x) * 0.008 * eye_m
    add_key("eye_spacing", d)

    d = np.zeros_like(co)
    d[:, 2] = (np.abs(x) - 0.032) * 0.38 * eye_m
    add_key("eye_tilt", d)

    # Brows (zf ~ 0.61, |x| ~ 0.032)
    brow_m = sym_gauss(0.032, 0.61, 0.022, 0.065) * front_mask
    d = np.zeros_like(co)
    d[:, 2] = 0.009 * brow_m
    add_key("brow_height", d)

    d = np.zeros_like(co)
    d[:, 2] = 0.008 * sym_gauss(0.042, 0.615, 0.014, 0.06) * front_mask
    add_key("brow_arch", d)

    # Nose (x ~ 0, zf ~ 0.34..0.52)
    bridge_m = gauss2(0.0, 0.48, 0.014, 0.08) * front_mask
    d = np.zeros_like(co)
    d[:, 1] = -0.010 * bridge_m
    add_key("nose_bridge", d)

    ala_m = gauss2(0.0, 0.34, 0.024, 0.07) * front_mask
    d = np.zeros_like(co)
    d[:, 0] = x * 0.35 * ala_m
    add_key("nose_width", d)

    d = np.zeros_like(co)
    d[:, 2] = -0.010 * gauss2(0.0, 0.34, 0.022, 0.085) * front_mask
    add_key("nose_length", d)

    tip_m = gauss2(0.0, 0.33, 0.016, 0.055) * front_mask
    d = np.zeros_like(co)
    d[:, 2] = 0.008 * tip_m
    d[:, 1] = -0.004 * tip_m
    add_key("nose_tip_angle", d)

    # Lips (x ~ 0, zf ~ 0.21..0.28)
    lip_m = gauss2(0.0, 0.23, 0.028, 0.055) * front_mask
    d = np.zeros_like(co)
    d[:, 0] = x * 0.32 * lip_m
    add_key("lip_width", d)

    ulip_m = gauss2(0.0, 0.25, 0.020, 0.032) * front_mask
    d = np.zeros_like(co)
    d[:, 1] = -0.007 * ulip_m
    d[:, 2] = 0.003 * ulip_m
    add_key("lip_fullness_upper", d)

    llip_m = gauss2(0.0, 0.205, 0.020, 0.034) * front_mask
    d = np.zeros_like(co)
    d[:, 1] = -0.008 * llip_m
    d[:, 2] = -0.003 * llip_m
    add_key("lip_fullness_lower", d)

    # Cheeks (|x| ~ 0.055, zf ~ 0.36..0.44)
    cheek_m = sym_gauss(0.055, 0.41, 0.026, 0.11) * front_mask
    d = np.zeros_like(co)
    d[:, 0] = np.sign(x) * 0.011 * cheek_m
    add_key("cheekbone_width", d)

    cfull_m = sym_gauss(0.044, 0.33, 0.028, 0.11) * front_mask
    d = np.zeros_like(co)
    d[:, 1] = -0.010 * cfull_m
    d[:, 0] = np.sign(x) * 0.007 * cfull_m
    add_key("cheek_fullness", d)

    # Jaw & Chin (zf ~ 0.05..0.24)
    jaw_m = sym_gauss(0.052, 0.18, 0.028, 0.11) * smoothstep(front_y + 0.14, front_y + 0.05, y)
    d = np.zeros_like(co)
    d[:, 0] = np.sign(x) * 0.012 * jaw_m
    add_key("jaw_width", d)

    chin_m = gauss2(0.0, 0.10, 0.026, 0.075) * front_mask
    d = np.zeros_like(co)
    d[:, 2] = -0.012 * chin_m
    add_key("chin_length", d)

    d = np.zeros_like(co)
    d[:, 1] = -0.012 * chin_m
    add_key("chin_projection", d)

    return [kb.name for kb in body_obj.data.shape_keys.key_blocks[1:]]


def build_one(key):
    cfg = PRESETS[key]
    os.makedirs(OUT_DIR, exist_ok=True)
    blend_out = os.path.join(OUT_DIR, f"{cfg['base']}_mpfb.blend")
    glb_out = os.path.join(OUT_DIR, f"{cfg['base']}_mpfb.glb")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    AssetService.update_all_asset_lists()

    macro = TargetService.get_default_macro_info_dict()
    macro["gender"] = cfg["gender"]
    macro["age"] = cfg["age"]
    macro["muscle"] = cfg["muscle"]
    macro["weight"] = cfg["weight"]
    macro["proportions"] = cfg["proportions"]
    macro["height"] = cfg["height"]
    macro["cupsize"] = cfg["cupsize"]
    macro["firmness"] = cfg["firmness"]
    macro["race"] = {"asian": 0.25, "caucasian": 0.55, "african": 0.20}

    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
        macro_detail_dict=macro,
    )
    basemesh.name = f"{cfg['base']}_body"

    rig = HumanService.add_builtin_rig(basemesh, "mixamo", import_weights=True)
    rig.name = f"{cfg['base']}_rig"

    skins = AssetService.get_asset_list("skins")
    skin_key = cfg["skin"] if cfg["skin"] in skins else next(iter(skins.keys()))
    HumanService.set_character_skin(
        skins[skin_key]["full_path"],
        basemesh,
        skin_type="MAKESKIN",
        material_instances=False,
    )

    def attach(section, preferred_name, asset_type):
        assets = AssetService.get_asset_list(section)
        akey = preferred_name if preferred_name in assets else next(iter(assets.keys()))
        return HumanService.add_mhclo_asset(
            assets[akey]["full_path"],
            basemesh,
            asset_type=asset_type,
            subdiv_levels=0,
            material_type="MAKESKIN",
            set_up_rigging=True,
            interpolate_weights=True,
        )

    eyes_obj = attach("eyes", "Low-poly", "Eyes")
    if eyes_obj:
        eyes_obj.name = f"{cfg['base']}_eyes"
    attach("eyebrows", cfg["brows"], "Eyebrows")
    attach("eyelashes", "Eyelashes01", "Eyelashes")
    attach("teeth", "Teeth base", "Teeth")
    attach("tongue", "Tongue01", "Tongue")

    # Attach all 10 CC0 MPFB2 hairstyles as toggleable hair_<Name> meshes
    # (Limelight defaults to Bald and lets users switch styles + tint live!)
    hair_assets = AssetService.get_asset_list("hair")
    for hair_name in sorted(hair_assets.keys()):
        h_obj = HumanService.add_mhclo_asset(
            hair_assets[hair_name]["full_path"],
            basemesh,
            asset_type="Hair",
            subdiv_levels=0,
            material_type="MAKESKIN",
            set_up_rigging=True,
            interpolate_weights=True,
        )
        if h_obj:
            h_obj.name = f"hair_{hair_name}"
            if h_obj.data:
                h_obj.data.name = f"hair_{hair_name}"

    TargetService.bake_targets(basemesh)

    # Apply MASK modifier to remove hidden MakeHuman helper cages
    bpy.context.view_layer.objects.active = basemesh
    basemesh.select_set(True)
    for mod in list(basemesh.modifiers):
        if mod.type == "MASK":
            mod.show_viewport = True
            bpy.ops.object.modifier_apply(modifier=mod.name)
    basemesh.select_set(False)

    # Purge non-bone vertex groups and normalize deform weights to max 4
    bone_names = set(rig.data.bones.keys())
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        for p in obj.data.polygons:
            p.use_smooth = True
        for vg in list(obj.vertex_groups):
            if vg.name not in bone_names:
                obj.vertex_groups.remove(vg)

    # Apply Subsurf level 1 on body & eyes BEFORE authoring shape keys (so glTF exports both smoothly!)
    for obj in [basemesh, eyes_obj]:
        if not obj:
            continue
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        sub = obj.modifiers.new(name="Subsurf", type="SUBSURF")
        sub.levels = 1
        sub.render_levels = 1
        bpy.ops.object.modifier_move_to_index(modifier=sub.name, index=0)
        bpy.ops.object.modifier_apply(modifier=sub.name)
        if obj.vertex_groups:
            bpy.ops.object.vertex_group_limit_total(group_select_mode="BONE_DEFORM", limit=4)
            bpy.ops.object.vertex_group_normalize_all(group_select_mode="BONE_DEFORM", lock_active=False)
        obj.select_set(False)

    # Normalize remaining meshes
    for obj in bpy.data.objects:
        if obj.type == "MESH" and obj not in (basemesh, eyes_obj) and obj.vertex_groups:
            bpy.context.view_layer.objects.active = obj
            obj.select_set(True)
            bpy.ops.object.vertex_group_limit_total(group_select_mode="BONE_DEFORM", limit=4)
            bpy.ops.object.vertex_group_normalize_all(group_select_mode="BONE_DEFORM", lock_active=False)
            obj.select_set(False)

    # Fix material alphaMode: strictly OPAQUE for solid meshes; CLIP for brows/lashes
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        lower = mat.name.lower()
        is_alpha_hair = any(
            k in lower
            for k in (
                "eyebrow",
                "eyelash",
                "hair",
                "lash",
                "brow",
                "afro",
                "bob",
                "braid",
                "long01",
                "ponytail",
                "short0",
            )
        )
        if is_alpha_hair:
            if hasattr(mat, "blend_method"):
                mat.blend_method = "CLIP"
            if hasattr(mat, "alpha_threshold"):
                mat.alpha_threshold = 0.35
        else:
            alpha_inp = bsdf.inputs.get("Alpha")
            if alpha_inp:
                for link in list(alpha_inp.links):
                    mat.node_tree.links.remove(link)
                alpha_inp.default_value = 1.0
            if hasattr(mat, "blend_method"):
                mat.blend_method = "OPAQUE"
            if hasattr(mat, "surface_render_method"):
                mat.surface_render_method = "DITHERED"

    # Author Limelight's 8 BodyMorphWeights + 17 FACE_SCULPT_SLIDERS shape keys on the body mesh
    add_body_morph_shape_keys(basemesh, rig, preset_key=key)
    morph_names = add_face_sculpt_shape_keys(basemesh, rig)

    zs = [v.co.z for v in basemesh.data.vertices]
    print(
        f"[{key}] HEIGHT={max(zs)-min(zs):.3f}m, VERTS={len(basemesh.data.vertices)}, "
        f"BONES={len(bone_names)}, MORPHS={len(morph_names)} ({', '.join(morph_names)})"
    )

    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=blend_out)

    bpy.ops.export_scene.gltf(
        filepath=glb_out,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="WEBP",
        export_image_quality=90,
        export_skins=True,
        export_all_influences=False,
        export_morph=True,
        export_morph_normal=False,
        export_morph_tangent=False,
        export_draco_mesh_compression_enable=False,
    )

    with open(glb_out, "rb") as f:
        f.read(12)
        chunk_len, _ = struct.unpack("<II", f.read(8))
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))
    for m in gltf.get("materials", []):
        print(f"  [{key}] GLB MAT: {m.get('name')} alphaMode={m.get('alphaMode', 'OPAQUE')}")
    print(f"  [{key}] SAVED: {glb_out} ({os.path.getsize(glb_out)/1024/1024:.2f} MB)")


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["all"]
    targets = ["fem", "masc", "neutral"] if "all" in args else [a for a in args if a in PRESETS]
    for t in targets:
        build_one(t)


if __name__ == "__main__":
    main()
