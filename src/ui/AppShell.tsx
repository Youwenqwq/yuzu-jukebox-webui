/**
 * 桌面播放器外壳（Spotify 三栏）：左曲库栏、主面板（顶栏 sticky + 内容）、
 * 右 Now Playing 栏、底部播放栏、队列抽屉。面板以黑色缝隙分隔，无 border。
 * 壳状态（房间动作/播放授权/播放接线）抽到 shell/state.ts，与移动壳共用；
 * 房间从「页面」降级为「状态」——播放接线常驻，页面切换不影响出声。
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { DropdownMenu } from 'radix-ui';
import { Check, ChevronDown, ChevronLeft, Home, Library, Search as SearchIcon, X } from 'lucide-react';
import { api } from '../app/session';
import { useConnStatus, useIdentity, useMediaQuery } from './hooks';
import { AccountMenu } from './AccountMenu';
import { BatteryOptBanner } from './BatteryOptBanner';
import ThemeControls from './ThemeControls';
import { LibraryDrawer, LibraryRail } from './shell/LibraryRail';
import { NowPlayingPanel } from './shell/NowPlayingPanel';
import { PlayerBar } from './shell/PlayerBar';
import { QueueDrawer, QueuePanelContent } from './shell/QueueDrawer';
import { RoomPickerContent } from './shell/RoomPickerContent';
import { MobileRoomDialog } from './MobileRoomDialog';
import { SEARCH_PROVIDER_KEY, ShellContext } from './shellContext';
import { useShellState } from './shell/state';

export { useShell } from './shellContext';
export { SEARCH_PROVIDER_KEY } from './shellContext';
export type { JoinResult } from './shellContext';

/** 三栏宽度约束与持久化键（桌面壳；拖拽分界线的 min/max 钳制）。 */
const RAIL_MIN = 200;
const RAIL_MAX = 420;
const PANEL_MIN = 280;
const PANEL_MAX = 480;
const RAIL_W_KEY = 'yuzu-rail-w';
const PANEL_W_KEY = 'yuzu-panel-w';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const readWidth = (key: string, fallback: number, min: number, max: number) => {
  const raw = Number(localStorage.getItem(key));
  return Number.isFinite(raw) && raw > 0 ? clamp(raw, min, max) : fallback;
};

