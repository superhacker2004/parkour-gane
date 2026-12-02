import { useEffect, useRef, useState } from 'react';
import { Copy, Check, Users, Volume2, VolumeX, RotateCcw, ArrowUpRight, Radio } from 'lucide-react';
import { ParkourEngine } from './game/ParkourEngine';
import { HudSnapshot, UpgradeLevels } from './game/types';
import { MAX_UPGRADE_LEVEL, UPGRADE_DEFS, UpgradeManager } from './game/upgrades';

const SUIT_COLORS = [
  { hex: '#22d3ee', label: 'Циан' },
  { hex: '#f472b6', label: 'Маджента' },
  { hex: '#facc15', label: 'Янтарь' },
  { hex: '#34d399', label: 'Изумруд' },
  { hex: '#a78bfa', label: 'Индиго' },
  { hex: '#fb7185', label: 'Алый' }
];

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  altitude: 18,
  score: 0,
  combo: 0,
  comboTimer: 0,
  orbsCollected: 0,
  totalOrbs: 18,
  animState: 'idle',
  stateLabel: 'НА КРЫШЕ',
  doubleJumpReady: true,
  canWallRun: false,
  canClimb: false,
  canVault: false,
  stamina: 100,
  lastTrickText: '',
  lastTrickKey: 0,
  pointerLocked: false,
  playersOnline: []
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ParkourEngine | null>(null);
  const upgradesRef = useRef<UpgradeManager>(new UpgradeManager());

  // Читаем код комнаты из URL (?room=XXXXXX), если друг перешёл по ссылке
  const urlRoom = (() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return (p.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    } catch {
      return '';
    }
  })();

  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('skyline_player_name') || 'Паркурщик';
    } catch {
      return 'Паркурщик';
    }
  });
  const [playerColor, setPlayerColor] = useState<string>('#22d3ee');
  const [joinCode, setJoinCode] = useState<string>(urlRoom);
  const [roomCode, setRoomCode] = useState<string>('');
  const [screen, setScreen] = useState<'lobby' | 'playing' | 'upgrades'>('lobby');
  const [networkError, setNetworkError] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [muted, setMuted] = useState<boolean>(false);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [friendFeed, setFriendFeed] = useState<string>('');
  const [trickBanner, setTrickBanner] = useState<string>('');
  const [, setUpgradeTick] = useState<number>(0);

  const screenRef = useRef(screen);
  screenRef.current = screen;

  // Инициализируем 3D-движок один раз при монтировании
  useEffect(() => {
    if (!mountRef.current) return;

    const engine = new ParkourEngine(
      mountRef.current,
      playerName,
      playerColor,
      upgradesRef.current,
      {
        onHudUpdate: (snap) => setHud(snap),
        onFriendNotice: (msg) => {
          setFriendFeed(msg);
        },
        onRoomJoined: (code) => {
          setRoomCode(code);
          setNetworkError('');
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('room', code);
            window.history.replaceState({}, '', url.toString());
          } catch {
            // ignore
          }
          setScreen('playing');
          engine.setPaused(false);
        },
        onNetworkError: (msg) => {
          setNetworkError(msg);
        },
        onTabPressed: () => {
          if (screenRef.current === 'playing') {
            setScreen('upgrades');
            engine.setPaused(true);
          } else if (screenRef.current === 'upgrades') {
            setScreen('playing');
            engine.setPaused(false);
          }
        }
      }
    );

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Автоскрытие уведомления трюков
  useEffect(() => {
    if (!hud.lastTrickText) return;
    setTrickBanner(hud.lastTrickText);
    const id = window.setTimeout(() => setTrickBanner(''), 2000);
    return () => clearTimeout(id);
  }, [hud.lastTrickKey, hud.lastTrickText]);

  // Автоскрытие событий друзей
  useEffect(() => {
    if (!friendFeed) return;
    const id = window.setTimeout(() => setFriendFeed(''), 3400);
    return () => clearTimeout(id);
  }, [friendFeed]);

  const saveName = (name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem('skyline_player_name', name);
    } catch {
      // ignore
    }
  };

  const handleCreateRoom = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.sfx.init();
    setNetworkError('');
    const finalName = playerName.trim() || 'Паркурщик';
    engine.setPlayerProfile(finalName, playerColor);
    engine.network.createRoom(finalName, playerColor);
  };

  const handleJoinRoom = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const cleanCode = joinCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanCode.length < 4) {
      setNetworkError('Введите код комнаты (4–8 символов)');
      return;
    }
    engine.sfx.init();
    setNetworkError('');
    const finalName = playerName.trim() || 'Паркурщик';
    engine.setPlayerProfile(finalName, playerColor);
    engine.network.joinRoom(cleanCode, finalName, playerColor);
  };

  const handleCopyInviteLink = async () => {
    if (!roomCode) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setFriendFeed(`Код комнаты: ${roomCode}`);
    }
  };

  const toggleMute = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.sfx.muted = !engine.sfx.muted;
    setMuted(engine.sfx.muted);
  };

  const openUpgrades = () => {
    setScreen('upgrades');
    engineRef.current?.setPaused(true);
  };

  const closeUpgrades = () => {
    setScreen('playing');
    engineRef.current?.setPaused(false);
  };

  const handleBuyUpgrade = (id: keyof UpgradeLevels) => {
    if (upgradesRef.current.buy(id)) {
      engineRef.current?.sfx.upgrade();
      setUpgradeTick((t) => t + 1);
    }
  };

  const handleResetUpgrades = () => {
    upgradesRef.current.reset();
    setUpgradeTick((t) => t + 1);
  };

  const speedIntensity = Math.min(0.85, Math.max(0, (hud.speedKmh - 36) / 28));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-950 font-sans text-slate-100">
      {/* Выделенный WebGL-контейнер */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* Полосы скорости на краях экрана при быстром спринте / падении */}
      {screen === 'playing' && (
        <div
          className="fixed inset-0 pointer-events-none z-10 transition-opacity duration-150"
          style={{
            opacity: speedIntensity,
            background:
              'radial-gradient(ellipse at center, transparent 56%, rgba(56, 189, 248, 0.22) 100%)'
          }}
        />
      )}

      {/* Прицел */}
      {screen === 'playing' && (
        <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-20">
          <div className="w-2 h-2 rounded-full bg-white/90 shadow-[0_0_8px_rgba(250,204,21,0.9)]" />
        </div>
      )}

      {/* Игровой HUD */}
      {screen === 'playing' && (
        <div className="fixed inset-0 pointer-events-none z-20 p-4 flex flex-col justify-between">
          {/* Верхний ряд HUD */}
          <div className="flex items-start justify-between gap-4">
            {/* Левый блок: Комната и список игроков онлайн */}
            <div className="pointer-events-auto bg-[#080d18]/88 border border-slate-700/70 rounded-xl p-3 w-72 shadow-xl">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Users className="w-4 h-4 shrink-0" />
                  <span className="font-mono tracking-wider">КОМНАТА: {roomCode || 'СОЛО'}</span>
                </div>
                {roomCode && (
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-300 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {copiedLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedLink ? 'Скопировано' : 'Ссылка другу'}
                  </button>
                )}
              </div>

              <div className="mt-2 flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                {hud.playersOnline.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between text-xs py-1 px-2 rounded bg-slate-900/80 border border-slate-800/80"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: p.color }}
                      />
                      <span className="font-medium truncate">
                        {p.name}
                        {p.isSelf ? ' (Вы)' : ''}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-300 shrink-0 ml-2">
                      {p.isSelf ? `${p.score} очк.` : `${p.distance}м · ${p.altitude}м`}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Центр: Трюки, подсказки паркура, сферы */}
            <div className="flex flex-col items-center gap-2">
              <div className="bg-[#080d18]/88 border border-slate-700/70 rounded-xl px-4 py-2 flex items-center gap-5 shadow-xl">
                <div className="text-center">
                  <div className="text-[11px] text-slate-400">Очки</div>
                  <div className="font-mono tabular-nums text-lg font-bold text-amber-400">
                    {hud.score}
                  </div>
                </div>
                <div className="h-7 w-px bg-slate-800" />
                <div className="text-center">
                  <div className="text-[11px] text-slate-400">Сферы города</div>
                  <div className="font-mono tabular-nums text-lg font-bold text-cyan-300">
                    {hud.orbsCollected} / {hud.totalOrbs}
                  </div>
                </div>
                {hud.combo > 1 && (
                  <>
                    <div className="h-7 w-px bg-slate-800" />
                    <div className="font-mono tabular-nums text-sm font-bold text-emerald-400">
                      КОМБО x{hud.combo}
                    </div>
                  </>
                )}
              </div>

              {trickBanner && (
                <div className="bg-[#080d18]/92 border border-amber-400/60 text-amber-300 px-4 py-1.5 rounded-lg text-sm font-bold tracking-wide shadow-lg">
                  {trickBanner}
                </div>
              )}

              {friendFeed && (
                <div className="bg-[#080d18]/90 border border-cyan-400/40 text-cyan-200 px-3 py-1 rounded-lg text-xs font-medium">
                  {friendFeed}
                </div>
              )}

              {/* Контекстные подсказки паркура */}
              <div className="flex items-center gap-2 mt-1">
                {hud.canClimb && (
                  <span className="bg-amber-500/20 border border-amber-400/60 text-amber-200 text-xs font-semibold px-3 py-1 rounded-md">
                    [W / Пробел] Карабкаться
                  </span>
                )}
                {hud.canWallRun && (
                  <span className="bg-cyan-500/20 border border-cyan-400/60 text-cyan-200 text-xs font-semibold px-3 py-1 rounded-md">
                    [Пробел] Оттолкнуться от стены
                  </span>
                )}
                {hud.canVault && (
                  <span className="bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-xs font-semibold px-3 py-1 rounded-md">
                    [Пробел] Опорный прыжок (Волт)
                  </span>
                )}
              </div>
            </div>

            {/* Правый верхний блок: Быстрые кнопки */}
            <div className="pointer-events-auto flex items-center gap-2">
              <button
                type="button"
                onClick={openUpgrades}
                className="bg-[#080d18]/88 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
                Прокачка (Tab)
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.network.sendBeaconPing();
                  setFriendFeed('Маяк координат отправлен в комнату!');
                }}
                className="bg-[#080d18]/88 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <Radio className="w-3.5 h-3.5 text-cyan-400" />
                Маяк (G)
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.player.respawn()}
                className="bg-[#080d18]/88 hover:bg-slate-800 border border-slate-700/80 text-slate-100 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
                На старт (R)
              </button>
              <button
                type="button"
                onClick={toggleMute}
                aria-label="Переключить звук"
                className="bg-[#080d18]/88 hover:bg-slate-800 border border-slate-700/80 text-slate-100 p-2 rounded-lg cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
              </button>
            </div>
          </div>

          {/* Нижний ряд HUD */}
          <div className="flex items-end justify-between gap-4">
            {/* Телеметрия скорости и высоты */}
            <div className="bg-[#080d18]/88 border border-slate-700/70 rounded-xl px-4 py-3 flex items-center gap-6 shadow-xl">
              <div>
                <div className="text-[11px] text-slate-400">Скорость</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-white">
                  {hud.speedKmh} <span className="text-xs font-normal text-slate-400">км/ч</span>
                </div>
              </div>
              <div className="h-8 w-px bg-slate-800" />
              <div>
                <div className="text-[11px] text-slate-400">Высота</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-cyan-300">
                  {hud.altitude} <span className="text-xs font-normal text-slate-400">м</span>
                </div>
              </div>
              <div className="h-8 w-px bg-slate-800" />
              <div>
                <div className="text-[11px] text-slate-400">Действие</div>
                <div className="font-mono text-sm font-bold text-amber-300">{hud.stateLabel}</div>
              </div>
              <div className="h-8 w-px bg-slate-800" />
              <div>
                <div className="text-[11px] text-slate-400">2-й прыжок</div>
                <div className={`font-mono text-xs font-bold ${hud.doubleJumpReady ? 'text-emerald-400' : 'text-slate-500'}`}>
                  {hud.doubleJumpReady ? 'ГОТОВ' : 'ИСПОЛЬЗОВАН'}
                </div>
              </div>
            </div>

            {/* Компактная подсказка управления */}
            <div className="bg-[#080d18]/88 border border-slate-700/70 rounded-xl px-4 py-2.5 text-xs text-slate-300 flex flex-col gap-1">
              <div>
                <span className="text-white font-semibold">WASD</span> бег ·{' '}
                <span className="text-white font-semibold">Shift</span> спринт ·{' '}
                <span className="text-white font-semibold">Пробел</span> прыжок / wall-jump
              </div>
              <div>
                <span className="text-white font-semibold">Ctrl / C</span> слайд и перекат при падении ·{' '}
                <span className="text-amber-300 font-semibold">F / V / X</span> сальто в воздухе
              </div>
              {!hud.pointerLocked && (
                <div className="text-cyan-300 font-medium">
                  Кликните по экрану для захвата мыши (или вращайте мышью с зажатой кнопкой)
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ЛОББИ ПОДКЛЮЧЕНИЯ ПО СЕТИ (На разных ПК!) */}
      {screen === 'lobby' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75">
          <div className="w-full max-w-2xl bg-[#0a101e] border border-slate-700/80 rounded-2xl p-7 shadow-2xl">
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              SKYLINE STRIDE: ОНЛАЙН ПАРКУР
            </h1>
            <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
              Открытый город небоскрёбов и крыш в стиле Dying Light 2. Карабкайтесь по высоткам и башенным кранам,
              крутите сальто, бегайте по стенам и играйте с другом с разных компьютеров.
            </p>

            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Ваш никнейм
                </label>
                <input
                  type="text"
                  maxLength={18}
                  value={playerName}
                  onChange={(e) => saveName(e.target.value)}
                  placeholder="Введите имя"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Цвет экипировки
                </label>
                <div className="flex items-center gap-2 h-[42px]">
                  {SUIT_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      onClick={() => setPlayerColor(c.hex)}
                      className={`w-8 h-8 rounded-lg cursor-pointer border-2 transition-transform ${
                        playerColor === c.hex ? 'border-white scale-110' : 'border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {networkError && (
              <div className="mt-4 bg-red-950/70 border border-red-500/50 text-red-200 text-xs font-medium px-3.5 py-2 rounded-lg">
                {networkError}
              </div>
            )}

            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Создать комнату */}
              <div className="bg-slate-900/90 border border-cyan-500/35 rounded-xl p-4 flex flex-col justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-cyan-300">Создать комнату</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Создайте игровой мир и отправьте другу ссылку — он появится на крыше рядом с вами.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCreateRoom}
                  className="w-full py-2.5 px-4 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm rounded-lg cursor-pointer transition-colors"
                >
                  Создать комнату и войти
                </button>
              </div>

              {/* Подключиться к другу */}
              <div className="bg-slate-900/90 border border-amber-500/35 rounded-xl p-4 flex flex-col justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-amber-300">Подключиться к другу</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Введите 6-значный код комнаты, который прислал друг, или откройте его ссылку.
                  </p>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="КОД (напр. A7K92P)"
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono uppercase text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleJoinRoom}
                    className="py-2 px-4 bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm rounded-lg cursor-pointer transition-colors whitespace-nowrap"
                  >
                    Войти
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-5 bg-slate-900/60 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-300 leading-relaxed">
              <span className="font-semibold text-white">Трюки и паркур:</span>{' '}
              <span className="font-mono text-amber-300">F</span> — сальто вперёд ·{' '}
              <span className="font-mono text-amber-300">V</span> — сальто назад ·{' '}
              <span className="font-mono text-amber-300">X</span> — бочка 360° ·{' '}
              <span className="font-mono text-cyan-300">Ctrl/C</span> при приземлении — перекат без потери скорости ·{' '}
              Жёлтые колонны на небоскрёбах и кранах — карабканье вверх!
            </div>
          </div>
        </div>
      )}

      {/* ПАНЕЛЬ ПРОКАЧКИ (Tab) */}
      {screen === 'upgrades' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-950/80">
          <div className="w-full max-w-2xl bg-[#0a101e] border border-cyan-500/40 rounded-2xl p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-4 mb-5">
              <div>
                <h2 className="text-2xl font-bold text-white">Прокачка навыков паркура</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Очки зарабатываются за трюки, сальто, wall-run, карабканье и сбор сфер.
                </p>
              </div>
              <div className="font-mono tabular-nums bg-amber-500/15 border border-amber-400/40 text-amber-300 px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap">
                Банк: {upgradesRef.current.state.points} очк.
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mb-6">
              {UPGRADE_DEFS.map((def) => {
                const lv = upgradesRef.current.state.levels[def.id];
                const cost = upgradesRef.current.getCost(def.id);
                const canBuy = cost !== null && upgradesRef.current.state.points >= cost;
                return (
                  <div
                    key={def.id}
                    className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-white">{def.title}</span>
                        <span className="font-mono text-xs text-slate-400">
                          Ур. {lv}/{MAX_UPGRADE_LEVEL}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{def.desc}</p>
                      <div className="flex gap-1.5 mt-2.5">
                        {Array.from({ length: MAX_UPGRADE_LEVEL }).map((_, idx) => (
                          <div
                            key={idx}
                            className={`h-1.5 flex-1 rounded-sm ${
                              idx < lv ? 'bg-cyan-400' : 'bg-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-xs text-emerald-400">
                        {def.formatBonus(lv)}
                      </span>
                      <button
                        type="button"
                        disabled={!canBuy}
                        onClick={() => handleBuyUpgrade(def.id)}
                        className="px-3 py-1.5 rounded-lg font-mono text-xs font-bold border border-cyan-400/60 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {cost === null ? 'МАКС.' : `Купить · ${cost}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetUpgrades}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-200 cursor-pointer"
              >
                Сбросить прогресс
              </button>
              <button
                type="button"
                onClick={closeUpgrades}
                className="px-5 py-2.5 rounded-lg text-sm font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer"
              >
                Вернуться в город (Tab)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
