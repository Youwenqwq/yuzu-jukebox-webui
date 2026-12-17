import { httpBase } from '../config';
import type { AuthOk } from '../protocol/types';
import { YuzuError } from '../protocol/types';
import type {
  AccountPlaylist,
  AddPlaylistItemsResult,
  ArtistProfile,
  CacheOverview,
  CreatePlaylistInput,
  CreatePlayerInput,
  CreateRoomInput,
  CredentialResult,
  DeletePlaylistItemResult,
  HistoryEntry,
  HotTrack,
  ImportPlaylistInput,
  ExternalBindingCode,
  LocalMediaInfo,
  IntegrationInfo,
  IntegrationCredentialResult,
  IntegrationScopeBinding,
  IntegrationScopeBindingInfo,
  IntegrationSubjectLink,
  IntegrationSubjectLinkInfo,
  UpdateIntegrationRequest,
  LyricsCandidate,
  LyricsMappingInfo,
  LyricsMappingMode,
  LyricsMappingsResult,
  LyricsResult,
  LyricsSearchResult,
  MovePlaylistItemResult,
  OidcConfig,
  PlayerCommandOp,
  PlayerCommandResult,
  PlayerCredentialResult,
  PlayerInfo,
  PlaylistDetail,
  PlaylistItem,
  PlaylistInfo,
  ProviderInfo,
  PruneResult,
  PrincipalInfo,
  QrLoginPollResult,
  QrLoginStartResult,
  RadioSourceCatalogEntry,
  RadioCatalogEntry,
  RoomAccessCode,
  RoomCapabilities,
  RoomControllerGrant,
  RoomInfo,
  RoomMutationResult,
  RoomOutput,
  RoomOutputUpdate,
  RoomPlayerInfo,
  SearchCategory,
  SearchEntity,
  SearchTrack,
  StatsEntry,
  UpdateLyricsInput,
  UpdatePlayerInput,
  UpdatePlaylistMetaInput,
  UpdateRoomInput,
  UploadMediaMeta,
} from './types';

interface ApiClientOptions {
  base?: string;
  onUnauthorized?: () => void;
  fetchFn?: typeof fetch;
}

interface ErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

/** Go nil slices encode as JSON null; UI always wants a real array. */
function asList<T>(value: T[] | null | undefined): T[] {
  return value ?? [];
}

export class ApiClient {
  readonly #base: string;
  readonly #getToken: () => string | null;
  readonly #onUnauthorized?: () => void;
  readonly #fetch: typeof fetch;

