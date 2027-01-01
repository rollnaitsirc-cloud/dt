import * as fichaRules from '../engine/fichaRules';
import {
  DEFAULT_LAN_PORT,
  MAX_PLAYERS_LIMIT,
  TRANSPORT_OPTIONS,
  CapacitorLanSocketTransport,
  LocalMockTransport,
  PartidaSyncService,
  WebRtcLanTransport,
  clampMaxPlayers,
  collectRevealedTrapIds,
  detectLocalIpHint,
  getCapacitorLanPlugin,
  isNativeCapacitorAndroid,
  partidaSyncService,
  sanitizeRoomCode,
  sanitizeStateForPlayer,
  validateHostIp,
  validatePort,
} from './partidaSyncService';

export interface DungeonTableSyncBridge {
  DEFAULT_LAN_PORT: number;
  MAX_PLAYERS_LIMIT: number;
  TRANSPORT_OPTIONS: typeof TRANSPORT_OPTIONS;
  service: PartidaSyncService;
  rules: typeof fichaRules;
  LocalMockTransport: typeof LocalMockTransport;
  CapacitorLanSocketTransport: typeof CapacitorLanSocketTransport;
  WebRtcLanTransport: typeof WebRtcLanTransport;
  sanitizeStateForPlayer: typeof sanitizeStateForPlayer;
  collectRevealedTrapIds: typeof collectRevealedTrapIds;
  validateHostIp: typeof validateHostIp;
  validatePort: typeof validatePort;
  clampMaxPlayers: typeof clampMaxPlayers;
  sanitizeRoomCode: typeof sanitizeRoomCode;
  detectLocalIpHint: typeof detectLocalIpHint;
  isNativeCapacitorAndroid: typeof isNativeCapacitorAndroid;
  getCapacitorLanPlugin: typeof getCapacitorLanPlugin;
}

const bridge: DungeonTableSyncBridge = {
  DEFAULT_LAN_PORT,
  MAX_PLAYERS_LIMIT,
  TRANSPORT_OPTIONS,
  service: partidaSyncService,
  rules: fichaRules,
  LocalMockTransport,
  CapacitorLanSocketTransport,
  WebRtcLanTransport,
  sanitizeStateForPlayer,
  collectRevealedTrapIds,
  validateHostIp,
  validatePort,
  clampMaxPlayers,
  sanitizeRoomCode,
  detectLocalIpHint,
  isNativeCapacitorAndroid,
  getCapacitorLanPlugin,
};

(window as unknown as { DungeonTableSync: DungeonTableSyncBridge }).DungeonTableSync = bridge;
window.dispatchEvent(new CustomEvent('dungeon-table-sync-ready', { detail: bridge }));
