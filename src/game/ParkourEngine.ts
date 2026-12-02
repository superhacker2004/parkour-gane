import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import { HumanoidRig } from './humanoidRig';
import { NetworkClient } from './networkClient';
import { OpenWorldCity } from './openWorld';
import { ParkourPlayer } from './parkourController';
import { ParticlePool } from './particles';
import { HudSnapshot, PlayerAnimState, RemotePlayerRecord } from './types';
import { UpgradeManager } from './upgrades';

interface RemoteEntity {
  record: RemotePlayerRecord;
  rig: HumanoidRig;
  targetPos: THREE.Vector3;
  targetYaw: number;
  targetPitch: number;
}

interface BeaconBeam {
  mesh: THREE.Mesh;
  timer: number;
}

const STATE_LABELS: Record<PlayerAnimState, string> = {
  idle: 'НА КРЫШЕ',
  walk: 'ХОДЬБА',
  sprint: 'СПРИНТ',
  jump: 'ПРЫЖОК',
  fall: 'ПОЛЁТ',
  wallrun: 'WALL-RUN',
  climb: 'КАРАБКАНЬЕ',
  slide: 'СЛАЙД',
  frontflip: 'САЛЬТО ВПЕРЁД',
  backflip: 'САЛЬТО НАЗАД',
  roll: 'ПЕРЕКАТ',
  vault: 'ВОЛТ',
  crouch: 'ПРИСЕД'
};

