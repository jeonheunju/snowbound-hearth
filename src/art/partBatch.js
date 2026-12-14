/**
 * 같은 재질의 정적 부품을 메시 하나로 합쳐 드로우콜을 줄이는 조립 도구.
 * add()로 부품을 쌓고 build()로 재질 수만큼의 메시를 만든다.
 */
export class PartBatch {
  constructor(THREE) {
    this.THREE = THREE;
    this.byMat = new Map();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this.ox = 0;
    this.oy = 0;
    this.oz = 0;
  }

  /** 이후 부품의 기준점 */
  at(x, y, z) {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    return this;
  }

  /** uvTile: 큰 면에서 무늬가 늘어나지 않게 UV를 몇 번 반복할지 */
  add(geom, mat, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], uvTile = 1) {
    const g = geom.index ? geom.toNonIndexed() : geom.clone();
    this._m.compose(
      this._p.set(pos[0] + this.ox, pos[1] + this.oy, pos[2] + this.oz),
      this._q.setFromEuler(this._e.set(rot[0], rot[1], rot[2])),
      this._s.set(scale[0], scale[1], scale[2])
    );
    g.applyMatrix4(this._m);
    if (uvTile !== 1 && g.attributes.uv) {
      const uv = g.attributes.uv.array;
      for (let i = 0; i < uv.length; i++) uv[i] *= uvTile;
    }
    if (!this.byMat.has(mat)) this.byMat.set(mat, []);
    this.byMat.get(mat).push(g);
    geom.dispose();
    return this;
  }

  box(mat, w, h, d, pos, rot, uvTile = Math.max(1, Math.round(Math.max(w, h, d) / 2))) {
    const geom = new this.THREE.BoxGeometry(w, h, d);
    const tileM = mat.userData?.tileM;
    if (!tileM) return this.add(geom, mat, pos, rot, undefined, uvTile);
    // 벽돌·철판은 실제 크기대로: 면마다 가로세로 길이만큼 무늬를 편다 (±X, ±Y, ±Z 면, 꼭짓점 4개씩)
    const uv = geom.attributes.uv;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) {
      const [fw, fh] = faces[Math.floor(i / 4)];
      uv.setXY(i, uv.getX(i) * fw / tileM, uv.getY(i) * fh / tileM);
    }
    return this.add(geom, mat, pos, rot);
  }

  cyl(mat, rTop, rBottom, h, pos, rot, seg = 16) {
    const geom = new this.THREE.CylinderGeometry(rTop, rBottom, h, seg);
    const tileM = mat.userData?.tileM;
    if (tileM) {
      const uv = geom.attributes.uv;
      const around = Math.PI * 2 * Math.max(rTop, rBottom) / tileM;
      const across = Math.max(rTop, rBottom) * 2 / tileM;
      const normal = geom.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        const cap = Math.abs(normal.getY(i)) === 1;
        uv.setXY(i, uv.getX(i) * (cap ? across : around), uv.getY(i) * (cap ? across : h / tileM));
      }
    }
    return this.add(geom, mat, pos, rot);
  }

  torus(mat, r, tube, pos, rot, arc = Math.PI * 2, seg = 28) {
    return this.add(new this.THREE.TorusGeometry(r, tube, 8, seg, arc), mat, pos, rot);
  }

  ball(mat, r, pos, scale) {
    return this.add(new this.THREE.SphereGeometry(r, 14, 10), mat, pos, undefined, scale);
  }

  mergeFor(mat) {
    const { THREE } = this;
    const list = this.byMat.get(mat);
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const arr = new Float32Array(list.reduce((n, g) => n + g.attributes.position.count, 0) * size);
      let o = 0;
      for (const g of list) {
        if (g.attributes[name]) arr.set(g.attributes[name].array, o);
        o += g.attributes.position.count * size;
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    for (const g of list) g.dispose();
    return out;
  }

  build(parent, { castShadow = true, receiveShadow = true } = {}) {
    for (const mat of this.byMat.keys()) {
      const mesh = new this.THREE.Mesh(this.mergeFor(mat), mat);
      mesh.castShadow = castShadow && !mat.transparent && !mat.userData.noShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
    }
    this.byMat.clear();
    return parent;
  }
}
