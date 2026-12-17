import type { Contributor } from '../protocol/types';

/**
 * 房间治理策略。服务端存的是整块 JSON（`rooms.policy_json`），PATCH 的 `policy`
 * 是**整体替换**——服务端认识的键多于本前端（如 `start_lead_ms`），因此未知键
 * 必须原样带回，不能靠重建对象提交。合并规则见 `api/policy.ts`。
 */
export interface RoomPolicy {
  max_queue?: number;
  queue_limits?: Record<string, number>;
  member_player_volume?: boolean;
  /** 电台启停授权："controller"（缺省）| "requester"（任何点歌人可启停） */
  radio_control?: 'controller' | 'requester';
  /** 服务端权威的其它策略键（本前端不解释，只负责原样往返）。 */
  [key: string]: unknown;
}

export interface RoomNowPlaying {
  title: string;
  artist: string;
  duration_ms: number;
  cover_url?: string;
  /** 与房内五元组同语义：切歌起播提前量窗口内为负，渲染前钳到 0（见 protocol/types Playback） */
  position_ms: number;
  updated_at: number;
  playing: boolean;
  rate: number;
}

export type RoomAccessMode = 'open' | 'static_password' | 'rotating_code';

export interface RoomGuestAccess {
  mode: RoomAccessMode;
  /** Present only when mode is rotating_code. */
  code_period_seconds?: number;
  trusted_roles: string[];
}

export interface RoomAccessCode {
  code: string;
  period_seconds: number;
  valid_from: number;
  expires_at: number;
}

export interface RoomInfo {
  id: string;
  name: string;
  policy: RoomPolicy;
  guest_access: RoomGuestAccess;
  listener_count: number;
  now_playing: RoomNowPlaying | null;
}

export interface CreateRoomInput {
  id?: string;
  name: string;
  guest_password?: string;
  guest_access_mode?: RoomAccessMode;
  guest_code_period_seconds?: number;
  trusted_roles?: string[];
  policy?: RoomPolicy;
}

export interface UpdateRoomInput {
  name?: string;
  guest_password?: string;
  guest_access_mode?: RoomAccessMode;
  guest_code_period_seconds?: number;
  trusted_roles?: string[];
  policy?: RoomPolicy;
}

export interface RoomMutationResult {
  id: string;
  name: string;
  guest_access?: RoomGuestAccess;
}

export interface HistoryEntry {
  /** 个人历史（?requester=me）跨房间返回时标识来源房间 */
  room_id?: string;
  track_ref: string;
  title: string;
  /** 入队快照（服务端 2026-08 起下发；旧行可能为空） */
  artist?: string;
  requested_by: string;
  started_at: number;
  ended_at: number;
  end_reason: string;
}

export interface StatsEntry {
  track_ref: string;
  title: string;
  /** 最近一次播放的入队快照（同上） */
  artist?: string;
  play_count: number;
  first_played_at: number;
  last_played_at: number;
}

export interface SearchTrack {
  track_ref: string;
  title: string;
  artist: string;
  duration_ms: number;
  album?: string;
  cover_url?: string;
  source_url?: string;
  contributors?: Contributor[];
}

/** 电台源规格（spec §6.2.1）：spec 不含 provider 前缀；finite=false 不适用 shuffle/once。 */
export interface RadioSourceInfo {
  spec: string;
  /** 参数语义，如 "track_id"；空 = 无参 */
  arg?: string;
  name?: string;
  finite: boolean;
  /** 启动/物化是否需要服务端配置的有效凭据（缺省 false） */
  requires_credential?: boolean;
}

export type SearchCategory = 'song' | 'artist' | 'album' | 'playlist';

export interface ProviderCapabilities {
  /** 账号写白名单子集："play_report" | "like" | "playlist_add" */
  account_write?: string[];
  radio_sources?: RadioSourceInfo[];
  search_categories?: SearchCategory[];
  /** 歌手钻取支持 into=albums（专辑列表，可再钻曲目）；缺失 = 不支持 */
  entity_albums?: boolean;
  /** 支持一次性相似曲目查询（GET /providers/{id}/similar）；缺失 = 不支持 */
  similar?: boolean;
}

export interface ProviderInfo {
  id: string;
  credential_status?: string;
  /** 按当前请求 Principal 计算（是否凭据 owner）——不得跨用户缓存。 */
  owned?: boolean;
  /** 仅凭据 owner 可见的账号快照（昵称/头像），服务端按请求 Principal 计算，不得跨用户缓存。 */
  account?: { name?: string; avatar?: string };
  capabilities?: ProviderCapabilities;
}

