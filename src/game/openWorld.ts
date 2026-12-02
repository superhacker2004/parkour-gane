import * as THREE from 'three';
import { OrbCollectible, WorldBox } from './types';
import { createProceduralTextures, ProceduralTextureSet } from './textures';

/**
 * Массивный открытый 3D-мир в стиле Dying Light 2:
 * высотные небоскрёбы, строительные краны, деревянные мостки,
 * жёлтые выступы для карабканья, стены для wall-run, батутные тенты и сферы паркура.
 */
export class OpenWorldCity {
  public boxes: WorldBox[] = [];
  public orbs: OrbCollectible[] = [];
  private orbMeshes: THREE.Mesh[] = [];
  private dustPoints: THREE.Points | null = null;
  private textures: ProceduralTextureSet;
  private scene: THREE.Scene;

  // Переиспользуемые материалы для высокого FPS
  private matGlass: THREE.MeshStandardMaterial;
  private matGlassDark: THREE.MeshStandardMaterial;
  private matConcrete: THREE.MeshStandardMaterial;
  private matYellowClimb: THREE.MeshStandardMaterial;
  private matMetal: THREE.MeshStandardMaterial;
  private matWood: THREE.MeshStandardMaterial;
  private matBounce: THREE.MeshStandardMaterial;
  private matWallRun: THREE.MeshStandardMaterial;
  private matTrimYellow: THREE.MeshStandardMaterial;
  private matTrimCyan: THREE.MeshStandardMaterial;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.textures = createProceduralTextures(renderer);

