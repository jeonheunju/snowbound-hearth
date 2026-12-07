"""
Convert Hyper3D 1M-tri textured OBJ hearth archives into lightweight stylized
game-ready .glb assets for SNOWBOUND HEARTH.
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

JOBS = [
    {
        "stage": 2,
        "zip_name": "31a15ea4-7e2e-4331-bc22-50a2749b6b57.zip",
        "out_project": "hearth_stage2.glb",
        "out_desktop": "hearth_stage2_stone.glb",
        "target_tris": 4500,
        "roughness": 0.86,
        "metallic": 0.06,
        "emissive_factor": [1.0, 0.72, 0.38],
        "excise_flame": False,
        "clamp_hotspots": True,
        "emissive_scale": 0.58,
    },
    {
        "stage": 3,
        "zip_name": "85eaadfb-9c95-4d0b-b615-7b070bd78821.zip",
        "out_project": "hearth_stage3.glb",
        "out_desktop": "hearth_stage3_stove.glb",
        "target_tris": 5000,
        "roughness": 0.68,
        "metallic": 0.26,
        "emissive_factor": [1.0, 0.86, 0.65],
        "excise_flame": False,
        "clamp_hotspots": False,
        "emissive_scale": 0.85,
    },
    {
        "stage": 4,
        "zip_name": "e0f1a0c4-dff2-4911-b43f-afac9dc30de1.zip",
        "out_project": "hearth_stage4.glb",
        "out_desktop": "hearth_stage4_altar.glb",
        "target_tris": 5500,
        "roughness": 0.86,
        "metallic": 0.06,
        "emissive_factor": [1.0, 0.82, 0.55],
        "excise_flame": True,
        "clamp_hotspots": False,
        "emissive_scale": 0.72,
    },
]


def stylize_diffuse(raw_bytes: bytes, clamp_hotspots: bool) -> Image.Image:
    im = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    im = im.resize((1024, 1024), Image.Resampling.LANCZOS)

    # Edge-preserving painterly simplification: median + smooth + subtle tonal bands
    med = im.filter(ImageFilter.MedianFilter(size=5))
    soft = im.filter(ImageFilter.SMOOTH_MORE)
    blended = Image.blend(soft, med, 0.62)
    poster = ImageOps.posterize(blended, 5)
    stylized = Image.blend(blended, poster, 0.20)

    # Warm stylized lift and contrast crispness for low-poly snow game
    stylized = ImageEnhance.Color(stylized).enhance(1.22)
    stylized = ImageEnhance.Contrast(stylized).enhance(1.14)

    arr = np.asarray(stylized, dtype=np.float32)
    if clamp_hotspots:
        # Tone down baked white-yellow flame hotspots on Stage 2 logs into warm ember amber
        luma = arr.mean(axis=-1)
        warm = (arr[..., 0] > 185) & (arr[..., 1] > 140) & (luma > 155)
        factor = np.clip((luma[warm] - 155.0) / 100.0, 0.0, 1.0)
        target_r = 185.0
        target_g = 96.0
        target_b = 42.0
        arr[warm, 0] = arr[warm, 0] * (1.0 - 0.65 * factor) + target_r * (0.65 * factor)
        arr[warm, 1] = arr[warm, 1] * (1.0 - 0.75 * factor) + target_g * (0.75 * factor)
        arr[warm, 2] = arr[warm, 2] * (1.0 - 0.85 * factor) + target_b * (0.85 * factor)

    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
    return out.resize((512, 512), Image.Resampling.LANCZOS)


def stylize_emissive(raw_bytes: bytes, emissive_scale: float) -> Image.Image:
    im = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    im = im.resize((512, 512), Image.Resampling.BILINEAR)
    im = im.filter(ImageFilter.GaussianBlur(radius=0.8))
    im = ImageEnhance.Color(im).enhance(1.25)

    arr = np.asarray(im, dtype=np.float32)
    maxc = arr.max(axis=-1)
    arr[maxc < 28.0] = 0.0
    # Warm glow bias (more orange-gold, less white wash)
    arr[..., 0] = np.minimum(255.0, arr[..., 0] * emissive_scale * 1.10)
    arr[..., 1] = np.minimum(255.0, arr[..., 1] * emissive_scale * 0.88)
    arr[..., 2] = np.minimum(255.0, arr[..., 2] * emissive_scale * 0.55)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")


def filter_stage4_obj(src_obj: str, dst_obj: str, df_raw: bytes, em_raw: bytes) -> tuple[int, int]:
    """Remove frozen sculpted center flame faces while preserving stone bowl & 4 stone arches."""
    df_arr = np.asarray(Image.open(io.BytesIO(df_raw)).convert("RGB"))
    em_arr = np.asarray(Image.open(io.BytesIO(em_raw)).convert("RGB"))
    h, w = em_arr.shape[:2]

    vs = []
    vts = []
    kept = 0
    removed = 0

    with open(src_obj, "rb") as fin, open(dst_obj, "wb") as fout:
        for raw in fin:
            if raw.startswith(b"v "):
                p = raw.split()
                vs.append((float(p[1]), float(p[2]), float(p[3])))
                fout.write(raw)
            elif raw.startswith(b"vt "):
                p = raw.split()
                vts.append((float(p[1]), float(p[2])))
                fout.write(raw)
            elif raw.startswith((b"vn ", b"o ", b"g ", b"#")):
                fout.write(raw)
            elif raw.startswith(b"f "):
                toks = raw.split()[1:]
                xs, ys, zs = [], [], []
                max_em = 0
                bright_warm = False
                for tok in toks:
                    parts = tok.split(b"/")
                    vi = int(parts[0]) - 1
                    vx, vy, vz = vs[vi]
                    xs.append(vx)
                    ys.append(vy)
                    zs.append(vz)
                    if len(parts) >= 2 and parts[1]:
                        u, v = vts[int(parts[1]) - 1]
                        px = min(w - 1, max(0, int(u * (w - 1))))
                        py = min(h - 1, max(0, int((1.0 - v) * (h - 1))))
                        ev = int(em_arr[py, px].max())
                        if ev > max_em:
                            max_em = ev
                        dr, dg, db = int(df_arr[py, px, 0]), int(df_arr[py, px, 1]), int(df_arr[py, px, 2])
                        if dr > 195 and dg > 110 and db < 145:
                            bright_warm = True

                cx = sum(xs) / len(xs)
                cy = sum(ys) / len(ys)
                cz = sum(zs) / len(zs)
                cr = math.hypot(cx, cz)

                # Sculpted frozen center flame occupies r < 0.41, y in (0.70, 1.48) inside open arches
                if 0.70 < cy < 1.48 and cr < 0.41 and (max_em > 60 or bright_warm):
                    removed += 1
                    continue

                kept += 1
                fout.write(raw)

    return kept, removed


def verify_glb(glb_path: str) -> dict:
    with open(glb_path, "rb") as f:
        data = f.read()
    magic, version, total_len = struct.unpack("<4sII", data[:12])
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

    with tempfile.TemporaryDirectory() as tmpdir:
        with zipfile.ZipFile(zip_path) as z:
            z.extract("base.obj", tmpdir)
            df_raw = z.read("texture_diffuse.png")
            em_raw = z.read("texture_emissive.png")

        raw_obj = os.path.join(tmpdir, "base.obj")
        if job["excise_flame"]:
            filtered_obj = os.path.join(tmpdir, "filtered.obj")
            kept, removed = filter_stage4_obj(raw_obj, filtered_obj, df_raw, em_raw)
            print(f"[Stage {job['stage']}] Flame excised: kept={kept:,} faces, removed={removed:,} faces")
            input_obj = filtered_obj
        else:
            input_obj = raw_obj

        diffuse_img = stylize_diffuse(df_raw, job["clamp_hotspots"])
        emissive_img = stylize_emissive(em_raw, job["emissive_scale"])

        diff_path = os.path.join(tmpdir, "diffuse_stylized.png")
        em_path = os.path.join(tmpdir, "emissive_stylized.png")
        diffuse_img.save(diff_path, format="PNG", optimize=True)
        emissive_img.save(em_path, format="PNG", optimize=True)

        # Decimate with texture preservation in PyMeshLab
        ms = pymeshlab.MeshSet()
        ms.load_new_mesh(input_obj)
        if job["excise_flame"]:
            ms.meshing_remove_connected_component_by_face_number(mincomponentsize=250, removeunref=True)
        ms.meshing_decimation_quadric_edge_collapse_with_texture(
            targetfacenum=job["target_tris"],
            qualitythr=0.5,
            extratcoordw=1.0,
            preserveboundary=not job["excise_flame"],
            boundaryweight=0.25 if job["excise_flame"] else 1.0,
            optimalplacement=True,
            preservenormal=False,
            planarquadric=True,
        )

        dec_obj = os.path.join(tmpdir, "decimated.obj")
        ms.save_current_mesh(dec_obj, save_wedge_texcoord=True, save_vertex_normal=True)

        # Load into trimesh keeping exact UV corners (process=False avoids merging seam vertices!)
        loaded = trimesh.load(dec_obj, force="mesh", process=False)
        if not isinstance(loaded, trimesh.Trimesh):
            loaded = loaded.dump(concatenate=True)

        # Center horizontally (X/Z) and place base flush at y = 0
        bounds = loaded.bounds
        cx = 0.5 * (bounds[0][0] + bounds[1][0])
        min_y = bounds[0][1]
        cz = 0.5 * (bounds[0][2] + bounds[1][2])
        loaded.apply_translation([-cx, -min_y, -cz])

        uv = getattr(loaded.visual, "uv", None)
        if uv is None or len(uv) != len(loaded.vertices):
            raise RuntimeError(f"Stage {job['stage']} missing valid UV array after OBJ decimation!")

        pbr = trimesh.visual.material.PBRMaterial(
            name=f"hearth_stage{job['stage']}_stylized",
            baseColorTexture=diffuse_img,
            emissiveTexture=emissive_img,
            emissiveFactor=job["emissive_factor"],
            roughnessFactor=job["roughness"],
            metallicFactor=job["metallic"],
        )
        loaded.visual = trimesh.visual.TextureVisuals(uv=uv, material=pbr)

        out_proj_path = os.path.join(OUT_PROJECT_DIR, job["out_project"])
        out_desk_path = os.path.join(OUT_DESKTOP_DIR, job["out_desktop"])
        glb_bytes = loaded.export(file_type="glb")
        with open(out_proj_path, "wb") as f:
            f.write(glb_bytes)
        shutil.copy2(out_proj_path, out_desk_path)

        stats = verify_glb(out_proj_path)
        new_bounds = loaded.bounds
        print(
            f"[Stage {job['stage']}] -> {job['out_project']} ({stats['kb']} KB, {stats['tris']} tris, "
            f"{stats['verts']} verts, uv={stats['uvs']}, tex={stats['textures']}, normal={stats['has_normal']}) "
            f"bbox=({new_bounds[0][0]:.2f}..{new_bounds[1][0]:.2f}, {new_bounds[0][1]:.2f}..{new_bounds[1][1]:.2f}, {new_bounds[0][2]:.2f}..{new_bounds[1][2]:.2f})"
        )


if __name__ == "__main__":
    for j in JOBS:
        process_job(j)
