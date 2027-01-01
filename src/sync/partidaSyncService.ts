import type {
  CapacitorLanPluginListenerHandle,
  CapacitorLanSocketPlugin,
  ClientAction,
  ClientConfig,
  ConnectedPlayer,
  DungeonLanSocket,
  HostConfig,
  IpDetectionResult,
  PartidaTransport,
  SanitizedPlayerState,
  StateDelta,
  SyncFicha,
  SyncFloor,
  SyncGameState,
  SyncInitiativeEntry,
  SyncMapObject,
  SyncPendingEndTurn,
  TransportEvent,
  TransportEventCallback,
  TransportKind,
  TransportStatus,
  TransportStatusInfo,
} from './types';
import { isFichaInvisible, isFichaStealthed, isFichaVisibleToPlayer } from '../engine/fichaRules';

export { isFichaInvisible, isFichaStealthed, isFichaVisibleToPlayer };

export const ROOM_PREFIX = 'dungeon_table_room_';
export const LATEST_ROOM_KEY = 'dungeon_table_latest_room_code';
export const BROADCAST_CHANNEL_NAME = 'dungeon_table_sync_v1';
export const DEFAULT_LAN_PORT = 7777;
export const MAX_PLAYERS_LIMIT = 10;

export const HOST_IP_STORAGE_KEY = 'dungeon_table_host_ip_hint';
export const LAST_HOST_OCTET_STORAGE_KEY = 'dungeon_table_host_last_octet';
export const HOTSPOT_IP_CANDIDATES: ReadonlyArray<string> = [
  '192.168.43.1',
  '192.168.49.1',
  '192.168.1.1',
  '192.168.0.1',
];

export const TRANSPORT_OPTIONS: ReadonlyArray<{
  kind: TransportKind;
  title: string;
  description: string;
}> = [
  {
    kind: 'capacitor-lan',
    title: 'Wi-Fi Local / IP',
    description: 'Conexión directa por IP y puerto hasta 10 jugadores en la misma zona Wi-Fi o punto de acceso (appId: com.pedro.dungeontable).',
  },
  {
    kind: 'webrtc-lan',
    title: 'Alternativa WebRTC (Avanzado)',
    description: 'Modo secundario para conexiones directas mediante intercambio de señalización local.',
  },
];

const PRIVATE_KEYS = new Set([
  'dmNotes',
  'gmNotes',
  'secretNote',
  'secretNotes',
  'hiddenNote',
  'privateNote',
  'gmOnly',
  'ac',
  'ca',
  'armorClass',
  'dmAc',
  'resistances',
  'vulnerabilities',
  'immunities',
  'weaknesses',
  'allowDeadMove',
  'moveOverride',
  'enemyNotes',
  'npcAttitude',
  'attitude',
  'npcNotes',
  'visibleToPlayerIds',
]);
const DEFAULT_LAYER_ORDER = ['terrain', 'walls', 'furniture', 'secrets', 'traps', 'tokens'];
const SAFE_HOSTNAME_RE = /^(localhost|[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.local)$/;

export function clampMaxPlayers(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return MAX_PLAYERS_LIMIT;
  return Math.max(1, Math.min(MAX_PLAYERS_LIMIT, Math.floor(n)));
}

export function validatePort(port: number | string): { valid: boolean; value: number; error?: string } {
  const parsed = typeof port === 'number' ? port : parseInt(String(port).trim(), 10);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return { valid: false, value: DEFAULT_LAN_PORT, error: 'El puerto debe ser un número entero.' };
  }
  if (parsed < 1024 || parsed > 65535) {
    return { valid: false, value: DEFAULT_LAN_PORT, error: 'Usa un puerto entre 1024 y 65535.' };
  }
  return { valid: true, value: parsed };
}

export function validateHostIp(rawIp: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = String(rawIp || '').trim();
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Introduce la IP local del máster.' };
  }
  if (/[\s/\\?#:]/.test(normalized)) {
    return { valid: false, normalized: '', error: 'Escribe solo la IP o host, sin protocolo ni puerto.' };
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalized);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((x) => parseInt(x, 10));
    if (octets.every((o) => o >= 0 && o <= 255)) {
      return { valid: true, normalized: octets.join('.') };
    }
    return { valid: false, normalized: '', error: 'IPv4 inválida (cada bloque debe ir de 0 a 255).' };
  }
  if (SAFE_HOSTNAME_RE.test(normalized)) {
    return { valid: true, normalized: normalized.toLowerCase() };
  }
  return { valid: false, normalized: '', error: 'IP no válida. Ejemplo: 192.168.1.42' };
}

export function sanitizeRoomCode(rawCode: string): string {
  return String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      DungeonLanSocket?: CapacitorLanSocketPlugin;
      [key: string]: unknown;
    };
  };
}

export function isNativeCapacitorAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap) return false;
  const platform = typeof cap.getPlatform === 'function' ? cap.getPlatform() : '';
  const native = typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : false;
  return native && (platform === 'android' || !platform);
}

export function getCapacitorLanPlugin(): DungeonLanSocket | null {
  if (typeof window === 'undefined') return null;
  const plugin = (window as CapacitorWindow).Capacitor?.Plugins?.DungeonLanSocket;
  if (!plugin) return null;
  const hasHost = typeof plugin.startHost === 'function' || typeof plugin.startServer === 'function';
  const hasClient = typeof plugin.connect === 'function' || typeof plugin.connectClient === 'function';
  if (!hasHost || !hasClient || typeof plugin.send !== 'function') {
    return null;
  }
  return plugin;
}

export function getDungeonLanSocketStatus(): { available: boolean; isAndroid: boolean; message: string } {
  const isAndroid = isNativeCapacitorAndroid();
  const available = Boolean(getCapacitorLanPlugin());
  if (available) {
    return { available: true, isAndroid, message: 'Sockets LAN listos (Wi-Fi Local / IP)' };
  }
  if (isAndroid) {
    return {
      available: false,
      isAndroid: true,
      message: 'Plugin nativo DungeonLanSocket no disponible en esta compilación (com.pedro.dungeontable). Guardado offline activo.',
    };
  }
  return {
    available: false,
    isAndroid: false,
    message: 'Configura la IP y puerto manualmente o pulsa Auto-detectar IP. El modo offline sigue activo.',
  };
}

/**
 * Devuelve una implementación tipada de DungeonLanSocket.
 * Si el plugin nativo no está disponible en la compilación actual, expone errores claros
 * sin bloquear el uso offline de la aplicación.
 */