export class ParkourEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private sunLight: THREE.DirectionalLight;
  private world: OpenWorldCity;
  private particles: ParticlePool;
  public sfx = new SoundEngine();
  public upgrades: UpgradeManager;
  public player: ParkourPlayer;
  public network: NetworkClient;

  private remotePlayers = new Map<string, RemoteEntity>();
  private beacons: BeaconBeam[] = [];
  private isSoftwareGl: boolean;
  private frameId = 0;
  private lastTs = performance.now();
  private paused = true;
  private keys = new Set<string>();
  private lookDX = 0;
  private lookDY = 0;
  private isDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private hudTimer = 0;
  private netSyncTimer = 0;

  private localName: string;
  private localColor: string;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onFriendNotice: (text: string) => void;
  private onTabPressed: () => void;

  constructor(
    container: HTMLElement,
    playerName: string,
    playerColor: string,
    upgrades: UpgradeManager,
    callbacks: {
      onHudUpdate: (snap: HudSnapshot) => void;
      onFriendNotice: (text: string) => void;
      onRoomJoined: (roomCode: string, selfId: string) => void;
      onNetworkError: (msg: string) => void;
      onTabPressed: () => void;
    }
  ) {
    this.container = container;
    this.localName = playerName;
    this.localColor = playerColor;
    this.upgrades = upgrades;
    this.onHudUpdate = callbacks.onHudUpdate;
    this.onFriendNotice = callbacks.onFriendNotice;
    this.onTabPressed = callbacks.onTabPressed;

    // Проверка программного WebGL (SwiftShader / llvmpipe)
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x131a2f);
    this.scene.fog = new THREE.FogExp2(0x1b233b, 0.0028);

    // Студийная карта отражений для стекла небоскрёбов и металла кранов
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Тёплое закатное освещение (стиль Dying Light 2 Golden Hour)
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x1e293b, 0.85);
    hemi.position.set(0, 120, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffedd5, 1.65);
    this.sunLight.position.set(80, 120, -60);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 75;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.world = new OpenWorldCity(this.scene, this.renderer);
    this.particles = new ParticlePool(this.scene, 200);

    this.network = new NetworkClient({
      onRoomJoined: (roomCode, selfId, existing, selfPos) => {
        this.clearRemotePlayers();
        existing.forEach((p) => this.upsertRemotePlayer(p));
        if (selfPos) {
          this.player.pos.set(selfPos[0], selfPos[1], selfPos[2]);
          this.player.vel.set(0, 0, 0);
        }
        callbacks.onRoomJoined(roomCode, selfId);
      },
      onPlayerJoined: (player) => {
        this.upsertRemotePlayer(player);
        this.onFriendNotice(`${player.name} подключился к городу!`);
      },
      onPlayerLeft: (id) => {
        const entry = this.remotePlayers.get(id);
        if (entry) {
          this.scene.remove(entry.rig.group);
          this.remotePlayers.delete(id);
          this.onFriendNotice(`${entry.record.name} вышел из комнаты`);
        }
      },
      onPlayerState: (upd) => {
        const entry = this.remotePlayers.get(upd.id);
        if (!entry) return;
        Object.assign(entry.record, upd);
        if (upd.pos) entry.targetPos.set(upd.pos[0], upd.pos[1], upd.pos[2]);
        if (typeof upd.yaw === 'number') entry.targetYaw = upd.yaw;
        if (typeof upd.pitch === 'number') entry.targetPitch = upd.pitch;
      },
      onPlayerTrick: (evt) => {
        this.particles.burst(
          { x: evt.pos[0], y: evt.pos[1] + 1, z: evt.pos[2] },
          evt.color,
          12,
          5.5
        );
        this.onFriendNotice(`${evt.name}: ${evt.label}`);
      },
      onBeaconPing: (evt) => {
        this.spawnBeacon(evt.pos[0], evt.pos[1], evt.pos[2], evt.color);
        this.onFriendNotice(`${evt.name} поставил маяк на высоте ${Math.round(evt.pos[1])} м!`);
      },
      onError: callbacks.onNetworkError,
      onStatusChange: () => {}
    });

    this.player = new ParkourPlayer(
      this.scene,
      this.world,
      this.particles,
      this.sfx,
      this.upgrades,
      playerColor,
      (label) => {
        this.network.sendTrick(label);
      }
    );

    this.onResize();
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.player.camera);
    }

    this.startLoop();
  }

  private clearRemotePlayers(): void {
    for (const entry of this.remotePlayers.values()) {
      this.scene.remove(entry.rig.group);
    }
    this.remotePlayers.clear();
  }

  private upsertRemotePlayer(p: RemotePlayerRecord): void {
    if (this.remotePlayers.has(p.id)) return;
    const rig = new HumanoidRig(p.color, false, p.name);
    rig.group.position.set(p.pos[0], p.pos[1], p.pos[2]);
    this.scene.add(rig.group);
    this.remotePlayers.set(p.id, {
      record: p,
      rig,
      targetPos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]),
      targetYaw: p.yaw,
      targetPitch: p.pitch
    });
  }

  private spawnBeacon(x: number, y: number, z: number, color: string): void {
    const geo = new THREE.CylinderGeometry(0.45, 0.45, 160, 12, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + 60, z);
    this.scene.add(mesh);
    this.beacons.push({ mesh, timer: 8.0 });
  }

  public setPlayerProfile(name: string, color: string): void {
    this.localName = name;
    this.localColor = color;
    this.player.setColor(color);
  }

  public setPaused(val: boolean): void {
    this.paused = val;
    this.keys.clear();
    if (val && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    } else if (!val) {
      this.lastTs = performance.now();
      this.requestPointerLock();
    }
  }

  public requestPointerLock(): void {
    try {
      const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // ignore sandbox block
    }
  }

  private handleResize = () => this.onResize();

  private onResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.player.camera.aspect = w / Math.max(1, h);
    this.player.camera.updateProjectionMatrix();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Tab') {
      e.preventDefault();
      this.onTabPressed();
      return;
    }
    if (this.paused) return;

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'KeyR') {
      this.player.respawn();
    }
    if (e.code === 'KeyG') {
      this.network.sendBeaconPing();
      this.spawnBeacon(this.player.pos.x, this.player.pos.y, this.player.pos.z, this.localColor);
      this.onFriendNotice('Маяк отправлен друзьям!');
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleBlur = () => {
    this.keys.clear();
    this.isDragging = false;
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.paused) return;
    this.sfx.init();
    if (document.pointerLockElement !== this.renderer.domElement) {
      this.requestPointerLock();
    }
    this.isDragging = true;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  };

  private handleMouseUp = () => {
    this.isDragging = false;
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (this.paused) return;
    if (document.pointerLockElement === this.renderer.domElement) {
      this.lookDX += e.movementX;
      this.lookDY += e.movementY;
    } else if (this.isDragging) {
      this.lookDX += (e.clientX - this.lastDragX) * 1.3;
      this.lookDY += (e.clientY - this.lastDragY) * 1.3;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    const tick = (now?: number) => {
      const ts = typeof now === 'number' ? now : performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      const elapsed = ts * 0.001;

      this.world.update(elapsed);
      this.particles.update(dt);

      // Обновляем маяки
      for (let i = this.beacons.length - 1; i >= 0; i--) {
        const b = this.beacons[i];
        b.timer -= dt;
        b.mesh.rotation.y += dt * 2;
        if (b.timer <= 0) {
          this.scene.remove(b.mesh);
          b.mesh.geometry.dispose();
          (b.mesh.material as THREE.Material).dispose();
          this.beacons.splice(i, 1);
        }
      }

      if (!this.paused) {
        const dx = this.lookDX;
        const dy = this.lookDY;
        this.lookDX = 0;
        this.lookDY = 0;

        this.player.update(dt, this.keys, dx, dy);

        // Солнце и тени следуют за игроком
        this.sunLight.position.set(
          this.player.pos.x + 70,
          this.player.pos.y + 95,
          this.player.pos.z - 55
        );
        this.sunLight.target.position.copy(this.player.pos);
        this.sunLight.target.updateMatrixWorld();

        // Сетевая синхронизация (~25 Гц)
        this.netSyncTimer += dt;
        if (this.netSyncTimer >= 0.04) {
          this.netSyncTimer = 0;
          this.network.sendState({
            pos: [
              Number(this.player.pos.x.toFixed(2)),
              Number(this.player.pos.y.toFixed(2)),
              Number(this.player.pos.z.toFixed(2))
            ],
            vel: [
              Number(this.player.vel.x.toFixed(2)),
              Number(this.player.vel.y.toFixed(2)),
              Number(this.player.vel.z.toFixed(2))
            ],
            yaw: Number(this.player.yaw.toFixed(3)),
            pitch: Number(this.player.pitch.toFixed(3)),
            anim: this.player.animState,
            flipProgress: Number(this.player.flipProgress.toFixed(3)),
            score: this.player.score,
            orbs: this.player.orbsCollected
          });
        }
      } else {
        // Красивый панорамный обзор города, пока открыто лобби
        const ang = elapsed * 0.14;
        this.player.camera.position.set(Math.sin(ang) * 42, 46, Math.cos(ang) * 42 - 36);
        this.player.camera.lookAt(0, 32, -46);
      }

      // Плавная интерполяция сетевых друзей
      for (const entry of this.remotePlayers.values()) {
        entry.rig.group.position.lerp(entry.targetPos, 1 - Math.exp(-16 * dt));
        // Плавная интерполяция угла поворота (с учётом перехода через PI)
        let diff = entry.targetYaw - entry.rig.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.rig.group.rotation.y += diff * (1 - Math.exp(-16 * dt));

        const rSpd = Math.hypot(entry.record.vel[0], entry.record.vel[2]);
        entry.rig.updateAnimation(
          dt,
          entry.record.anim,
          rSpd,
          entry.targetPitch,
          entry.record.flipProgress
        );
      }

      // Обновление HUD ~15 раз/сек
      this.hudTimer += dt;
      if (this.hudTimer >= 0.065) {
        this.hudTimer = 0;
        this.emitHud();
      }

      this.renderer.render(this.scene, this.player.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(() => tick());
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private emitHud(): void {
    const horizSpd = Math.hypot(this.player.vel.x, this.player.vel.z);
    const playersOnline = [
      {
        id: this.network.selfId || 'local',
        name: this.localName,
        color: this.localColor,
        distance: 0,
        altitude: Math.round(this.player.pos.y),
        score: this.player.score,
        orbs: this.player.orbsCollected,
        isSelf: true
      },
      ...Array.from(this.remotePlayers.values()).map((entry) => ({
        id: entry.record.id,
        name: entry.record.name,
        color: entry.record.color,
        distance: Math.round(this.player.pos.distanceTo(entry.rig.group.position)),
        altitude: Math.round(entry.rig.group.position.y),
        score: entry.record.score,
        orbs: entry.record.orbs,
        isSelf: false
      }))
    ];

    this.onHudUpdate({
      speedKmh: Math.round(horizSpd * 3.6),
      altitude: Math.max(0, Number(this.player.pos.y.toFixed(1))),
      score: this.player.score,
      combo: this.player.combo,
      comboTimer: this.player.comboTimer,
      orbsCollected: this.player.orbsCollected,
      totalOrbs: this.world.orbs.length,
      animState: this.player.animState,
      stateLabel: STATE_LABELS[this.player.animState] || 'БЕГ',
      doubleJumpReady: this.player.doubleJumpReady,
      canWallRun: this.player.canWallRun,
      canClimb: this.player.canClimb,
      canVault: this.player.canVault,
      stamina: this.player.stamina,
      lastTrickText: this.player.lastTrickText,
      lastTrickKey: this.player.lastTrickKey,
      pointerLocked: document.pointerLockElement === this.renderer.domElement,
      playersOnline
    });
  }

  public dispose(): void {
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.network.disconnect();
    this.renderer.dispose();
  }
}
