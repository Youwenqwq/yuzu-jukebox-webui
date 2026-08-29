/**
 * 房间统一音量（紧凑版）：controller 在房间控制区拖动滑杆即同步房间输出
 * （PATCH /api/v1/rooms/{id}/output → 服务端广播 set_volume 到全部在线播放端）。
 * 未设置时各设备继续用自己的音量；点「设置统一音量」以 50 起步（与 RoomOutputPanel 一致）。
 * 提交复用 PlayerAdmin 的 sent-ref 模式：onChange 只改草稿，onPointerUp/onBlur 才发请求，
 * 完成后若草稿与已提交值仍不一致则补发最后一次（快速拖动 + 松手不会丢尾值）。
 */
import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../app/session';
import { useToast } from '../toast';

export function RoomVolumeControl({ roomId }: { roomId: string }): JSX.Element {
  const { t } = useTranslation();
  const { showError } = useToast();
  const [draft, setDraft] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const draftRef = useRef<number | null>(null);
  const sentRef = useRef<number | null>(null);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const next = await api.roomOutput(roomId);
      setDraft(next.volume);
      draftRef.current = next.volume;
      sentRef.current = next.volume;
    } catch (error: unknown) {
      setFailed(true);
      showError(error);
    }
  }, [roomId, showError]);

  useEffect(() => {
    void load();
  }, [load]);

  const commit = async (value: number) => {
    if (savingRef.current || value === sentRef.current) return;
    savingRef.current = true;
    try {
      const result = await api.setRoomOutputVolume(roomId, value);
      sentRef.current = result.output.volume;
      setDraft(result.output.volume);
    } catch (error: unknown) {
      setDraft(sentRef.current);
      draftRef.current = sentRef.current;
      showError(error);
    } finally {
      savingRef.current = false;
      // 提交期间草稿又变了（快速拖动）→ 补发最后一次
      if (draftRef.current !== sentRef.current) {
        void commit(draftRef.current ?? 0);
      }
    }
  };

  return (
    <div className="mt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted">{t('shell.roomVolume')}</span>
        {draft !== null && (
          <output className="font-mono text-[10.5px] tabular-nums text-paper">{draft}</output>
        )}
      </div>
      {failed ? (
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
          <span>{t('shell.roomVolumeLoadFailed')}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="text-accent hover:underline"
          >
            {t('common.retry')}
          </button>
        </div>
      ) : draft === null ? (
        <div className="mt-1 flex items-center justify-between gap-2 rounded-md border border-dashed border-hairline bg-panel px-2.5 py-2">
          <div className="min-w-0">
            <p className="text-[11px] text-muted">{t('shell.roomVolumeUnset')}</p>
            <p className="truncate text-[10px] text-faint">{t('shell.roomVolumeUnsetHint')}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              draftRef.current = 50;
              setDraft(50);
              void commit(50);
            }}
            className="flex-none rounded-full border border-hairline px-2.5 py-1 text-[11px] text-muted hover:border-faint hover:text-paper"
          >
            {t('shell.roomVolumeSet')}
          </button>
        </div>
      ) : (
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={draft}
          aria-label={t('shell.roomVolume')}
          onChange={(event) => {
            const value = Number(event.target.value);
            draftRef.current = value;
            setDraft(value);
          }}
          onPointerUp={() => void commit(draftRef.current ?? 0)}
          onBlur={() => void commit(draftRef.current ?? 0)}
          className="mt-1 w-full accent-[var(--accent)]"
        />
      )}
    </div>
  );
}