export function createDungeonLanSocketAdapter(): DungeonLanSocket {
  const plugin = getCapacitorLanPlugin();
  if (plugin) return plugin;

  const fallbackError = (): Error =>
    new Error(
      'El plugin nativo DungeonLanSocket no está disponible en este entorno (com.pedro.dungeontable). Puedes seguir usando tus mapas y partidas en modo offline.',
    );

  return {
    async getLocalIp() {
      const detected = detectLocalIpHint();
      return {
        ip: detected,
        candidates: detectLocalIpCandidates(detected),
        source: 'fallback',
      };
    },
    async getLocalIpAddress() {
      const detected = detectLocalIpHint();
      return {
        ip: detected,
        candidates: detectLocalIpCandidates(detected),
        source: 'fallback',
      };
    },
    async startHost() {
      throw fallbackError();
    },
    async startServer() {
      throw fallbackError();
    },
    async stopHost() {
      // noop en fallback offline
    },
    async stopServer() {
      // noop en fallback offline
    },
    async connect() {
      throw fallbackError();
    },
    async connectClient() {
      throw fallbackError();
    },
    async disconnect() {
      // noop en fallback offline
    },
    async disconnectClient() {
      // noop en fallback offline
    },
    async broadcast() {
      throw fallbackError();
    },
    async send() {
      throw fallbackError();
    },
    async addListener() {
      return { remove: () => undefined };
    },
  };
}

export function saveHostIpHint(rawIp: string): void {
  if (typeof window === 'undefined') return;
  const check = validateHostIp(rawIp);
  if (!check.valid) return;
  try {
    window.localStorage?.setItem(HOST_IP_STORAGE_KEY, check.normalized);
    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(check.normalized);
    if (ipv4Match) {
      window.localStorage?.setItem(LAST_HOST_OCTET_STORAGE_KEY, ipv4Match[4]);
    }
  } catch {
    // noop
  }
}

export function detectLocalIpCandidates(savedIp?: string): string[] {
  const list: string[] = [];
  const pushValid = (val: string | undefined | null) => {
    if (!val) return;
    const trimmed = String(val).trim();
    if (!trimmed || trimmed === '0.0.0.0' || trimmed.includes('x')) return;
    if (validateHostIp(trimmed).valid && !list.includes(trimmed)) {
      list.push(trimmed);
    }
  };

  pushValid(savedIp);
  if (typeof window !== 'undefined') {
    try {
      const storedIp = window.localStorage?.getItem(HOST_IP_STORAGE_KEY);
      pushValid(storedIp);
      const lastOctet = window.localStorage?.getItem(LAST_HOST_OCTET_STORAGE_KEY);
      if (lastOctet && /^\d{1,3}$/.test(lastOctet)) {
        const oct = parseInt(lastOctet, 10);
        if (oct >= 1 && oct <= 254) {
          pushValid(`192.168.43.${oct}`);
          pushValid(`192.168.1.${oct}`);
        }
      }
    } catch {
      // noop
    }
  }
  for (const cand of HOTSPOT_IP_CANDIDATES) {
    pushValid(cand);
  }
  return list;
}

export function detectLocalIpHint(): string {
  if (typeof window === 'undefined') return '192.168.43.1';
  try {
    const saved = window.localStorage?.getItem(HOST_IP_STORAGE_KEY);
    if (saved && !saved.includes('x') && validateHostIp(saved).valid) return saved;
  } catch {
    // noop
  }
  return '192.168.43.1';
}

export async function autoDetectLocalIp(options?: {
  role?: 'host' | 'client';
  savedIp?: string;
}): Promise<IpDetectionResult> {
  const role = options?.role || 'host';
  const plugin = getCapacitorLanPlugin();
  const baseCandidates = detectLocalIpCandidates(options?.savedIp);

  const ipReader = plugin?.getLocalIp?.bind(plugin) || plugin?.getLocalIpAddress?.bind(plugin);
  if (ipReader) {
    try {
      const res = await ipReader();
      const nativeIp = String(res?.ip || '').trim();
      const extraCandidates = Array.isArray(res?.candidates)
        ? res.candidates.map((c) => String(c || '').trim()).filter((c) => validateHostIp(c).valid)
        : [];
      const merged = Array.from(new Set([nativeIp, ...extraCandidates, ...baseCandidates].filter((c) => c && c !== '0.0.0.0' && validateHostIp(c).valid)));
      if (nativeIp && nativeIp !== '0.0.0.0' && validateHostIp(nativeIp).valid) {
        saveHostIpHint(nativeIp);
        return {
          ip: nativeIp,
          source: 'native',
          candidates: merged,
          message: role === 'host'
            ? `IP real de este dispositivo: ${nativeIp}`
            : `IP de red detectada: ${nativeIp}. Verifica si coincide con la del máster.`,
        };
      }
    } catch {
      // continuar con sugerencias de localStorage / hotspot
    }
  }

  let storedIp = '';
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage?.getItem(HOST_IP_STORAGE_KEY) || '';
      if (raw && !raw.includes('x') && validateHostIp(raw).valid) storedIp = raw;
    } catch {
      // noop
    }
  }

  if (storedIp) {
    return {
      ip: storedIp,
      source: 'saved',
      candidates: baseCandidates,
      message: `IP sugerida desde tu último uso (${storedIp}). Puedes elegir otro candidato de hotspot o escribirla manualmente.`,
    };
  }

  const fallback = baseCandidates[0] || '192.168.43.1';
  return {
    ip: fallback,
    source: 'hotspot-default',
    candidates: baseCandidates,
    message: `Sugerencia rápida de hotspot: ${fallback}. Puedes cambiarla manualmente en cualquier momento.`,
  };
}

function stripPrivateFields<T extends Record<string, unknown>>(obj: T): T {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (PRIVATE_KEYS.has(key)) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      clean[key] = stripPrivateFields(value as Record<string, unknown>);
    } else if (Array.isArray(value)) {
      clean[key] = value.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? stripPrivateFields(item as Record<string, unknown>)
          : item,
      );
    } else {
      clean[key] = value;
    }
  }
  return clean as T;
}

export function isTrapVisibleToPlayer(obj: SyncMapObject, revealedSet: Set<string>): boolean {
  if (obj.layer !== 'traps') return true;
  if (obj.triggered === true) return true;
  if (obj.revealed === true) return true;
  if (obj.id && revealedSet.has(obj.id)) return true;
  return false;
}

