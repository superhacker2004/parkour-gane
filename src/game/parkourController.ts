import * as THREE from 'three';
import { FirstPersonArmsRig, HumanoidRig } from './humanoidRig';
import { OpenWorldCity } from './openWorld';
import { ParticlePool } from './particles';
import { SoundEngine } from './audio';
import { PlayerAnimState, WorldBox } from './types';
import { UpgradeManager } from './upgrades';

function damp(a: number, b: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));
}

export interface TrickCallback {
  (label: string, points: number): void;
}

export class ParkourPlayer {
  public pos = new THREE.Vector3(0, 18.2, 8);
  public vel = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;

  public camera: THREE.PerspectiveCamera;
  public armsRig: FirstPersonArmsRig;
  public bodyRig: HumanoidRig;

  // Размеры коллайдера
  private halfW = 0.36;
  private standHeight = 1.78;
  private slideHeight = 0.95;
  private currentHeight = 1.78;
  private eyeHeight = 1.6;

  // Состояния паркура
  public grounded = false;
  private wasGrounded = false;
  public animState: PlayerAnimState = 'idle';
  public sliding = false;
  public climbing = false;
  public wallRunning = false;
  public doubleJumpReady = true;
  public canWallRun = false;
  public canClimb = false;
  public canVault = false;
  public stamina = 100;

  // Таймеры
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private wallCoyoteTimer = 0;
  private wallRunTimer = 0;
  private slideTimer = 0;
  private slideCooldown = 0;
  private wallJumpLock = 0;
  private climbCooldown = 0;
  private mantleTimer = 0;
  private mantleStart = new THREE.Vector3();
  private mantleTarget = new THREE.Vector3();

  // Трюки и сальтухи
  private flipType: 'none' | 'frontflip' | 'backflip' | 'corkscrew' | 'roll' = 'none';
  public flipProgress = 0;
  private flipDuration = 0.55;
  private vaultTimer = 0;

  // Стены
  private wallNormal = new THREE.Vector3();
  private lastWallNormal = new THREE.Vector3();
  private climbNormal = new THREE.Vector3();
  private wallSideForArms = 0;

  // Камера
  private baseFov = 78;
  private currentFov = 78;
  private currentRoll = 0;
  private bobTimer = 0;
  private climbSoundTimer = 0;

  // Очки и комбо
  public score = 0;
  public combo = 0;
  public comboTimer = 0;
  public orbsCollected = 0;
  public lastTrickText = '';
  public lastTrickKey = 0;

  // Ввод edge-triggers
  private prevJump = false;
  private prevSlide = false;
  private prevFrontFlip = false;
  private prevBackFlip = false;
  private prevCorkFlip = false;

  private world: OpenWorldCity;
  private particles: ParticlePool;
  private sfx: SoundEngine;
  private upgrades: UpgradeManager;
  private onTrick?: TrickCallback;
  private playerColor: string;

  constructor(
    scene: THREE.Scene,
    world: OpenWorldCity,
    particles: ParticlePool,
    sfx: SoundEngine,
    upgrades: UpgradeManager,
    colorHex: string,
    onTrick?: TrickCallback
  ) {
    this.world = world;
    this.particles = particles;
    this.sfx = sfx;
    this.upgrades = upgrades;
    this.playerColor = colorHex;
    this.onTrick = onTrick;

    this.camera = new THREE.PerspectiveCamera(this.baseFov, 1, 0.08, 600);
    this.camera.rotation.order = 'YXZ';
    // Слой 0 — мир и друзья; слой 2 — верхняя часть собственного тела (скрыта!)
    this.camera.layers.enable(0);
    this.camera.layers.disable(2);
    scene.add(this.camera);

    // Руки от первого лица привязаны к камере
    this.armsRig = new FirstPersonArmsRig(colorHex);
    this.camera.add(this.armsRig.root);

    // Модель человека: верх тела на слое 2 (не мешает камере), а ноги на слое 0 (видны при взгляде вниз!)
    this.bodyRig = new HumanoidRig(colorHex, true);
    scene.add(this.bodyRig.group);
  }

  public setColor(colorHex: string): void {
    this.playerColor = colorHex;
    this.camera.remove(this.armsRig.root);
    this.armsRig = new FirstPersonArmsRig(colorHex);
    this.camera.add(this.armsRig.root);
    const parent = this.bodyRig.group.parent;
    if (parent) {
      parent.remove(this.bodyRig.group);
      this.bodyRig = new HumanoidRig(colorHex, true);
      parent.add(this.bodyRig.group);
    }
  }

