import * as THREE from 'three';
import { PlayerAnimState } from './types';

function damp(a: number, b: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));
}

/**
 * Создаёт текстовый бейдж имени над головой друга в 3D-пространстве
 */
function createNameplateSprite(name: string, accentHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(7, 11, 20, 0.82)';
  ctx.beginPath();
  ctx.roundRect(46, 24, 420, 76, 18);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(46, 24, 420, 76, 18);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 36px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 18), 256, 63);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.1, 0.52, 1);
  sprite.position.set(0, 2.28, 0);
  sprite.renderOrder = 20;
  return sprite;
}

/**
 * Сочленённая 3D-модель человека-паркурщика (ноги, колени, торс, голова, руки, кроссовки).
 * Для локального игрока скрывает верхнюю часть (оставляя ноги видимыми при взгляде вниз и трюках!),
 * а для сетевых друзей отображается полностью.
 */
export class HumanoidRig {
  public group = new THREE.Group();
  public bodyPivot = new THREE.Group();
  public hips = new THREE.Group();
  public torso = new THREE.Group();
  public headGroup = new THREE.Group();

  public leftShoulder = new THREE.Group();
  public leftElbow = new THREE.Group();
  public rightShoulder = new THREE.Group();
  public rightElbow = new THREE.Group();

  public leftHip = new THREE.Group();
  public leftKnee = new THREE.Group();
  public rightHip = new THREE.Group();
  public rightKnee = new THREE.Group();

  public nameplate: THREE.Sprite | null = null;
  private cycle = 0;