function sanitizeObjectsForPlayer(
  objects: SyncMapObject[] | undefined,
  revealedSet: Set<string>,
): SyncMapObject[] {
  if (!Array.isArray(objects)) return [];
  const safe: SyncMapObject[] = [];
  for (const raw of objects) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.layer === 'secrets') continue;
    if (raw.layer === 'traps' && !isTrapVisibleToPlayer(raw, revealedSet)) continue;
    safe.push(stripPrivateFields(raw));
  }
  return safe;
}

function sanitizeFichasForPlayer(
  fichas: SyncFicha[] | undefined,
  viewerPlayerId?: string,
  viewerFichaId?: string,
): { safe: SyncFicha[]; hiddenIds: Set<string> } {
  const hiddenIds = new Set<string>();
  if (!Array.isArray(fichas)) return { safe: [], hiddenIds };
  const safe: SyncFicha[] = [];
  for (const f of fichas) {
    if (!f || typeof f !== 'object' || !f.id) continue;
    if (!isFichaVisibleToPlayer(f, viewerPlayerId, viewerFichaId)) {
      hiddenIds.add(f.id);
      continue;
    }
    safe.push(stripPrivateFields(f));
  }
  return { safe, hiddenIds };
}

function sanitizeInitiativeForPlayer(
  entries: SyncInitiativeEntry[] | undefined,
  hiddenIds: Set<string>,
): SyncInitiativeEntry[] {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e): e is SyncInitiativeEntry => Boolean(e && typeof e === 'object' && (!e.tokenId || !hiddenIds.has(String(e.tokenId)))))
    .map((e) => stripPrivateFields(e));
}

export function collectRevealedTrapIds(
  state: SyncGameState,
  extraIds: Iterable<string> = [],
): string[] {
  const set = new Set<string>();
  for (const id of extraIds) {
    if (typeof id === 'string' && id) set.add(id);
  }
  if (Array.isArray(state.revealedTrapIds)) {
    for (const id of state.revealedTrapIds) {
      if (typeof id === 'string' && id) set.add(id);
    }
  }
  const scanObjects = (objs?: SyncMapObject[]) => {
    if (!Array.isArray(objs)) return;
    for (const o of objs) {
      if (o && o.layer === 'traps' && (o.revealed === true || o.triggered === true) && o.id) {
        set.add(o.id);
      }
    }
  };
  scanObjects(state.objects);
  if (Array.isArray(state.floors)) {
    for (const floor of state.floors) {
      scanObjects(floor?.objects);
    }
  }
  return Array.from(set);
}

/**
 * Serialización estricta del estado para clientes Jugador.
 * Nunca incluye la capa `secrets`, trampas ocultas, datos privados del Máster
 * ni fichas invisibles o en sigilo/sorpresa no descubiertas o autorizadas para ese jugador.
 */
export function sanitizeStateForPlayer(
  state: SyncGameState,
  revealedTrapIds: Iterable<string> = [],
  viewerPlayerId?: string,
  viewerFichaId?: string,
): SanitizedPlayerState {
  const revealedList = collectRevealedTrapIds(state, revealedTrapIds);
  const revealedSet = new Set<string>(revealedList);

  const safeFloors: SyncFloor[] = Array.isArray(state.floors)
    ? state.floors.map((floor) => ({
        id: String(floor.id || 'floor_0'),
        name: String(floor.name || 'Planta Baja'),
        heightFt: Number(floor.heightFt) || 10,
        objects: sanitizeObjectsForPlayer(floor.objects, revealedSet),
        tokens: sanitizeFichasForPlayer(floor.tokens, viewerPlayerId, viewerFichaId).safe,
      }))
    : [];

  const safePlayers: ConnectedPlayer[] = Array.isArray(state.room?.players)
    ? state.room!.players.slice(0, MAX_PLAYERS_LIMIT).map((p) =>
        stripPrivateFields({
          id: String(p.id),
          name: String(p.name || 'Jugador'),
          simulated: Boolean(p.simulated),
          joinedAt: String(p.joinedAt || new Date().toISOString()),
          fichaId: p.fichaId ?? p.tokenId ?? null,
          tokenId: p.tokenId ?? p.fichaId ?? null,
          source: p.source,
          initials: p.initials ? String(p.initials) : undefined,
          color: p.color ? String(p.color) : undefined,
          size: Number.isFinite(Number(p.size)) ? Number(p.size) : undefined,
          image: p.image ? String(p.image) : undefined,
          imgZoom: Number.isFinite(Number(p.imgZoom)) ? Number(p.imgZoom) : undefined,
          imgX: Number.isFinite(Number(p.imgX)) ? Number(p.imgX) : undefined,
          imgY: Number.isFinite(Number(p.imgY)) ? Number(p.imgY) : undefined,
          placed: typeof p.placed === 'boolean' ? p.placed : undefined,
        }),
      )
    : [];

  const activeTokensSan = sanitizeFichasForPlayer(state.tokens, viewerPlayerId, viewerFichaId);
  const safeRevealedAreas = Array.isArray(state.revealedAreas)
    ? state.revealedAreas
        .filter((a) => a && typeof a === 'object' && (!a.playerId || !viewerPlayerId || a.playerId === viewerPlayerId))
        .map((a) => stripPrivateFields(a as unknown as Record<string, unknown>) as unknown as NonNullable<SyncGameState['revealedAreas']>[number])
    : [];

  const safePendingEndTurn: SyncPendingEndTurn | null =
    state.pendingEndTurn && typeof state.pendingEndTurn === 'object'
      ? {
          playerId: state.pendingEndTurn.playerId ? String(state.pendingEndTurn.playerId) : undefined,
          fichaId: state.pendingEndTurn.fichaId ? String(state.pendingEndTurn.fichaId) : null,
          playerName: String(state.pendingEndTurn.playerName || 'Jugador'),
          requestedAt: String(state.pendingEndTurn.requestedAt || new Date().toISOString()),
        }
      : null;

  return {
    code: sanitizeRoomCode(state.room?.code || ''),
    updatedAt: new Date().toISOString(),
    players: safePlayers,
    maxPlayers: clampMaxPlayers(state.room?.maxPlayers ?? MAX_PLAYERS_LIMIT),
    hostIp: String(state.room?.hostIp || detectLocalIpHint()),
    port: validatePort(state.room?.port ?? DEFAULT_LAN_PORT).value,
    transport: 'capacitor-lan',
    mapName: String(state.mapName || 'Partida'),
    gridCols: Number.isFinite(Number(state.gridCols)) ? Math.max(10, Math.min(120, Math.round(Number(state.gridCols)))) : 48,
    gridRows: Number.isFinite(Number(state.gridRows)) ? Math.max(10, Math.min(120, Math.round(Number(state.gridRows)))) : 32,
    styleMode: state.styleMode === 'color' ? 'color' : 'bw',
    showGrid: state.showGrid !== false,
    showSubgrid: Boolean(state.showSubgrid),
    layerOrder:
      Array.isArray(state.layerOrder) && state.layerOrder.length
        ? state.layerOrder.filter((l) => typeof l === 'string')
        : [...DEFAULT_LAYER_ORDER],
    floors: safeFloors,
    activeFloorId: String(state.activeFloorId || safeFloors[0]?.id || 'floor_0'),
    objects: sanitizeObjectsForPlayer(state.objects, revealedSet),
    tokens: activeTokensSan.safe,
    initiative: sanitizeInitiativeForPlayer(state.initiative, activeTokensSan.hiddenIds),
    round: Math.max(1, Number(state.round) || 1),
    turnIndex: Math.max(0, Number(state.turnIndex) || 0),
    revealedTrapIds: revealedList,
    revealedAreas: safeRevealedAreas,
    pendingEndTurn: safePendingEndTurn,
  };
}

