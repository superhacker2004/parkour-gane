import { UpgradeLevels, UpgradeSaveState } from './types';

export interface UpgradeDef {
  id: keyof UpgradeLevels;
  title: string;
  desc: string;
  baseCost: number;
  mult: number;
  formatBonus: (lv: number) => string;
}

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    id: 'sprintSpeed',
    title: 'Скорость бега',
    desc: 'Увеличивает скорость спринта, разгона и дальность прыжков с крыши на крышу.',
    baseCost: 120,
    mult: 1.55,
    formatBonus: (lv) => `+${lv * 8}% к скорости`
  },
  {
    id: 'jumpForce',
    title: 'Высота прыжка',
    desc: 'Усиливает толчок ногами и высоту двойного прыжка.',
    baseCost: 130,
    mult: 1.55,
    formatBonus: (lv) => `+${lv * 6}% к высоте`
  },
  {
    id: 'climbSpeed',
    title: 'Карабканье и хват',
    desc: 'Ускоряет подъём по небоскрёбам, кранам и ускоряет подтягивание на уступы.',
    baseCost: 110,
    mult: 1.5,
    formatBonus: (lv) => `+${lv * 12}% к подъёму`
  },
  {
    id: 'trickBoost',
    title: 'Трюки и слайд',
    desc: 'Усиливает импульс слайда, скорость wall-run и множитель очков за сальто.',
    baseCost: 125,
    mult: 1.55,
    formatBonus: (lv) => `+${lv * 10}% к трюкам`
  }
];

const STORAGE_KEY = 'skyline_stride_openworld_v1';
export const MAX_UPGRADE_LEVEL = 5;

export class UpgradeManager {
  public state: UpgradeSaveState;

  constructor() {
    this.state = this.load();
  }

  private getDefault(): UpgradeSaveState {
    return {
      points: 0,
      levels: {
        sprintSpeed: 0,
        jumpForce: 0,
        climbSpeed: 0,
        trickBoost: 0
      }
    };
  }

  private load(): UpgradeSaveState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this.getDefault();
      const parsed = JSON.parse(raw);
      return {
        points: typeof parsed.points === 'number' ? Math.max(0, Math.floor(parsed.points)) : 0,
        levels: {
          sprintSpeed: Math.min(MAX_UPGRADE_LEVEL, Math.max(0, parsed.levels?.sprintSpeed || 0)),
          jumpForce: Math.min(MAX_UPGRADE_LEVEL, Math.max(0, parsed.levels?.jumpForce || 0)),
          climbSpeed: Math.min(MAX_UPGRADE_LEVEL, Math.max(0, parsed.levels?.climbSpeed || 0)),
          trickBoost: Math.min(MAX_UPGRADE_LEVEL, Math.max(0, parsed.levels?.trickBoost || 0))
        }
      };
    } catch {
      return this.getDefault();
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore storage quota
    }
  }

  public addPoints(pts: number): void {
    if (pts <= 0) return;
    this.state.points += Math.floor(pts);
    this.save();
  }

  public getCost(id: keyof UpgradeLevels): number | null {
    const def = UPGRADE_DEFS.find((d) => d.id === id);
    if (!def) return null;
    const lv = this.state.levels[id];
    if (lv >= MAX_UPGRADE_LEVEL) return null;
    return Math.round(def.baseCost * Math.pow(def.mult, lv));
  }

  public buy(id: keyof UpgradeLevels): boolean {
    const cost = this.getCost(id);
    if (cost === null || this.state.points < cost) return false;
    this.state.points -= cost;
    this.state.levels[id] += 1;
    this.save();
    return true;
  }

  public reset(): void {
    this.state = this.getDefault();
    this.save();
  }

  public getMultipliers() {
    const lv = this.state.levels;
    return {
      sprintSpeed: 1 + lv.sprintSpeed * 0.08,
      jumpForce: 1 + lv.jumpForce * 0.06,
      climbSpeed: 1 + lv.climbSpeed * 0.12,
      trickBoost: 1 + lv.trickBoost * 0.10
    };
  }
}
