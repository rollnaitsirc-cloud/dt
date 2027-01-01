export type TransportKind = 'capacitor-lan' | 'webrtc-lan';

export type TransportStatus =
  | 'idle'
  | 'connecting'
  | 'hosting'
  | 'connected'
  | 'requires-native'
  | 'error'
  | 'disconnected';

export interface HostConfig {
  port: number;
  maxPlayers: number;
  roomCode: string;
  localIp?: string;
}

export interface ClientConfig {
  hostIp: string;
  port: number;
  playerFichaId: string;
  roomCode?: string;
  playerId?: string;
  playerName?: string;
}

export interface ConnectedPlayer {
  id: string;
  name: string;
  simulated: boolean;
  joinedAt: string;
  fichaId?: string | null;
  tokenId?: string | null;
  source?: TransportKind;
  initials?: string;
  color?: string;
  size?: number;
  image?: string;
  imgZoom?: number;
  imgX?: number;
  imgY?: number;
  placed?: boolean;
}

export interface SyncLayerState {
  visible: boolean;
  locked: boolean;
}

export interface SyncMapObject {
  id: string;
  layer: string;
  type?: string;
  revealed?: boolean;
  triggered?: boolean;
  trapName?: string;
  trapEffect?: string;
  doorOpen?: boolean;
  doorLocked?: boolean;
  blocksVision?: boolean;
  [key: string]: unknown;
}

export interface SyncVisionSenses {
  normalFt?: number;
  darkvisionFt?: number;
  blindsightFt?: number;
  tremorsenseFt?: number;
  truesightFt?: number;
}

export interface SyncRevealedArea {
  id: string;
  x: number;
  y: number;
  radiusFt: number;
  label?: string;
  playerId?: string;
}

export interface SyncPendingEndTurn {
  playerId?: string;
  fichaId?: string | null;
  playerName: string;
  requestedAt: string;
}

export interface SyncAbilityScores {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
}

export interface SyncDeathSaves {
  successes: number;
  failures: number;
}

export interface SyncFicha {
  id: string;
  name: string;
  initials?: string;
  color: string;
  size: number;
  role?: string;
  col?: number;
  row?: number;
  x?: number;
  y?: number;
  image?: string;
  imgZoom?: number;
  imgX?: number;
  imgY?: number;
  charClass?: string;
  race?: string;
  level?: number;
  creatureType?: string;
  hpCurrent?: number;
  hpMax?: number;
  hpTemp?: number;
  deathSaves?: SyncDeathSaves;
  stats?: SyncAbilityScores;
  profBonus?: number;
  initMod?: number;
  passivePerception?: number;
  senses?: string;
  concentration?: boolean;
  concentrationSpell?: string;
  actionsSummary?: string;
  elevationFt?: number;
  conditions?: string[];
  invisible?: boolean;
  stealth?: boolean;
  stealthRevealed?: boolean;
  visibleToPlayerIds?: string[];
  visionSenses?: SyncVisionSenses;
  movementUsedFt?: number;
  [key: string]: unknown;
}

export interface SyncFloor {
  id: string;
  name: string;
  heightFt?: number;
  objects: SyncMapObject[];
  tokens: SyncFicha[];
}

export interface SyncInitiativeEntry {
  id: string;
  name: string;
  mod?: number;
  score: number;
  hp?: string;
  defeated?: boolean;
  tokenId?: string | null;
  turnOrder?: number;
  lateEntry?: boolean;
  [key: string]: unknown;
}

export interface SyncGameState {
  room?: {
    active?: boolean;
    code?: string;
    port?: number;
    maxPlayers?: number;
    hostIp?: string;
    players?: ConnectedPlayer[];
  };
  mapName?: string;
  gridCols?: number;
  gridRows?: number;
  styleMode?: 'bw' | 'color' | string;
  showGrid?: boolean;
  showSubgrid?: boolean;
  layerOrder?: string[];
  floors?: SyncFloor[];
  activeFloorId?: string;
  objects?: SyncMapObject[];
  tokens?: SyncFicha[];
  initiative?: SyncInitiativeEntry[];
  round?: number;
  turnIndex?: number;
  revealedTrapIds?: string[];
  revealedAreas?: SyncRevealedArea[];
  pendingEndTurn?: SyncPendingEndTurn | null;
  [key: string]: unknown;
}

export interface SanitizedPlayerState {
  code: string;
  updatedAt: string;
  players: ConnectedPlayer[];
  maxPlayers: number;
  hostIp: string;
  port: number;
  transport: TransportKind;
  mapName: string;
  gridCols?: number;
  gridRows?: number;
  styleMode: 'bw' | 'color';
  showGrid: boolean;
  showSubgrid: boolean;
  layerOrder: string[];
  floors: SyncFloor[];
  activeFloorId: string;
  objects: SyncMapObject[];
  tokens: SyncFicha[];
  initiative: SyncInitiativeEntry[];
  round: number;
  turnIndex: number;
  revealedTrapIds: string[];
  revealedAreas?: SyncRevealedArea[];
  pendingEndTurn?: SyncPendingEndTurn | null;
}