export default function AppShell() {
  const { t } = useTranslation();
  const value = useShellState();
  const status = useConnStatus();
  const [railW, setRailW] = useState(() => readWidth(RAIL_W_KEY, 288, RAIL_MIN, RAIL_MAX));
  const [panelW, setPanelW] = useState(() => readWidth(PANEL_W_KEY, 360, PANEL_MIN, PANEL_MAX));
  // 紧凑模式（<lg，曲库栏与右槽位被 max-lg:hidden 隐藏）：队列/房间改用
  // 移动浮层容器——右槽位 aside 在紧凑宽度下不可见，状态切换必须有出口。
  const compact = useMediaQuery('(width < 64rem)');
  const [libraryOpen, setLibraryOpen] = useState(false);
  // 拖拽起点宽度：pointerdown 时捕获，拖动中按增量钳制
  const capturedRailW = useRef(288);
  const capturedPanelW = useRef(360);

  return (
    <ShellContext.Provider value={value}>
      <div className="flex h-dvh flex-col gap-2 bg-hall p-2">
        {(status === 'reconnecting' || status === 'offline') && (
          <div className="flex-none rounded-lg bg-accent-soft py-1.5 text-center text-sm text-accent">
            {t(status === 'offline' ? 'conn.offline' : 'conn.reconnecting')}
          </div>
        )}

        <TopBar onOpenLibrary={() => setLibraryOpen(true)} />

        <div className="flex min-h-0 flex-1">
          <div className="h-full flex-none max-lg:hidden" style={{ width: railW }}>
            <LibraryRail />
          </div>
          <ColumnDivider
            onStart={() => {
              capturedRailW.current = railW;
            }}
            onDrag={(dx) => setRailW(clamp(capturedRailW.current + dx, RAIL_MIN, RAIL_MAX))}
            onEnd={() => localStorage.setItem(RAIL_W_KEY, String(railW))}
          />
          <main className="min-w-0 flex-1 overflow-y-auto rounded-lg bg-panel">
            <Outlet />
          </main>
          {value.rightPanel !== 'nowPlaying' || !value.nowPlayingCollapsed ? (
            <ColumnDivider
              onStart={() => {
                capturedPanelW.current = panelW;
              }}
              onDrag={(dx) =>
                setPanelW(clamp(capturedPanelW.current - dx, PANEL_MIN, PANEL_MAX))
              }
              onEnd={() => localStorage.setItem(PANEL_W_KEY, String(panelW))}
            />
          ) : (
            <div className="w-2 flex-none max-lg:hidden" />
          )}
          {value.rightPanel === 'queue' && (
            <aside
              className="flex-none overflow-hidden rounded-lg bg-panel max-lg:hidden"
              style={{ width: panelW }}
            >
              <QueuePanelContent onClose={() => value.setRightPanel('nowPlaying')} />
            </aside>
          )}
          {value.rightPanel === 'rooms' && (
            <aside
              className="flex-none overflow-hidden rounded-lg bg-panel max-lg:hidden"
              style={{ width: panelW }}
            >
              <RoomsPanel onClose={() => value.setRightPanel('nowPlaying')} />
            </aside>
          )}
          {value.rightPanel === 'nowPlaying' &&
            (value.nowPlayingCollapsed ? (
              <CollapsedNowPlaying onExpand={() => value.setNowPlayingOpen(true)} />
            ) : (
              <aside
                className="flex-none overflow-hidden rounded-lg bg-panel max-lg:hidden"
                style={{ width: panelW }}
              >
                <NowPlayingPanel />
              </aside>
            ))}
        </div>

        <PlayerBar />

        {compact && <QueueDrawer desktop />}
        {compact && (
          <MobileRoomDialog open={value.roomsOpen} onOpenChange={value.setRoomsOpen} />
        )}
        {compact && (
          <LibraryDrawer open={libraryOpen} onClose={() => setLibraryOpen(false)} />
        )}
      </div>
      <BatteryOptBanner />
    </ShellContext.Provider>
  );
}

/** 顶栏：provider 下拉 + 搜索框（意图入口）+ 管理/主题 + 账户菜单。窄屏时兼作导航条。
 *  <md（split 窗口）：搜索收起为图标钮，焦点展开、失焦且无文字时收起；
 *  <lg：左右侧栏让位（w-72 → auto），曲库入口以抽屉触发钮出现。 */