class BaseTransport implements PartidaTransport {
  readonly kind: TransportKind;
  protected listeners = new Set<TransportEventCallback>();
  protected statusInfo: TransportStatusInfo;

  constructor(kind: TransportKind, initialLabel: string, isNative: boolean) {
    this.kind = kind;
    this.statusInfo = {
      kind,
      status: 'idle',
      label: initialLabel,
      detail: 'Sin conexión activa',
      isNative,
      connectedCount: 0,
      maxPlayers: MAX_PLAYERS_LIMIT,
      hostIp: detectLocalIpHint(),
      port: DEFAULT_LAN_PORT,
      roomCode: '',
    };
  }

  getStatus(): TransportStatusInfo {
    return { ...this.statusInfo };
  }

  protected setStatus(patch: Partial<TransportStatusInfo>): TransportStatusInfo {
    this.statusInfo = { ...this.statusInfo, ...patch };
    this.emit({ type: 'status-changed', info: this.getStatus() });
    return this.getStatus();
  }

  protected emit(event: TransportEvent): void {
    for (const cb of this.listeners) {
      try {
        cb(event);
      } catch (err) {
        console.warn('Error en listener de sincronización:', err);
      }
    }
  }

  onEvent(callback: TransportEventCallback): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  async connectAsHost(_config: { port: number; maxPlayers: number; roomCode: string }): Promise<TransportStatusInfo> {
    return this.getStatus();
  }

  async connectAsClient(_config: { hostIp: string; port: number; playerFichaId: string }): Promise<TransportStatusInfo> {
    return this.getStatus();
  }

  async disconnect(): Promise<void> {
    this.setStatus({ status: 'disconnected', detail: 'Desconectado', connectedCount: 0 });
  }

  async destroy(): Promise<void> {
    await this.disconnect();
    this.listeners.clear();
  }

  async broadcastStateDelta(_delta: StateDelta): Promise<void> {}

  async sendAction(_action: ClientAction): Promise<void> {}
}

/**
 * Transporte activo por defecto en navegador / vista previa web.
 * Usa BroadcastChannel + localStorage para probar múltiples pestañas sin romper la app.
 */
export class LocalMockTransport extends BaseTransport {
  private channel: BroadcastChannel | null = null;
  private role: 'idle' | 'host' | 'client' = 'idle';
  private activeRoomCode = '';
  private seq = 0;

  constructor() {
    super('capacitor-lan', 'Wi-Fi Local / IP', false);
  }

