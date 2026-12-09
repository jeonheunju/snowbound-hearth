"""
GLB 크기·원점 정리: 키를 지정 높이(m)로 맞추고, 발바닥 가운데를 원점(바닥 y=0)으로 옮김.
메시 데이터는 건드리지 않고 씬 맨 위에 변환 노드 하나만 씌움 (텍스처·UV 그대로).

    python scripts/normalize_glb.py assets/models/beaver_raw.glb assets/models/beaver.glb --height 0.6
"""

import argparse
import json
import struct
import sys

COMPONENT = {5126: ('f', 4)}


def read_glb(path):
    data = open(path, 'rb').read()
    magic, version, length = struct.unpack('<4sII', data[:12])
    if magic != b'glTF' or version != 2 or length != len(data):
        raise ValueError(f'glTF 2.0 바이너리가 아님: magic={magic} version={version} length={length}/{len(data)}')
    json_len, json_type = struct.unpack('<I4s', data[12:20])
    assert json_type == b'JSON'
    gltf = json.loads(data[20:20 + json_len])
    rest = data[20 + json_len:]
    bin_chunk = b''
    if rest:
        bin_len, bin_type = struct.unpack('<I4s', rest[:8])
        assert bin_type == b'BIN\x00'
        bin_chunk = rest[8:8 + bin_len]
    return gltf, bin_chunk


def write_glb(path, gltf, bin_chunk):
    js = json.dumps(gltf, separators=(',', ':')).encode('utf8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    bin_chunk += b'\x00' * ((4 - len(bin_chunk) % 4) % 4)
    total = 12 + 8 + len(js) + (8 + len(bin_chunk) if bin_chunk else 0)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js)
        if bin_chunk:
            f.write(struct.pack('<I4s', len(bin_chunk), b'BIN\x00') + bin_chunk)


def positions(gltf, bin_chunk):
    """모든 메시의 POSITION 정점 (노드 변환이 없는 단순 구조 기준)"""
    for node in gltf.get('nodes', []):
        if any(k in node for k in ('matrix', 'rotation', 'scale', 'translation')):
            raise ValueError('노드 변환이 있는 GLB는 아직 지원하지 않음')
    pts = []
    for mesh in gltf['meshes']:
        for prim in mesh['primitives']:
            acc = gltf['accessors'][prim['attributes']['POSITION']]
            view = gltf['bufferViews'][acc['bufferView']]
            fmt, size = COMPONENT[acc['componentType']]
            stride = view.get('byteStride', size * 3)
            base = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
            for i in range(acc['count']):
                pts.append(struct.unpack_from('<3' + fmt, bin_chunk, base + i * stride))
    return pts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--height', type=float, default=0.6, help='게임 안 키 (m)')
    ap.add_argument('--foot-band', type=float, default=0.06, help='발바닥으로 볼 아래쪽 비율')
    args = ap.parse_args()

    gltf, bin_chunk = read_glb(args.src)
    pts = positions(gltf, bin_chunk)
    ys = [p[1] for p in pts]
    min_y, max_y = min(ys), max(ys)
    scale = args.height / (max_y - min_y)
    # 꼬리가 몸 뒤로 길게 뻗어 있어 전체 상자 가운데 대신 발바닥 정점들의 가운데를 원점으로
    feet = [p for p in pts if p[1] <= min_y + (max_y - min_y) * args.foot_band]
    cx = sum(p[0] for p in feet) / len(feet)
    cz = sum(p[2] for p in feet) / len(feet)

    roots = gltf['scenes'][gltf.get('scene', 0)]['nodes']
    gltf['nodes'].append({
        'name': 'beaver_root',
        'children': roots,
        'scale': [scale] * 3,
        'translation': [-cx * scale, -min_y * scale, -cz * scale],
    })
    gltf['scenes'][gltf.get('scene', 0)]['nodes'] = [len(gltf['nodes']) - 1]
    gltf.setdefault('asset', {})['extras'] = {'normalized': {'height_m': args.height, 'origin': 'feet_center_on_ground', 'forward': '+Z', 'up': '+Y'}}
    write_glb(args.dst, gltf, bin_chunk)

    xs = [(p[0] - cx) * scale for p in pts]
    zs = [(p[2] - cz) * scale for p in pts]
    print(f'정점 {len(pts):,}개 · 원래 높이 {max_y - min_y:.3f} -> {args.height}m (배율 {scale:.4f})')
    print(f'정리 후 범위 x {min(xs):.3f}~{max(xs):.3f}  y 0.000~{args.height:.3f}  z {min(zs):.3f}~{max(zs):.3f}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
