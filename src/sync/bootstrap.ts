import * as fichaRules from '../engine/fichaRules';
import {
  dismissWebSplashScreen,
  hideNativeSplashScreen,
  initSplashScreen,
} from '../components/SplashScreen';
import {
  DEFAULT_LAN_PORT,
  HOST_IP_STORAGE_KEY,
  HOTSPOT_IP_CANDIDATES,
  LAST_HOST_OCTET_STORAGE_KEY,
  MAX_PLAYERS_LIMIT,
  TRANSPORT_OPTIONS,
  CapacitorLanSocketTransport,
  PartidaSyncService,
  WebRtcLanTransport,
  autoDetectLocalIp,
  clampMaxPlayers,
  collectRevealedTrapIds,
  createDungeonLanSocketAdapter,
  detectLocalIpCandidates,
  detectLocalIpHint,
  getCapacitorLanPlugin,
  getDungeonLanSocketStatus,
  isNativeCapacitorAndroid,
  partidaSyncService,
  sanitizeRoomCode,
  sanitizeStateForPlayer,
  saveHostIpHint,
  validateHostIp,
  validatePort,
} from './partidaSyncService';

export interface DungeonTableSyncBridge {
  DEFAULT_LAN_PORT: number;
  MAX_PLAYERS_LIMIT: number;
  HOST_IP_STORAGE_KEY: string;
  LAST_HOST_OCTET_STORAGE_KEY: string;
  HOTSPOT_IP_CANDIDATES: typeof HOTSPOT_IP_CANDIDATES;
  TRANSPORT_OPTIONS: typeof TRANSPORT_OPTIONS;
  service: PartidaSyncService;
  rules: typeof fichaRules;
  CapacitorLanSocketTransport: typeof CapacitorLanSocketTransport;
  WebRtcLanTransport: typeof WebRtcLanTransport;
  sanitizeStateForPlayer: typeof sanitizeStateForPlayer;
  collectRevealedTrapIds: typeof collectRevealedTrapIds;
  validateHostIp: typeof validateHostIp;
  validatePort: typeof validatePort;
  clampMaxPlayers: typeof clampMaxPlayers;
  sanitizeRoomCode: typeof sanitizeRoomCode;
  detectLocalIpHint: typeof detectLocalIpHint;
  detectLocalIpCandidates: typeof detectLocalIpCandidates;
  autoDetectLocalIp: typeof autoDetectLocalIp;
  saveHostIpHint: typeof saveHostIpHint;
  isNativeCapacitorAndroid: typeof isNativeCapacitorAndroid;
  getCapacitorLanPlugin: typeof getCapacitorLanPlugin;
  getDungeonLanSocketStatus: typeof getDungeonLanSocketStatus;
  createDungeonLanSocketAdapter: typeof createDungeonLanSocketAdapter;
  dismissSplashScreen: typeof dismissWebSplashScreen;
  hideNativeSplashScreen: typeof hideNativeSplashScreen;
}

const bridge: DungeonTableSyncBridge = {
  DEFAULT_LAN_PORT,
  MAX_PLAYERS_LIMIT,
  HOST_IP_STORAGE_KEY,
  LAST_HOST_OCTET_STORAGE_KEY,
  HOTSPOT_IP_CANDIDATES,
  TRANSPORT_OPTIONS,
  service: partidaSyncService,
  rules: fichaRules,
  CapacitorLanSocketTransport,
  WebRtcLanTransport,
  sanitizeStateForPlayer,
  collectRevealedTrapIds,
  validateHostIp,
  validatePort,
  clampMaxPlayers,
  sanitizeRoomCode,
  detectLocalIpHint,
  detectLocalIpCandidates,
  autoDetectLocalIp,
  saveHostIpHint,
  isNativeCapacitorAndroid,
  getCapacitorLanPlugin,
  getDungeonLanSocketStatus,
  createDungeonLanSocketAdapter,
  dismissSplashScreen: dismissWebSplashScreen,
  hideNativeSplashScreen,
};

(window as unknown as { DungeonTableSync: DungeonTableSyncBridge }).DungeonTableSync = bridge;
window.dispatchEvent(new CustomEvent('dungeon-table-sync-ready', { detail: bridge }));
initSplashScreen();
