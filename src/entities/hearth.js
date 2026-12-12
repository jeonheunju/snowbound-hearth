/**
 * SNOWBOUND HEARTH — Hand-Painted Steampunk Central Hearth
 *
 * - 둥근 석조 기단 + 아치형 화구(내부 일렁이는 장작불 + 주황 PointLight + Bloom 발광)
 * - 리벳 박힌 주철 돔 지붕 + 상단 눈 쌓임 + 연기 피어오르는 주철·황동 굴뚝
 * - 옆에 쌓인 소형 장작 상자(나무 상자 + 쪼갠 장작 + 눈 쌓임)
 */

import { BALANCE } from '../data/balance.js?v=55';
import { PALETTE, WORLD, getGroundElevation } from '../config.js?v=55';
import {
  getSteampunkMaterials,
  buildPressureGauge,
  buildSnowDriftCap,
} from '../art/steampunkMaterials.js?v=55';

export function isNearHearth(x, z, range = BALANCE.hearth.summonRangeM) {
  return Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) <= range;
}

/** 굴뚝 연기 빌보드 텍스처 */
function createSmokePuffTexture(THREE) {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
  g.addColorStop(0.0, 'rgba(210, 218, 226, 0.55)');
  g.addColorStop(0.55, 'rgba(182, 192, 204, 0.28)');
  g.addColorStop(1.0, 'rgba(170, 182, 196, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 손그림 스팀펑크 중앙 화로 3D 메시 + 일렁이는 장작불 + 굴뚝 연기 + 장작 상자 */
export class HearthView {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    this.group = new THREE.Group();

    const hx = WORLD.hearthPos.x;
    const hz = WORLD.hearthPos.z;
    const gy = getGroundElevation(hx, hz);
    this.group.position.set(hx, gy, hz);

    const mats = getSteampunkMaterials(THREE);

    // 1) 둥근 석조 기단 + 둘레 석조 연석 블록
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.78, 0.34, 16), mats.stone);
    plinth.position.y = 0.17;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.group.add(plinth);

    const innerFloor = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 0.24, 16), mats.stone);
    innerFloor.position.y = 0.44;
    innerFloor.receiveShadow = true;
    this.group.add(innerFloor);

    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const coping = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.32), mats.stone);
      coping.position.set(Math.cos(a) * 1.38, 0.42, Math.sin(a) * 1.38);
      coping.rotation.y = -a;
      coping.castShadow = true;
      coping.receiveShadow = true;
      this.group.add(coping);
    }

    // 2) 주철 화실 몸체(후면 반원벽 + 양측 기둥 + 전면 아치형 화구 프레임)
    const backShell = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 1.12, 1.28, 18, 1, false, Math.PI * 0.34, Math.PI * 1.32),
      mats.castIron
    );
    backShell.position.y = 1.16;
    backShell.castShadow = true;
    backShell.receiveShadow = true;
    this.group.add(backShell);

    // 전면(+Z) 아치형 화구 테두리 & 황동 키스톤
    const archFrame = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.10, 8, 16, Math.PI), mats.castIron);
    archFrame.position.set(0, 1.10, 0.96);
    archFrame.castShadow = true;
    this.group.add(archFrame);

    const archBrass = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.045, 6, 16, Math.PI), mats.agedBrass);
    archBrass.position.set(0, 1.10, 1.03);
    this.group.add(archBrass);

    const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.18), mats.agedBrass);
    keystone.position.set(0, 1.76, 1.00);
    this.group.add(keystone);

    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.28), mats.castIron);
      jamb.position.set(side * 0.66, 0.76, 0.94);
      jamb.castShadow = true;
      this.group.add(jamb);
    }

    // 화구 입구 황동 난간 바 & 구리 증기 보일러 파이프 + 압력 게이지
    const grateBar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.24, 8), mats.agedBrass);
    grateBar.rotation.z = Math.PI * 0.5;
    grateBar.position.set(0, 0.64, 1.05);
    this.group.add(grateBar);

    const sidePipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.05, 0.62, 0.28),
      new THREE.Vector3(-1.26, 0.96, 0.35),
      new THREE.Vector3(-1.24, 1.56, 0.18),
      new THREE.Vector3(-0.92, 1.84, 0.0),
    ]);
    const sidePipe = new THREE.Mesh(new THREE.TubeGeometry(sidePipeCurve, 14, 0.055, 8, false), mats.copper);
    this.group.add(sidePipe);

    const gauge = buildPressureGauge(THREE, 0.15);
    gauge.position.set(-1.12, 1.38, 0.52);
    gauge.rotation.y = -0.58;
    this.group.add(gauge);

    // 3) 리벳 박힌 주철 돔 지붕 + 황동 테두리 링 + 상단 눈 쌓임
    const domeBand = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.085, 8, 24), mats.agedBrass);
    domeBand.rotation.x = Math.PI * 0.5;
    domeBand.position.y = 1.82;
    this.group.add(domeBand);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.18, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      mats.castIron
    );
    dome.scale.set(1.0, 0.78, 1.0);
    dome.position.y = 1.80;
    dome.castShadow = true;
    dome.receiveShadow = true;
    this.group.add(dome);

    // 돔 지붕 위 12개 리벳 + 황동 리브 4줄
    const rivetG = new THREE.SphereGeometry(0.042, 7, 5);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rv = new THREE.Mesh(rivetG, mats.agedBrass);
      rv.position.set(Math.cos(a) * 1.14, 1.88, Math.sin(a) * 1.14);
      this.group.add(rv);
    }

    // 돔 지붕 한쪽에 포근하게 쌓인 눈 덩어리
    const domeSnow = buildSnowDriftCap(THREE, 1.65, 0.52, 1.35, 11);
    domeSnow.position.set(-0.22, 2.54, -0.26);
    domeSnow.rotation.set(-0.16, 0.4, 0.18);
    this.group.add(domeSnow);

    // 4) 주철·황동 굴뚝 (지붕 위에서 연기 피어오름)
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 1.48, 12), mats.castIron);
    chimney.position.set(0.18, 3.12, -0.18);
    chimney.castShadow = true;
    const chimneyBrass = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.045, 6, 14), mats.agedBrass);
    chimneyBrass.rotation.x = Math.PI * 0.5;
    chimneyBrass.position.set(0.18, 3.68, -0.18);
    const chimneyCap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.24, 10), mats.darkIron);
    chimneyCap.position.set(0.18, 4.02, -0.18);
    const capSnow = buildSnowDriftCap(THREE, 0.62, 0.20, 0.62, 17);
    capSnow.position.set(0.18, 4.10, -0.18);
    this.group.add(chimney, chimneyBrass, chimneyCap, capSnow);
    this.chimneyTop = new THREE.Vector3(hx + 0.18, gy + 3.92, hz - 0.18);

    // 5) 화구 내부 장작불 + 발광 잉걸불 + Bloom 일렁이는 불꽃
    this.emberMat = new THREE.MeshStandardMaterial({
      color: 0xff6210,
      emissive: new THREE.Color(0xff4e00),
      emissiveIntensity: 2.8,
      roughness: 0.5,
      metalness: 0.0,
    });
    const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.68, 0.18, 12), this.emberMat);
    emberBed.position.set(0, 0.58, 0.08);
    this.group.add(emberBed);

    // 교차된 숯 장작 3개
    const logGeom = new THREE.CylinderGeometry(0.085, 0.095, 0.95, 8);
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(logGeom, mats.wood);
      log.position.set((i - 1) * 0.14, 0.72 + (i % 2) * 0.05, 0.12);
      log.rotation.set(0.28, i * 1.05, Math.PI * 0.44);
      this.group.add(log);
    }

    this.flames = [];
    const flameSpecs = [
      { x: 0.0, z: 0.12, r: 0.38, h: 0.92, col: 0xff4500, em: 2.4, spd: 6.4, ph: 0.0 },
      { x: -0.16, z: 0.18, r: 0.26, h: 0.72, col: 0xff8c1a, em: 3.1, spd: 8.8, ph: 1.8 },
      { x: 0.16, z: 0.16, r: 0.24, h: 0.68, col: 0xffb800, em: 3.4, spd: 9.6, ph: 3.1 },
      { x: 0.0, z: 0.15, r: 0.16, h: 0.52, col: 0xfff2a6, em: 4.0, spd: 11.4, ph: 4.4 },
    ];
    for (const sp of flameSpecs) {
      const fMat = new THREE.MeshStandardMaterial({
        color: sp.col,
        emissive: new THREE.Color(sp.col),
        emissiveIntensity: sp.em,
        transparent: true,
        opacity: 0.92,
        roughness: 0.3,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(sp.r, sp.h, 8), fMat);
      mesh.position.set(sp.x, 0.64 + sp.h * 0.46, sp.z);
      this.group.add(mesh);
      this.flames.push({ mesh, baseY: mesh.position.y, speed: sp.spd, phase: sp.ph });
    }

    // 6) 화로 옆 소형 장작 상자 (나무 상자 + 주철 보강대 + 쌓인 장작 + 작은 눈 쌓임)
    const crate = new THREE.Group();
    crate.position.set(1.72, 0.02, 0.72);
    crate.rotation.y = -0.42;
    const crateBox = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.46, 0.62), mats.wood);
    crateBox.position.y = 0.23;
    crateBox.castShadow = true;
    crateBox.receiveShadow = true;
    crate.add(crateBox);
    for (const cx of [-0.41, 0.41]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.48, 0.65), mats.darkIron);
      bracket.position.set(cx, 0.24, 0);
      crate.add(bracket);
    }
    const miniLogG = new THREE.CylinderGeometry(0.065, 0.072, 0.74, 7);
    const logOffsets = [
      [-0.14, 0.48, -0.14], [0.02, 0.48, -0.14], [0.18, 0.48, -0.14],
      [-0.08, 0.58, 0.04], [0.10, 0.58, 0.04], [0.0, 0.67, -0.04],
    ];
    for (const [lx, ly, lz] of logOffsets) {
      const l = new THREE.Mesh(miniLogG, mats.wood);
      l.rotation.z = Math.PI * 0.5;
      l.position.set(lx, ly, lz);
      crate.add(l);
    }
    const crateSnow = buildSnowDriftCap(THREE, 0.56, 0.16, 0.36, 23);
    crateSnow.position.set(0.05, 0.72, -0.06);
    crate.add(crateSnow);
    this.group.add(crate);

    // 7) 따뜻한 화로 열기 영역 은은한 황금 바닥 링 (4.0m)
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xff9a3c,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.auraRing = new THREE.Mesh(
      new THREE.RingGeometry(BALANCE.hearth.warmRadiusM - 0.08, BALANCE.hearth.warmRadiusM, 48),
      auraMat
    );
    this.auraRing.rotation.x = -Math.PI * 0.5;
    this.auraRing.position.y = 0.05;
    this.group.add(this.auraRing);

    // 8) 화구 따뜻한 주황 PointLight
    this.light = new THREE.PointLight(0xff8428, 7.5, 24, 1.45);
    this.light.position.set(0, 1.25, 0.85);
    this.group.add(this.light);

    // 9) 굴뚝 연기 빌보드 풀 (8개 재사용)
    const smokeTex = createSmokePuffTexture(THREE);
    this.smokePuffs = [];
    for (let i = 0; i < 8; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: 0xdce4ec,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(sMat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePuffs.push({ sprite, mat: sMat, t: i * 0.48, dur: 3.8, phase: i * 1.1 });
    }

    this.scene.add(this.group);
    this._emberAccum = 0;
  }

  update(dt, elapsedSec, spawnParticle) {
    const pulse = 1 + 0.13 * Math.sin(elapsedSec * 9.2) + 0.07 * Math.cos(elapsedSec * 15.8);
    this.emberMat.emissiveIntensity = 2.6 * pulse;
    this.light.intensity = 7.2 * pulse;

    for (const f of this.flames) {
      const w = Math.sin(elapsedSec * f.speed + f.phase);
      const c = Math.cos(elapsedSec * (f.speed * 0.72) + f.phase);
      f.mesh.scale.set(1 + 0.14 * w, 0.90 + 0.24 * (0.5 + 0.5 * c), 1 - 0.12 * w);
      f.mesh.rotation.y = elapsedSec * 1.3 + f.phase;
      f.mesh.rotation.z = w * 0.09;
      f.mesh.position.y = f.baseY + c * 0.04;
    }

    // 굴뚝에서 느긋하게 피어오르는 연기 애니메이션
    for (const sm of this.smokePuffs) {
      sm.t = (sm.t + dt) % sm.dur;
      const u = sm.t / sm.dur;
      sm.sprite.visible = true;
      sm.sprite.position.set(
        this.chimneyTop.x + Math.sin(elapsedSec * 0.6 + sm.phase) * 0.35 + u * 1.1,
        this.chimneyTop.y + u * 4.4,
        this.chimneyTop.z + Math.cos(elapsedSec * 0.5 + sm.phase) * 0.28 + u * 0.6
      );
      sm.sprite.scale.setScalar(0.55 + u * 2.1);
      sm.mat.opacity = 0.42 * Math.sin(u * Math.PI);
    }

    if (spawnParticle) {
      this._emberAccum += dt;
      if (this._emberAccum >= 0.085) {
        this._emberAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.35;
        spawnParticle({
          x: WORLD.hearthPos.x + Math.cos(ang) * r,
          y: this.group.position.y + 0.95,
          z: WORLD.hearthPos.z + 0.25 + Math.sin(ang) * r,
          vx: (Math.random() - 0.5) * 0.5,
          vy: 1.4 + Math.random() * 1.3,
          vz: 0.25 + (Math.random() - 0.5) * 0.5,
          gravity: 0.3,
          scale: 0.34 + Math.random() * 0.22,
          maxLife: 0.85,
          color: Math.random() < 0.45 ? PALETTE.fireCore : PALETTE.fireMid,
        });
      }
    }
  }
}
