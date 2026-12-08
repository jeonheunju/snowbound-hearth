"""
Convert Hyper3D 1M-tri textured OBJ axe archives into lightweight stylized
game-ready .glb assets for SNOWBOUND HEARTH (1st-person viewmodels, Tier 0..3).
"""

import io
import json
import math
import os
import shutil
import struct
import tempfile
import zipfile

import numpy as np
import pymeshlab
import trimesh
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

DESKTOP_DIR = r"C:\Users\EUNJU\Desktop\장작패기 게임"
PROJECT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_PROJECT_DIR = os.path.join(PROJECT_DIR, "assets", "models")
OUT_DESKTOP_DIR = os.path.join(DESKTOP_DIR, "stylized_glb")
DEBUG_OUT_DIR = os.environ.get("AXE_DEBUG_DIR", "")

JOBS = [
    {
        "tier": 0,
        "zip_name": "0896a3c1-264f-49d0-b735-a4c15348231b.zip",
        "out_project": "axe_tier0.glb",
        "out_desktop": "axe_tier0_hatchet.glb",
        "target_tris": 3200,
        "roughness": 0.78,
        "metallic": 0.14,
        "rot_y_deg": 180.0,
        "double_bit": False,
        "wood_tint": "tier0_walnut",
        "emissive_mode": None,
        "emissive_factor": [0.0, 0.0, 0.0],
    },
    {
        "tier": 1,
        "zip_name": "4241a5ce-f702-498c-a0b3-6b7e845af88f.zip",
        "out_project": "axe_tier1.glb",
        "out_desktop": "axe_tier1_iron.glb",
        "target_tris": 3400,
        "roughness": 0.70,
        "metallic": 0.24,
        "rot_y_deg": 180.0,
        "double_bit": False,
        "wood_tint": "tier1_walnut",
        "emissive_mode": None,
        "emissive_factor": [0.0, 0.0, 0.0],
    },
    {
        "tier": 2,
        "zip_name": "12955719-6f59-45b5-ad7f-9da771183e73.zip",
        "out_project": "axe_tier2.glb",
        "out_desktop": "axe_tier2_steel.glb",
        "target_tris": 3400,
        "roughness": 0.62,
        "metallic": 0.28,
        "rot_y_deg": 90.0,
        "double_bit": True,
        "wood_tint": None,
        "emissive_mode": "edge_accent",
        "emissive_factor": [1.0, 0.55, 0.20],
    },
    {
        "tier": 3,
        "zip_name": "afc47306-2c44-483c-b557-c89f8022d66b.zip",
        "out_project": "axe_tier3.glb",
        "out_desktop": "axe_tier3_flame.glb",
        "target_tris": 3500,
        "roughness": 0.56,
        "metallic": 0.26,
        "rot_y_deg": 180.0,
        "double_bit": False,
        "wood_tint": None,
        "emissive_mode": "molten_amber",
        "emissive_factor": [1.0, 0.72, 0.22],
    },
]