  public respawn(): void {
    this.pos.set(0, 18.2, 8);
    this.vel.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.sliding = false;
    this.climbing = false;
    this.wallRunning = false;
    this.mantleTimer = 0;
    this.flipType = 'none';
    this.flipProgress = 0;
    this.stamina = 100;
  }

  private registerTrick(label: string, basePts: number): void {
    const mults = this.upgrades.getMultipliers();
    this.combo = Math.min(10, this.combo + 1);
    this.comboTimer = 3.6;
    const total = Math.round(basePts * (1 + (this.combo - 1) * 0.25) * mults.trickBoost);
    this.score += total;
    this.upgrades.addPoints(total);
    this.lastTrickText = this.combo > 1 ? `${label} x${this.combo} (+${total})` : `${label} (+${total})`;
    this.lastTrickKey += 1;
    if (this.onTrick) {
      this.onTrick(this.lastTrickText, total);
    }
  }

  public update(
    dt: number,
    keys: Set<string>,
    lookDeltaX: number,
    lookDeltaY: number
  ): void {
    const mults = this.upgrades.getMultipliers();

    // 1. Ввод мыши + запасные клавиши обзора Q/E
    const sens = 0.0022;
    this.yaw -= lookDeltaX * sens;
    const keyYaw = ((keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0)) * 2.1 * dt;
    this.yaw += keyYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch - lookDeltaY * sens, -1.48, 1.48);

    // 2. Комбо-таймер и вспомогательные таймеры
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    if (this.slideCooldown > 0) this.slideCooldown -= dt;
    if (this.wallJumpLock > 0) this.wallJumpLock -= dt;
    if (this.climbCooldown > 0) this.climbCooldown -= dt;
    if (this.vaultTimer > 0) this.vaultTimer -= dt;

    // 3. Считывание клавиш движения и трюков
    const moveZ = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const moveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const sprintHeld = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const jumpHeld = keys.has('Space');
    const slideHeld = keys.has('ControlLeft') || keys.has('KeyC');
    const frontFlipHeld = keys.has('KeyF');
    const backFlipHeld = keys.has('KeyV');
    const corkFlipHeld = keys.has('KeyX');

    const jumpJustPressed = jumpHeld && !this.prevJump;
    const slideJustPressed = slideHeld && !this.prevSlide;
    const frontFlipPressed = frontFlipHeld && !this.prevFrontFlip;
    const backFlipPressed = backFlipHeld && !this.prevBackFlip;
    const corkFlipPressed = corkFlipHeld && !this.prevCorkFlip;

    this.prevJump = jumpHeld;
    this.prevSlide = slideHeld;
    this.prevFrontFlip = frontFlipHeld;
    this.prevBackFlip = backFlipHeld;
    this.prevCorkFlip = corkFlipHeld;