  constructor(colorHex: string, isLocal: boolean, displayName = 'Бегун') {
    const accent = new THREE.Color(colorHex);
    const jacketMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
      metalness: 0.1
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 0.28,
      roughness: 0.45,
      metalness: 0.15
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x27272a,
      roughness: 0.78,
      metalness: 0.05
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xdba98a,
      roughness: 0.62,
      metalness: 0.02
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.8
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.5,
      metalness: 0.1
    });
    const soleMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 0.45,
      roughness: 0.4
    });

    this.group.add(this.bodyPivot);
    this.hips.position.set(0, 0.94, 0);
    this.bodyPivot.add(this.hips);

    // Таз / пояс
    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.22), pantsMat);
    pelvis.castShadow = !isLocal;
    this.hips.add(pelvis);

    // --- ЛЕВАЯ И ПРАВАЯ НОГИ (видны даже локальному игроку!) ---
    const buildLeg = (hipGroup: THREE.Group, kneeGroup: THREE.Group, xOffset: number) => {
      hipGroup.position.set(xOffset, -0.05, 0);
      this.hips.add(hipGroup);

      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.44, 0.16), pantsMat);
      thigh.position.set(0, -0.22, 0);
      thigh.castShadow = true;
      hipGroup.add(thigh);

      kneeGroup.position.set(0, -0.44, 0);
      hipGroup.add(kneeGroup);

      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.42, 0.14), pantsMat);
      shin.position.set(0, -0.21, 0);
      shin.castShadow = true;
      kneeGroup.add(shin);

      // Кроссовок с цветной подошвой
      const sneaker = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.26), shoeMat);
      sneaker.position.set(0, -0.42, -0.05);
      sneaker.castShadow = true;
      kneeGroup.add(sneaker);

      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.146, 0.035, 0.27), soleMat);
      sole.position.set(0, -0.465, -0.05);
      kneeGroup.add(sole);
    };

    buildLeg(this.leftHip, this.leftKnee, -0.105);
    buildLeg(this.rightHip, this.rightKnee, 0.105);

    // --- ВЕРХНЯЯ ЧАСТЬ ТЕЛА (для сетевых игроков видна всем; для локального игрока на слое 2, скрыта от своей камеры) ---
    this.torso.position.set(0, 0.09, 0);
    this.hips.add(this.torso);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.24), jacketMat);
    chest.position.set(0, 0.26, 0);
    chest.castShadow = !isLocal;
    this.torso.add(chest);

    // Неоновая вставка и рюкзак бегуна
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.08, 0.25), accentMat);
    stripe.position.set(0, 0.36, 0);
    this.torso.add(stripe);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.14), jacketMat);
    backpack.position.set(0, 0.28, 0.16);
    backpack.castShadow = !isLocal;
    this.torso.add(backpack);

    const packLight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.03), accentMat);
    packLight.position.set(0, 0.38, 0.235);
    this.torso.add(packLight);

    // Голова (шея, лицо, волосы/капюшон, спортивные очки)
    this.headGroup.position.set(0, 0.54, 0);
    this.torso.add(this.headGroup);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8), skinMat);
    neck.position.set(0, 0.04, 0);
    this.headGroup.add(neck);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
    head.position.set(0, 0.2, 0);
    head.castShadow = !isLocal;
    this.headGroup.add(head);

    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.255, 0.11, 0.26), hairMat);
    hair.position.set(0, 0.3, 0.01);
    this.headGroup.add(hair);

    const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.05), accentMat);
    glasses.position.set(0, 0.22, -0.115);
    this.headGroup.add(glasses);

    // Руки
    const buildArm = (shoulder: THREE.Group, elbow: THREE.Group, xOffset: number) => {
      shoulder.position.set(xOffset, 0.48, 0);
      this.torso.add(shoulder);

      const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.3, 0.11), jacketMat);
      upperArm.position.set(0, -0.14, 0);
      upperArm.castShadow = !isLocal;
      shoulder.add(upperArm);

      elbow.position.set(0, -0.29, 0);
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.27, 0.095), skinMat);
      forearm.position.set(0, -0.13, 0);
      forearm.castShadow = !isLocal;
      elbow.add(forearm);

      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.1), accentMat);
      glove.position.set(0, -0.28, 0);
      elbow.add(glove);
    };

    buildArm(this.leftShoulder, this.leftElbow, -0.27);
    buildArm(this.rightShoulder, this.rightElbow, 0.27);

    if (isLocal) {
      // Локальный игрок не видит собственный торс/голову, но видит СВОИ НОГИ!
      this.torso.traverse((obj) => {
        obj.layers.set(2);
      });
      // Небольшое смещение ног назад в покое, чтобы при наклоне камеры вниз они выглядели естественно
      this.hips.position.set(0, 0.92, 0.08);
    } else {
      this.nameplate = createNameplateSprite(displayName, colorHex);
      this.group.add(this.nameplate);
    }
  }

  public updateAnimation(
    dt: number,
    anim: PlayerAnimState,
    horizSpeed: number,
    pitch: number,
    flipProgress: number
  ): void {
    const speedFactor = THREE.MathUtils.clamp(horizSpeed / 12, 0.3, 1.8);
    this.cycle += dt * (anim === 'sprint' ? 13 : anim === 'climb' ? 9 : 8) * (anim === 'idle' ? 0.25 : speedFactor);

    let hipY = 0.94;
    let bodyPitch = 0;
    let torsoPitch = 0;
    let torsoYaw = 0;
    let lHipX = 0;
    let rHipX = 0;
    let lKneeX = 0;
    let rKneeX = 0;
    let lArmX = 0;
    let rArmX = 0;
    let lElbowX = -0.35;
    let rElbowX = -0.35;

    if (anim === 'idle') {
      const breath = Math.sin(this.cycle * 2);
      hipY = 0.94 + breath * 0.015;
      lArmX = 0.06;
      rArmX = -0.06;
      lElbowX = -0.25;
      rElbowX = -0.25;
    } else if (anim === 'walk' || anim === 'sprint') {
      const s = Math.sin(this.cycle);
      const amp = anim === 'sprint' ? 0.92 : 0.55;
      hipY = 0.92 + Math.abs(Math.cos(this.cycle)) * 0.06;
      torsoPitch = anim === 'sprint' ? -0.28 : -0.12;
      lHipX = s * amp;
      rHipX = -s * amp;
      lKneeX = Math.max(0, -s) * (anim === 'sprint' ? 1.1 : 0.65);
      rKneeX = Math.max(0, s) * (anim === 'sprint' ? 1.1 : 0.65);
      lArmX = -s * amp * 1.1;
      rArmX = s * amp * 1.1;
      lElbowX = anim === 'sprint' ? -1.25 : -0.7;
      rElbowX = anim === 'sprint' ? -1.25 : -0.7;
    } else if (anim === 'jump' || anim === 'fall' || anim === 'vault') {
      hipY = 0.96;
      torsoPitch = -0.2;
      lHipX = 0.72;
      lKneeX = 1.05;
      rHipX = -0.25;
      rKneeX = 0.45;
      lArmX = 1.4;
      rArmX = 0.9;
      lElbowX = -0.8;
      rElbowX = -0.7;
    } else if (anim === 'wallrun') {
      const s = Math.sin(this.cycle * 1.35);
      hipY = 0.96;
      torsoPitch = -0.22;
      lHipX = s * 0.85;
      rHipX = -s * 0.85;
      lKneeX = Math.max(0, -s) * 0.95;
      rKneeX = Math.max(0, s) * 0.95;
      lArmX = 0.9;
      rArmX = -0.4;
      lElbowX = -1.0;
      rElbowX = -1.0;
    } else if (anim === 'climb') {
      const s = Math.sin(this.cycle * 1.1);
      hipY = 0.92;
      torsoPitch = -0.15;
      lArmX = 2.2 + s * 0.55;
      rArmX = 2.2 - s * 0.55;
      lElbowX = -0.75 + s * 0.4;
      rElbowX = -0.75 - s * 0.4;
      lHipX = 0.65 - s * 0.45;
      rHipX = 0.65 + s * 0.45;
      lKneeX = 0.9;
      rKneeX = 0.9;
    } else if (anim === 'slide' || anim === 'crouch') {
      hipY = anim === 'slide' ? 0.36 : 0.62;
      torsoPitch = anim === 'slide' ? 0.52 : -0.35;
      // В слайде одна нога вытянута далеко вперёд — игрок чётко видит её от первого лица!
      lHipX = anim === 'slide' ? 1.42 : 0.95;
      lKneeX = anim === 'slide' ? 0.14 : 1.45;
      rHipX = anim === 'slide' ? 0.58 : 0.85;
      rKneeX = 1.45;
      lArmX = -0.6;
      rArmX = 0.7;
      lElbowX = -0.6;
      rElbowX = -0.6;
    } else if (anim === 'frontflip' || anim === 'backflip' || anim === 'roll') {
      hipY = 0.85;
      const dir = anim === 'backflip' ? 1 : -1;
      bodyPitch = dir * flipProgress * Math.PI * 2;
      lHipX = 1.35;
      rHipX = 1.35;
      lKneeX = 1.65;
      rKneeX = 1.65;
      lArmX = 1.25;
      rArmX = 1.25;
      lElbowX = -1.5;
      rElbowX = -1.5;
    }

    this.hips.position.y = damp(this.hips.position.y, hipY, 16, dt);
    this.bodyPivot.rotation.x = bodyPitch;
    this.torso.rotation.x = damp(this.torso.rotation.x, torsoPitch, 14, dt);
    this.torso.rotation.y = damp(this.torso.rotation.y, torsoYaw, 14, dt);
    this.headGroup.rotation.x = damp(this.headGroup.rotation.x, pitch * 0.6, 15, dt);

    this.leftHip.rotation.x = damp(this.leftHip.rotation.x, lHipX, 18, dt);
    this.rightHip.rotation.x = damp(this.rightHip.rotation.x, rHipX, 18, dt);
    this.leftKnee.rotation.x = damp(this.leftKnee.rotation.x, lKneeX, 18, dt);
    this.rightKnee.rotation.x = damp(this.rightKnee.rotation.x, rKneeX, 18, dt);

    this.leftShoulder.rotation.x = damp(this.leftShoulder.rotation.x, lArmX, 16, dt);
    this.rightShoulder.rotation.x = damp(this.rightShoulder.rotation.x, rArmX, 16, dt);
    this.leftElbow.rotation.x = damp(this.leftElbow.rotation.x, lElbowX, 16, dt);
    this.rightElbow.rotation.x = damp(this.rightElbow.rotation.x, rElbowX, 16, dt);
  }
}

