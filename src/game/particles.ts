import * as THREE from 'three';

interface ParticleSlot {
  mesh: THREE.Mesh;
  active: boolean;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class ParticlePool {
  private pool: ParticleSlot[] = [];
  private cursor = 0;

  constructor(scene: THREE.Scene, count = 200) {
    const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.65,
        roughness: 0.3
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({
        mesh,
        active: false,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1
      });
    }
  }

  public burst(
    pos: { x: number; y: number; z: number },
    colorHex: string | number,
    count = 12,
    speed = 5.5,
    normal?: { x: number; y: number; z: number }
  ): void {
    const col = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const slot = this.pool[this.cursor];
      this.cursor = (this.cursor + 1) % this.pool.length;

      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.35 + Math.random() * 0.35;
      slot.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 0.45,
        pos.y + Math.random() * 0.25,
        pos.z + (Math.random() - 0.5) * 0.45
      );
      slot.mesh.scale.setScalar(0.8 + Math.random() * 0.6);
      const m = slot.mesh.material as THREE.MeshStandardMaterial;
      m.color.copy(col);
      m.emissive.copy(col);
      slot.mesh.visible = true;

      const ang = Math.random() * Math.PI * 2;
      const horiz = (0.3 + Math.random() * 0.7) * speed;
      slot.vel.set(
        Math.cos(ang) * horiz,
        (0.35 + Math.random() * 0.85) * speed * 0.7,
        Math.sin(ang) * horiz
      );
      if (normal) {
        slot.vel.x += normal.x * speed * 0.9;
        slot.vel.y += normal.y * speed * 0.4;
        slot.vel.z += normal.z * speed * 0.9;
      }

      slot.rotVel.set(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12
      );
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 18 * dt;
      p.mesh.position.x += p.vel.x * dt;
      p.mesh.position.y += p.vel.y * dt;
      p.mesh.position.z += p.vel.z * dt;
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const s = Math.max(0.01, 1 - p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }
  }
}