    this.matGlass = new THREE.MeshStandardMaterial({
      map: this.textures.skyscraperGlass,
      color: 0xdbeafe,
      roughness: 0.22,
      metalness: 0.72
    });
    this.matGlassDark = new THREE.MeshStandardMaterial({
      map: this.textures.skyscraperGlass,
      color: 0x94a3b8,
      roughness: 0.26,
      metalness: 0.68
    });
    this.matConcrete = new THREE.MeshStandardMaterial({
      map: this.textures.concreteRooftop,
      color: 0xcbd5e1,
      roughness: 0.82,
      metalness: 0.08
    });
    this.matYellowClimb = new THREE.MeshStandardMaterial({
      map: this.textures.yellowParkour,
      color: 0xffffff,
      roughness: 0.5,
      metalness: 0.22,
      emissive: 0xfacc15,
      emissiveIntensity: 0.14
    });
    this.matMetal = new THREE.MeshStandardMaterial({
      map: this.textures.metalGrate,
      color: 0xe4e4e7,
      roughness: 0.42,
      metalness: 0.75
    });
    this.matWood = new THREE.MeshStandardMaterial({
      map: this.textures.woodPlank,
      color: 0xffffff,
      roughness: 0.75,
      metalness: 0.05
    });
    this.matBounce = new THREE.MeshStandardMaterial({
      map: this.textures.bouncePad,
      color: 0xffffff,
      roughness: 0.45,
      metalness: 0.1,
      emissive: 0x0284c7,
      emissiveIntensity: 0.25
    });
    this.matWallRun = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.5,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.22
    });
    this.matTrimYellow = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 0.4,
      roughness: 0.35
    });
    this.matTrimCyan = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.45,
      roughness: 0.3
    });

    this.buildSkyDome();
    this.buildCityGround();
    this.buildStartingBazaarDistrict();
    this.buildCentralApexSkyscraper();
    this.buildBusinessSkyscrapers();
    this.buildConstructionCranes();
    this.buildIndustrialDistrict();
    this.buildAmbientSkylineRing();
    this.buildDustMotes();
    this.buildOrbs();
  }

  private buildSkyDome(): void {
    const skyGeo = new THREE.SphereGeometry(480, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x0b1126) },
        midColor: { value: new THREE.Color(0x1f2d52) },
        horizonColor: { value: new THREE.Color(0xfb923c) },
        sunDir: { value: new THREE.Vector3(0.55, 0.22, -0.78).normalize() }
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 sky = mix(horizonColor, midColor, smoothstep(0.0, 0.26, h));
          sky = mix(sky, topColor, smoothstep(0.22, 0.85, h));
          float sunAmt = max(dot(normalize(vWorldDir), sunDir), 0.0);
          sky += vec3(1.0, 0.72, 0.38) * pow(sunAmt, 42.0) * 0.9;
          sky += vec3(1.0, 0.92, 0.78) * pow(sunAmt, 360.0) * 1.6;
          gl_FragColor = vec4(sky, 1.0);
        }
      `
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(sky);
  }

  private addBox(
    cx: number,
    minY: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    opts: {
      kind?: WorldBox['kind'];
      climbable?: boolean;
      wallRunnable?: boolean;
      vaultable?: boolean;
      bouncy?: boolean;
      yellowTopEdge?: boolean;
      cyanStrip?: boolean;
    } = {}
  ): WorldBox {
    const maxY = minY + h;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, minY + h * 0.5, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    if (opts.yellowTopEdge) {
      const rim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.12, 0.14, d + 0.12),
        this.matTrimYellow
      );
      rim.position.set(cx, maxY - 0.06, cz);
      this.scene.add(rim);
    }

    if (opts.cyanStrip) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.1, 0.16, d + 0.1),
        this.matTrimCyan
      );
      strip.position.set(cx, maxY - 0.2, cz);
      this.scene.add(strip);
    }

    const box: WorldBox = {
      id: this.boxes.length,
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minY,
      maxY,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      kind: opts.kind || 'rooftop',
      climbable: Boolean(opts.climbable),
      wallRunnable: opts.wallRunnable !== undefined ? opts.wallRunnable : h >= 2.2,
      vaultable: Boolean(opts.vaultable),
      bouncy: Boolean(opts.bouncy)
    };
    this.boxes.push(box);
    return box;
  }

  /**
   * Добавляет здание с крышей, парапетами (для волта) и жёлтой лестницей-колонной для карабканья
   */
  private addBuilding(
    cx: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    isSkyscraper: boolean,
    climbSides: Array<'N' | 'S' | 'E' | 'W'> = ['S']
  ): void {
    // Основной корпус здания
    this.addBox(cx, 0, cz, w, h - 0.4, d, isSkyscraper ? this.matGlass : this.matConcrete, {
      kind: isSkyscraper ? 'skyscraper' : 'rooftop',
      wallRunnable: true
    });

    // Бетонная крыша сверху
    this.addBox(cx, h - 0.4, cz, w + 0.3, 0.4, d + 0.3, this.matConcrete, {
      kind: 'rooftop',
      yellowTopEdge: true
    });

    // Жёлтые карабкающиеся колонны/леса на выбранных фасадах (чтобы можно было залезть с улицы или нижних крыш!)
    for (const side of climbSides) {
      let lx = cx;
      let lz = cz;
      let lw = 2.6;
      let ld = 0.65;
      if (side === 'S') lz = cz + d * 0.5 + 0.3;
      else if (side === 'N') lz = cz - d * 0.5 - 0.3;
      else if (side === 'E') {
        lx = cx + w * 0.5 + 0.3;
        lw = 0.65;
        ld = 2.6;
      } else if (side === 'W') {
        lx = cx - w * 0.5 - 0.3;
        lw = 0.65;
        ld = 2.6;
      }
      this.addBox(lx, 0, lz, lw, h + 0.1, ld, this.matYellowClimb, {
        kind: 'climbable',
        climbable: true,
        wallRunnable: false
      });
    }

    // Вентиляционные блоки на крыше (через них удобно делать speed-vault!)
    if (w >= 12 && d >= 12) {
      this.addBox(cx - w * 0.24, h, cz + d * 0.18, 2.4, 1.05, 1.8, this.matMetal, {
        kind: 'obstacle',
        vaultable: true,
        wallRunnable: false
      });
      this.addBox(cx + w * 0.22, h, cz - d * 0.2, 2.0, 1.0, 2.6, this.matMetal, {
        kind: 'obstacle',
        vaultable: true,
        wallRunnable: false
      });
    }
  }

  private buildCityGround(): void {
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.textures.asphaltRoad,
      color: 0x94a3b8,
      roughness: 0.9,
      metalness: 0.05
    });
    this.addBox(0, -1.0, 0, 520, 1.0, 520, groundMat, {
      kind: 'ground',
      wallRunnable: false
    });

    // Батутные тенты / подушки на уровне улиц (смягчают падение с небоскрёбов и подбрасывают вверх!)
    const padCoords: Array<[number, number]> = [
      [0, 18], [16, -24], [-18, -28], [30, -56], [-32, -54],
      [0, -90], [45, 10], [-45, 8], [72, -32], [-72, -35]
    ];
    for (const [px, pz] of padCoords) {
      this.addBox(px, 0, pz, 6.5, 0.95, 6.5, this.matBounce, {
        kind: 'bounce',
        bouncy: true,
        wallRunnable: false
      });
    }
  }

  private buildStartingBazaarDistrict(): void {
    // Стартовая крыша (y = 18м) с отличным обзором на центр города и небоскрёбы
    this.addBuilding(0, 8, 20, 18, 18, false, ['S', 'E', 'W']);

    // Соседние крыши квартала (плавные переходы, мостки, батутные тенты, wall-run стены)
    this.addBuilding(-24, 4, 16, 16, 16, false, ['S', 'E']);
    this.addBuilding(24, 4, 16, 19, 16, false, ['S', 'W']);
    this.addBuilding(-22, -20, 16, 22, 16, false, ['S', 'N']);
    this.addBuilding(22, -20, 16, 21, 16, false, ['S', 'N']);

    // Деревянные паркур-мостки между крышами
    this.addBox(-12, 16.4, 5, 8.5, 0.4, 2.8, this.matWood, { kind: 'bridge', wallRunnable: false });
    this.addBox(12, 18.2, 5, 8.5, 0.4, 2.8, this.matWood, { kind: 'bridge', wallRunnable: false });

    // Низкая арка для слайда прямо на стартовой крыше (тренировка скольжения)
    this.addBox(0, 19.28, -0.2, 8.0, 1.3, 1.2, this.matTrimYellow, {
      kind: 'obstacle',
      wallRunnable: false
    });

    // Парные стены для wall-run над улицей (между стартовой крышей и центральным шпилем)
    this.addBox(-4.6, 17, -9, 1.0, 7.5, 13.0, this.matWallRun, {
      kind: 'wallrun',
      wallRunnable: true,
      cyanStrip: true
    });
    this.addBox(4.6, 17.5, -13, 1.0, 7.5, 13.0, this.matWallRun, {
      kind: 'wallrun',
      wallRunnable: true,
      cyanStrip: true
    });

    // Батутные маркизы на крышах квартала для супер-прыжков вверх
    this.addBox(-24, 16.0, -2, 4.6, 0.65, 4.6, this.matBounce, {
      kind: 'bounce',
      bouncy: true,
      wallRunnable: false
    });
    this.addBox(22, 21.0, -24, 4.6, 0.65, 4.6, this.matBounce, {
      kind: 'bounce',
      bouncy: true,
      wallRunnable: false
    });
  }

  /**
   * Центральный многоуровневый Небоскрёб «Апекс» высотой 96 метров!
   */
  private buildCentralApexSkyscraper(): void {
    const cx = 0;
    const cz = -48;

    // Уровень 1: Стилобат (0 -> 26м)
    this.addBuilding(cx, cz, 34, 26, 32, true, ['S', 'E', 'W']);

    // Уровень 2: Средняя башня (26 -> 52м)
    this.addBox(cx, 26, cz - 2, 24, 26, 22, this.matGlass, { kind: 'skyscraper', wallRunnable: true, yellowTopEdge: true });
    this.addBox(cx, 52, cz - 2, 24.4, 0.5, 22.4, this.matConcrete, { kind: 'rooftop', yellowTopEdge: true });
    // Жёлтые карабкающиеся секции на 2-й уровень
    this.addBox(cx - 8, 26, cz + 9.3, 3.0, 26.2, 0.7, this.matYellowClimb, { kind: 'climbable', climbable: true, wallRunnable: false });
    this.addBox(cx + 12.3, 26, cz - 2, 0.7, 26.2, 3.0, this.matYellowClimb, { kind: 'climbable', climbable: true, wallRunnable: false });

    // Уровень 3: Верхняя башня (52 -> 76м)
    this.addBox(cx, 52.5, cz - 3, 16, 23.5, 16, this.matGlassDark, { kind: 'skyscraper', wallRunnable: true, yellowTopEdge: true });
    this.addBox(cx + 8.3, 52.5, cz - 3, 0.7, 23.6, 3.0, this.matYellowClimb, { kind: 'climbable', climbable: true, wallRunnable: false });
    this.addBox(cx - 8.3, 52.5, cz - 3, 0.7, 23.6, 3.0, this.matYellowClimb, { kind: 'climbable', climbable: true, wallRunnable: false });

    // Уровень 4: Вертолётная площадка и Шпиль (76 -> 96м)
    this.addBox(cx, 76, cz - 3, 11, 20, 11, this.matGlass, { kind: 'skyscraper', wallRunnable: true, cyanStrip: true });
    this.addBox(cx, 96, cz - 3, 14, 0.6, 14, this.matConcrete, { kind: 'rooftop', yellowTopEdge: true });
    this.addBox(cx, 76, cz + 2.8, 2.8, 20.4, 0.7, this.matYellowClimb, { kind: 'climbable', climbable: true, wallRunnable: false });

    // Декоративная антенна на самой вершине (96 -> 110м, тоже карабкаться можно!)
    this.addBox(cx, 96.6, cz - 3, 1.2, 13, 1.2, this.matYellowClimb, {
      kind: 'climbable',
      climbable: true,
      wallRunnable: false
    });
  }

  /**
   * Бизнес-район небоскрёбов и стеклянных воздушных мостов
   */
  private buildBusinessSkyscrapers(): void {
    // Левое высотное крыло
    this.addBuilding(-46, -54, 22, 46, 22, true, ['S', 'E', 'N']);
    this.addBuilding(-48, -94, 24, 68, 24, true, ['S', 'E']);
    this.addBuilding(-16, -104, 20, 58, 20, true, ['S', 'W', 'E']);

    // Правое высотное крыло
    this.addBuilding(46, -54, 22, 44, 22, true, ['S', 'W', 'N']);
    this.addBuilding(48, -94, 24, 72, 24, true, ['S', 'W']);
    this.addBuilding(18, -104, 20, 62, 20, true, ['S', 'W', 'E']);

    // Воздушные стеклянные переходы между небоскрёбами
    this.addBox(-24, 44, -54, 22, 0.8, 4.2, this.matMetal, { kind: 'bridge', yellowTopEdge: true });
    this.addBox(24, 43, -54, 22, 0.8, 4.2, this.matMetal, { kind: 'bridge', yellowTopEdge: true });
    this.addBox(1, 57, -104, 15, 0.8, 4.0, this.matMetal, { kind: 'bridge', cyanStrip: true });

    // Высотные стены для wall-run между башнями на высоте 45–60м!
    this.addBox(-47, 46, -74, 1.0, 8.5, 16, this.matWallRun, { kind: 'wallrun', wallRunnable: true, cyanStrip: true });
    this.addBox(47, 44, -74, 1.0, 8.5, 16, this.matWallRun, { kind: 'wallrun', wallRunnable: true, cyanStrip: true });

    // Батуты на 44-46м крышах для быстрого запрыгивания на 68-72м башни
    this.addBox(-46, 46, -61, 4.5, 0.65, 4.5, this.matBounce, { kind: 'bounce', bouncy: true, wallRunnable: false });
    this.addBox(46, 44, -61, 4.5, 0.65, 4.5, this.matBounce, { kind: 'bounce', bouncy: true, wallRunnable: false });
  }

  /**
   * Два гигантских строительных крана с длинными стрелами, по которым можно бегать над пропастью
   */
  private buildConstructionCranes(): void {
    const buildCrane = (x: number, z: number, height: number, jibDirX: number, jibLen: number) => {
      // Карабкающаяся мачта крана
      this.addBox(x, 0, z, 2.2, height, 2.2, this.matYellowClimb, {
        kind: 'climbable',
        climbable: true,
        wallRunnable: false
      });
      // Кабина оператора
      this.addBox(x + jibDirX * 1.2, height - 2.6, z + 1.8, 2.8, 2.6, 2.4, this.matTrimYellow, {
        kind: 'rooftop'
      });
      // Длинная стрела крана (мост в небе!)
      this.addBox(
        x + jibDirX * (jibLen * 0.5 - 6),
        height,
        z,
        jibLen,
        1.1,
        2.2,
        this.matMetal,
        { kind: 'bridge', yellowTopEdge: true }
      );
    };

    // Западный кран (высота 54м, стрела тянется к Центральному небоскрёбу)
    buildCrane(-74, -22, 54, 1, 52);
    // Восточный кран (высота 64м, стрела тянется к правой группе башен)
    buildCrane(76, -34, 64, -1, 56);
  }

  /**
   * Индустриальный сектор и южные крыши для кругового маршрута
   */
  private buildIndustrialDistrict(): void {
    this.addBuilding(-56, 22, 22, 24, 24, false, ['N', 'E', 'S']);
    this.addBuilding(56, 22, 22, 26, 24, false, ['N', 'W', 'S']);
    this.addBuilding(0, 42, 28, 20, 20, false, ['N', 'S', 'E', 'W']);

    // Соединительные эстакады и трубы
    this.addBox(-34, 20, 14, 18, 0.7, 3.0, this.matWood, { kind: 'bridge' });
    this.addBox(34, 21, 14, 18, 0.7, 3.0, this.matWood, { kind: 'bridge' });
    this.addBox(0, 18.5, 24, 3.5, 0.7, 16, this.matMetal, { kind: 'bridge', yellowTopEdge: true });
  }

  /**
   * Дальние небоскрёбы на горизонте для ощущения гигантского мегаполиса
   */
  private buildAmbientSkylineRing(): void {
    const decoMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.75,
      metalness: 0.3
    });
    const winMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const warmMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const dist = 165 + (i % 4) * 28;
      const x = Math.cos(ang) * dist;
      const z = Math.sin(ang) * dist - 35;
      const h = 45 + (i % 7) * 22;
      const w = 16 + (i % 3) * 8;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), decoMat);
      m.position.set(x, h * 0.5 - 1, z);
      this.scene.add(m);

      const beacon = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.6, 0.45, 0.45),
        i % 2 === 0 ? winMat : warmMat
      );
      beacon.position.set(x, h - 2, z);
      this.scene.add(beacon);
    }
  }

  private buildDustMotes(): void {
    const count = 400;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 240;
      positions[i * 3 + 1] = 4 + Math.random() * 105;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 240 - 30;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfde68a,
      size: 0.35,
      transparent: true,
      opacity: 0.42
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  private buildOrbs(): void {
    const coords: Array<[number, number, number]> = [
      [0, 20.0, -5],
      [-24, 18.0, 4],
      [24, 21.0, 4],
      [-22, 24.0, -20],
      [22, 23.0, -20],
      [0, 28.0, -40],
      [0, 54.0, -50],
      [0, 78.0, -51],
      [0, 98.2, -51], // Вершина 96м небоскрёба!
      [-46, 48.0, -54],
      [46, 46.0, -54],
      [-48, 70.0, -94],
      [48, 74.0, -94],
      [1, 59.5, -104], // Мост между высотками
      [-54, 56.2, -22], // Кончик стрелы западного крана
      [54, 66.2, -34],  // Кончик стрелы восточного крана
      [-56, 26.0, 22],
      [0, 22.0, 42]
    ];

    const orbGeo = new THREE.OctahedronGeometry(0.62, 1);
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.15,
      roughness: 0.15,
      metalness: 0.65
    });

    coords.forEach(([x, y, z], idx) => {
      this.orbs.push({ id: idx, x, y, z, collected: false });
      const mesh = new THREE.Mesh(orbGeo, orbMat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.orbMeshes.push(mesh);
    });
  }

  public collectOrb(id: number): void {
    if (this.orbs[id]) {
      this.orbs[id].collected = true;
    }
    if (this.orbMeshes[id]) {
      this.orbMeshes[id].visible = false;
    }
  }

  public update(elapsed: number): void {
    for (let i = 0; i < this.orbMeshes.length; i++) {
      const m = this.orbMeshes[i];
      if (!m.visible) continue;
      m.rotation.y = elapsed * 2.2 + i;
      m.position.y = this.orbs[i].y + Math.sin(elapsed * 2.6 + i) * 0.25;
    }
    if (this.dustPoints) {
      this.dustPoints.rotation.y = elapsed * 0.012;
    }
  }
}