    if (jumpJustPressed) this.jumpBufferTimer = 0.15;
    else this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);

    // 4. Активное подтягивание на уступ (Ledge Mantle)
    if (this.mantleTimer > 0) {
      this.mantleTimer = Math.max(0, this.mantleTimer - dt);
      const t = 1 - this.mantleTimer / 0.24;
      const smooth = t * t * (3 - 2 * t);
      this.pos.lerpVectors(this.mantleStart, this.mantleTarget, smooth);
      this.vel.set(0, 0, 0);
      this.animState = 'climb';
      this.updateCameraAndRigs(dt);
      return;
    }

    // Векторы направления камеры по горизонтали
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let wishX = forwardX * moveZ + rightX * moveX;
    let wishZ = forwardZ * moveZ + rightZ * moveX;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.001) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    // 5. Обновление прогресса сальто / переката
    if (this.flipType !== 'none') {
      this.flipProgress += dt / this.flipDuration;
      if (this.flipProgress >= 1) {
        this.flipType = 'none';
        this.flipProgress = 0;
      }
    }

    // 6. Режим КАРАБКАНЬЯ по жёлтым колоннам, кранам и фасадам (Dying Light 2 style)
    const climbProbe = this.findClimbableSurface(forwardX, forwardZ);
    this.canClimb = Boolean(climbProbe);

    if (!this.climbing && climbProbe && this.climbCooldown <= 0 && (moveZ > 0 || jumpHeld)) {
      if (!this.grounded || climbProbe.box.climbable) {
        this.climbing = true;
        this.wallRunning = false;
        this.sliding = false;
        this.vel.set(0, 0, 0);
        this.climbNormal.copy(climbProbe.normal);
        this.doubleJumpReady = true;
        this.sfx.climbGrab();
      }
    }

    if (this.climbing) {
      const currentClimb = this.findClimbableSurface(forwardX, forwardZ);
      if (!currentClimb) {
        this.climbing = false;
      } else {
        this.climbNormal.copy(currentClimb.normal);
        // Движение вверх/вниз и вбок по поверхности
        const climbSpd = 7.4 * mults.climbSpeed;
        const tangentX = -this.climbNormal.z;
        const tangentZ = this.climbNormal.x;

        // Определяем куда смотрит игрок относительно стены, чтобы A/D двигали вдоль неё естественно
        const rightDotTan = rightX * tangentX + rightZ * tangentZ;
        const sideSign = rightDotTan >= 0 ? 1 : -1;

        this.pos.y += moveZ * climbSpd * dt;
        this.pos.x += tangentX * moveX * sideSign * 4.5 * dt;
        this.pos.z += tangentZ * moveX * sideSign * 4.5 * dt;
        this.vel.set(0, 0, 0);

        if (Math.abs(moveZ) > 0.1 || Math.abs(moveX) > 0.1) {
          this.climbSoundTimer -= dt;
          if (this.climbSoundTimer <= 0) {
            this.climbSoundTimer = 0.28;
            this.sfx.climbGrab();
          }
        }

        // Если доползли до верха — автоматическое подтягивание (Mantle) на крышу!
        if (this.pos.y + 1.25 >= currentClimb.box.maxY) {
          this.startMantle(currentClimb.box, this.climbNormal);
          this.registerTrick('ЗАЛЕЗ НА КРЫШУ', 60);
          return;
        }

        // Прыжок со стены вверх или отталкивание при нажатии Пробела
        if (jumpJustPressed) {
          this.climbing = false;
          this.climbCooldown = 0.28;
          if (moveZ >= 0) {
            // Прыжок вверх вдоль фасада с лёгким отскоком
            this.vel.y = 11.5 * mults.jumpForce;
            this.vel.x = this.climbNormal.x * 4.2;
            this.vel.z = this.climbNormal.z * 4.2;
          } else {
            // Мощный прыжок назад от стены
            this.vel.y = 10.5 * mults.jumpForce;
            this.vel.x = this.climbNormal.x * 11.5;
            this.vel.z = this.climbNormal.z * 11.5;
          }
          this.sfx.wallJump();
          this.particles.burst(
            { x: this.pos.x, y: this.pos.y + 1.0, z: this.pos.z },
            '#facc15',
            10,
            5,
            this.climbNormal
          );
          this.registerTrick('ПРЫЖОК СО СТЕНЫ', 55);
        }

        // Отпустить стену на Ctrl / C
        if (slideJustPressed) {
          this.climbing = false;
          this.climbCooldown = 0.35;
        }

        this.animState = 'climb';
        this.updateCameraAndRigs(dt);
        return;
      }
    }

    // 7. Таймер Coyote Time и восстановление стамины
    if (this.grounded) {
      this.coyoteTimer = 0.15;
      this.doubleJumpReady = true;
      this.wallRunTimer = 0;
      this.stamina = Math.min(100, this.stamina + 45 * dt);
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);

    // 8. Трюки: Сальтухи в воздухе (F = вперёд, V = назад, X = бочка 360°)
    if (!this.grounded && !this.climbing && this.flipType === 'none') {
      if (frontFlipPressed) {
        this.flipType = moveZ < 0 ? 'backflip' : 'frontflip';
        this.flipProgress = 0;
        this.flipDuration = 0.56;
        this.vel.y = Math.max(this.vel.y, 4.2);
        this.sfx.flip();
        this.registerTrick(this.flipType === 'backflip' ? 'САЛЬТО НАЗАД' : 'САЛЬТО ВПЕРЁД', 150);
      } else if (backFlipPressed) {
        this.flipType = 'backflip';
        this.flipProgress = 0;
        this.flipDuration = 0.56;
        this.vel.y = Math.max(this.vel.y, 4.2);
        this.sfx.flip();
        this.registerTrick('САЛЬТО НАЗАД', 160);
      } else if (corkFlipPressed) {
        this.flipType = 'corkscrew';
        this.flipProgress = 0;
        this.flipDuration = 0.52;
        this.vel.y = Math.max(this.vel.y, 3.8);
        this.sfx.flip();
        this.registerTrick('БОЧКА 360°', 140);
      }
    }

    // 9. Слайд (Ctrl / C)
    if (slideJustPressed && this.grounded && !this.sliding && this.slideCooldown <= 0) {
      this.sliding = true;
      this.slideTimer = 0.68;
      this.slideCooldown = 0.25;
      this.sfx.slide();
      const dirX = wishLen > 0.1 ? wishX : (horizSpeed > 0.5 ? this.vel.x / horizSpeed : forwardX);
      const dirZ = wishLen > 0.1 ? wishZ : (horizSpeed > 0.5 ? this.vel.z / horizSpeed : forwardZ);
      const slideBoost = (sprintHeld ? 17.5 : 14.0) * mults.trickBoost;
      const spd = Math.max(horizSpeed + 2.5, slideBoost);
      this.vel.x = dirX * spd;
      this.vel.z = dirZ * spd;
      this.registerTrick('СЛАЙД', 35);
    }

    if (this.sliding) {
      this.slideTimer -= dt;
      if ((!slideHeld && this.slideTimer < 0.25) || this.slideTimer <= 0 || !this.grounded) {
        if (this.canStandUp()) {
          this.sliding = false;
        }
      }
    }
    this.currentHeight = this.sliding ? this.slideHeight : this.standHeight;

    // 10. Горизонтальное движение и инерция
    const walkSpd = 8.5;
    const sprintSpd = 13.4 * mults.sprintSpeed;
    const targetMax = sprintHeld ? sprintSpd : walkSpd;

    if (this.sliding) {
      const fric = Math.max(0.85, 2.1 / mults.trickBoost);
      this.vel.x *= Math.exp(-fric * dt);
      this.vel.z *= Math.exp(-fric * dt);
      this.vel.x += wishX * 7.5 * dt;
      this.vel.z += wishZ * 7.5 * dt;
    } else if (this.grounded) {
      if (wishLen > 0.01) {
        const cap = Math.max(targetMax, horizSpeed * 0.992);
        this.vel.x += wishX * 60 * dt;
        this.vel.z += wishZ * 60 * dt;
        const nSpd = Math.hypot(this.vel.x, this.vel.z);
        if (nSpd > cap) {
          const s = damp(nSpd, targetMax, 5.5, dt) / nSpd;
          this.vel.x *= s;
          this.vel.z *= s;
        }
      } else {
        this.vel.x *= Math.exp(-14 * dt);
        this.vel.z *= Math.exp(-14 * dt);
      }
    } else if (wishLen > 0.01 && this.wallJumpLock <= 0) {
      const airCap = Math.max(targetMax, horizSpeed);
      this.vel.x += wishX * 22 * dt;
      this.vel.z += wishZ * 22 * dt;
      const nSpd = Math.hypot(this.vel.x, this.vel.z);
      if (nSpd > airCap) {
        this.vel.x = (this.vel.x / nSpd) * airCap;
        this.vel.z = (this.vel.z / nSpd) * airCap;
      }
    }

    // 11. Speed-Vault (Опорный прыжок через вентиляцию и низкие препятствия)
    const vaultBox = this.checkVaultObstacle(forwardX, forwardZ);
    this.canVault = Boolean(vaultBox);
    if (vaultBox && (jumpJustPressed || (sprintHeld && moveZ > 0 && this.grounded)) && this.vaultTimer <= 0) {
      this.vaultTimer = 0.35;
      this.vel.y = 7.4;
      this.vel.x = forwardX * Math.max(horizSpeed, 12.5 * mults.sprintSpeed);
      this.vel.z = forwardZ * Math.max(horizSpeed, 12.5 * mults.sprintSpeed);
      this.pos.y = Math.max(this.pos.y, vaultBox.maxY + 0.05);
      this.grounded = false;
      this.sfx.vault();
      this.registerTrick('ВОЛТ', 65);
    }

    // 12. Прыжок / Wall-Jump / Двойной прыжок
    const jumpImpulse = 11.4 * mults.jumpForce;
    if (this.jumpBufferTimer > 0) {
      if (this.coyoteTimer > 0) {
        this.vel.y = jumpImpulse;
        if (this.sliding && this.canStandUp()) {
          this.sliding = false;
          this.vel.x *= 1.1;
          this.vel.z *= 1.1;
        }
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.sfx.jump();
        this.particles.burst(this.pos, this.playerColor, 8, 3.8);
      } else if (this.wallCoyoteTimer > 0) {
        const n = this.lastWallNormal;
        const fDotN = forwardX * n.x + forwardZ * n.z;
        const safeFX = fDotN < 0 ? forwardX - fDotN * n.x : forwardX;
        const safeFZ = fDotN < 0 ? forwardZ - fDotN * n.z : forwardZ;
        this.vel.y = 11.8 * mults.jumpForce;
        this.vel.x = n.x * 10.6 + safeFX * 5.6;
        this.vel.z = n.z * 10.6 + safeFZ * 5.6;
        this.wallCoyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.wallRunning = false;
        this.wallJumpLock = 0.14;
        this.doubleJumpReady = true;
        this.sfx.wallJump();
        this.particles.burst({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, this.playerColor, 12, 5.5, n);
        this.registerTrick('WALL-JUMP', 85);
      } else if (this.doubleJumpReady) {
        this.vel.y = 10.8 * mults.jumpForce;
        this.vel.x += wishLen > 0.1 ? wishX * 3.8 : forwardX * 2.4;
        this.vel.z += wishLen > 0.1 ? wishZ * 3.8 : forwardZ * 2.4;
        this.doubleJumpReady = false;
        this.jumpBufferTimer = 0;
        this.sfx.doubleJump();
        this.particles.burst(this.pos, '#fbbf24', 10, 4.5);
      }
    }

    // 13. Гравитация и физические подшаги AABB
    const prevVelY = this.vel.y;
    this.vel.y -= 26.5 * dt;

    const subSteps = Math.max(1, Math.min(4, Math.ceil(dt / (1 / 120))));
    const subDt = dt / subSteps;
    this.wasGrounded = this.grounded;
    this.grounded = false;
    let touchedWall = false;
    let landedBox: WorldBox | null = null;
    this.wallNormal.set(0, 0, 0);

    for (let s = 0; s < subSteps; s++) {
      const res = this.stepAABB(subDt);
      if (res.touchedWall) {
        touchedWall = true;
        this.wallNormal.copy(res.wallNormal);
      }
      if (res.landedBox) landedBox = res.landedBox;
    }

    // Батутные тенты / подушки безопасности (запускают высоко вверх!)
    if (landedBox && landedBox.bouncy) {
      this.vel.y = 23.5 * mults.jumpForce;
      this.grounded = false;
      this.doubleJumpReady = true;
      this.sfx.bounce();
      this.particles.burst(this.pos, '#38bdf8', 18, 7.5);
      this.registerTrick('БАТУТ-ПРЫЖОК', 90);
    } else if (this.grounded && !this.wasGrounded) {
      // Проверка переката (Safety Roll) при падении с большой высоты!
      if (prevVelY < -13.5 && slideHeld && this.flipType === 'none') {
        this.flipType = 'roll';
        this.flipProgress = 0;
        this.flipDuration = 0.42;
        const rollDirX = wishLen > 0.1 ? wishX : forwardX;
        const rollDirZ = wishLen > 0.1 ? wishZ : forwardZ;
        this.vel.x = rollDirX * Math.max(horizSpeed, 12);
        this.vel.z = rollDirZ * Math.max(horizSpeed, 12);
        this.sfx.roll();
        this.particles.burst(this.pos, '#34d399', 14, 5.5);
        this.registerTrick('ПЕРЕКАТ', 110);
      } else {
        this.sfx.land();
        this.particles.burst(this.pos, this.playerColor, 9, 4.0);
      }
    }

    // 14. Wall-Run вдоль небоскрёбов и стен + подхватывание на уступ (Ledge Mantle)
    const wallSense = touchedWall ? this.wallNormal : this.detectWallNear();
    this.canWallRun = Boolean(!this.grounded && wallSense && horizSpeed > 5.0);

    if (!this.grounded && wallSense) {
      this.lastWallNormal.copy(wallSense);
      this.wallCoyoteTimer = 0.16;

      // Определяем сторону стены для наклона камеры и анимации руки
      const sideDot = wallSense.x * rightX + wallSense.z * rightZ;
      this.wallSideForArms = sideDot > 0 ? -1 : 1;

      if (horizSpeed > 6.2 && this.wallRunTimer < 1.35 * mults.trickBoost) {
        if (!this.wallRunning) {
          this.wallRunning = true;
          this.vel.y = Math.max(this.vel.y, 2.2);
          this.registerTrick('WALL-RUN', 80);
        }
        this.wallRunTimer += dt;
        // Почти невесомый бег по стене
        this.vel.y = Math.max(this.vel.y, -1.6);
      } else {
        this.wallRunning = false;
        if (this.vel.y < -3.6) this.vel.y = -3.6;
      }
    } else {
      this.wallRunning = false;
      this.wallCoyoteTimer = Math.max(0, this.wallCoyoteTimer - dt);
    }

    // Автоматический Ledge Mantle, если в воздухе подлетели к краю крыши
    if (!this.grounded && this.vel.y > -12 && moveZ >= 0) {
      const ledge = this.detectLedgeMantle(forwardX, forwardZ);
      if (ledge) {
        this.startMantle(ledge.box, ledge.normal);
        this.registerTrick('ЗАЦЕП ЗА КРАЙ', 50);
        return;
      }
    }

    // 15. Сбор сфер паркура
    this.checkOrbs();

    // Защита от провала под карту
    if (this.pos.y < -10) {
      this.respawn();
    }

    // 16. Определение анимационного состояния
    if (this.flipType === 'frontflip' || this.flipType === 'roll') {
      this.animState = this.flipType;
    } else if (this.flipType === 'backflip') {
      this.animState = 'backflip';
    } else if (this.vaultTimer > 0) {
      this.animState = 'vault';
    } else if (this.sliding) {
      this.animState = 'slide';
    } else if (this.wallRunning) {
      this.animState = 'wallrun';
    } else if (!this.grounded) {
      this.animState = this.vel.y > 0.5 ? 'jump' : 'fall';
    } else if (horizSpeed > 10.0) {
      this.animState = 'sprint';
    } else if (horizSpeed > 1.2) {
      this.animState = 'walk';
    } else {
      this.animState = 'idle';
    }

    this.updateCameraAndRigs(dt);
  }

  private startMantle(box: WorldBox, normal: THREE.Vector3): void {
    this.climbing = false;
    this.wallRunning = false;
    this.sliding = false;
    this.doubleJumpReady = true;
    this.mantleTimer = 0.24;
    this.mantleStart.copy(this.pos);

    const tx = THREE.MathUtils.clamp(this.pos.x - normal.x * 0.95, box.minX + 0.45, box.maxX - 0.45);
    const tz = THREE.MathUtils.clamp(this.pos.z - normal.z * 0.95, box.minZ + 0.45, box.maxZ - 0.45);
    this.mantleTarget.set(tx, box.maxY + 0.04, tz);
    this.sfx.climbGrab();
  }

  private findClimbableSurface(fx: number, fz: number): { box: WorldBox; normal: THREE.Vector3 } | null {
    const reach = this.halfW + 0.42;
    const yBot = this.pos.y + 0.3;
    const yTop = this.pos.y + this.standHeight - 0.1;

    for (let i = 0; i < this.world.boxes.length; i++) {
      const b = this.world.boxes[i];
      if (!b.climbable) continue;
      if (yTop <= b.minY || yBot >= b.maxY) continue;

      if (this.pos.z + this.halfW > b.minZ - 0.15 && this.pos.z - this.halfW < b.maxZ + 0.15) {
        if (Math.abs((this.pos.x + this.halfW) - b.minX) < reach && fx > 0.2) {
          return { box: b, normal: new THREE.Vector3(-1, 0, 0) };
        }
        if (Math.abs((this.pos.x - this.halfW) - b.maxX) < reach && fx < -0.2) {
          return { box: b, normal: new THREE.Vector3(1, 0, 0) };
        }
      }
      if (this.pos.x + this.halfW > b.minX - 0.15 && this.pos.x - this.halfW < b.maxX + 0.15) {
        if (Math.abs((this.pos.z + this.halfW) - b.minZ) < reach && fz > 0.2) {
          return { box: b, normal: new THREE.Vector3(0, 0, -1) };
        }
        if (Math.abs((this.pos.z - this.halfW) - b.maxZ) < reach && fz < -0.2) {
          return { box: b, normal: new THREE.Vector3(0, 0, 1) };
        }
      }
    }
    return null;
  }

  private detectLedgeMantle(fx: number, fz: number): { box: WorldBox; normal: THREE.Vector3 } | null {
    const reach = this.halfW + 0.48;
    for (let i = 0; i < this.world.boxes.length; i++) {
      const b = this.world.boxes[i];
      if (b.kind === 'ground') continue;
      const diffY = b.maxY - this.pos.y;
      if (diffY < 0.55 || diffY > 2.2) continue;

      if (this.pos.z + this.halfW > b.minZ && this.pos.z - this.halfW < b.maxZ) {
        if (Math.abs((this.pos.x + this.halfW) - b.minX) < reach && fx > 0.35) {
          return { box: b, normal: new THREE.Vector3(-1, 0, 0) };
        }
        if (Math.abs((this.pos.x - this.halfW) - b.maxX) < reach && fx < -0.35) {
          return { box: b, normal: new THREE.Vector3(1, 0, 0) };
        }
      }
      if (this.pos.x + this.halfW > b.minX && this.pos.x - this.halfW < b.maxX) {
        if (Math.abs((this.pos.z + this.halfW) - b.minZ) < reach && fz > 0.35) {
          return { box: b, normal: new THREE.Vector3(0, 0, -1) };
        }
        if (Math.abs((this.pos.z - this.halfW) - b.maxZ) < reach && fz < -0.35) {
          return { box: b, normal: new THREE.Vector3(0, 0, 1) };
        }
      }
    }
    return null;
  }

  private checkVaultObstacle(fx: number, fz: number): WorldBox | null {
    const px = this.pos.x + fx * 0.72;
    const pz = this.pos.z + fz * 0.72;
    for (let i = 0; i < this.world.boxes.length; i++) {
      const b = this.world.boxes[i];
      if (!b.vaultable) continue;
      const diffY = b.maxY - this.pos.y;
      if (diffY < 0.45 || diffY > 1.35) continue;
      if (px >= b.minX - 0.2 && px <= b.maxX + 0.2 && pz >= b.minZ - 0.2 && pz <= b.maxZ + 0.2) {
        return b;
      }
    }
    return null;
  }

  private canStandUp(): boolean {
    const pMinX = this.pos.x - this.halfW + 0.03;
    const pMaxX = this.pos.x + this.halfW - 0.03;
    const pMinZ = this.pos.z - this.halfW + 0.03;
    const pMaxZ = this.pos.z + this.halfW - 0.03;
    const pMinY = this.pos.y + this.slideHeight;
    const pMaxY = this.pos.y + this.standHeight;

    for (let i = 0; i < this.world.boxes.length; i++) {
      const b = this.world.boxes[i];
      if (pMaxX > b.minX && pMinX < b.maxX && pMaxZ > b.minZ && pMinZ < b.maxZ && pMaxY > b.minY && pMinY < b.maxY) {
        return false;
      }
    }
    return true;
  }

  private stepAABB(dt: number): { touchedWall: boolean; wallNormal: THREE.Vector3; landedBox: WorldBox | null } {
    const boxes = this.world.boxes;
    const hw = this.halfW;
    const h = this.currentHeight;
    let touchedWall = false;
    let landedBox: WorldBox | null = null;
    const hitNormal = new THREE.Vector3();

    // Y
    const prevY = this.pos.y;
    this.pos.y += this.vel.y * dt;
    const pMinX = this.pos.x - hw + 0.005;
    const pMaxX = this.pos.x + hw - 0.005;
    const pMinZ = this.pos.z - hw + 0.005;
    const pMaxZ = this.pos.z + hw - 0.005;

    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (pMaxX <= b.minX || pMinX >= b.maxX || pMaxZ <= b.minZ || pMinZ >= b.maxZ) continue;
      if (this.vel.y <= 0 && prevY >= b.maxY - 0.14 && this.pos.y <= b.maxY) {
        this.pos.y = b.maxY;
        this.vel.y = 0;
        this.grounded = true;
        landedBox = b;
      } else if (this.vel.y > 0 && prevY + h <= b.minY + 0.14 && this.pos.y + h >= b.minY) {
        this.pos.y = b.minY - h;
        this.vel.y = 0;
      }
    }

    // X
    this.pos.x += this.vel.x * dt;
    const yBot = this.pos.y + 0.06;
    const yTop = this.pos.y + h - 0.04;
    const zMin = this.pos.z - hw + 0.01;
    const zMax = this.pos.z + hw - 0.01;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (yTop <= b.minY || yBot >= b.maxY || zMax <= b.minZ || zMin >= b.maxZ) continue;
      if (this.pos.x + hw > b.minX && this.pos.x - hw < b.maxX) {
        const penL = (this.pos.x + hw) - b.minX;
        const penR = b.maxX - (this.pos.x - hw);
        if (penL < penR) {
          this.pos.x = b.minX - hw;
          if (this.vel.x > 0) this.vel.x = 0;
          if (b.wallRunnable) { touchedWall = true; hitNormal.set(-1, 0, 0); }
        } else {
          this.pos.x = b.maxX + hw;
          if (this.vel.x < 0) this.vel.x = 0;
          if (b.wallRunnable) { touchedWall = true; hitNormal.set(1, 0, 0); }
        }
      }
    }

    // Z
    this.pos.z += this.vel.z * dt;
    const xMin = this.pos.x - hw + 0.01;
    const xMax = this.pos.x + hw - 0.01;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (yTop <= b.minY || yBot >= b.maxY || xMax <= b.minX || xMin >= b.maxX) continue;
      if (this.pos.z + hw > b.minZ && this.pos.z - hw < b.maxZ) {
        const penF = (this.pos.z + hw) - b.minZ;
        const penB = b.maxZ - (this.pos.z - hw);
        if (penF < penB) {
          this.pos.z = b.minZ - hw;
          if (this.vel.z > 0) this.vel.z = 0;
          if (b.wallRunnable) { touchedWall = true; hitNormal.set(0, 0, -1); }
        } else {
          this.pos.z = b.maxZ + hw;
          if (this.vel.z < 0) this.vel.z = 0;
          if (b.wallRunnable) { touchedWall = true; hitNormal.set(0, 0, 1); }
        }
      }
    }

    return { touchedWall, wallNormal: hitNormal, landedBox };
  }

  private detectWallNear(): THREE.Vector3 | null {
    const reach = 0.25;
    const yBot = this.pos.y + 0.25;
    const yTop = this.pos.y + this.currentHeight - 0.15;

    for (let i = 0; i < this.world.boxes.length; i++) {
      const b = this.world.boxes[i];
      if (!b.wallRunnable) continue;
      if (yTop <= b.minY || yBot >= b.maxY) continue;
      if (this.pos.z + this.halfW > b.minZ && this.pos.z - this.halfW < b.maxZ) {
        if (Math.abs((this.pos.x + this.halfW) - b.minX) < reach) return new THREE.Vector3(-1, 0, 0);
        if (Math.abs((this.pos.x - this.halfW) - b.maxX) < reach) return new THREE.Vector3(1, 0, 0);
      }
      if (this.pos.x + this.halfW > b.minX && this.pos.x - this.halfW < b.maxX) {
        if (Math.abs((this.pos.z + this.halfW) - b.minZ) < reach) return new THREE.Vector3(0, 0, -1);
        if (Math.abs((this.pos.z - this.halfW) - b.maxZ) < reach) return new THREE.Vector3(0, 0, 1);
      }
    }
    return null;
  }

  private checkOrbs(): void {
    for (let i = 0; i < this.world.orbs.length; i++) {
      const orb = this.world.orbs[i];
      if (orb.collected) continue;
      const dx = this.pos.x - orb.x;
      const dy = (this.pos.y + 1.0) - orb.y;
      const dz = this.pos.z - orb.z;
      if (dx * dx + dy * dy + dz * dz < 2.9) {
        this.world.collectOrb(orb.id);
        this.orbsCollected += 1;
        this.sfx.orb();
        this.particles.burst({ x: orb.x, y: orb.y, z: orb.z }, '#38bdf8', 20, 7.5);
        this.registerTrick('СФЕРА ПАРКУРА', 250);
      }
    }
  }

  private updateCameraAndRigs(dt: number): void {
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);

    // Высота глаз при слайде
    const targetEye = this.sliding ? 0.8 : 1.6;
    this.eyeHeight = damp(this.eyeHeight, targetEye, 16, dt);

    // Покачивание камеры при беге
    let bobY = 0;
    let bobX = 0;
    if ((this.grounded || this.wallRunning) && !this.sliding && horizSpeed > 1.5) {
      this.bobTimer += dt * (5.2 + horizSpeed * 0.65);
      const amp = THREE.MathUtils.clamp(horizSpeed / 14, 0.25, 1.0);
      bobY = Math.sin(this.bobTimer * 2) * 0.055 * amp;
      bobX = Math.cos(this.bobTimer) * 0.03 * amp;
    }

    // Наклон камеры при слайде, wall-run и бочке
    let targetRoll = 0;
    let extraPitch = 0;
    let extraYaw = 0;

    if (this.sliding) {
      targetRoll = -0.15;
    } else if (this.wallRunning) {
      targetRoll = -this.wallSideForArms * 0.24;
    }

    if (this.flipType === 'frontflip' || this.flipType === 'roll') {
      extraPitch = -this.flipProgress * Math.PI * 2;
    } else if (this.flipType === 'backflip') {
      extraPitch = this.flipProgress * Math.PI * 2;
    } else if (this.flipType === 'corkscrew') {
      extraYaw = this.flipProgress * Math.PI * 2;
      targetRoll = Math.sin(this.flipProgress * Math.PI) * 0.65;
    }

    this.currentRoll = damp(this.currentRoll, targetRoll, 13, dt);

    // Динамический FOV при разгоне
    const fovTarget = this.baseFov + THREE.MathUtils.clamp((horizSpeed - 8) / 10, 0, 1) * 16 + (this.sliding ? 5 : 0);
    this.currentFov = damp(this.currentFov, fovTarget, 9, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    this.camera.position.set(
      this.pos.x + rightX * bobX,
      this.pos.y + this.eyeHeight + bobY,
      this.pos.z + rightZ * bobX
    );
    this.camera.rotation.set(this.pitch + extraPitch, this.yaw + extraYaw, this.currentRoll, 'YXZ');

    // Обновляем руки от первого лица
    this.armsRig.update(dt, this.animState, horizSpeed, this.wallSideForArms);

    // Обновляем 3D-модель тела и видимых ног
    this.bodyRig.group.position.copy(this.pos);
    this.bodyRig.group.rotation.y = this.yaw;
    this.bodyRig.updateAnimation(dt, this.animState, horizSpeed, this.pitch, this.flipProgress);
  }
}