  private ensureChannel(): BroadcastChannel | null {
    if (this.channel) return this.channel;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        this.channel.onmessage = (ev: MessageEvent) => this.handleChannelMessage(ev.data);
      }
    } catch {
      this.channel = null;
    }
    return this.channel;
  }

  private handleChannelMessage(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as Record<string, unknown>;
    const msgCode = sanitizeRoomCode(String(msg.code || ''));
    if (this.activeRoomCode && msgCode && msgCode !== this.activeRoomCode) return;

    if (msg.kind === 'delta' && msg.delta && typeof msg.delta === 'object') {
      const delta = msg.delta as StateDelta;
      if (this.role === 'client') {
        if (delta.type === 'players-updated' && Array.isArray(delta.payload)) {
          this.setStatus({ connectedCount: (delta.payload as ConnectedPlayer[]).length });
        }
        this.emit({ type: 'state-delta', delta });
        if (delta.type === 'room-closed') {
          this.emit({ type: 'room-closed', code: delta.code });
        }
      }
      return;
    }

    if (msg.kind === 'action' && msg.action && typeof msg.action === 'object' && this.role === 'host') {
      this.emit({ type: 'action', action: msg.action as ClientAction });
      return;
    }

    // Retrocompatibilidad con mensajes directos del canal existente
    if (msg.type === 'room-update' && this.role === 'client' && msg.payload) {
      const payload = msg.payload as SanitizedPlayerState;
      this.setStatus({ connectedCount: Array.isArray(payload.players) ? payload.players.length : 0 });
      this.emit({
        type: 'state-delta',
        delta: {
          type: 'full-snapshot',
          code: msgCode,
          updatedAt: String(payload.updatedAt || new Date().toISOString()),
          snapshot: payload,
        },
      });
    } else if (msg.type === 'player-joined' && this.role === 'host') {
      const players = Array.isArray(msg.players) ? (msg.players as ConnectedPlayer[]) : [];
      this.setStatus({ connectedCount: players.length });
      this.emit({ type: 'player-joined', code: msgCode, players });
    } else if (msg.type === 'token-moved' && this.role === 'host' && msg.token) {
      const ficha = msg.token as SyncFicha;
      this.emit({
        type: 'action',
        action: {
          type: 'move-ficha',
          code: msgCode,
          playerId: '',
          playerFichaId: String(ficha.id || ''),
          ficha,
          sentAt: new Date().toISOString(),
        },
      });
    } else if (msg.type === 'trap-triggered' && this.role === 'host') {
      this.emit({
        type: 'action',
        action: {
          type: 'trap-triggered',
          code: msgCode,
          playerId: '',
          playerFichaId: '',
          playerName: String(msg.tokenName || ''),
          trapId: String(msg.trapId || ''),
          trapName: String(msg.trapName || 'Trampa'),
          trapEffect: String(msg.trapEffect || ''),
          sentAt: new Date().toISOString(),
        },
      });
    }
  }

  async connectAsHost(config: HostConfig): Promise<TransportStatusInfo> {
    const portCheck = validatePort(config.port);
    if (!portCheck.valid) {
      this.emit({ type: 'error', message: portCheck.error || 'Puerto inválido.' });
      return this.setStatus({ status: 'error', detail: portCheck.error || 'Puerto inválido.' });
    }
    const maxPlayers = clampMaxPlayers(config.maxPlayers);
    const roomCode = sanitizeRoomCode(config.roomCode);
    const hostIp = config.localIp && validateHostIp(config.localIp).valid
      ? validateHostIp(config.localIp).normalized
      : detectLocalIpHint();

    this.role = 'host';
    this.activeRoomCode = roomCode;
    this.ensureChannel();

    return this.setStatus({
      status: 'hosting',
      label: 'Wi-Fi Local / IP',
      detail: `Sala local activa (puerto ${portCheck.value}, máx. ${maxPlayers} jugadores).`,
      hostIp,
      port: portCheck.value,
      maxPlayers,
      roomCode,
    });
  }

  async connectAsClient(config: ClientConfig): Promise<TransportStatusInfo> {
    const portCheck = validatePort(config.port);
    if (!portCheck.valid) {
      this.emit({ type: 'error', message: portCheck.error || 'Puerto inválido.' });
      return this.setStatus({ status: 'error', detail: portCheck.error || 'Puerto inválido.' });
    }
    const ipCheck = validateHostIp(config.hostIp);
    if (!ipCheck.valid) {
      this.emit({ type: 'error', message: ipCheck.error || 'IP no válida.' });
      return this.setStatus({ status: 'error', detail: ipCheck.error || 'IP no válida.' });
    }

    const roomCode = sanitizeRoomCode(config.roomCode || '');
    this.role = 'client';
    this.activeRoomCode = roomCode;
    this.ensureChannel();

    return this.setStatus({
      status: 'connected',
      label: 'Wi-Fi Local / IP',
      detail: `Conectado en modo local a ${ipCheck.normalized}:${portCheck.value}.`,
      hostIp: ipCheck.normalized,
      port: portCheck.value,
      roomCode,
    });
  }

  async disconnect(): Promise<void> {
    this.role = 'idle';
    this.activeRoomCode = '';
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // noop
      }
      this.channel = null;
    }
    this.setStatus({
      status: 'disconnected',
      label: 'Wi-Fi Local / IP',
      detail: 'Sesión local desconectada.',
      connectedCount: 0,
      roomCode: '',
    });
  }

  async broadcastStateDelta(delta: StateDelta): Promise<void> {
    const safeDelta: StateDelta = {
      ...delta,
      seq: ++this.seq,
      updatedAt: delta.updatedAt || new Date().toISOString(),
    };

    if (safeDelta.type === 'full-snapshot' && safeDelta.snapshot && safeDelta.code) {
      try {
        localStorage.setItem(ROOM_PREFIX + safeDelta.code, JSON.stringify(safeDelta.snapshot));
        localStorage.setItem(LATEST_ROOM_KEY, safeDelta.code);
        this.setStatus({ connectedCount: safeDelta.snapshot.players?.length || 0 });
      } catch (err) {
        console.warn('Error guardando snapshot local:', err);
      }
    } else if (safeDelta.type === 'room-closed' && safeDelta.code) {
      try {
        localStorage.removeItem(ROOM_PREFIX + safeDelta.code);
      } catch {
        // noop
      }
      this.setStatus({ connectedCount: 0 });
    }

    const ch = this.ensureChannel();
    if (ch) {
      ch.postMessage({ kind: 'delta', code: safeDelta.code, delta: safeDelta });
      if (safeDelta.type === 'full-snapshot' && safeDelta.snapshot) {
        ch.postMessage({ type: 'room-update', code: safeDelta.code, payload: safeDelta.snapshot });
      }
    }
  }

  async sendAction(action: ClientAction): Promise<void> {
    const ch = this.ensureChannel();
    if (ch) {
      ch.postMessage({ kind: 'action', code: action.code, action });
    }
  }
}

/**
 * Transporte principal para Wi-Fi Local / IP usando el plugin nativo Android (Capacitor)
 * `DungeonLanSocket` (appId: com.pedro.dungeontable).
 */
export class CapacitorLanSocketTransport extends BaseTransport {
  private pluginListeners: CapacitorLanPluginListenerHandle[] = [];
  private role: 'idle' | 'host' | 'client' = 'idle';
  private connectedClientIds = new Set<string>();

  constructor() {
    const isAndroid = isNativeCapacitorAndroid();
    const hasPlugin = Boolean(getCapacitorLanPlugin());
    super('capacitor-lan', 'Wi-Fi Local / IP', hasPlugin || isAndroid);
    this.statusInfo.detail = hasPlugin
      ? 'Sockets LAN listos (Wi-Fi Local / IP)'
      : isAndroid
        ? 'Listo para red local'
        : 'Listo para configurar IP y puerto (red local).';
  }

  private async cleanupListeners(): Promise<void> {
    for (const h of this.pluginListeners) {
      try {
        await h.remove();
      } catch {
        // noop
      }
    }
    this.pluginListeners = [];
  }

  private ensurePluginAvailable(): CapacitorLanSocketPlugin | null {
    const plugin = getCapacitorLanPlugin();
    if (!plugin) {
      this.setStatus({
        status: 'error',
        label: 'Wi-Fi Local / IP',
        detail: 'El plugin nativo DungeonLanSocket no está disponible en este entorno (com.pedro.dungeontable). Tu biblioteca y partidas offline siguen disponibles.',
        isNative: isNativeCapacitorAndroid(),
      });
      return null;
    }
    return plugin;
  }