/** 分类检索的判别实体（spec §6.2.2）：type=song 时 track 非空可直接入队。 */
export interface SearchEntity {
  type: SearchCategory;
  track?: SearchTrack;
  /** 钻取（artist/album）或导入（playlist）键 */
  entity_id?: string;
  name?: string;
  /** 次要文本：专辑歌手 / 歌单曲目数 / UP主签名等 */
  detail?: string;
  cover_url?: string;
}

/** 全局热门条目（跨房间 play_history 聚合；与 queue.add ref 体系兼容）。 */
export interface HotTrack {
  track_ref: string;
  title: string;
  /** 最近一次播放的入队快照（服务端 2026-08 起下发；旧行可能为空） */
  artist?: string;
  play_count: number;
  last_played_at: number;
}

/** 歌手解析结果（GET /api/v1/artists/{name}?track_ref=）：名字键解析到 provider 歌手实体；
/** 歌手解析结果（GET /api/v1/artists/{name}?track_ref=）：名字键解析到 provider 歌手实体；
 *  全失败仅 name（无 provider/entity_id/富化），前端据此显示空态。entity_id 供 search/entity 钻取。 */
export interface ArtistProfile {
  name: string;
  provider?: string;
  entity_id?: string;
  avatar_url?: string;
  bio?: string;
}

/** 动态电台源目录条目（GET /api/v1/providers/{id}/radio-catalog）：spec 不含 provider 前缀。 */
export interface RadioSourceCatalogEntry {
  spec: string;
  name: string;
  cover_url?: string;
  detail?: string;
}

/** 聚合电台源目录条目（GET /api/v1/radio/catalog）：spec 为完整源规格（含 provider 前缀与具体 arg），可直接作 radio source。 */
export interface RadioCatalogEntry {
  provider: string;
  spec: string;
  name: string;
  cover_url?: string;
  detail?: string;
  finite: boolean;
  requires_credential?: boolean;
}

/** 歌单元数据 PATCH 输入：任意子集，缺省不变。 */
export interface UpdatePlaylistMetaInput {
  name?: string;
  description?: string;
  pinned?: boolean;
}

export interface PlaylistInfo {
  id: string;
  name: string;
  description: string;
  created_by: string;
  created_at: number;
  updated_at: number;
  track_count: number;
  /** 置顶（spec §6.2：列表排序 pinned 优先） */
  pinned?: boolean;
  /** 封面（规范未定，预留）：后端一旦下发即按代理路径渲染，缺失时前端占位 */
  cover_url?: string;
  /** Provider 绑定歌单：跟随外部歌单、yuzu 侧只读（items 变更 409 playlist_bound） */
  bound_provider?: string;
  bound_remote_id?: string;
  last_sync_at?: number;
  last_sync_error?: string;
}

/** 凭据账号的歌单（owner 专用枚举，playlist-add 的目标）。 */
export interface AccountPlaylist {
  id: string;
  name: string;
  cover_url?: string;
  track_count: number;
}

export interface PlaylistItem {
  ord: number;
  track_ref: string;
  title: string;
  artist: string;
  duration_ms: number;
  /** 结构化艺人/上传者名单（服务端 2026-08 起解析 contributors_json 下发；旧行缺省） */
  contributors?: Contributor[];
  added_at: number;
}

export interface PlaylistDetail {
  playlist: PlaylistInfo;
  items: PlaylistItem[];
  offset: number;
  limit: number;
}

export interface CreatePlaylistInput {
  name: string;
  description?: string;
}

export interface AddPlaylistItemsResult {
  added: number;
}

export interface DeletePlaylistItemResult {
  deleted: number;
}

export interface MovePlaylistItemResult {
  moved: number;
  to_ord: number;
}

export interface ImportPlaylistInput {
  provider?: string;
  playlist_id?: string;
  source?: string;
  name?: string;
}

export interface UploadMediaMeta {
  title?: string;
  artist?: string;
  duration_ms?: number;
}

export interface LocalMediaInfo {
  track_ref: string;
  title: string;
  artist: string;
  duration_ms: number;
  size_bytes: number;
  uploaded_by: string;
  created_at: number;
}

export interface CacheEntry {
  track_ref: string;
  file_path: string;
  size_bytes: number;
  bitrate_kbps: number;
  last_accessed_at: number;
  created_at: number;
}

export interface DownloadStatus {
  track_ref: string;
  fetched_bytes: number;
  total_bytes: number;
  started_at: number;
  finished_at?: number;
  status: 'downloading' | 'ok' | 'failed';
  error?: string;
}

export interface CacheOverview {
  entries: CacheEntry[];
  downloads: DownloadStatus[];
  history: DownloadStatus[];
  total_bytes: number;
  max_bytes: number;
}

export interface PruneResult {
  evicted: number;
  freed_bytes: number;
}

export interface CredentialResult {
  provider: string;
  status: 'ok';
}