  constructor(getToken: () => string | null, opts: ApiClientOptions = {}) {
    this.#base = (opts.base ?? httpBase).replace(/\/$/, '');
    this.#getToken = getToken;
    this.#onUnauthorized = opts.onUnauthorized;
    this.#fetch = opts.fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  async guestAuth(name: string, password?: string): Promise<AuthOk> {
    return this.#json<AuthOk>('/api/v1/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ name, password }),
    });
  }

  async oidcAuth(idToken: string, accessToken?: string): Promise<AuthOk> {
    return this.#json<AuthOk>('/api/v1/auth/oidc', {
      method: 'POST',
      body: JSON.stringify({ id_token: idToken, access_token: accessToken }),
    });
  }

  async oidcConfig(): Promise<OidcConfig | null> {
    const response = await this.#send('/api/v1/auth/oidc/config');
    if (response.status === 404) {
      return null;
    }
    return this.#readJson<OidcConfig>(response);
  }
  async issueExternalBindingCode(): Promise<ExternalBindingCode> {
    return this.#json<ExternalBindingCode>('/api/v1/auth/external-binding-codes', {
      method: 'POST',
    });
  }


  async logout(): Promise<void> {
    const response = await this.#send('/api/v1/auth/session', { method: 'DELETE' });
    if (response.status === 401) {
      this.#notifyUnauthorized();
      return;
    }
    if (response.status === 404) {
      return;
    }
    if (!response.ok) {
      throw await this.#toError(response);
    }
  }

  async listRooms(): Promise<RoomInfo[]> {
    const result = await this.#json<{ rooms: RoomInfo[] | null }>('/api/v1/rooms');
    return asList(result.rooms);
  }

  async createRoom(input: CreateRoomInput): Promise<RoomMutationResult> {
    const result = await this.#json<{ room: RoomMutationResult }>('/api/v1/rooms', {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        policy: input.policy === undefined ? undefined : JSON.stringify(input.policy),
      }),
    });
    return result.room;
  }

  async updateRoom(id: string, patch: UpdateRoomInput): Promise<RoomMutationResult> {
    const result = await this.#json<{ room: RoomMutationResult }>(
      `/api/v1/rooms/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          ...patch,
          policy: patch.policy === undefined ? undefined : JSON.stringify(patch.policy),
        }),
      },
    );
    return result.room;
  }

  async deleteRoom(id: string): Promise<void> {
    await this.#json<{ ok: true }>(`/api/v1/rooms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async roomAccessCode(id: string): Promise<RoomAccessCode> {
    const result = await this.#json<{ room_id: string; access_code: RoomAccessCode }>(
      `/api/v1/rooms/${encodeURIComponent(id)}/access-code`,
    );
    return result.access_code;
  }

  async roomCapabilities(id: string): Promise<RoomCapabilities> {
    const result = await this.#json<{ capabilities: RoomCapabilities }>(
      `/api/v1/rooms/${encodeURIComponent(id)}/capabilities`,
    );
    return result.capabilities;
  }

  async listIntegrations(): Promise<IntegrationInfo[]> {
    const result = await this.#json<{ integrations: IntegrationInfo[] | null }>('/api/v1/integrations');
    return asList(result.integrations);
  }

  async createIntegration(id: string, name: string): Promise<IntegrationCredentialResult> {
    return this.#json<IntegrationCredentialResult>('/api/v1/integrations', {
      method: 'POST',
      body: JSON.stringify({ id, name }),
    });
  }

  async updateIntegration(
    id: string,
    update: UpdateIntegrationRequest,
  ): Promise<IntegrationInfo> {
    const result = await this.#json<{ integration: IntegrationInfo }>(
      `/api/v1/integrations/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(update),
      },
    );
    return result.integration;
  }

  async rotateIntegrationToken(id: string): Promise<IntegrationCredentialResult> {
    return this.#json<IntegrationCredentialResult>(
      `/api/v1/integrations/${encodeURIComponent(id)}/token`,
      { method: 'POST' },
    );
  }

  async deleteIntegration(id: string): Promise<void> {
    await this.#json<{ ok: true }>(`/api/v1/integrations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async listIntegrationScopes(integrationId: string): Promise<IntegrationScopeBindingInfo[]> {
    const result = await this.#json<{ scopes: IntegrationScopeBindingInfo[] | null }>(
      `/api/v1/integrations/${encodeURIComponent(integrationId)}/scopes`,
    );
    return asList(result.scopes);
  }

  async bindIntegrationScope(
    integrationId: string,
    binding: IntegrationScopeBinding,
  ): Promise<IntegrationScopeBindingInfo> {
    const result = await this.#json<{ scope: IntegrationScopeBindingInfo }>(
      `/api/v1/integrations/${encodeURIComponent(integrationId)}/scopes`,
      {
        method: 'PUT',
        body: JSON.stringify(binding),
      },
    );
    return result.scope;
  }

  async unbindIntegrationScope(
    integrationId: string,
    binding: IntegrationScopeBinding,
  ): Promise<void> {
    await this.#json<{ ok: true }>(
      `/api/v1/integrations/${encodeURIComponent(integrationId)}/scopes`,
      {
        method: 'DELETE',
        body: JSON.stringify(binding),
      },
    );
  }

  async listIntegrationSubjects(integrationId: string): Promise<IntegrationSubjectLinkInfo[]> {
    const result = await this.#json<{ subjects: IntegrationSubjectLinkInfo[] | null }>(
      `/api/v1/integrations/${encodeURIComponent(integrationId)}/subjects`,
    );
    return asList(result.subjects);
  }

  async linkIntegrationSubject(
    integrationId: string,
    link: IntegrationSubjectLink,
  ): Promise<IntegrationSubjectLinkInfo> {
    const result = await this.#json<{ subject: IntegrationSubjectLinkInfo }>(
      `/api/v1/integrations/${encodeURIComponent(integrationId)}/subjects`,
      {
        method: 'PUT',
        body: JSON.stringify(link),
      },
    );
    return result.subject;
  }

  async unlinkIntegrationSubject(
    integrationId: string,
    link: IntegrationSubjectLink,
  ): Promise<void> {
    await this.#json<{ ok: true }>(
      `/api/v1/integrations/${encodeURIComponent(integrationId)}/subjects`,
      {
        method: 'DELETE',
        body: JSON.stringify(link),
      },
    );
  }
  async listPrincipals(query?: string, limit?: number): Promise<PrincipalInfo[]> {
    const params = new URLSearchParams();
    if (query) {
      params.set('q', query);
    }
    if (limit !== undefined && limit > 0) {
      params.set('limit', String(limit));
    }
    const suffix = params.size === 0 ? '' : `?${params}`;
    const result = await this.#json<{ principals: PrincipalInfo[] | null }>(
      `/api/v1/principals${suffix}`,
    );
    return asList(result.principals);
  }

  async listRoomGrants(roomId: string): Promise<RoomControllerGrant[]> {
    const result = await this.#json<{ grants: RoomControllerGrant[] | null }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/grants`,
    );
    return asList(result.grants);
  }


  async grantRoomController(
    roomId: string,
    principalId: string,
  ): Promise<RoomControllerGrant> {
    const grant: RoomControllerGrant = {
      room_id: roomId,
      principal_id: principalId,
      capability: 'controller',
    };
    const result = await this.#json<{ grant: RoomControllerGrant }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/grants/${encodeURIComponent(principalId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(grant),
      },
    );
    return result.grant;
  }

  async revokeRoomController(roomId: string, principalId: string): Promise<void> {
    const grant: RoomControllerGrant = {
      room_id: roomId,
      principal_id: principalId,
      capability: 'controller',
    };
    await this.#json<{ ok: true }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/grants/${encodeURIComponent(principalId)}`,
      {
        method: 'DELETE',
        body: JSON.stringify(grant),
      },
    );
  }
  async roomHistory(id: string, offset?: number, limit?: number): Promise<HistoryEntry[]> {
    const query = new URLSearchParams();
    if (offset !== undefined) {
      query.set('offset', String(offset));
    }
    if (limit !== undefined) {
      query.set('limit', String(limit));
    }
    const suffix = query.size === 0 ? '' : `?${query}`;
    const result = await this.#json<{ history: HistoryEntry[] | null }>(
      `/api/v1/rooms/${encodeURIComponent(id)}/history${suffix}`,
    );
    return asList(result.history);
  }

  async roomStats(id: string, limit?: number): Promise<StatsEntry[]> {
    const query = limit === undefined ? '' : `?${new URLSearchParams({ limit: String(limit) })}`;
    const result = await this.#json<{ stats: StatsEntry[] | null }>(
      `/api/v1/rooms/${encodeURIComponent(id)}/stats${query}`,
    );
    return asList(result.stats);
  }

  async search(
    provider: string,
    q: string,
    opts: { limit?: number; offset?: number } = {},
  ): Promise<SearchTrack[]> {
    const query = new URLSearchParams({ provider, q });
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts.offset !== undefined) query.set('offset', String(opts.offset));
    const result = await this.#json<{ tracks: SearchTrack[] | null }>(`/api/v1/search?${query}`);
    return asList(result.tracks);
  }

  /** 分类检索（artist/album/playlist）：返回判别实体（spec §6.2.2）。 */
  async searchCategory(
    provider: string,
    q: string,
    category: SearchCategory,
    opts: { limit?: number; offset?: number } = {},
  ): Promise<SearchEntity[]> {
    const query = new URLSearchParams({ provider, q, category });
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts.offset !== undefined) query.set('offset', String(opts.offset));
    const result = await this.#json<{ results: SearchEntity[] | null }>(`/api/v1/search?${query}`);
    return asList(result.results);
  }

  /** 实体钻取（into=tracks）：artist/album 展开为可入队 Track（分页）。 */
  async searchEntity(
    provider: string,
    category: 'artist' | 'album',
    id: string,
    opts: { limit?: number; offset?: number } = {},
  ): Promise<SearchTrack[]> {
    const query = new URLSearchParams({ provider, category, id });
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts.offset !== undefined) query.set('offset', String(opts.offset));
    const result = await this.#json<{ tracks: SearchTrack[] | null }>(
      `/api/v1/search/entity?${query}`,
    );
    return asList(result.tracks);
  }

  /** 有限电台源的一次性物化（每日推荐/榜单/新歌）：spec 含 provider 前缀，如 "ncm:daily"。 */
  async radioTracks(
    source: string,
    opts: { limit?: number; offset?: number } = {},
  ): Promise<{ tracks: SearchTrack[]; total: number | null }> {
    const query = new URLSearchParams({ source });
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts.offset !== undefined) query.set('offset', String(opts.offset));
    const result = await this.#json<{ tracks: SearchTrack[] | null; total: number | null }>(
      `/api/v1/radio/tracks?${query}`,
    );
    return { tracks: asList(result.tracks), total: result.total ?? null };
  }

  /** 一次性相似曲目查询（provider 报告 capabilities.similar 才可用）。 */
  async similarTracks(
    provider: string,
    trackId: string,
    opts: { limit?: number } = {},
  ): Promise<SearchTrack[]> {
    const query = new URLSearchParams({ track: trackId });
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    const result = await this.#json<{ tracks: SearchTrack[] | null }>(
      `/api/v1/providers/${encodeURIComponent(provider)}/similar?${query}`,
    );
    return asList(result.tracks);
  }

  /** 歌手专辑列表（into=albums）：返回专辑实体，可再以 category=album 钻曲目。 */
  async searchEntityAlbums(
    provider: string,
    artistId: string,
    opts: { limit?: number; offset?: number } = {},
  ): Promise<SearchEntity[]> {
    const query = new URLSearchParams({ provider, category: 'artist', id: artistId, into: 'albums' });
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts.offset !== undefined) query.set('offset', String(opts.offset));
    const result = await this.#json<{ results: SearchEntity[] | null }>(
      `/api/v1/search/entity?${query}`,
    );
    return asList(result.results);
  }

  /** 全局热门曲目（跨房间聚合，requester）。 */
  async hotTracks(days = 7, limit = 20, offset = 0): Promise<HotTrack[]> {
    const query = new URLSearchParams({ days: String(days), limit: String(limit), offset: String(offset) });
    const result = await this.#json<{ tracks: HotTrack[] | null }>(`/api/v1/stats/hot?${query}`);
    return asList(result.tracks);
  }

  /** 跨房间个人播放历史（requester=me，requester）。 */
  async myHistory(offset = 0, limit = 50): Promise<HistoryEntry[]> {
    const query = new URLSearchParams({
      requester: 'me',
      offset: String(offset),
      limit: String(limit),
    });
    const result = await this.#json<{ history: HistoryEntry[] | null }>(`/api/v1/history?${query}`);
    return asList(result.history);
  }

  /** 凭据 owner 专用：在 Provider 凭据账号上喜欢曲目。trackId 为 provider 原生 id（ref 去前缀）。 */
  async likeTrack(providerId: string, trackId: string): Promise<void> {
    await this.#json<{ ok: true }>(`/api/v1/providers/${encodeURIComponent(providerId)}/like`, {
      method: 'POST',
      body: JSON.stringify({ track: trackId }),
    });
  }

  /** 凭据 owner 专用：回读喜欢状态（now-playing 变化时自查，服务端不广播）。 */
  async likeCheck(providerId: string, trackId: string): Promise<boolean> {
    const query = new URLSearchParams({ track: trackId });
    const result = await this.#json<{ liked: boolean }>(
      `/api/v1/providers/${encodeURIComponent(providerId)}/like-check?${query}`,
    );
    return result.liked;
  }

  /** 凭据 owner 专用：枚举凭据账号的歌单（playlist-add 目标）。 */
  async accountPlaylists(providerId: string): Promise<AccountPlaylist[]> {
    const result = await this.#json<{ playlists: AccountPlaylist[] | null }>(
      `/api/v1/providers/${encodeURIComponent(providerId)}/account-playlists`,
    );
    return asList(result.playlists);
  }

  /** 凭据 owner 专用：把曲目加入凭据账号的指定歌单。 */
  async playlistAddTrack(providerId: string, playlistId: string, trackId: string): Promise<void> {
    await this.#json<{ ok: true }>(
      `/api/v1/providers/${encodeURIComponent(providerId)}/playlist-add`,
      {
        method: 'POST',
        body: JSON.stringify({ playlist_id: playlistId, track: trackId }),
      },
    );
  }

  /** media_admin：设置自建歌单封面（multipart image/*，≤8MB）；绑定歌单 409。 */
  async setPlaylistCover(id: string, file: Blob): Promise<{ cover_url: string }> {
    const form = new FormData();
    form.append('file', file);
    return this.#json<{ cover_url: string }>(`/api/v1/playlists/${encodeURIComponent(id)}/cover`, {
      method: 'PUT',
      body: form,
    });
  }

  /** media_admin：清除自建歌单封面；绑定歌单 409。 */
  async clearPlaylistCover(id: string): Promise<void> {
    await this.#json<{ ok: true }>(`/api/v1/playlists/${encodeURIComponent(id)}/cover`, {
      method: 'DELETE',
    });
  }

  /** media_admin：创建 Provider 绑定歌单并首次同步。 */
  async bindPlaylist(input: { provider: string; playlist_id: string; name?: string }): Promise<PlaylistInfo> {
    const result = await this.#json<{ playlist: PlaylistInfo }>('/api/v1/playlists/bind', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return result.playlist;
  }

  /** media_admin：手动同步绑定歌单（失败保留旧快照，原因见 last_sync_error）。 */
  async syncPlaylist(id: string): Promise<PlaylistInfo> {
    const result = await this.#json<{ playlist: PlaylistInfo }>(
      `/api/v1/playlists/${encodeURIComponent(id)}/sync`,
      { method: 'POST' },
    );
    return result.playlist;
  }

  /** media_admin：解除绑定、保留当前条目，转为普通歌单。 */
  async detachPlaylist(id: string): Promise<PlaylistInfo> {
    const result = await this.#json<{ playlist: PlaylistInfo }>(
      `/api/v1/playlists/${encodeURIComponent(id)}/detach`,
      { method: 'POST' },
    );
    return result.playlist;
  }

  async listProviders(): Promise<ProviderInfo[]> {
    const result = await this.#json<{ providers: ProviderInfo[] | null }>('/api/v1/providers');
    return asList(result.providers);
  }

  /** 歌手解析（spec §6.2.4）：名字键解析到 provider 歌手实体。定位精度递减：
   *  provider+entityId 直达（搜索艺人卡/known entity，零搜索）> trackRef 锚定
   *  （播放曲目 contributors 实体键）> 纯名字搜索。 */
  async artistProfile(
    name: string,
    opts: { trackRef?: string; provider?: string; entityId?: string } = {},
  ): Promise<ArtistProfile> {
    const query = new URLSearchParams();
    if (opts.provider && opts.entityId) {
      query.set('provider', opts.provider);
      query.set('entity_id', opts.entityId);
    } else if (opts.trackRef) {
      query.set('track_ref', opts.trackRef);
    }
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    const result = await this.#json<{ artist: ArtistProfile }>(
      `/api/v1/artists/${encodeURIComponent(name)}${suffix}`,
    );
    return result.artist;
  }

  /** 动态电台源目录（spec §6.2.4）：501 = provider 未实现目录能力，调用方按无目录处理。 */
  async radioCatalog(provider: string): Promise<RadioSourceCatalogEntry[]> {
    const result = await this.#json<{ sources: RadioSourceCatalogEntry[] | null }>(
      `/api/v1/providers/${encodeURIComponent(provider)}/radio-catalog`,
    );
    return asList(result.sources);
  }

  /** 聚合电台源目录（spec §6.2.4）：全部 provider 的可枚举有限源实例，空目录返回 []（200，非 null）。 */
  async radioCatalogAll(): Promise<RadioCatalogEntry[]> {
    const result = await this.#json<{ entries: RadioCatalogEntry[] | null }>(
      '/api/v1/radio/catalog',
    );
    return asList(result.entries);
  }

  /** 歌单元数据 PATCH（创建者或 media_admin）：子集更新、缺省不变；绑定歌单改名 409 playlist_bound。 */
  async updatePlaylistMeta(
    id: string,
    input: UpdatePlaylistMetaInput,
  ): Promise<PlaylistInfo> {
    const result = await this.#json<{ playlist: PlaylistInfo }>(
      `/api/v1/playlists/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    return result.playlist;
  }

  async listPlaylists(): Promise<PlaylistInfo[]> {
    const result = await this.#json<{ playlists: PlaylistInfo[] | null }>('/api/v1/playlists');
    return asList(result.playlists);
  }

  async getPlaylist(id: string, offset = 0, limit = 50): Promise<PlaylistDetail> {
    const query = new URLSearchParams({ offset: String(offset), limit: String(limit) });
    const result = await this.#json<{
      playlist: PlaylistInfo;
      items: PlaylistItem[] | null;
      offset: number;
      limit: number;
    }>(`/api/v1/playlists/${encodeURIComponent(id)}?${query}`);
    return {
      playlist: result.playlist,
      items: asList(result.items),
      offset: result.offset,
      limit: result.limit,
    };
  }


  async createPlaylist(input: CreatePlaylistInput): Promise<PlaylistInfo> {
    const result = await this.#json<{ playlist: PlaylistInfo }>('/api/v1/playlists', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return result.playlist;
  }

  async deletePlaylist(id: string): Promise<void> {
    await this.#json<{ deleted: string }>(`/api/v1/playlists/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async addPlaylistItems(id: string, refs: string[]): Promise<AddPlaylistItemsResult> {
    return this.#json<AddPlaylistItemsResult>(
      `/api/v1/playlists/${encodeURIComponent(id)}/items`,
      {
        method: 'POST',
        body: JSON.stringify({ track_refs: refs }),
      },
    );
  }

  async deletePlaylistItem(id: string, ord: number): Promise<DeletePlaylistItemResult> {
    return this.#json<DeletePlaylistItemResult>(
      `/api/v1/playlists/${encodeURIComponent(id)}/items/${ord}`,
      { method: 'DELETE' },
    );
  }

  async movePlaylistItem(
    id: string,
    ord: number,
    toOrd: number,
  ): Promise<MovePlaylistItemResult> {
    return this.#json<MovePlaylistItemResult>(
      `/api/v1/playlists/${encodeURIComponent(id)}/items/${ord}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ to_ord: toOrd }),
      },
    );
  }

  async importPlaylist(input: ImportPlaylistInput): Promise<PlaylistInfo> {
    const result = await this.#json<{ playlist: PlaylistInfo }>('/api/v1/playlists/import', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return result.playlist;
  }

  async uploadMedia(file: Blob, meta: UploadMediaMeta): Promise<SearchTrack> {
    const form = new FormData();
    form.append('file', file);
    if (meta.title !== undefined) {
      form.append('title', meta.title);
    }
    if (meta.artist !== undefined) {
      form.append('artist', meta.artist);
    }
    if (meta.duration_ms !== undefined) {
      form.append('duration_ms', String(meta.duration_ms));
    }
    const result = await this.#json<{ track: SearchTrack }>('/api/v1/media/upload', {
      method: 'POST',
      body: form,
    });
    return result.track;
  }

  async listCache(): Promise<CacheOverview> {
    const result = await this.#json<{
      entries: CacheOverview['entries'] | null;
      downloads: CacheOverview['downloads'] | null;
      history: CacheOverview['history'] | null;
      total_bytes: number;
      max_bytes: number;
    }>('/api/v1/media/cache');
    return {
      entries: asList(result.entries),
      downloads: asList(result.downloads),
      history: asList(result.history),
      total_bytes: result.total_bytes,
      max_bytes: result.max_bytes,
    };
  }

  async listMedia(): Promise<LocalMediaInfo[]> {
    const result = await this.#json<{ media: LocalMediaInfo[] | null }>('/api/v1/media');
    return asList(result.media);
  }

  async deleteMedia(trackRef: string): Promise<void> {
    await this.#json<{ deleted: string }>(`/api/v1/media/${encodeURIComponent(trackRef)}`, {
      method: 'DELETE',
    });
  }

  async evictCache(trackRef: string): Promise<void> {
    await this.#json<{ evicted: string }>(
      `/api/v1/media/cache/${encodeURIComponent(trackRef)}`,
      { method: 'DELETE' },
    );
  }

  async pruneCache(unusedDays: number): Promise<PruneResult> {
    return this.#json<PruneResult>('/api/v1/media/cache/prune', {
      method: 'POST',
      body: JSON.stringify({ unused_days: unusedDays }),
    });
  }

  async setCredential(providerId: string, payload: string): Promise<CredentialResult> {
    return this.#json<CredentialResult>(
      `/api/v1/providers/${encodeURIComponent(providerId)}/credential`,
      {
        method: 'POST',
        body: JSON.stringify({ payload }),
      },
    );
  }

  async qrLoginStart(providerId: string): Promise<QrLoginStartResult> {
    return this.#json<QrLoginStartResult>(
      `/api/v1/providers/${encodeURIComponent(providerId)}/qrlogin`,
      { method: 'POST' },
    );
  }

  async qrLoginPoll(providerId: string, key: string): Promise<QrLoginPollResult> {
    return this.#json<QrLoginPollResult>(
      `/api/v1/providers/${encodeURIComponent(providerId)}/qrlogin/${encodeURIComponent(key)}`,
    );
  }

  async listPlayers(): Promise<PlayerInfo[]> {
    const result = await this.#json<{ players: PlayerInfo[] | null }>('/api/v1/players');
    return asList(result.players);
  }

  async getPlayer(id: string): Promise<PlayerInfo> {
    const result = await this.#json<{ player: PlayerInfo }>(
      `/api/v1/players/${encodeURIComponent(id)}`,
    );
    return result.player;
  }

  async createPlayer(input: CreatePlayerInput): Promise<PlayerCredentialResult> {
    return this.#json<PlayerCredentialResult>('/api/v1/players', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async updatePlayer(id: string, patch: UpdatePlayerInput): Promise<PlayerInfo> {
    const result = await this.#json<{ player: PlayerInfo }>(
      `/api/v1/players/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
    return result.player;
  }

  async rotatePlayerKey(id: string): Promise<PlayerCredentialResult> {
    return this.#json<PlayerCredentialResult>(`/api/v1/players/${encodeURIComponent(id)}/key`, {
      method: 'POST',
    });
  }

  async deletePlayer(id: string): Promise<void> {
    await this.#json<{ ok: true }>(`/api/v1/players/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async playerCommand(
    id: string,
    op: PlayerCommandOp,
    value: number | boolean,
  ): Promise<PlayerCommandResult> {
    return this.#json<PlayerCommandResult>(
      `/api/v1/players/${encodeURIComponent(id)}/command`,
      {
        method: 'POST',
        body: JSON.stringify({ op, value }),
      },
    );
  }

  async roomOutput(roomId: string): Promise<RoomOutput> {
    const result = await this.#json<{ output: RoomOutput }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/output`,
    );
    return result.output;
  }

  async setRoomOutputVolume(roomId: string, volume: number): Promise<RoomOutputUpdate> {
    return this.#json<RoomOutputUpdate>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/output`,
      {
        method: 'PATCH',
        body: JSON.stringify({ volume }),
      },
    );
  }

  async roomPlayers(roomId: string): Promise<RoomPlayerInfo[]> {
    const result = await this.#json<{ players: RoomPlayerInfo[] | null }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/players`,
    );
    return asList(result.players);
  }

  async bindRoomPlayer(roomId: string, playerId: string): Promise<RoomPlayerInfo> {
    const result = await this.#json<{ player: RoomPlayerInfo }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/players/${encodeURIComponent(playerId)}`,
      { method: 'PUT' },
    );
    return result.player;
  }

  async unbindRoomPlayer(roomId: string, playerId: string): Promise<void> {
    await this.#json<{ ok: true }>(
      `/api/v1/rooms/${encodeURIComponent(roomId)}/players/${encodeURIComponent(playerId)}`,
      { method: 'DELETE' },
    );
  }

  async lyrics(trackRef: string): Promise<LyricsResult | null> {
    const query = new URLSearchParams({ track_ref: trackRef });
    const response = await this.#send(`/api/v1/lyrics?${query}`);
    if (response.status === 501) {
      return null;
    }
    return this.#readJson<LyricsResult>(response);
  }

  async searchLyrics(params: {
    q?: string;
    trackRef?: string;
    provider?: string;
    limit?: number;
  }): Promise<LyricsSearchResult> {
    const query = new URLSearchParams();
    if (params.q) {
      query.set('q', params.q);
    }
    if (params.trackRef) {
      query.set('track_ref', params.trackRef);
    }
    if (params.provider) {
      query.set('provider', params.provider);
    }
    if (params.limit !== undefined) {
      query.set('limit', String(params.limit));
    }
    const qs = query.toString();
    const path = qs ? `/api/v1/lyrics/search?${qs}` : '/api/v1/lyrics/search';
    const result = await this.#json<{
      query: string;
      providers: string[] | null;
      candidates: LyricsCandidate[] | null;
    }>(path);
    return {
      query: result.query,
      providers: asList(result.providers),
      candidates: asList(result.candidates),
    };
  }

  async updateLyrics(input: UpdateLyricsInput): Promise<LyricsResult> {
    return this.#json<LyricsResult>('/api/v1/lyrics', {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  async rematchLyrics(trackRef: string): Promise<LyricsResult> {
    const query = new URLSearchParams({ track_ref: trackRef, rematch: 'true' });
    return this.#json<LyricsResult>(`/api/v1/lyrics?${query}`, {
      method: 'DELETE',
    });
  }

  async deleteLyricsMapping(trackRef: string): Promise<{ ok: true; track_ref: string }> {
    const query = new URLSearchParams({ track_ref: trackRef, rematch: 'false' });
    return this.#json<{ ok: true; track_ref: string }>(`/api/v1/lyrics?${query}`, {
      method: 'DELETE',
    });
  }

  resetLyrics(trackRef: string, rematch: true): Promise<LyricsResult>;
  resetLyrics(trackRef: string, rematch?: false): Promise<{ ok: true; track_ref: string }>;
  async resetLyrics(
    trackRef: string,
    rematch = false,
  ): Promise<LyricsResult | { ok: true; track_ref: string }> {
    return rematch ? this.rematchLyrics(trackRef) : this.deleteLyricsMapping(trackRef);
  }

  async listLyricsMappings(params?: {
    q?: string;
    mode?: LyricsMappingMode | '';
    limit?: number;
    offset?: number;
  }): Promise<LyricsMappingsResult> {
    const query = new URLSearchParams();
    if (params?.q) {
      query.set('q', params.q);
    }
    if (params?.mode) {
      query.set('mode', params.mode);
    }
    if (params?.limit !== undefined) {
      query.set('limit', String(params.limit));
    }
    if (params?.offset !== undefined) {
      query.set('offset', String(params.offset));
    }
    const qs = query.toString();
    const path = qs ? `/api/v1/lyrics/mappings?${qs}` : '/api/v1/lyrics/mappings';
    const result = await this.#json<{
      mappings: LyricsMappingInfo[] | null;
      total: number;
      limit: number;
      offset: number;
    }>(path);
    return {
      mappings: asList(result.mappings),
      total: result.total,
      limit: result.limit,
      offset: result.offset,
    };
  }

  async #json<T>(path: string, init?: RequestInit): Promise<T> {
    return this.#readJson<T>(await this.#send(path, init));
  }

  async #send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = {};
    if (
      init.body !== undefined &&
      !(typeof FormData !== 'undefined' && init.body instanceof FormData)
    ) {
      headers['Content-Type'] = 'application/json';
    }
    const token = this.#getToken();
    if (token !== null) {
      headers.Authorization = `Bearer ${token}`;
    }

    return this.#fetch(`${this.#base}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...(init.headers === undefined ? {} : Object.fromEntries(new Headers(init.headers).entries())),
      },
    });
  }

  async #readJson<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw await this.#toError(response);
    }
    return (await response.json()) as T;
  }

  async #toError(response: Response): Promise<YuzuError> {
    if (response.status === 401) {
      this.#notifyUnauthorized();
    }
    const body = (await response.json().catch(() => null)) as ErrorBody | null;
    const code = body?.error?.code ?? (response.status === 401 ? 'unauthorized' : 'internal');
    const message = body?.error?.message ?? (response.statusText || `HTTP ${response.status}`);
    return new YuzuError(code, message);
  }

  #notifyUnauthorized(): void {
    try {
      this.#onUnauthorized?.();
    } catch {
      // Authentication cleanup must not replace the server's structured error.
    }
  }

}