  private async bindPluginListeners(plugin: CapacitorLanSocketPlugin): Promise<void> {
    await this.cleanupListeners();

    this.pluginListeners.push(
      await plugin.addListener('message', (data) => {
        try {
          const raw = data.json ?? data.message;
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (!parsed || typeof parsed !== 'object') return;
          if (parsed.kind === 'delta' && parsed.delta) {
            this.emit({ type: 'state-delta', delta: parsed.delta as StateDelta });
          } else if (parsed.kind === 'action' && parsed.action && this.role === 'host') {
            this.emit({ type: 'action', action: parsed.action as ClientAction });
          }
        } catch {
          this.emit({ type: 'error', message: 'Paquete LAN recibido con formato inválido.' });
        }
      }),
    );

    this.pluginListeners.push(
      await plugin.addListener('clientConnected', (data) => {
        const clientId = typeof data.clientId === 'string' ? data.clientId : '';
        if (clientId) this.connectedClientIds.add(clientId);
        const rawCount = Number(data.connectedCount);
        const count = Number.isFinite(rawCount) && rawCount >= 0 ? rawCount : this.connectedClientIds.size || 1;
        this.setStatus({
          connectedCount: count,
          detail: this.role === 'host'
            ? `Escuchando en ${this.statusInfo.hostIp}:${this.statusInfo.port} (${count} conectado${count === 1 ? '' : 's'}).`
            : this.statusInfo.detail,
        });
        const players = Array.isArray(data.players) ? (data.players as ConnectedPlayer[]) : [];
        this.emit({ type: 'player-joined', code: this.statusInfo.roomCode, players });
      }),
    );

    this.pluginListeners.push(
      await plugin.addListener('disconnected', (data) => {
        const clientId = typeof data.clientId === 'string' ? data.clientId : undefined;
        if (clientId) this.connectedClientIds.delete(clientId);
        const eventRole = typeof data.role === 'string' ? data.role : this.role;
        const reason = typeof data.reason === 'string' ? data.reason : 'disconnected';

        if (this.role === 'host' && clientId) {
          const rawCount = Number(data.connectedCount);
          const count = Number.isFinite(rawCount) && rawCount >= 0 ? rawCount : this.connectedClientIds.size;
          this.setStatus({
            connectedCount: count,
            detail: `Escuchando en ${this.statusInfo.hostIp}:${this.statusInfo.port} (${count} conectado${count === 1 ? '' : 's'}).`,
          });
          const players = Array.isArray(data.players) ? (data.players as ConnectedPlayer[]) : [];
          this.emit({
            type: 'player-left',
            code: this.statusInfo.roomCode,
            players,
            playerId: clientId,
          });
          return;
        }

        if (eventRole === 'client' || reason === 'host-stopped' || reason === 'server-closed' || reason === 'client-closed') {
          this.connectedClientIds.clear();
          this.setStatus({
            status: 'disconnected',
            connectedCount: 0,
            detail: reason === 'server-closed' ? 'El máster cerró la conexión LAN.' : 'Socket LAN cerrado.',
          });
          if (this.role === 'client') {
            this.emit({ type: 'room-closed', code: this.statusInfo.roomCode });
          }
        }
      }),
    );

    this.pluginListeners.push(
      await plugin.addListener('error', (data) => {
        const message = typeof data.message === 'string' ? data.message : 'Error en socket LAN nativo.';
        this.emit({ type: 'error', message });
        if (this.role !== 'host' || data.code === 'HOST_START_FAILED') {
          this.setStatus({ status: 'error', detail: message });
        }
      }),
    );
  }

