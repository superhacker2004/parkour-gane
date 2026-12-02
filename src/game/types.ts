export type PlayerAnimState =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'jump'
  | 'fall'
  | 'wallrun'
  | 'climb'
  | 'slide'
  | 'frontflip'
  | 'backflip'
  | 'roll'
  | 'vault'
  | 'crouch';

export interface WorldBox {
  id: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  kind: 'rooftop' | 'skyscraper' | 'wallrun' | 'climbable' | 'obstacle' | 'bridge' | 'bounce' | 'ground';
  climbable: boolean;
  wallRunnable: boolean;
  vaultable: boolean;
  bouncy: boolean;
}

export interface OrbCollectible {
  id: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface RemotePlayerRecord {
  id: string;
  name: string;
  color: string;
  pos: [number, number, number];
  vel: [number, number, number];
  yaw: number;
  pitch: number;
  anim: PlayerAnimState;
  flipProgress: number;
  score: number;
  orbs: number;
}

export interface HudSnapshot {
  speedKmh: number;
  altitude: number;
  score: number;
  combo: number;
  comboTimer: number;
  orbsCollected: number;
  totalOrbs: number;
  animState: PlayerAnimState;
  stateLabel: string;
  doubleJumpReady: boolean;
  canWallRun: boolean;
  canClimb: boolean;
  canVault: boolean;
  stamina: number;
  lastTrickText: string;
  lastTrickKey: number;
  pointerLocked: boolean;
  playersOnline: Array<{
    id: string;
    name: string;
    color: string;
    distance: number;
    altitude: number;
    score: number;
    orbs: number;
    isSelf: boolean;
  }>;
}

export interface UpgradeLevels {
  sprintSpeed: number;
  jumpForce: number;
  climbSpeed: number;
  trickBoost: number;
}

export interface UpgradeSaveState {
  points: number;
  levels: UpgradeLevels;
}