export interface QrLoginStartResult {
  key: string;
  qr_content: string;
}

export interface QrLoginPollResult {
  status: 'waiting' | 'scanned' | 'ok' | 'expired';
  message: string;
}

/** Persistent Player resource merged with online runtime state. */
export interface PlayerInfo {
  id: string;
  name: string;
  active: boolean;
  key_configured: boolean;
  online: boolean;
  room_id?: string;
  device?: string;
  version?: string;
  caps: string[];
  volume?: number;
  muted?: boolean;
  created_at: number;
  updated_at: number;
  last_seen_at?: number | null;
  connected_at?: number;
}

export interface PlayerCredentialResult {
  player: PlayerInfo;
  key: string;
}

export interface CreatePlayerInput {
  id: string;
  name: string;
}

export interface UpdatePlayerInput {
  name?: string;
  active?: boolean;
}

export interface RoomPlayerInfo {
  id: string;
  name: string;
  active: boolean;
  bound: boolean;
  online: boolean;
  device?: string;
  room_id?: string;
  volume: number;
  muted: boolean;
}

export interface RoomOutput {
  volume: number | null;
  updated_at?: number;
}

export interface RoomOutputUpdate {
  output: RoomOutput;
  delivery: {
    commands_sent: number;
  };
}

export type PlayerCommandOp = 'set_volume' | 'set_mute';

export interface PlayerCommandResult {
  ok: true;
}

export interface RoomCapabilities {
  controller: boolean;
  /** 电台启停授权（按 policy.radio_control 推导，spec §4.7） */
  radio: boolean;
}

export interface IntegrationInfo {
  id: string;
  name: string;
  active: boolean;
  created_at: number;
  updated_at: number;
  last_used_at?: number;
}

export interface IntegrationCredentialResult {
  integration: IntegrationInfo;
  token: string;
}

export interface UpdateIntegrationRequest {
  name?: string;
  active?: boolean;
}

export interface IntegrationScopeBinding {
  adapter_id: string;
  scope_type: string;
  scope_id: string;
  room_id: string;
}

export interface IntegrationScopeBindingInfo extends IntegrationScopeBinding {
  integration_id: string;
}

export interface IntegrationSubjectLink {
  adapter_id: string;
  scope_type: string;
  scope_id: string;
  subject_id: string;
  principal_id: string;
}

export interface IntegrationSubjectLinkInfo extends IntegrationSubjectLink {
  integration_id: string;
}

export interface PrincipalInfo {
  id: string;
  name: string;
  kind: string;
  roles: string[];
  active: boolean;
}

export interface RoomControllerGrant {
  room_id: string;
  principal_id: string;
  capability: 'controller';
}

export type LyricsSource = 'native' | 'auto' | 'manual' | 'custom' | 'none' | 'unmatched';

export interface LyricsMeta {
  source: LyricsSource;
  editable: boolean;
  offset_ms: number;
  matched_track_ref?: string;
  matched_provider?: string;
  matched_title?: string;
  matched_artist?: string;
  matched_duration_ms?: number;
  suggested_query?: string;
  updated_by?: string;
  updated_at?: number;
}

export interface LyricsResult {
  type: 'lrc' | 'none';
  lrc: string;
  tlrc?: string;
  meta?: LyricsMeta;
}

export interface LyricsCandidate {
  track_ref: string;
  provider: string;
  title: string;
  artist: string;
  album?: string;
  duration_ms: number;
  cover_url?: string;
}

export interface LyricsSearchResult {
  query: string;
  providers: string[];
  candidates: LyricsCandidate[];
}

export type UpdateLyricsInput =
  | { track_ref: string; mode: 'manual'; matched_track_ref: string; offset_ms?: number }
  | { track_ref: string; mode: 'custom'; lrc: string; tlrc?: string; offset_ms?: number }
  | { track_ref: string; mode: 'none' }
  | { track_ref: string; mode: 'offset'; offset_ms: number };

export type LyricsMappingMode = 'auto' | 'manual' | 'custom' | 'none' | 'miss';

export interface LyricsMappingInfo {
  source_track_ref: string;
  source_title: string;
  source_artist: string;
  mode: LyricsMappingMode;
  matched_track_ref?: string;
  matched_provider?: string;
  matched_title?: string;
  matched_artist?: string;
  matched_duration_ms?: number;
  has_tlrc: boolean;
  offset_ms: number;
  updated_by?: string;
  updated_at: number;
}

export interface LyricsMappingsResult {
  mappings: LyricsMappingInfo[];
  total: number;
  limit: number;
  offset: number;
}

export interface ExternalBindingCode {
  code: string;
  expires_at: number;
}

export interface OidcConfig {
  issuer: string;
  client_id: string;
  client_ids?: string[];
}
