/**
 * SNOWBOUND HEARTH — New Minimal Central Hearth (Snowball Spawn Anchor & Warmth Source)
 */

import { BALANCE } from '../data/balance.js?v=54';
import { PALETTE, WORLD, getGroundElevation } from '../config.js?v=54';
import { createToonMaterial, applyInkOutlines } from '../art/toonStyle.js?v=54';

export function isNearHearth(x, z, range = BALANCE.hearth.summonRangeM) {
  return Math.hypot(x - WORLD.hearthPos.x, z - WORLD.hearthPos.z) <= range;
}

/** 신규 중앙 화로 3D 메시 + 살아 있는 불꽃 + 따뜻한 점광원 */
export class HearthView {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    this.group = new THREE.Group();

    const hx = WORLD.hearthPos.x;
    const hz = WORLD.hearthPos.z;
    const gy = getGroundElevation(hx, hz);
    this.group.position.set(hx, gy, hz);

    const stoneMat = createToonMaterial(THREE, PALETTE.hearthStone);
    const ironMat = createToonMaterial(THREE, PALETTE.hearthIron);
    const brassMat = createToonMaterial(THREE, 0xe8ad38);

    // 팔각 석재 기단 + 원형 돌담 테두리
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.32, 0.24, 8), stoneMat);
    plinth.position.y = 0.12;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.group.add(plinth);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const block = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneMat);
      block.position.set(Math.cos(a) * 0.92, 0.32, Math.sin(a) * 0.92);
      block.scale.set(1.15, 0.72, 0.95);
      block.rotation.y = a;
      block.castShadow = true;
      block.receiveShadow = true;
      this.group.add(block);
    }

    // 주철 화로 링 & 황동 열기 밴드
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.62, 0.32, 8), ironMat);
    bowl.position.y = 0.36;
    bowl.castShadow = true;
    this.group.add(bowl);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.055, 6, 16), brassMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 0.52;
    this.group.add(collar);

    // 발광 잉걸불 바닥
    this.emberMat = createToonMaterial(THREE, 0xff7b14, {
      emissive: 0xff5200,
      emissiveIntensity: 2.2,
    });
    const emberBed = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.54, 0.12, 8), this.emberMat);
    emberBed.position.y = 0.48;
    emberBed.userData.noOutline = true;
    this.group.add(emberBed);

    // 3중 코믹 불꽃 콘
    this.flames = [];
    const flameSpecs = [
      { r: 0.44, h: 1.15, color: PALETTE.fireOuter, opacity: 0.9, speed: 6.2, phase: 0.0 },
      { r: 0.31, h: 0.92, color: PALETTE.fireMid, opacity: 0.95, speed: 8.5, phase: 1.7 },
      { r: 0.18, h: 0.62, color: PALETTE.fireCore, opacity: 0.98, speed: 11.2, phase: 3.1 },
    ];
    for (const sp of flameSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        color: sp.color,
        transparent: true,
        opacity: sp.opacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(sp.r, sp.h, 7), mat);
      mesh.position.y = 0.52 + sp.h * 0.45;
      mesh.userData.noOutline = true;
      this.group.add(mesh);
      this.flames.push({ mesh, baseY: mesh.position.y, speed: sp.speed, phase: sp.phase });
    }

    // 화로 열기 충전 경계 바닥 링 (4.0m)
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xff8c2e,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.auraRing = new THREE.Mesh(new THREE.RingGeometry(BALANCE.hearth.warmRadiusM - 0.09, BALANCE.hearth.warmRadiusM, 40), auraMat);
    this.auraRing.rotation.x = -Math.PI * 0.5;
    this.auraRing.position.y = 0.06;
    this.auraRing.userData.noOutline = true;
    this.group.add(this.auraRing);

    // Style 3: 굵은 검정 잉크 외곽선 일괄 부착
    applyInkOutlines(THREE, this.group, 1.06);

    // 따뜻한 화로 점광원
    this.light = new THREE.PointLight(0xff7b24, 5.2, 22, 1.4);
    this.light.position.set(0, 1.45, 0);
    this.group.add(this.light);

    this.scene.add(this.group);
    this._emberAccum = 0;
  }

  update(dt, elapsedSec, spawnParticle) {
    const pulse = 1 + 0.12 * Math.sin(elapsedSec * 9.5) + 0.06 * Math.cos(elapsedSec * 16.3);
    this.emberMat.emissiveIntensity = 1.9 * pulse;
    this.light.intensity = 4.8 * pulse;

    for (const f of this.flames) {
      const w = Math.sin(elapsedSec * f.speed + f.phase);
      const c = Math.cos(elapsedSec * (f.speed * 0.7) + f.phase);
      f.mesh.scale.set(1 + 0.12 * w, 0.92 + 0.22 * (0.5 + 0.5 * c), 1 - 0.1 * w);
      f.mesh.rotation.y = elapsedSec * 1.4 + f.phase;
      f.mesh.rotation.z = w * 0.08;
      f.mesh.position.y = f.baseY + c * 0.04;
    }

    if (spawnParticle) {
      this._emberAccum += dt;
      if (this._emberAccum >= 0.09) {
        this._emberAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.42;
        spawnParticle({
          x: WORLD.hearthPos.x + Math.cos(ang) * r,
          y: this.group.position.y + 0.65,
          z: WORLD.hearthPos.z + Math.sin(ang) * r,
          vx: (Math.random() - 0.5) * 0.55,
          vy: 1.5 + Math.random() * 1.3,
          vz: (Math.random() - 0.5) * 0.55,
          gravity: 0.35,
          scale: 0.38 + Math.random() * 0.24,
          maxLife: 0.85,
          color: Math.random() < 0.45 ? PALETTE.fireCore : PALETTE.fireMid,
        });
      }
    }
  }
}