  async connectAsHost(config: HostConfig): Promise<TransportStatusInfo> {
    const portCheck = validatePort(config.port);
    if (!portCheck.valid) {
      return this.setStatus({ status: 'error', detail: portCheck.error || 'Puerto inválido.' });
    }
    const maxPlayers = clampMaxPlayers(config.maxPlayers);
    const roomCode = sanitizeRoomCode(config.roomCode);

    const plugin = this.ensurePluginAvailable();
    if (!plugin) {
      return this.getStatus();
    }

    try {
      this.role = 'host';
      this.connectedClientIds.clear();
      await this.bindPluginListeners(plugin);
      const startHostFn = plugin.startHost?.bind(plugin) || plugin.startServer?.bind(plugin);
      if (!startHostFn) throw new Error('Método startHost no disponible en DungeonLanSocket.');

      const startRes = await startHostFn({ port: portCheck.value, maxPlayers, roomCode });
      let boundIp = String(startRes?.ip || '').trim();
      if (!boundIp || boundIp === '0.0.0.0') {
        const readIpFn = plugin.getLocalIp?.bind(plugin) || plugin.getLocalIpAddress?.bind(plugin);
        if (readIpFn) {
          try {
            const ipRes = await readIpFn();
            if (ipRes?.ip && ipRes.ip !== '0.0.0.0') boundIp = String(ipRes.ip).trim();
          } catch {
            // mantener fallback abajo
          }
        }
      }
      if (!boundIp || boundIp === '0.0.0.0') {
        boundIp = config.localIp && validateHostIp(config.localIp).valid
          ? validateHostIp(config.localIp).normalized
          : detectLocalIpHint();
      } else {
        saveHostIpHint(boundIp);
      }

      return this.setStatus({
        status: startRes?.active ? 'hosting' : 'error',
        isNative: true,
        label: 'Wi-Fi Local / IP',
        detail: `Escuchando en ${boundIp}:${startRes?.port || portCheck.value} (máx. ${maxPlayers} jugadores).`,
        hostIp: boundIp,
        port: startRes?.port || portCheck.value,
        maxPlayers,
        roomCode,
        connectedCount: 0,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar el servidor LAN.';
      this.emit({ type: 'error', message: msg });
      return this.setStatus({ status: 'error', detail: msg });
    }
  }

  async connectAsClient(config: ClientConfig): Promise<TransportStatusInfo> {
    const ipCheck = validateHostIp(config.hostIp);
    if (!ipCheck.valid) {
      return this.setStatus({ status: 'error', detail: ipCheck.error || 'IP no válida.' });
    }
    const portCheck = validatePort(config.port);
    if (!portCheck.valid) {
      return this.setStatus({ status: 'error', detail: portCheck.error || 'Puerto inválido.' });
    }

    const plugin = this.ensurePluginAvailable();
    if (!plugin) {
      return this.getStatus();
    }

    try {
      this.role = 'client';
      await this.bindPluginListeners(plugin);
      const connectFn = plugin.connect?.bind(plugin) || plugin.connectClient?.bind(plugin);
      if (!connectFn) throw new Error('Método connect no disponible en DungeonLanSocket.');

      const res = await connectFn({
        host: ipCheck.normalized,
        hostIp: ipCheck.normalized,
        port: portCheck.value,
        playerFichaId: config.playerFichaId,
        roomCode: config.roomCode ? sanitizeRoomCode(config.roomCode) : undefined,
      });
      return this.setStatus({
        status: res?.connected ? 'connected' : 'error',
        isNative: true,
        label: 'Wi-Fi Local / IP',
        detail: res?.connected
          ? `Conectado por LAN a ${ipCheck.normalized}:${portCheck.value}.`
          : 'No se pudo establecer conexión LAN con el máster.',
        hostIp: ipCheck.normalized,
        port: portCheck.value,
        roomCode: sanitizeRoomCode(config.roomCode || ''),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error conectando por IP.';
      this.emit({ type: 'error', message: msg });
      return this.setStatus({ status: 'error', detail: msg });
    }
  }

  async disconnect(): Promise<void> {
    const plugin = getCapacitorLanPlugin();
    await this.cleanupListeners();
    if (plugin) {
      try {
        if (this.role === 'host') {
          if (plugin.stopHost) await plugin.stopHost();
          else if (plugin.stopServer) await plugin.stopServer();
        } else if (this.role === 'client') {
          if (plugin.disconnect) await plugin.disconnect();
          else if (plugin.disconnectClient) await plugin.disconnectClient();
        }
      } catch {
        // noop
      }
    }
    this.connectedClientIds.clear();
    this.role = 'idle';
    this.setStatus({ status: 'disconnected', detail: 'Socket LAN cerrado.', connectedCount: 0 });
  }

  async broadcastStateDelta(delta: StateDelta): Promise<void> {
    const plugin = getCapacitorLanPlugin();
    if (!plugin || this.role !== 'host') return;
    const json = JSON.stringify({ kind: 'delta', delta });
    await plugin.send({ json, message: json });
  }

  async sendAction(action: ClientAction): Promise<void> {
    const plugin = getCapacitorLanPlugin();
    if (!plugin) return;
    const json = JSON.stringify({ kind: 'action', action });
    await plugin.send({ json, message: json });
  }
}

/**
 * Transporte secundario/opcional basado en WebRTC DataChannel para entornos
 * que dispongan de señalización local (ej. intercambio manual de oferta/respuesta o QR).
 */
export class WebRtcLanTransport extends BaseTransport {
  private peers = new Map<string, RTCPeerConnection>();
  private channels = new Map<string, RTCDataChannel>();
  private role: 'idle' | 'host' | 'client' = 'idle';

  constructor() {
    super('webrtc-lan', 'Alternativa WebRTC (Avanzado)', false);
  }

  private hasWebRtc(): boolean {
    return typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined';
  }

  private attachChannel(peerId: string, dc: RTCDataChannel): void {
    this.channels.set(peerId, dc);
    dc.onopen = () => {
      this.setStatus({
        status: this.role === 'host' ? 'hosting' : 'connected',
        connectedCount: this.channels.size,
        detail: `Canal WebRTC activo (${this.channels.size} par${this.channels.size === 1 ? '' : 'es'}).`,
      });
    };
    dc.onclose = () => {
      this.channels.delete(peerId);
      this.peers.delete(peerId);
      this.setStatus({ connectedCount: this.channels.size });
    };
    dc.onmessage = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data));
        if (parsed.kind === 'delta' && parsed.delta) {
          this.emit({ type: 'state-delta', delta: parsed.delta as StateDelta });
        } else if (parsed.kind === 'action' && parsed.action && this.role === 'host') {
          this.emit({ type: 'action', action: parsed.action as ClientAction });
        }
      } catch {
        this.emit({ type: 'error', message: 'Mensaje WebRTC inválido.' });
      }
    };
  }

  async createLocalOffer(peerId = 'peer-1'): Promise<RTCSessionDescriptionInit | null> {
    if (!this.hasWebRtc()) return null;
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.peers.set(peerId, pc);
    const dc = pc.createDataChannel('dungeon-table', { ordered: true });
    this.attachChannel(peerId, dc);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    return offer;
  }

  async acceptLocalAnswer(answer: RTCSessionDescriptionInit, peerId = 'peer-1'): Promise<void> {
    const pc = this.peers.get(peerId);
    if (!pc) return;
    await pc.setRemoteDescription(answer);
  }

  async acceptRemoteOffer(offer: RTCSessionDescriptionInit, peerId = 'host'): Promise<RTCSessionDescriptionInit | null> {
    if (!this.hasWebRtc()) return null;
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.peers.set(peerId, pc);
    pc.ondatachannel = (ev) => this.attachChannel(peerId, ev.channel);
    await pc.setRemoteDescription(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    return answer;
  }

  async connectAsHost(config: HostConfig): Promise<TransportStatusInfo> {
    if (!this.hasWebRtc()) {
      return this.setStatus({ status: 'error', detail: 'WebRTC no está disponible en este navegador.' });
    }
    this.role = 'host';
    return this.setStatus({
      status: 'hosting',
      label: 'Alternativa WebRTC (Avanzado)',
      detail: 'Listo para señalización local (intercambio de oferta/respuesta).',
      maxPlayers: clampMaxPlayers(config.maxPlayers),
      port: validatePort(config.port).value,
      roomCode: sanitizeRoomCode(config.roomCode),
      hostIp: config.localIp || detectLocalIpHint(),
    });
  }

  async connectAsClient(config: ClientConfig): Promise<TransportStatusInfo> {
    if (!this.hasWebRtc()) {
      return this.setStatus({ status: 'error', detail: 'WebRTC no está disponible en este navegador.' });
    }
    this.role = 'client';
    return this.setStatus({
      status: 'connecting',
      label: 'Alternativa WebRTC (Avanzado)',
      detail: `Esperando señalización local hacia ${config.hostIp}:${config.port}.`,
      hostIp: config.hostIp,
      port: validatePort(config.port).value,
      roomCode: sanitizeRoomCode(config.roomCode || ''),
    });
  }

  async disconnect(): Promise<void> {
    for (const dc of this.channels.values()) {
      try {
        dc.close();
      } catch {
        // noop
      }
    }
    for (const pc of this.peers.values()) {
      try {
        pc.close();
      } catch {
        // noop
      }
    }
    this.channels.clear();
    this.peers.clear();
    this.role = 'idle';
    this.setStatus({ status: 'disconnected', detail: 'Canal WebRTC cerrado.', connectedCount: 0 });
  }

  async broadcastStateDelta(delta: StateDelta): Promise<void> {
    const serialized = JSON.stringify({ kind: 'delta', delta });
    for (const dc of this.channels.values()) {
      if (dc.readyState === 'open') dc.send(serialized);
    }
  }

  async sendAction(action: ClientAction): Promise<void> {
    const serialized = JSON.stringify({ kind: 'action', action });
    for (const dc of this.channels.values()) {
      if (dc.readyState === 'open') dc.send(serialized);
    }
  }
}

export class PartidaSyncService {
  private transports: Record<TransportKind, BaseTransport>;
  private activeKind: TransportKind;
  private listeners = new Set<TransportEventCallback>();
  private unsubscribeActive: (() => void) | null = null;
  private broadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingBroadcastArgs: {
    state: SyncGameState;
    revealedTrapIds: Iterable<string>;
    viewerPlayerId?: string;
    viewerFichaId?: string;
  } | null = null;