/**
 * Детализированные руки от первого лица (прикреплены к камере игрока):
 * рукава куртки, спортивные напульсники/часы, перчатки паркурщика и пальцы.
 */
export class FirstPersonArmsRig {
  public root = new THREE.Group();
  public leftArm = new THREE.Group();
  public rightArm = new THREE.Group();
  private phase = 0;

  constructor(colorHex: string) {
    const accent = new THREE.Color(colorHex);
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.65,
      metalness: 0.1
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xdba98a,
      roughness: 0.6
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.55
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accent,
      emissive: accent,
      emissiveIntensity: 0.5,
      roughness: 0.35
    });

    const buildFPArm = (side: -1 | 1): THREE.Group => {
      const armPivot = new THREE.Group();

      // Предплечье + рукав
      const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.28), sleeveMat);
      sleeve.position.set(0, -0.01, -0.14);
      armPivot.add(sleeve);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.024, 0.26), accentMat);
      stripe.position.set(0, 0.032, -0.14);
      armPivot.add(stripe);

      const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.075, 0.14), skinMat);
      wrist.position.set(0, -0.01, -0.32);
      armPivot.add(wrist);

      // Браслет-трекер на левой руке
      if (side === -1) {
        const watch = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.082, 0.045), accentMat);
        watch.position.set(0, -0.008, -0.33);
        armPivot.add(watch);
      }

      // Кисть в беспалой паркур-перчатке
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.048, 0.11), gloveMat);
      palm.position.set(0, -0.01, -0.43);
      armPivot.add(palm);

      const knuckleGuard = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.02, 0.035), accentMat);
      knuckleGuard.position.set(0, 0.012, -0.45);
      armPivot.add(knuckleGuard);

      // Пальцы (4 пальца + большой палец)
      for (let f = 0; f < 4; f++) {
        const finger = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.022, 0.055), skinMat);
        finger.position.set(-0.03 + f * 0.02, -0.015, -0.505);
        finger.rotation.x = 0.28;
        armPivot.add(finger);
      }
      const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.05), skinMat);
      thumb.position.set(-side * 0.048, -0.01, -0.44);
      thumb.rotation.y = side * 0.45;
      armPivot.add(thumb);

      return armPivot;
    };

    this.leftArm = buildFPArm(-1);
    this.rightArm = buildFPArm(1);
    this.root.add(this.leftArm, this.rightArm);
  }

  public update(dt: number, anim: PlayerAnimState, horizSpeed: number, wallSide: number): void {
    const rate = anim === 'sprint' ? 12.5 : anim === 'climb' ? 10 : 7.5;
    this.phase += dt * rate;

    // Базовые целевые координаты обеих рук в пространстве камеры
    let lx = -0.28, ly = -0.26, lz = -0.14;
    let rx = 0.28, ry = -0.26, rz = -0.14;
    let lrx = 0.22, lry = 0.12, lrz = 0.12;
    let rrx = 0.22, rry = -0.12, rrz = -0.12;

    if (anim === 'idle' || anim === 'crouch') {
      const b = Math.sin(this.phase * 0.35) * 0.012;
      ly += b;
      ry += b;
    } else if (anim === 'walk' || anim === 'sprint') {
      const s = Math.sin(this.phase);
      const c = Math.cos(this.phase);
      const amp = anim === 'sprint' ? 0.14 : 0.065;
      lz += s * amp;
      rz -= s * amp;
      ly += Math.abs(c) * (anim === 'sprint' ? 0.065 : 0.025) - (anim === 'sprint' ? 0.02 : 0);
      ry += Math.abs(c) * (anim === 'sprint' ? 0.065 : 0.025) - (anim === 'sprint' ? 0.02 : 0);
      lrx = 0.35 + s * (anim === 'sprint' ? 0.48 : 0.2);
      rrx = 0.35 - s * (anim === 'sprint' ? 0.48 : 0.2);
      lry = 0.26;
      rry = -0.26;
    } else if (anim === 'climb') {
      // Попеременный захват и подтягивание руками прямо перед камерой!
      const s = Math.sin(this.phase);
      ly = -0.05 + s * 0.18;
      ry = -0.05 - s * 0.18;
      lz = -0.28 - Math.max(0, s) * 0.1;
      rz = -0.28 - Math.max(0, -s) * 0.1;
      lx = -0.22;
      rx = 0.22;
      lrx = 0.72 + s * 0.28;
      rrx = 0.72 - s * 0.28;
    } else if (anim === 'vault') {
      // Левая рука упирается в препятствие при опорном прыжке
      lx = -0.12;
      ly = -0.14;
      lz = -0.34;
      lrx = -0.25;
      lrz = -0.45;
      rx = 0.34;
      ry = -0.22;
      rz = -0.08;
      rrx = 0.55;
    } else if (anim === 'wallrun') {
      if (wallSide < 0) {
        // Стена слева — левая ладонь скользит вдоль стены
        lx = -0.34;
        ly = -0.06;
        lz = -0.26;
        lrz = -0.9;
        lrx = 0.25;
      } else {
        rx = 0.34;
        ry = -0.06;
        rz = -0.26;
        rrz = 0.9;
        rrx = 0.25;
      }
    } else if (anim === 'slide') {
      lx = -0.35;
      ly = -0.32;
      lz = -0.05;
      lrx = -0.25;
      lrz = 0.45;
      rx = 0.35;
      ry = -0.28;
      rz = -0.18;
      rrx = 0.1;
      rrz = -0.35;
    } else if (anim === 'frontflip' || anim === 'backflip' || anim === 'roll') {
      // Руки прижаты в группировке
      lx = -0.18;
      ly = -0.16;
      lz = -0.28;
      lrx = 0.85;
      lry = 0.45;
      rx = 0.18;
      ry = -0.16;
      rz = -0.28;
      rrx = 0.85;
      rry = -0.45;
    } else if (anim === 'jump' || anim === 'fall') {
      const airLift = THREE.MathUtils.clamp(horizSpeed * 0.005, 0, 0.08);
      ly = -0.18 + airLift;
      ry = -0.18 + airLift;
      lz = -0.22;
      rz = -0.22;
      lrx = 0.45;
      rrx = 0.45;
    }

    this.leftArm.position.x = damp(this.leftArm.position.x, lx, 16, dt);
    this.leftArm.position.y = damp(this.leftArm.position.y, ly, 16, dt);
    this.leftArm.position.z = damp(this.leftArm.position.z, lz, 16, dt);
    this.leftArm.rotation.x = damp(this.leftArm.rotation.x, lrx, 16, dt);
    this.leftArm.rotation.y = damp(this.leftArm.rotation.y, lry, 16, dt);
    this.leftArm.rotation.z = damp(this.leftArm.rotation.z, lrz, 16, dt);

    this.rightArm.position.x = damp(this.rightArm.position.x, rx, 16, dt);
    this.rightArm.position.y = damp(this.rightArm.position.y, ry, 16, dt);
    this.rightArm.position.z = damp(this.rightArm.position.z, rz, 16, dt);
    this.rightArm.rotation.x = damp(this.rightArm.rotation.x, rrx, 16, dt);
    this.rightArm.rotation.y = damp(this.rightArm.rotation.y, rry, 16, dt);
    this.rightArm.rotation.z = damp(this.rightArm.rotation.z, rrz, 16, dt);
  }
}
