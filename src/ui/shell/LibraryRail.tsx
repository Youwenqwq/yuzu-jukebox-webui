import { useEffect, useRef, useState } from 'react';
import { Download, Library, ListPlus, Pin, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { createPortal } from 'react-dom';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { DropdownMenu } from 'radix-ui';
import type { PlaylistInfo } from '../../api/types';
import { api } from '../../app/session';
import { ImportPlaylistDialog } from '../ImportPlaylistDialog';
import { CreatePlaylistDialog } from '../CreatePlaylistDialog';
import { PlaylistCover } from '../LibraryList';
import { useIdentity } from '../hooks';
import { useToast } from '../toast';

const menuItemClass =
  'flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-[13px] text-muted outline-none data-[highlighted]:bg-[var(--hover)] data-[highlighted]:text-paper';

/** Spotify 风格桌面曲库栏：歌单数据随路由切换刷新；创建/导入入口按 media_admin 门控。 */
export function LibraryRail() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [playlists, setPlaylists] = useState<PlaylistInfo[] | null>(null);
  const identity = useIdentity();
  const { showError } = useToast();
  const canManageMedia = identity?.roles.includes('media_admin') ?? false;
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .listPlaylists()
      .then((list) => {
        if (!cancelled) setPlaylists(list);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPlaylists([]);
          showError(error);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [location.pathname, showError]);

  return (
    <aside className="flex h-full w-full flex-col rounded-lg bg-panel">
      <header className="flex flex-none items-center gap-3 px-4 py-3">
        <Library className="h-6 w-6 flex-none text-muted" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-paper">
          {t('lib.title')}
        </h2>
        {canManageMedia && (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className="flex flex-none items-center gap-1 rounded-full bg-panel-2 py-1.5 pr-3 pl-2.5 text-[13px] font-semibold text-muted transition-colors hover:text-paper"
                title={t('lib.create')}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t('lib.createShort')}
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={8}
                className="menu-content z-50 w-48 rounded-lg border border-hairline bg-panel-2 p-1.5"
              >
                <DropdownMenu.Item className={menuItemClass} onSelect={() => setCreateOpen(true)}>
                  <ListPlus className="h-4 w-4" aria-hidden="true" />
                  {t('lib.newPlaylist')}
                </DropdownMenu.Item>
                <DropdownMenu.Item className={menuItemClass} onSelect={() => setImportOpen(true)}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {t('lib.importPlaylist')}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {playlists === null ? (
          <div className="px-2 py-1 text-[12px] text-faint">{t('shell.libraryLoading')}</div>
        ) : playlists.length === 0 ? (
          <div className="px-2 py-1 text-[12px] text-muted">{t('shell.libraryEmpty')}</div>
        ) : (
          <nav className="flex flex-col gap-0.5" aria-label={t('lib.title')}>
            {playlists.map((playlist) => (
              <NavLink
                key={playlist.id}
                to={`/playlist/${playlist.id}`}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors ${
                    isActive ? 'bg-panel-2' : 'hover:bg-[var(--hover)]'
                  }`
                }
              >
                <PlaylistCover playlist={playlist} className="h-12 w-12" />
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1 text-[14px] text-paper">
                    <span className="truncate">{playlist.name}</span>
                    {playlist.pinned && (
                      <Pin
                        className="h-3 w-3 flex-none text-faint"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="block truncate text-[12px] text-muted">
                    {playlist.bound_provider
                      ? t('shell.libraryBound', { provider: playlist.bound_provider })
                      : t('shell.libraryTracks', { count: playlist.track_count })}
                  </span>
                </span>
              </NavLink>
            ))}
          </nav>
        )}
      </div>

      {canManageMedia && (
        <>
          <CreatePlaylistDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            onCreated={(playlist) => navigate(`/playlist/${encodeURIComponent(playlist.id)}`)}
          />

          <ImportPlaylistDialog
            open={importOpen}
            onOpenChange={setImportOpen}
            onImported={(playlist) => navigate(`/playlist/${encodeURIComponent(playlist.id)}`)}
          />
        </>
      )}
    </aside>
  );
}

/**
 * 曲库抽屉（桌面壳紧凑模式 <lg：曲库栏隐藏时的入口）：portal 到 body 左滑入，
 * ESC/点外/导航后收起。宽桌面不挂载本组件（曲库栏是常驻真实布局列）。
 */
export function LibraryDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();

  // 抽屉内链接点击 → 路由变化即收起
  useEffect(() => {
    onClose();
    // 仅在路径变化时收起；onClose 由父组件 useState setter 保证稳定
  }, [location.pathname]);

  // ESC 或点击面板外部自动收起
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      // 触发按钮的 pointerdown 先于 click 到达：若按空白逻辑先收起，
      // 随后按钮 click 会立刻重新展开。触发按钮本身例外。
      if (target instanceof Element && target.closest('[data-library-toggle]')) return;
      if (!panelRef.current?.contains(target)) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [open, onClose]);

  return createPortal(
    // 纵向夹在顶栏与底部 chrome 之间（壳高变量定义在 tokens.css :root，
    // 本抽屉 portal 到 body，继承不到壳容器变量）
    <div
      ref={panelRef}
      className={`fixed top-(--header-h) bottom-(--chrome-b) left-2 z-30 w-[min(320px,calc(100vw-1rem))] transition-transform duration-200 [box-shadow:var(--toast-shadow)] ${
        open ? 'translate-x-0' : '-translate-x-[110%]'
      }`}
      aria-hidden={!open}
    >
      <LibraryRail />
    </div>,
    document.body,
  );
}