  constructor(preferredKind?: TransportKind) {
    this.transports = {
      'capacitor-lan': new CapacitorLanSocketTransport(),
      'webrtc-lan': new WebRtcLanTransport(),
    };
    this.activeKind = preferredKind === 'webrtc-lan' ? 'webrtc-lan' : 'capacitor-lan';
    this.bindActiveTransport();
  }

  private bindActiveTransport(): void {
    if (this.unsubscribeActive) {
      this.unsubscribeActive();
      this.unsubscribeActive = null;
    }
    this.unsubscribeActive = this.getTransport().onEvent((event) => {
      for (const cb of this.listeners) {
        cb(event);
      }
    });
  }

  getTransport(): PartidaTransport {
    return this.transports[this.activeKind];
  }

  getLanSocket(): DungeonLanSocket {
    return createDungeonLanSocketAdapter();
  }

  async autoDetectLocalIp(options?: { role?: 'host' | 'client'; savedIp?: string }): Promise<IpDetectionResult> {
    return autoDetectLocalIp(options);
  }

  getActiveKind(): TransportKind {
    return this.activeKind;
  }

  async useTransport(kind: TransportKind): Promise<TransportStatusInfo> {
    const normalizedKind: TransportKind = kind === 'webrtc-lan' ? 'webrtc-lan' : 'capacitor-lan';
    if (normalizedKind === this.activeKind) return this.getStatus();
    await this.getTransport().disconnect();
    this.activeKind = normalizedKind;
    this.bindActiveTransport();
    const status = this.getStatus();
    for (const cb of this.listeners) {
      cb({ type: 'status-changed', info: status });
    }
    return status;
  }

  isNativeLanReady(): boolean {
    return Boolean(getCapacitorLanPlugin());
  }

  getStatus(): TransportStatusInfo {
    return this.getTransport().getStatus();
  }

  getEnvironmentLabel(): string {
    return this.isNativeLanReady() || isNativeCapacitorAndroid() ? 'Listo para red local' : 'Wi-Fi Local / IP';
  }

  async startHost(config: HostConfig): Promise<TransportStatusInfo> {
    const info = await this.getTransport().connectAsHost({
      port: validatePort(config.port).value,
      maxPlayers: clampMaxPlayers(config.maxPlayers),
      roomCode: sanitizeRoomCode(config.roomCode),
    });
    if (config.localIp) {
      saveHostIpHint(config.localIp);
    }
    return info;
  }

  async connectClient(config: ClientConfig): Promise<TransportStatusInfo> {
    return this.getTransport().connectAsClient(config);
  }

  async disconnect(): Promise<void> {
    await this.getTransport().disconnect();
  }

  buildSanitizedSnapshot(
    state: SyncGameState,
    revealedTrapIds: Iterable<string> = [],
    viewerPlayerId?: string,
    viewerFichaId?: string,
  ): SanitizedPlayerState {
    return sanitizeStateForPlayer(state, revealedTrapIds, viewerPlayerId, viewerFichaId);
  }

  async broadcastState(
    state: SyncGameState,
    revealedTrapIds: Iterable<string> = [],
    viewerPlayerId?: string,
    viewerFichaId?: string,
  ): Promise<SanitizedPlayerState> {
    this.clearScheduledBroadcast();
    const snapshot = sanitizeStateForPlayer(state, revealedTrapIds, viewerPlayerId, viewerFichaId);
    await this.getTransport().broadcastStateDelta({
      type: 'full-snapshot',
      code: snapshot.code,
      updatedAt: snapshot.updatedAt,
      snapshot,
      revealedTrapIds: snapshot.revealedTrapIds,
    });
    return snapshot;
  }

  scheduleBroadcastState(
    state: SyncGameState,
    revealedTrapIds: Iterable<string> = [],
    viewerPlayerId?: string,
    viewerFichaId?: string,
    delayMs = 350,
  ): void {
    this.pendingBroadcastArgs = { state, revealedTrapIds, viewerPlayerId, viewerFichaId };
    if (this.broadcastTimer) clearTimeout(this.broadcastTimer);
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      const args = this.pendingBroadcastArgs;
      this.pendingBroadcastArgs = null;
      if (args) {
        void this.broadcastState(args.state, args.revealedTrapIds, args.viewerPlayerId, args.viewerFichaId);
      }
    }, Math.max(50, delayMs));
  }

  clearScheduledBroadcast(): void {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    this.pendingBroadcastArgs = null;
  }

  async flushScheduledBroadcast(): Promise<SanitizedPlayerState | null> {
    const args = this.pendingBroadcastArgs;
    this.clearScheduledBroadcast();
    if (!args) return null;
    return this.broadcastState(args.state, args.revealedTrapIds, args.viewerPlayerId, args.viewerFichaId);
  }

  async broadcastStateDelta(delta: StateDelta): Promise<void> {
    await this.getTransport().broadcastStateDelta(delta);
  }

  async sendAction(action: ClientAction): Promise<void> {
    await this.getTransport().sendAction(action);
  }

  onEvent(callback: TransportEventCallback): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  async destroy(): Promise<void> {
    this.clearScheduledBroadcast();
    if (this.unsubscribeActive) {
      this.unsubscribeActive();
      this.unsubscribeActive = null;
    }
    this.listeners.clear();
    await Promise.all(Object.values(this.transports).map((t) => t.destroy()));
  }
}

export const partidaSyncService = new PartidaSyncService();
