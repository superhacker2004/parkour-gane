import * as THREE from 'three';

export interface ProceduralTextureSet {
  skyscraperGlass: THREE.CanvasTexture;
  concreteRooftop: THREE.CanvasTexture;
  yellowParkour: THREE.CanvasTexture;
  asphaltRoad: THREE.CanvasTexture;
  metalGrate: THREE.CanvasTexture;
  bouncePad: THREE.CanvasTexture;
  woodPlank: THREE.CanvasTexture;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // 1. Фасад небоскрёба: тёмное стекло с переплётами и тёплыми/холодными окнами
  const glassC = document.createElement('canvas');
  glassC.width = 512;
  glassC.height = 512;
  const gCtx = glassC.getContext('2d')!;
  gCtx.fillStyle = '#0f172a';
  gCtx.fillRect(0, 0, 512, 512);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const cols = 8;
  const rows = 8;
  const cw = 512 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const litRoll = rand();
      if (litRoll > 0.72) {
        gCtx.fillStyle = litRoll > 0.88 ? '#fde68a' : '#7dd3fc';
        gCtx.globalAlpha = 0.25 + rand() * 0.45;
      } else {
        gCtx.fillStyle = '#1e293b';
        gCtx.globalAlpha = 0.85;
      }
      gCtx.fillRect(c * cw + 4, r * ch + 4, cw - 8, ch - 8);
      gCtx.globalAlpha = 1;
      gCtx.strokeStyle = '#334155';
      gCtx.lineWidth = 4;
      gCtx.strokeRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
    }
  }
  const skyscraperGlass = finalizeTexture(glassC, 2, 4, maxAniso);

  // 2. Бетонная крыша (изношенные плиты со швами)
  const concC = document.createElement('canvas');
  concC.width = 512;
  concC.height = 512;
  const cCtx = concC.getContext('2d')!;
  cCtx.fillStyle = '#334155';
  cCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 4 + rand() * 14;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
    cCtx.fillRect(x, y, s, s);
  }
  cCtx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  cCtx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    cCtx.beginPath();
    cCtx.moveTo(i, 0);
    cCtx.lineTo(i, 512);
    cCtx.stroke();
    cCtx.beginPath();
    cCtx.moveTo(0, i);
    cCtx.lineTo(512, i);
    cCtx.stroke();
  }
  const concreteRooftop = finalizeTexture(concC, 2, 2, maxAniso);

  // 3. Жёлтая паркур-поверхность для карабканья и выступов (стиль Dying Light 2)
  const yelC = document.createElement('canvas');
  yelC.width = 256;
  yelC.height = 256;
  const yCtx = yelC.getContext('2d')!;
  yCtx.fillStyle = '#1e293b';
  yCtx.fillRect(0, 0, 256, 256);
  yCtx.fillStyle = '#facc15';
  for (let y = 12; y < 256; y += 44) {
    yCtx.fillRect(10, y, 236, 18);
  }
  yCtx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  for (let i = 0; i < 256; i += 32) {
    yCtx.fillRect(i, 0, 6, 256);
  }
  const yellowParkour = finalizeTexture(yelC, 1, 3, maxAniso);

  // 4. Городской асфальт улиц внизу
  const roadC = document.createElement('canvas');
  roadC.width = 512;
  roadC.height = 512;
  const rCtx = roadC.getContext('2d')!;
  rCtx.fillStyle = '#111827';
  rCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 600; i++) {
    rCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
    rCtx.fillRect(rand() * 512, rand() * 512, 3, 3);
  }
  rCtx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  rCtx.lineWidth = 4;
  rCtx.setLineDash([28, 24]);
  rCtx.beginPath();
  rCtx.moveTo(256, 0);
  rCtx.lineTo(256, 512);
  rCtx.stroke();
  rCtx.beginPath();
  rCtx.moveTo(0, 256);
  rCtx.lineTo(512, 256);
  rCtx.stroke();
  const asphaltRoad = finalizeTexture(roadC, 14, 14, maxAniso);

  // 5. Металлическая решётка лесов и кранов
  const metalC = document.createElement('canvas');
  metalC.width = 256;
  metalC.height = 256;
  const mCtx = metalC.getContext('2d')!;
  mCtx.fillStyle = '#3f3f46';
  mCtx.fillRect(0, 0, 256, 256);
  mCtx.strokeStyle = '#71717a';
  mCtx.lineWidth = 4;
  for (let i = -256; i < 512; i += 32) {
    mCtx.beginPath();
    mCtx.moveTo(i, 0);
    mCtx.lineTo(i + 256, 256);
    mCtx.stroke();
    mCtx.beginPath();
    mCtx.moveTo(i + 256, 0);
    mCtx.lineTo(i, 256);
    mCtx.stroke();
  }
  const metalGrate = finalizeTexture(metalC, 2, 2, maxAniso);

  // 6. Батутный тент / подушка безопасности
  const bounceC = document.createElement('canvas');
  bounceC.width = 256;
  bounceC.height = 256;
  const bCtx = bounceC.getContext('2d')!;
  bCtx.fillStyle = '#0284c7';
  bCtx.fillRect(0, 0, 256, 256);
  bCtx.strokeStyle = '#facc15';
  bCtx.lineWidth = 14;
  bCtx.strokeRect(12, 12, 232, 232);
  bCtx.beginPath();
  bCtx.moveTo(48, 48);
  bCtx.lineTo(208, 208);
  bCtx.moveTo(208, 48);
  bCtx.lineTo(48, 208);
  bCtx.stroke();
  const bouncePad = finalizeTexture(bounceC, 1, 1, maxAniso);

  // 7. Деревянные мостки с жёлтой кромкой
  const woodC = document.createElement('canvas');
  woodC.width = 256;
  woodC.height = 256;
  const wCtx = woodC.getContext('2d')!;
  wCtx.fillStyle = '#78350f';
  wCtx.fillRect(0, 0, 256, 256);
  wCtx.fillStyle = '#92400e';
  for (let x = 0; x < 256; x += 32) {
    wCtx.fillRect(x + 2, 0, 28, 256);
  }
  wCtx.fillStyle = '#facc15';
  wCtx.fillRect(0, 0, 256, 18);
  wCtx.fillRect(0, 238, 256, 18);
  const woodPlank = finalizeTexture(woodC, 1, 2, maxAniso);

  return {
    skyscraperGlass,
    concreteRooftop,
    yellowParkour,
    asphaltRoad,
    metalGrate,
    bouncePad,
    woodPlank
  };
}