def stylize_axe_diffuse(raw_bytes: bytes, wood_tint: str | None) -> Image.Image:
    im = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    im = im.resize((1024, 1024), Image.Resampling.LANCZOS)

    # Subtle painterly faceted tone simplification matching the hearth & KakaoTalk art look
    med = im.filter(ImageFilter.MedianFilter(size=3))
    soft = im.filter(ImageFilter.SMOOTH)
    blended = Image.blend(soft, med, 0.55)
    poster = ImageOps.posterize(blended, 5)
    stylized = Image.blend(blended, poster, 0.16)

    stylized = ImageEnhance.Color(stylized).enhance(1.16)
    stylized = ImageEnhance.Contrast(stylized).enhance(1.10)

    arr = np.asarray(stylized, dtype=np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    luma = (r + g + b) / 3.0

    if wood_tint == "tier0_walnut":
        # Gently warm & deepen pale/grayish wooden handle streaks toward rich dark walnut,
        # leaving neutral charcoal steel & bright silver edge bevel untouched.
        wood_mask = (r > b + 6.0) & (r >= g - 2.0) & (luma > 34.0)
        pale_boost = np.clip((luma - 82.0) / 85.0, 0.0, 1.0)
        atten = 1.0 - 0.16 * pale_boost
        arr[wood_mask, 0] = np.clip(arr[wood_mask, 0] * 1.05 * atten[wood_mask], 0.0, 255.0)
        arr[wood_mask, 1] = np.clip(arr[wood_mask, 1] * 0.94 * atten[wood_mask], 0.0, 255.0)
        arr[wood_mask, 2] = np.clip(arr[wood_mask, 2] * 0.78 * atten[wood_mask], 0.0, 255.0)
    elif wood_tint == "tier1_walnut":
        # Shift mustard-ochre wood pixels gently toward warm walnut brown while keeping
        # bright gold rivets (luma >= 145) and dark leather/slate blade intact.
        ochre_wood = (r > g + 12.0) & (g > b + 16.0) & (b < 88.0) & (luma > 55.0) & (luma < 142.0)
        arr[ochre_wood, 0] = np.clip(arr[ochre_wood, 0] * 0.94, 0.0, 255.0)
        arr[ochre_wood, 1] = np.clip(arr[ochre_wood, 1] * 0.80, 0.0, 255.0)
        arr[ochre_wood, 2] = np.clip(arr[ochre_wood, 2] * 0.88 + 4.0, 0.0, 255.0)

    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
    return out.resize((512, 512), Image.Resampling.LANCZOS)


def build_axe_emissive(diffuse_512: Image.Image, mode: str) -> Image.Image:
    arr = np.asarray(diffuse_512, dtype=np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    em = np.zeros_like(arr)

    if mode == "edge_accent":
        # Tier 2: isolate thin fiery-orange bevel inner accent strips only
        # Exclude dull dark brown leather (low R) and pale peach/copper collar (higher B).
        orange_score = np.clip((r - g - 45.0) / 48.0, 0.0, 1.0)
        chroma_score = np.clip((r - b - 78.0) / 52.0, 0.0, 1.0)
        low_b_guard = np.clip((64.0 - b) / 22.0, 0.0, 1.0)
        bright_guard = np.clip((r - 115.0) / 45.0, 0.0, 1.0)
        mask = orange_score * chroma_score * low_b_guard * bright_guard
        em[..., 0] = mask * 255.0
        em[..., 1] = mask * 145.0
        em[..., 2] = mask * 52.0
    elif mode == "molten_amber":
        # Tier 3: golden-amber crystal facets & molten heated blade edge
        warmth = np.clip(((r - b) - 55.0) / 70.0, 0.0, 1.0)
        luma_gate = np.clip((r - 140.0) / 65.0, 0.0, 1.0) * np.clip((g - 68.0) / 55.0, 0.0, 1.0)
        mask = np.power(warmth * luma_gate, 0.85)
        em[..., 0] = np.minimum(255.0, mask * (r * 1.15 + 30.0))
        em[..., 1] = np.minimum(255.0, mask * (g * 1.10 + 14.0))
        em[..., 2] = np.minimum(255.0, mask * (b * 0.60))

    em_img = Image.fromarray(np.clip(em, 0, 255).astype(np.uint8), mode="RGB")
    return em_img.filter(ImageFilter.GaussianBlur(radius=0.6))


def verify_glb(glb_path: str) -> dict:
    with open(glb_path, "rb") as f:
        data = f.read()
    magic, version, _ = struct.unpack("<4sII", data[:12])
    assert magic == b"glTF" and version == 2
    json_len, chunk_type = struct.unpack("<II", data[12:20])
    assert chunk_type == 0x4E4F534A
    gltf = json.loads(data[20 : 20 + json_len].decode("utf-8"))

    mesh0 = gltf["meshes"][0]["primitives"][0]
    attrs = mesh0["attributes"]
    assert "POSITION" in attrs, "GLB missing POSITION attribute"
    assert "TEXCOORD_0" in attrs, "GLB missing TEXCOORD_0 UV attribute"
    pos_count = gltf["accessors"][attrs["POSITION"]]["count"]
    uv_count = gltf["accessors"][attrs["TEXCOORD_0"]]["count"]
    tri_count = gltf["accessors"][mesh0["indices"]]["count"] // 3
    mat = gltf["materials"][0]
    tex_count = len(gltf.get("textures", []))
    return {
        "bytes": len(data),
        "kb": round(len(data) / 1024, 1),
        "verts": pos_count,
        "uvs": uv_count,
        "tris": tri_count,
        "textures": tex_count,
        "has_emissive": "emissiveTexture" in mat,
        "has_normal": "normalTexture" in mat,
    }


def process_job(job: dict):
    zip_path = os.path.join(DESKTOP_DIR, job["zip_name"])
    os.makedirs(OUT_PROJECT_DIR, exist_ok=True)
    os.makedirs(OUT_DESKTOP_DIR, exist_ok=True)
    if DEBUG_OUT_DIR:
        os.makedirs(DEBUG_OUT_DIR, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmpdir:
        with zipfile.ZipFile(zip_path) as z:
            z.extract("base.obj", tmpdir)
            df_raw = z.read("texture_diffuse.png")

        raw_obj = os.path.join(tmpdir, "base.obj")
        diffuse_img = stylize_axe_diffuse(df_raw, job["wood_tint"])
        emissive_img = build_axe_emissive(diffuse_img, job["emissive_mode"]) if job["emissive_mode"] else None

        if DEBUG_OUT_DIR:
            diffuse_img.save(os.path.join(DEBUG_OUT_DIR, f"tier{job['tier']}_diffuse.png"), format="PNG")
            if emissive_img is not None:
                emissive_img.save(os.path.join(DEBUG_OUT_DIR, f"tier{job['tier']}_emissive.png"), format="PNG")

        # Decimate with texture seam preservation
        ms = pymeshlab.MeshSet()
        ms.load_new_mesh(raw_obj)
        ms.meshing_decimation_quadric_edge_collapse_with_texture(
            targetfacenum=job["target_tris"],
            qualitythr=0.5,
            extratcoordw=1.0,
            preserveboundary=True,
            boundaryweight=1.0,
            optimalplacement=True,
            preservenormal=False,
            planarquadric=True,
        )

        dec_obj = os.path.join(tmpdir, "decimated.obj")
        ms.save_current_mesh(dec_obj, save_wedge_texcoord=True, save_vertex_normal=True)

        # Load keeping exact UV wedge vertices intact (process=False)
        loaded = trimesh.load(dec_obj, force="mesh", process=False)
        if not isinstance(loaded, trimesh.Trimesh):
            loaded = loaded.dump(concatenate=True)

        # Center on shaft lower-middle centerline (not full bbox!) so grip fits 1st-person hand
        verts = loaded.vertices
        min_y = float(verts[:, 1].min())
        max_y = float(verts[:, 1].max())
        height = max_y - min_y
        shaft_mask = (verts[:, 1] >= min_y + 0.20 * height) & (verts[:, 1] <= min_y + 0.55 * height)
        sx = float(np.median(verts[shaft_mask, 0]))
        sz = float(np.median(verts[shaft_mask, 2]))
        loaded.apply_translation([-sx, -min_y, -sz])

        if abs(job["rot_y_deg"]) > 1e-4:
            rot = trimesh.transformations.rotation_matrix(math.radians(job["rot_y_deg"]), [0, 1, 0])
            loaded.apply_transform(rot)

        # Post-transform geometric assertions
        v_post = loaded.vertices
        post_min_y = float(v_post[:, 1].min())
        post_max_y = float(v_post[:, 1].max())
        post_h = post_max_y - post_min_y
        assert abs(post_min_y) < 1e-3, f"Tier {job['tier']} min_y expected ~0, got {post_min_y}"

        shaft_post = (v_post[:, 1] >= 0.20 * post_h) & (v_post[:, 1] <= 0.55 * post_h)
        post_sx = float(np.median(v_post[shaft_post, 0]))
        post_sz = float(np.median(v_post[shaft_post, 2]))
        assert abs(post_sx) < 0.015 and abs(post_sz) < 0.015, (
            f"Tier {job['tier']} shaft off-center after transform: ({post_sx:.4f}, {post_sz:.4f})"
        )

        head_post = v_post[v_post[:, 1] >= 0.72 * post_h]
        hx_min, hx_max = float(head_post[:, 0].min()), float(head_post[:, 0].max())
        hz_min, hz_max = float(head_post[:, 2].min()), float(head_post[:, 2].max())
        if job["double_bit"]:
            assert (hz_max - hz_min) > 2.0 * (hx_max - hx_min), (
                f"Tier {job['tier']} double-bit blades expected to span +-Z, got X=[{hx_min:.3f},{hx_max:.3f}] Z=[{hz_min:.3f},{hz_max:.3f}]"
            )
        else:
            assert abs(hz_min) > abs(hz_max), (
                f"Tier {job['tier']} blade must face -Z, got head Z=[{hz_min:.3f}, {hz_max:.3f}]"
            )

        uv = getattr(loaded.visual, "uv", None)
        if uv is None or len(uv) != len(loaded.vertices):
            raise RuntimeError(f"Tier {job['tier']} missing valid UV array after OBJ decimation!")

        mat_kwargs = {
            "name": f"axe_tier{job['tier']}_stylized",
            "baseColorTexture": diffuse_img,
            "roughnessFactor": job["roughness"],
            "metallicFactor": job["metallic"],
        }
        if emissive_img is not None:
            mat_kwargs["emissiveTexture"] = emissive_img
            mat_kwargs["emissiveFactor"] = job["emissive_factor"]

        pbr = trimesh.visual.material.PBRMaterial(**mat_kwargs)
        loaded.visual = trimesh.visual.TextureVisuals(uv=uv, material=pbr)

        out_proj_path = os.path.join(OUT_PROJECT_DIR, job["out_project"])
        out_desk_path = os.path.join(OUT_DESKTOP_DIR, job["out_desktop"])
        glb_bytes = loaded.export(file_type="glb")
        with open(out_proj_path, "wb") as f:
            f.write(glb_bytes)
        shutil.copy2(out_proj_path, out_desk_path)

        stats = verify_glb(out_proj_path)
        assert stats["has_normal"] is False
        new_bounds = loaded.bounds
        print(
            f"[Axe Tier {job['tier']}] -> {job['out_project']} ({stats['kb']} KB, {stats['tris']} tris, "
            f"{stats['verts']} verts, uv={stats['uvs']}, tex={stats['textures']}, emissive={stats['has_emissive']}) "
            f"shaft=({post_sx:+.4f},{post_sz:+.4f}) headZ=[{hz_min:+.3f},{hz_max:+.3f}] "
            f"bbox=({new_bounds[0][0]:.2f}..{new_bounds[1][0]:.2f}, {new_bounds[0][1]:.2f}..{new_bounds[1][1]:.2f}, {new_bounds[0][2]:.2f}..{new_bounds[1][2]:.2f})"
        )


if __name__ == "__main__":
    for j in JOBS:
        process_job(j)
