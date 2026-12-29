"""
Reusable Limelight MPFB2 -> GLB exporter for Blender 4.5+ (portable).

Usage:
  "D:\Program Files\Blender\blender.exe" --background --python scripts/export-mpfb-glb.py -- <input.blend> <output.glb>

Applies all verified Limelight WebGL/glTF hygiene passes before exporting:
  1. Applies any active MASK modifiers (strips MakeHuman helper cages)
  2. Applies SUBSURF modifiers on meshes without shape keys (preserving morphs)
  3. Sets smooth shading
  4. Purges all non-bone helper vertex groups so 4-weight slots belong strictly to deform bones
  5. Limits and normalizes BONE_DEFORM weights to max 4 influences per vertex
  6. Sets OPAQUE on solid anatomy/body/eyes/teeth/tongue; keeps alpha (CLIP) only on brows/lashes/hair/lace/cornea/glass
  7. Exports compact WebP (quality 90, no Draco) GLB and prints material alphaMode + file size summary
"""

import json
import os
import struct
import sys
import bpy


def parse_args():
    argv = sys.argv
    if "--" not in argv:
        raise SystemExit(
            "Usage: blender --background --python scripts/export-mpfb-glb.py -- <input.blend> <output.glb>"
        )
    args = argv[argv.index("--") + 1 :]
    if len(args) < 2:
        raise SystemExit("Provide both <input.blend> and <output.glb>.")
    return os.path.abspath(args[0]), os.path.abspath(args[1])


def main():
    blend_in, glb_out = parse_args()
    os.makedirs(os.path.dirname(glb_out), exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=blend_in)

    armature = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    bone_names = set(armature.data.bones.keys()) if armature else set()

    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)

        # 1. Apply MASK modifiers first while helper groups still exist
        for mod in list(obj.modifiers):
            if mod.type == "MASK":
                mod.show_viewport = True
                bpy.ops.object.modifier_apply(modifier=mod.name)

        # 2. Apply SUBSURF modifiers on meshes without shape keys so morphs are preserved
        if not obj.data.shape_keys:
            for mod in list(obj.modifiers):
                if mod.type == "SUBSURF":
                    mod.show_viewport = True
                    bpy.ops.object.modifier_apply(modifier=mod.name)

        # 3. Smooth shading
        for poly in obj.data.polygons:
            poly.use_smooth = True

        # 4. Purge non-bone vertex groups and normalize to max 4 deform weights
        if bone_names and obj.vertex_groups:
            for vg in list(obj.vertex_groups):
                if vg.name not in bone_names:
                    obj.vertex_groups.remove(vg)
            if obj.vertex_groups:
                bpy.ops.object.vertex_group_limit_total(group_select_mode="BONE_DEFORM", limit=4)
                bpy.ops.object.vertex_group_normalize_all(group_select_mode="BONE_DEFORM", lock_active=False)

        obj.select_set(False)

    # 5. Enforce OPAQUE on solid anatomy/body/eyes/teeth/tongue; keep alpha on brows/lashes/hair/lace/cornea/glass
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        lower = mat.name.lower()
        is_alpha_overlay = any(
            k in lower for k in ("eyebrow", "eyelash", "hair", "lash", "brow", "lace", "cornea", "glass")
        )
        if is_alpha_overlay:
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

    # 6. Export compact WebP GLB (does not overwrite the input .blend)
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
        print("GLB MAT:", m.get("name"), "alphaMode=", m.get("alphaMode", "OPAQUE"))
    print(f"EXPORTED: {glb_out} ({os.path.getsize(glb_out) / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
