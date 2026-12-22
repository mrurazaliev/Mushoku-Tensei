import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { G } from '../world/Destruction';

const H = 0.5, R = 0.34; // capsule half-height and radius
export class Player {
  pos = new THREE.Vector3(0, 0.1, 37); // feet
  vel = new THREE.Vector3();
  yaw = Math.PI;
  grounded = false; dash = 0; dashCd = 0; rooted = 0;
  onLand?: (v: number) => void; onDash?: () => void; onFall?: () => void;
  body: RAPIER_NS.RigidBody; col: RAPIER_NS.Collider;
  private cc: RAPIER_NS.KinematicCharacterController;
  private dashDir = new THREE.Vector3(); private dashV = 0; private coyote = 0; private jumpBuf = 0;

  constructor(RAPIER: typeof RAPIER_NS, world: RAPIER_NS.World) {
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 1, 37));
    this.col = world.createCollider(RAPIER.ColliderDesc.capsule(H, R).setCollisionGroups(G.player), this.body);
    this.cc = world.createCharacterController(0.03);
    this.cc.enableAutostep(0.55, 0.2, true);
    this.cc.enableSnapToGround(0.35);
    this.cc.setMaxSlopeClimbAngle(0.95);
    this.cc.setApplyImpulsesToDynamicBodies(true);
    this.cc.setCharacterMass(3);
  }
  respawn() { this.pos.set(0, 0.4, 37); this.vel.set(0, 0, 0); this.sync(true); }
  private sync(tp = false) {
    const c = { x: this.pos.x, y: this.pos.y + H + R, z: this.pos.z };
    if (tp) this.body.setTranslation(c, true); else this.body.setNextKinematicTranslation(c);
  }
  lunge(d: THREE.Vector3, v: number, t: number) { this.dashDir.copy(d); this.dashV = v; this.dash = t; }

  update(dt: number, move: THREE.Vector3, jump: boolean, dash: boolean, faceYaw: number | null) {
    this.dashCd -= dt; this.coyote = this.grounded ? 0.1 : this.coyote - dt; this.jumpBuf = jump ? 0.12 : this.jumpBuf - dt; this.rooted -= dt;
    const slow = this.rooted > 0 ? 0.12 : 1;
    if (dash && this.dashCd <= 0) {
      if (move.lengthSq() > 0.01) this.dashDir.copy(move).normalize(); else this.dashDir.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.dashV = 27; this.dash = 0.2; this.dashCd = 0.7; this.vel.y = Math.max(this.vel.y, 0);
      this.onDash?.();
    }
    const acc = this.grounded ? 13 : 5, k = 1 - Math.exp(-acc * dt);
    if (this.dash > 0) {
      this.dash -= dt;
      this.vel.x = this.dashDir.x * this.dashV; this.vel.z = this.dashDir.z * this.dashV; this.vel.y *= 0.8;
      if (this.dash <= 0) { this.vel.x *= 0.35; this.vel.z *= 0.35; }
    } else {
      this.vel.x += (move.x * 8.6 * slow - this.vel.x) * k; this.vel.z += (move.z * 8.6 * slow - this.vel.z) * k;
      this.vel.y -= 25 * dt;
    }
    if (this.jumpBuf > 0 && this.coyote > 0) { this.vel.y = 10.6; this.jumpBuf = this.coyote = 0; this.grounded = false; }
    this.vel.y = Math.max(this.vel.y, -45);
    this.cc.computeColliderMovement(this.col, { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt }, undefined, G.walk);
    const m = this.cc.computedMovement(), was = this.grounded, vy = this.vel.y;
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    this.grounded = this.cc.computedGrounded() && this.vel.y <= 0.1;
    if (this.grounded) { if (!was && vy < -7) this.onLand?.(-vy); this.vel.y = Math.max(this.vel.y, -2); }
    else if (this.vel.y > 0 && m.y < this.vel.y * dt * 0.3) this.vel.y = 0; // bumped a ceiling
    const want = faceYaw ?? (Math.hypot(this.vel.x, this.vel.z) > 0.8 ? Math.atan2(this.vel.x, this.vel.z) : this.yaw);
    let d = (want - this.yaw) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * (1 - Math.exp(-(faceYaw !== null ? 22 : 13) * dt));
    if (this.pos.y < -28) { this.respawn(); this.onFall?.(); } else this.sync();
  }
}