export type StateDeltaType =
  | 'full-snapshot'
  | 'ficha-moved'
  | 'ficha-upsert'
  | 'ficha-removed'
  | 'trap-revealed'
  | 'trap-triggered'
  | 'players-updated'
  | 'initiative-updated'
  | 'floor-changed'
  | 'turn-end-pending'
  | 'room-closed';

export interface StateDelta {
  type: StateDeltaType;
  code: string;
  seq?: number;
  updatedAt: string;
  snapshot?: SanitizedPlayerState;
  payload?: unknown;
  revealedTrapIds?: string[];
}

export type ClientActionType =
  | 'join'
  | 'move-ficha'
  | 'place-ficha'
  | 'trap-triggered'
  | 'door-request'
  | 'enemy-pass-request'
  | 'fall-warning'
  | 'end-turn-request'
  | 'leave'
  | 'request-sync';

export interface ClientAction {
  type: ClientActionType;
  code: string;
  playerId: string;
  playerFichaId: string;
  playerName?: string;
  ficha?: SyncFicha;
  trapId?: string;
  trapName?: string;
  trapEffect?: string;
  doorId?: string;
  doorName?: string;
  toCol?: number;
  toRow?: number;
  passedEnemyNames?: string[];
  totalFeet?: number;
  sentAt: string;
}

export type TransportEvent =
  | { type: 'status-changed'; info: TransportStatusInfo }
  | { type: 'state-delta'; delta: StateDelta }
  | { type: 'action'; action: ClientAction }
  | { type: 'player-joined'; code: string; players: ConnectedPlayer[] }
  | { type: 'player-left'; code: string; players: ConnectedPlayer[]; playerId?: string }
  | { type: 'room-closed'; code: string }
  | { type: 'error'; message: string; code?: string };

export type TransportEventCallback = (event: TransportEvent) => void;

export interface TransportStatusInfo {
  kind: TransportKind;
  status: TransportStatus;
  label: string;
  detail: string;
  isNative: boolean;
  connectedCount: number;
  maxPlayers: number;
  hostIp: string;
  port: number;
  roomCode: string;
}

export interface PartidaTransport {
  readonly kind: TransportKind;
  getStatus(): TransportStatusInfo;
  connectAsHost(config: { port: number; maxPlayers: number; roomCode: string }): Promise<TransportStatusInfo>;
  connectAsClient(config: { hostIp: string; port: number; playerFichaId: string }): Promise<TransportStatusInfo>;
  disconnect(): Promise<void>;
  broadcastStateDelta(delta: StateDelta): Promise<void>;
  sendAction(action: ClientAction): Promise<void>;
  onEvent(callback: TransportEventCallback): () => void;
}

export interface DungeonLanSocketListenerHandle {
  remove: () => Promise<void> | void;
}

export interface IpDetectionResult {
  ip: string;
  source: 'native' | 'saved' | 'hotspot-default';
  candidates: string[];
  message: string;
}

/**
 * Interfaz oficial para el plugin nativo Android (Capacitor)
 * registrado en `window.Capacitor.Plugins.DungeonLanSocket` (appId: com.pedro.dungeontable).
 */
export interface DungeonLanSocket {
  getLocalIp?: () => Promise<{ ip: string; candidates?: string[]; source?: string }>;
  getLocalIpAddress?: () => Promise<{ ip: string; candidates?: string[]; source?: string }>;
  startHost?: (options: { port: number; maxPlayers?: number; roomCode?: string }) => Promise<{ ip?: string; candidates?: string[]; port: number; active: boolean }>;
  startServer?: (options: { port: number; maxPlayers: number; roomCode: string }) => Promise<{ ip?: string; candidates?: string[]; port: number; active: boolean }>;
  stopHost?: () => Promise<{ stopped?: boolean } | void>;
  stopServer?: () => Promise<{ stopped?: boolean } | void>;
  connect?: (options: { host: string; hostIp?: string; port: number; playerFichaId?: string; roomCode?: string }) => Promise<{ connected: boolean; host?: string; port?: number; localIp?: string }>;
  connectClient?: (options: { hostIp: string; port: number; playerFichaId: string; roomCode?: string }) => Promise<{ connected: boolean; host?: string; port?: number; localIp?: string }>;
  disconnect?: () => Promise<{ disconnected?: boolean } | void>;
  disconnectClient?: () => Promise<{ disconnected?: boolean } | void>;
  broadcast?: (options: { message?: string; json?: string }) => Promise<{ sent?: boolean; recipients?: number } | void>;
  send: (options: { json?: string; message?: string }) => Promise<{ sent?: boolean; recipients?: number } | void>;
  addListener(
    eventName: 'message' | 'clientConnected' | 'disconnected' | 'error' | 'packet' | 'peerConnected' | 'peerDisconnected' | 'status',
    listenerFunc: (data: Record<string, unknown>) => void,
  ): Promise<DungeonLanSocketListenerHandle>;
}

export type CapacitorLanPluginListenerHandle = DungeonLanSocketListenerHandle;
export type CapacitorLanSocketPlugin = DungeonLanSocket;