function TopBar({ onOpenLibrary }: { onOpenLibrary: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [keyword, setKeyword] = useState('');
  const [providers, setProviders] = useState<string[]>([]);
  const [provider, setProvider] = useState(
    () => localStorage.getItem(SEARCH_PROVIDER_KEY) ?? 'ncm',
  );
  // <md 搜索焦点展开：provider 下拉经 portal 渲染，但其事件沿 React 树冒泡到
  // 表单 onBlur——菜单内 blur 必须豁免；菜单关闭后焦点还回输入框，作为
  // 「失焦且无文字时收起」的判定锚点
  const narrow = useMediaQuery('(width < 48rem)');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const providerMenuOpen = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // provider 列表就绪后校正记忆值：非法值回退 ncm → 首个可用
  useEffect(() => {
    api
      .listProviders()
      .then((list) => {
        const ids = list.map((item) => item.id);
        setProviders(ids);
        setProvider((current) => {
          if (ids.includes(current)) return current;
          const next = ids.includes('ncm') ? 'ncm' : (ids[0] ?? current);
          localStorage.setItem(SEARCH_PROVIDER_KEY, next);
          return next;
        });
      })
      .catch(() => {});
  }, []);

  const goSearch = (q: string, p: string) => {
    if (q) navigate(`/search?q=${encodeURIComponent(q)}&p=${encodeURIComponent(p)}`);
  };

  const changeProvider = (id: string) => {
    setProvider(id);
    localStorage.setItem(SEARCH_PROVIDER_KEY, id);
    // 已在搜索页且有查询词：立即用新 provider 重搜
    if (location.pathname === '/search') goSearch(params.get('q')?.trim() ?? '', id);
  };

  return (
    <header className="flex flex-none items-center gap-4 py-2">
      {/* 左：曲库抽屉触发（<lg，曲库栏隐藏时的入口）+ 品牌文字（<lg 让位不再对齐栏宽） */}
      <button
        type="button"
        title={t('lib.title')}
        data-library-toggle
        onClick={onOpenLibrary}
        className="grid h-10 w-10 flex-none place-items-center rounded-full bg-panel text-muted transition-colors hover:text-paper lg:hidden"
      >
        <Library className="h-5 w-5" />
      </button>
      <NavLink to="/" className="flex w-72 flex-none items-center pl-2 max-lg:w-auto">
        <span className="text-lg font-bold tracking-tight text-paper">
          Yuzu <span className="text-accent">Jukebox</span>
        </span>
      </NavLink>

      {/* 中：主页钮 + 搜索胶囊（居中组）；<md 时胶囊收起为图标钮，点击展开 */}
      <div className="flex min-w-0 flex-1 items-center justify-center gap-3">
        <NavLink
          to="/"
          title={t('shell.navHome')}
          className="grid h-10 w-10 flex-none place-items-center rounded-full bg-panel text-muted transition-colors hover:text-paper"
        >
          <Home className="h-5 w-5" />
        </NavLink>
        {narrow && !searchExpanded ? (
          <button
            type="button"
            title={t('shell.navSearch')}
            onClick={() => setSearchExpanded(true)}
            className="grid h-10 w-10 flex-none place-items-center rounded-full bg-panel text-muted transition-colors hover:text-paper"
          >
            <SearchIcon className="h-5 w-5" />
          </button>
        ) : (
        <form
          ref={formRef}
          className="flex h-10 w-full max-w-[480px] items-center rounded-full bg-panel transition-shadow focus-within:ring-2 focus-within:ring-paper hover:ring-1 hover:ring-hairline"
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null;
            if (next && event.currentTarget.contains(next)) return;
            // portal 菜单内 blur 沿 React 树冒泡至此：与表单失焦无关，豁免
            if (event.target instanceof Element && event.target.closest('[role="menu"]')) return;
            // 延迟判定：provider 下拉打开时焦点先离表单后进菜单
            setTimeout(() => {
              if (providerMenuOpen.current) return;
              if (formRef.current?.contains(document.activeElement)) return;
              if (!keyword.trim()) setSearchExpanded(false);
            }, 0);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            goSearch(keyword.trim(), provider);
          }}
        >
          <DropdownMenu.Root
            onOpenChange={(open) => {
              providerMenuOpen.current = open;
              // 菜单关闭把焦点还回输入框：否则焦点落在 body，后续失焦判定失去锚点
              if (!open) requestAnimationFrame(() => inputRef.current?.focus());
            }}
          >
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                title={t('searchPage.providerPick')}
                className="flex flex-none items-center gap-1 rounded-l-full py-1.5 pr-2 pl-3.5 font-mono text-[12px] text-muted hover:text-paper"
              >
                {provider}
                <ChevronDown className="h-3 w-3 text-faint" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={8}
                className="menu-content z-50 min-w-28 rounded-lg border border-hairline bg-panel-2 p-1.5"
              >
                {providers.map((id) => (
                  <DropdownMenu.Item
                    key={id}
                    onSelect={() => changeProvider(id)}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2 font-mono text-[12.5px] text-muted outline-none data-[highlighted]:bg-[var(--hover)] data-[highlighted]:text-paper"
                  >
                    {id}
                    {id === provider && <Check className="h-3.5 w-3.5 text-accent" />}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <span className="h-4 w-px flex-none bg-hairline" />
          <SearchIcon className="pointer-events-none ml-2.5 h-4 w-4 flex-none text-faint" />
          <input
            ref={inputRef}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={t('search.placeholder')}
            autoFocus={narrow}
            className="search-input w-full min-w-0 bg-transparent py-1.5 pr-3 pl-2 text-[13.5px] placeholder:text-faint focus:outline-none"
          />
        </form>
        )}
      </div>

      {/* 右：管理 / 主题 / 账户（Spotify 同款：账户只露头像）；<lg 让位 */}
      <div className="flex w-72 flex-none items-center justify-end gap-3 pr-2 max-lg:w-auto">
        <AdminEntry />
        <ThemeControls />
        <AccountMenu compact />
      </div>
    </header>
  );
}

/**
 * 栏间分界线（桌面）：8px 黑缝即拖拽热区，hover/drag 亮起中线；
 * pointer capture 拖动，增量经 onDrag 上报（钳制与持久化由调用方负责）。
 */
function ColumnDivider({
  onStart,
  onDrag,
  onEnd,
}: {
  onStart: () => void;
  onDrag: (dx: number) => void;
  onEnd: () => void;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      className="group flex w-2 flex-none cursor-col-resize justify-center max-lg:hidden"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const handle = event.currentTarget;
        const startX = event.clientX;
        handle.setPointerCapture(event.pointerId);
        onStart();
        const move = (ev: PointerEvent) => onDrag(ev.clientX - startX);
        const up = () => {
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', up);
          onEnd();
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
      }}
    >
      <div className="w-px bg-transparent transition-colors group-hover:bg-hairline group-active:bg-muted" />
    </div>
  );
}

/**
 * Now Playing 折叠轨（Spotify 同款）：真实布局宽度（非浮层），悬停时
 * 40→64px 轻微加宽，纯黑分界随宽度一起移动；轨内半透明透出面板右缘
 * 幽灵内容，点击任意处展开回完整面板。
 */
function CollapsedNowPlaying({ onExpand }: { onExpand: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="group relative h-full w-10 flex-none overflow-hidden rounded-lg bg-panel transition-all duration-200 hover:w-16 max-lg:hidden">
      {/* 幽灵内容：右缘对齐裁切，悬停加深；不可交互（喜欢/关闭等钮在展开态才可达） */}
      <div className="pointer-events-none absolute inset-0 opacity-25 transition-opacity duration-200 group-hover:opacity-50 [&_*]:!select-none">
        <span className="absolute inset-y-0 right-0 block w-[360px]">
          <NowPlayingPanel />
        </span>
      </div>
      <button
        type="button"
        title={t('np.expand')}
        aria-label={t('np.expand')}
        onClick={onExpand}
        className="absolute inset-0 grid w-full cursor-pointer place-items-center"
      >
        <ChevronLeft className="h-5 w-5 text-muted transition-colors group-hover:text-paper" />
      </button>
    </div>
  );
}

/** 右槽位的房间面板（Spotify Connect 对应物）：头部 + 共享 RoomPickerContent。 */
function RoomsPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-none items-center gap-3 px-4 py-4">
        <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-paper">
          {t('shell.roomSwitch')}
        </p>
        <button
          type="button"
          title={t('np.close')}
          onClick={onClose}
          className="grid h-8 w-8 flex-none place-items-center rounded-full text-muted transition hover:bg-[var(--hover)] hover:text-paper"
        >
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        <RoomPickerContent onClose={onClose} />
      </div>
    </div>
  );
}

function AdminEntry() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const identity = useIdentity();
  const isAdmin = identity?.roles.some((r) => r === 'room_admin' || r === 'media_admin') ?? false;
  if (!isAdmin) return null;
  return (
    <button onClick={() => navigate('/admin')} className="text-left text-[13px] text-muted hover:text-paper">
      {t('admin.entry')}
    </button>
  );
}
