import type { SyncFicha, SyncMapObject, SyncVisionSenses } from '../sync/types';

export const DEFAULT_GRID_SIZE = 56;

export const DND_CONDITIONS: ReadonlyArray<string> = [
  'Cegado',
  'Hechizado',
  'Ensordecido',
  'Asustado',
  'Agarrado',
  'Incapacitado',
  'Invisible',
  'Paralizado',
  'Petrificado',
  'Envenenado',
  'Derribado',
  'Apresado',
  'Aturdido',
  'Inconsciente',
  'Muerto/Derrotado',
  'Exhausto',
];

const DND_CONDITION_SET = new Set<string>(DND_CONDITIONS);

export const MOVEMENT_BLOCK_CONDITIONS = new Set<string>([
  'Petrificado',
  'Inconsciente',
  'Paralizado',
  'Aturdido',
  'Muerto/Derrotado',
]);

export const OPAQUE_VISION_STAMPS = new Set<string>([
  'bookshelf',
  'shelf',
  'column',
  'cracked_pillar',
  'collapsed_wall',
  'barricade',
  'rockslide',
  'rubble_stone',
  'fireplace',
  'statue',
]);

export interface NormalizedSpeeds {
  walk: number;
  climb: number;
  swim: number;
  fly: number;
  hover: boolean;
  burrow: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Segment2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface GridPoint {
  col: number;
  row: number;
}

export interface SegmentStep extends GridPoint {
  diag: boolean;
}

export interface StampDims {
  w: number;
  h: number;
}

export type StampDimsResolver = (stampId?: string) => StampDims;

const DEFAULT_STAMP_DIMS_RESOLVER: StampDimsResolver = () => ({ w: 1, h: 1 });

export function clampNumber(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function normalizeSpeeds(raw: unknown): NormalizedSpeeds {
  const s = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  const num = (v: unknown, def = 0): number => {
    const n = parseInt(String(v ?? ''), 10);
    return Number.isFinite(n) && n >= 0 ? Math.min(300, n) : def;
  };
  return {
    walk: num(s.walk, 30),
    climb: num(s.climb, 0),
    swim: num(s.swim, 0),
    fly: num(s.fly, 0),
    hover: Boolean(s.hover),
    burrow: num(s.burrow, 0),
  };
}

export function getEffectiveWalkSpeed(entity: Partial<SyncFicha> | Record<string, unknown> | null | undefined): number {
  const sp = normalizeSpeeds(entity && (entity as Record<string, unknown>).speeds);
  const mod = parseInt(String((entity && (entity as Record<string, unknown>).speedMod) ?? 0), 10) || 0;
  return Math.max(0, sp.walk + mod);
}

export function formatSpeedSummary(entity: Partial<SyncFicha> | Record<string, unknown> | null | undefined): string {
  const sp = normalizeSpeeds(entity && (entity as Record<string, unknown>).speeds);
  const mod = parseInt(String((entity && (entity as Record<string, unknown>).speedMod) ?? 0), 10) || 0;
  const effWalk = Math.max(0, sp.walk + mod);
  const parts: string[] = [];
  if (mod !== 0) parts.push(`Cam ${effWalk}′ (${sp.walk}${mod > 0 ? '+' : ''}${mod})`);
  else parts.push(`Cam ${sp.walk}′`);
  if (sp.climb > 0) parts.push(`Trep ${sp.climb}′`);
  if (sp.swim > 0) parts.push(`Nad ${sp.swim}′`);
  if (sp.fly > 0) parts.push(`Vol ${sp.fly}′${sp.hover ? ' (Flotar)' : ''}`);
  if (sp.burrow > 0) parts.push(`Exc ${sp.burrow}′`);
  return parts.join(' · ');
}

export function normalizeConditions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const c of raw) {
    if (typeof c === 'string' && DND_CONDITION_SET.has(c) && !out.includes(c)) {
      out.push(c);
    }
  }
  return out;
}

export function getRemainingMoveFt(tok: Partial<SyncFicha> | null | undefined): { total: number; used: number; remaining: number } {
  const total = getEffectiveWalkSpeed(tok);
  const used = Math.max(0, Number(tok?.movementUsedFt) || 0);
  return { total, used, remaining: Math.max(0, total - used) };
}

export function getMovementBlockInfo(
  tok: Partial<SyncFicha> | null | undefined,
  isDefeatedInInitiative = false,
): { dead: boolean; immobilized: boolean; blockedConditions: string[] } {
  const conds = normalizeConditions(tok?.conditions);
  const dead = conds.includes('Muerto/Derrotado') || isDefeatedInInitiative;
  const blockedConds = conds.filter((c) => MOVEMENT_BLOCK_CONDITIONS.has(c));
  const immobilized = blockedConds.length > 0 || conds.includes('Apresado') || conds.includes('Agarrado');
  return { dead, immobilized, blockedConditions: blockedConds };
}

export function normalizeVisionSenses(raw: unknown): Required<SyncVisionSenses> {
  const src = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  const n = (v: unknown, fb = 0): number => {
    const x = parseInt(String(v ?? ''), 10);
    return Number.isFinite(x) ? clampNumber(x, 0, 300) : fb;
  };
  return {
    normalFt: n(src.normalFt, 60),
    darkvisionFt: n(src.darkvisionFt, 0),
    blindsightFt: n(src.blindsightFt, 0),
    tremorsenseFt: n(src.tremorsenseFt, 0),
    truesightFt: n(src.truesightFt, 0),
  };
}

export function getEffectiveVisionRadiusPx(
  tok: Partial<SyncFicha> | null | undefined,
  gridSize = DEFAULT_GRID_SIZE,
): number {
  const vs = normalizeVisionSenses(tok?.visionSenses);
  const maxFt = Math.max(vs.normalFt, vs.darkvisionFt, vs.blindsightFt, vs.tremorsenseFt, vs.truesightFt, 5);
  return (maxFt / 5) * gridSize;
}

export function formatVisionSummary(tok: Partial<SyncFicha> | null | undefined): string {
  const vs = normalizeVisionSenses(tok?.visionSenses);
  const parts: string[] = [];
  if (vs.normalFt > 0) parts.push(`Vis. ${vs.normalFt}′`);
  if (vs.darkvisionFt > 0) parts.push(`Osc. ${vs.darkvisionFt}′`);
  if (vs.blindsightFt > 0) parts.push(`Cieg. ${vs.blindsightFt}′`);
  if (vs.tremorsenseFt > 0) parts.push(`Sís. ${vs.tremorsenseFt}′`);
  if (vs.truesightFt > 0) parts.push(`Verd. ${vs.truesightFt}′`);
  return parts.length ? parts.join(' · ') : 'Vis. 60′';
}

export function isFichaInvisible(ficha: Partial<SyncFicha> | null | undefined): boolean {
  if (!ficha) return false;
  if (ficha.invisible === true) return true;
  if (Array.isArray(ficha.conditions) && ficha.conditions.includes('Invisible')) return true;
  return false;
}

export function isFichaStealthed(ficha: Partial<SyncFicha> | null | undefined): boolean {
  if (!ficha) return false;
  return ficha.stealth === true && ficha.stealthRevealed !== true;
}

export function isFichaVisibleToPlayer(
  ficha: Partial<SyncFicha> | null | undefined,
  viewerPlayerId?: string,
  viewerFichaId?: string,
): boolean {
  if (!ficha) return false;
  const inv = isFichaInvisible(ficha);
  const stealthed = isFichaStealthed(ficha);
  if (!inv && !stealthed) return true;
  if (viewerFichaId && ficha.id === viewerFichaId) return true;
  if (viewerPlayerId && typeof ficha.playerId === 'string' && ficha.playerId === viewerPlayerId) return true;
  const allow = Array.isArray(ficha.visibleToPlayerIds) ? ficha.visibleToPlayerIds : [];
  if (viewerPlayerId && allow.includes(viewerPlayerId)) return true;
  if (viewerFichaId && allow.includes(viewerFichaId)) return true;
  return false;
}

export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const orient = (px: number, py: number, qx: number, qy: number, rx: number, ry: number): number =>
    (qy - py) * (rx - qx) - (qx - px) * (ry - qy);
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number): boolean =>
    Math.min(px, rx) - 1e-6 <= qx &&
    qx <= Math.max(px, rx) + 1e-6 &&
    Math.min(py, ry) - 1e-6 <= qy &&
    qy <= Math.max(py, ry) + 1e-6;
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  if (Math.abs(o1) <= 1e-6 && onSeg(ax, ay, cx, cy, bx, by)) return true;
  if (Math.abs(o2) <= 1e-6 && onSeg(ax, ay, dx, dy, bx, by)) return true;
  if (Math.abs(o3) <= 1e-6 && onSeg(cx, cy, ax, ay, dx, dy)) return true;
  if (Math.abs(o4) <= 1e-6 && onSeg(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

export function pointInPolygon(x: number, y: number, pts: ReadonlyArray<Point2D>): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isDoorObject(o: Partial<SyncMapObject> | null | undefined): boolean {
  return Boolean(o && o.type === 'stamp' && (o.stamp === 'door' || o.stamp === 'door_double'));
}

export function isVisionBlockerObject(o: Partial<SyncMapObject> | null | undefined): boolean {
  if (!o) return false;
  if (o.layer === 'secrets' || o.layer === 'traps') return false;
  if (o.blocksVision === false) return false;
  if (isDoorObject(o)) return !o.doorOpen;
  if (o.layer === 'walls') return true;
  if (o.blocksVision === true) return true;
  if (o.type === 'stamp' && typeof o.stamp === 'string' && OPAQUE_VISION_STAMPS.has(o.stamp)) return true;
  return false;
}

export function buildSegmentSteps(c0: number, r0: number, c1: number, r1: number): SegmentStep[] {
  const steps: SegmentStep[] = [];
  let c = c0;
  let r = r0;
  while (c !== c1 || r !== r1) {
    const dc = Math.sign(c1 - c);
    const dr = Math.sign(r1 - r);
    c += dc;
    r += dr;
    steps.push({ col: c, row: r, diag: dc !== 0 && dr !== 0 });
  }
  return steps;
}

export function getObjectOpaqueSegments(
  o: Partial<SyncMapObject> | null | undefined,
  getStampDims: StampDimsResolver = DEFAULT_STAMP_DIMS_RESOLVER,
  gridSize = DEFAULT_GRID_SIZE,
): Segment2D[] {
  const segs: Segment2D[] = [];
  if (!o) return segs;
  const r = o as Record<string, unknown>;
  if (o.type === 'line') {
    segs.push({
      x1: Number(r.x1) || 0,
      y1: Number(r.y1) || 0,
      x2: Number(r.x2) || 0,
      y2: Number(r.y2) || 0,
    });
  } else if (o.type === 'rect' && (r.fill || o.layer === 'walls')) {
    const ox = Number(r.x) || 0;
    const oy = Number(r.y) || 0;
    const ow = Number(r.w) || 0;
    const oh = Number(r.h) || 0;
    const minX = Math.min(ox, ox + ow);
    const maxX = Math.max(ox, ox + ow);
    const minY = Math.min(oy, oy + oh);
    const maxY = Math.max(oy, oy + oh);
    segs.push({ x1: minX, y1: minY, x2: maxX, y2: minY });
    segs.push({ x1: maxX, y1: minY, x2: maxX, y2: maxY });
    segs.push({ x1: maxX, y1: maxY, x2: minX, y2: maxY });
    segs.push({ x1: minX, y1: maxY, x2: minX, y2: minY });
  } else if (o.type === 'stamp') {
    const info = getStampDims(typeof r.stamp === 'string' ? r.stamp : undefined);
    const hw = (info.w * gridSize) / 2;
    const hh = (info.h * gridSize) / 2;
    const rad = ((Number(r.rot) || 0) * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const ox = Number(r.x) || 0;
    const oy = Number(r.y) || 0;
    const pt = (lx: number, ly: number): Point2D => ({ x: ox + lx * c - ly * s, y: oy + lx * s + ly * c });
    if (isDoorObject(o)) {
      const a = pt(-hw, 0);
      const b = pt(hw, 0);
      segs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    } else {
      const p1 = pt(-hw, -hh);
      const p2 = pt(hw, -hh);
      const p3 = pt(hw, hh);
      const p4 = pt(-hw, hh);
      segs.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      segs.push({ x1: p2.x, y1: p2.y, x2: p3.x, y2: p3.y });
      segs.push({ x1: p3.x, y1: p3.y, x2: p4.x, y2: p4.y });
      segs.push({ x1: p4.x, y1: p4.y, x2: p1.x, y2: p1.y });
    }
  }
  return segs;
}

export function isPointInObjectArea(
  wx: number,
  wy: number,
  o: Partial<SyncMapObject> | null | undefined,
  getStampDims: StampDimsResolver = DEFAULT_STAMP_DIMS_RESOLVER,
  gridSize = DEFAULT_GRID_SIZE,
): boolean {
  if (!o) return false;
  const r = o as Record<string, unknown>;
  if (o.type === 'rect') {
    const ox = Number(r.x) || 0;
    const oy = Number(r.y) || 0;
    const ow = Number(r.w) || 0;
    const oh = Number(r.h) || 0;
    const x = ow >= 0 ? ox : ox + ow;
    const y = oh >= 0 ? oy : oy + oh;
    return wx >= x && wx <= x + Math.abs(ow) && wy >= y && wy <= y + Math.abs(oh);
  }
  if (o.type === 'circle') {
    const ox = Number(r.x) || 0;
    const oy = Number(r.y) || 0;
    const rad = Number(r.r) || 0;
    return Math.hypot(wx - ox, wy - oy) <= rad;
  }
  if (o.type === 'freehand' && r.fill && Array.isArray(r.points) && r.points.length >= 3) {
    return pointInPolygon(wx, wy, r.points as Point2D[]);
  }
  if (o.type === 'stamp') {
    const ox = Number(r.x) || 0;
    const oy = Number(r.y) || 0;
    const info = getStampDims(typeof r.stamp === 'string' ? r.stamp : undefined);
    return Math.hypot(wx - ox, wy - oy) <= Math.max(info.w, info.h) * gridSize * 0.45;
  }
  return false;
}

export interface RouteObstacleCache {
  wallObjs: SyncMapObject[];
  closedDoorSegs: Segment2D[];
  blockedTerrainObjs: SyncMapObject[];
  difficultTerrainObjs: SyncMapObject[];
}

export function buildRouteObstacles(
  objects: ReadonlyArray<SyncMapObject> | undefined,
  getStampDims: StampDimsResolver = DEFAULT_STAMP_DIMS_RESOLVER,
  gridSize = DEFAULT_GRID_SIZE,
): RouteObstacleCache {
  const wallObjs: SyncMapObject[] = [];
  const closedDoorSegs: Segment2D[] = [];
  const blockedTerrainObjs: SyncMapObject[] = [];
  const difficultTerrainObjs: SyncMapObject[] = [];

  if (!Array.isArray(objects)) {
    return { wallObjs, closedDoorSegs, blockedTerrainObjs, difficultTerrainObjs };
  }

  for (const o of objects) {
    if (!o) continue;
    if (o.layer === 'walls') {
      wallObjs.push(o);
    }
    if (isDoorObject(o) && !o.doorOpen) {
      const segs = getObjectOpaqueSegments(o, getStampDims, gridSize);
      for (const s of segs) closedDoorSegs.push(s);
    }
    if (o.obstacleMode === 'blocked') {
      blockedTerrainObjs.push(o);
    } else if (o.obstacleMode === 'difficult' || o.difficult || (o.layer === 'terrain' && o.terrain === 'difficult')) {
      difficultTerrainObjs.push(o);
    }
  }

  return { wallObjs, closedDoorSegs, blockedTerrainObjs, difficultTerrainObjs };
}

function isSegmentBlockedByWallObjs(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  wallObjs: ReadonlyArray<SyncMapObject>,
): boolean {
  for (const o of wallObjs) {
    const r = o as Record<string, unknown>;
    if (o.type === 'line') {
      if (segmentsIntersect(ax, ay, bx, by, Number(r.x1) || 0, Number(r.y1) || 0, Number(r.x2) || 0, Number(r.y2) || 0)) {
        return true;
      }
    } else if (o.type === 'rect' && r.fill) {
      const ox = Number(r.x) || 0;
      const oy = Number(r.y) || 0;
      const ow = Number(r.w) || 0;
      const oh = Number(r.h) || 0;
      const minX = Math.min(ox, ox + ow);
      const maxX = Math.max(ox, ox + ow);
      const minY = Math.min(oy, oy + oh);
      const maxY = Math.max(oy, oy + oh);
      if (bx >= minX && bx <= maxX && by >= minY && by <= maxY) return true;
      if (
        segmentsIntersect(ax, ay, bx, by, minX, minY, maxX, minY) ||
        segmentsIntersect(ax, ay, bx, by, maxX, minY, maxX, maxY) ||
        segmentsIntersect(ax, ay, bx, by, maxX, maxY, minX, maxY) ||
        segmentsIntersect(ax, ay, bx, by, minX, maxY, minX, minY)
      ) {
        return true;
      }
    } else if (o.type === 'circle' && r.fill) {
      const ox = Number(r.x) || 0;
      const oy = Number(r.y) || 0;
      const rad = Math.max(2, Number(r.r) || 0);
      if (Math.hypot(bx - ox, by - oy) <= rad) return true;
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 0 ? clampNumber(((ox - ax) * dx + (oy - ay) * dy) / lenSq, 0, 1) : 0;
      const px = ax + t * dx;
      const py = ay + t * dy;
      if (Math.hypot(ox - px, oy - py) < rad) return true;
    }
  }
  return false;
}

function isOpposingRole(tokA: Partial<SyncFicha> | null | undefined, tokB: Partial<SyncFicha> | null | undefined): boolean {
  if (!tokA || !tokB) return false;
  const aPlayer = tokA.role === 'player' || !tokA.role;
  const bPlayer = tokB.role === 'player' || !tokB.role;
  return aPlayer !== bPlayer;
}

export interface RouteStepDetail {
  col: number;
  row: number;
  diag: boolean;
  difficult: boolean;
  enemyPass: boolean;
  allyPass: boolean;
  blocked: boolean;
  wallBlocked: boolean;
  doorBlocked: boolean;
  cost: number;
  cumFeet: number;
}

export interface RouteCalculationResult {
  totalFeet: number;
  straightCount: number;
  diagCount: number;
  difficultCount: number;
  blockedCount: number;
  wallBlockedCount: number;
  closedDoorBlockedCount: number;
  enemyPassCount: number;
  allyPassCount: number;
  passedEnemyNames: string[];
  occupiedEnd: boolean;
  steps: RouteStepDetail[];
  squares: number;
}

export interface CalculateRouteOptions {
  objects?: ReadonlyArray<SyncMapObject>;
  tokens?: ReadonlyArray<SyncFicha>;
  obstacles?: RouteObstacleCache;
  getStampDims?: StampDimsResolver;
  gridSize?: number;
  isPlayerMode?: boolean;
  viewerPlayerId?: string;
  viewerFichaId?: string;
}

export function calculateRoute(
  waypoints: ReadonlyArray<GridPoint>,
  tokSize = 1,
  movingTok: Partial<SyncFicha> | null = null,
  options: CalculateRouteOptions = {},
): RouteCalculationResult {
  const gridSize = options.gridSize ?? DEFAULT_GRID_SIZE;
  const getStampDims = options.getStampDims ?? DEFAULT_STAMP_DIMS_RESOLVER;
  const obstacles = options.obstacles ?? buildRouteObstacles(options.objects, getStampDims, gridSize);
  const allTokens = Array.isArray(options.tokens) ? options.tokens : [];
  const isPlayerMode = Boolean(options.isPlayerMode);

  // Filter eligible tokens once before stepping
  const candidateTokens: SyncFicha[] = [];
  if (movingTok && allTokens.length) {
    for (const other of allTokens) {
      if (!other || other.id === movingTok.id) continue;
      if (isPlayerMode && !isFichaVisibleToPlayer(other, options.viewerPlayerId, options.viewerFichaId)) continue;
      candidateTokens.push(other);
    }
  }

  const getOccupants = (col: number, row: number): SyncFicha[] => {
    if (!candidateTokens.length) return [];
    const s = Math.max(1, Number(tokSize) || 1);
    const out: SyncFicha[] = [];
    for (const other of candidateTokens) {
      const oc = Number(other.col) || 0;
      const or = Number(other.row) || 0;
      const os = Math.max(1, Number(other.size) || 1);
      if (col < oc + os && col + s > oc && row < or + os && row + s > or) {
        out.push(other);
      }
    }
    return out;
  };

  let diagCount = 0;
  let straightCount = 0;
  let difficultCount = 0;
  let blockedCount = 0;
  let wallBlockedCount = 0;
  let closedDoorBlockedCount = 0;
  let enemyPassCount = 0;
  let allyPassCount = 0;
  const passedEnemyNames: string[] = [];
  const seenEnemies = new Set<string>();
  let totalFeet = 0;
  const steps: RouteStepDetail[] = [];
  const half = (Math.max(1, Number(tokSize) || 1) * gridSize) / 2;

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const seg = buildSegmentSteps(a.col, a.row, b.col, b.row);
    let prevCol = a.col;
    let prevRow = a.row;

    for (const st of seg) {
      let cost = 5;
      if (st.diag) diagCount++;
      else straightCount++;

      const ax = prevCol * gridSize + half;
      const ay = prevRow * gridSize + half;
      const bx = st.col * gridSize + half;
      const by = st.row * gridSize + half;

      const wallBlocked = obstacles.wallObjs.length > 0 && isSegmentBlockedByWallObjs(ax, ay, bx, by, obstacles.wallObjs);
      if (wallBlocked) wallBlockedCount++;

      let doorBlocked = false;
      if (!wallBlocked && obstacles.closedDoorSegs.length > 0) {
        for (const ds of obstacles.closedDoorSegs) {
          if (segmentsIntersect(ax, ay, bx, by, ds.x1, ds.y1, ds.x2, ds.y2)) {
            doorBlocked = true;
            break;
          }
        }
      }
      if (doorBlocked) closedDoorBlockedCount++;

      const cx = st.col * gridSize + gridSize / 2;
      const cy = st.row * gridSize + gridSize / 2;
      let terrainBlocked = false;
      if (!wallBlocked && !doorBlocked && obstacles.blockedTerrainObjs.length > 0) {
        for (const bo of obstacles.blockedTerrainObjs) {
          if (isPointInObjectArea(cx, cy, bo, getStampDims, gridSize)) {
            terrainBlocked = true;
            break;
          }
        }
      }

      const blocked = wallBlocked || doorBlocked || terrainBlocked;
      if (blocked) blockedCount++;

      let enemyPass = false;
      let allyPass = false;
      if (movingTok) {
        const occs = getOccupants(st.col, st.row);
        for (const oc of occs) {
          if (isOpposingRole(movingTok, oc)) {
            enemyPass = true;
            if (oc.id && !seenEnemies.has(oc.id)) {
              seenEnemies.add(oc.id);
              passedEnemyNames.push(oc.name || 'Enemigo');
            }
          } else {
            allyPass = true;
          }
        }
      }

      if (enemyPass) {
        enemyPassCount++;
        cost *= 2;
      } else if (allyPass) {
        allyPassCount++;
      }

      let difficult = false;
      if (!blocked && !enemyPass && obstacles.difficultTerrainObjs.length > 0) {
        for (const df of obstacles.difficultTerrainObjs) {
          if (isPointInObjectArea(cx, cy, df, getStampDims, gridSize)) {
            difficult = true;
            break;
          }
        }
      }
      if (difficult) {
        cost *= 2;
        difficultCount++;
      }

      totalFeet += cost;
      steps.push({
        col: st.col,
        row: st.row,
        diag: st.diag,
        difficult,
        enemyPass,
        allyPass,
        blocked,
        wallBlocked,
        doorBlocked,
        cost,
        cumFeet: totalFeet,
      });

      prevCol = st.col;
      prevRow = st.row;
    }
  }

  const lastWp = waypoints[waypoints.length - 1];
  const occupiedEnd = Boolean(movingTok && lastWp && getOccupants(lastWp.col, lastWp.row).length > 0);
  return {
    totalFeet,
    straightCount,
    diagCount,
    difficultCount,
    blockedCount,
    wallBlockedCount,
    closedDoorBlockedCount,
    enemyPassCount,
    allyPassCount,
    passedEnemyNames,
    occupiedEnd,
    steps,
    squares: steps.length,
  };
}

function raySegmentDist(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-7) return Infinity;
  const qpx = x1 - ox;
  const qpy = y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t >= 0 && u >= 0 && u <= 1) return t;
  return Infinity;
}

export function computeVisibilityPolygon(
  ox: number,
  oy: number,
  radiusPx: number,
  objects: ReadonlyArray<SyncMapObject> | undefined,
  getStampDims: StampDimsResolver = DEFAULT_STAMP_DIMS_RESOLVER,
  getObjectBoundsFn?: (o: SyncMapObject) => { x: number; y: number; w: number; h: number } | null,
  rayCount = 96,
  gridSize = DEFAULT_GRID_SIZE,
): Point2D[] {
  const segs: Segment2D[] = [];
  const rPad = radiusPx + gridSize * 2;
  for (const o of objects || []) {
    if (!isVisionBlockerObject(o)) continue;
    if (o.type === 'circle' && (o as Record<string, unknown>).fill) continue;
    const b = getObjectBoundsFn ? getObjectBoundsFn(o) : null;
    if (b && (b.x > ox + rPad || b.x + b.w < ox - rPad || b.y > oy + rPad || b.y + b.h < oy - rPad)) continue;
    for (const s of getObjectOpaqueSegments(o, getStampDims, gridSize)) segs.push(s);
  }
  const pts: Point2D[] = [];
  for (let i = 0; i < rayCount; i++) {
    const ang = (i / rayCount) * Math.PI * 2;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let best = radiusPx;
    for (let j = 0; j < segs.length; j++) {
      const s = segs[j];
      const d = raySegmentDist(ox, oy, dx, dy, s.x1, s.y1, s.x2, s.y2);
      if (d < best) best = d;
    }
    pts.push({ x: ox + dx * best, y: oy + dy * best });
  }
  return pts;
}

export function hasLineOfSight(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  objects: ReadonlyArray<SyncMapObject> | undefined,
  getStampDims: StampDimsResolver = DEFAULT_STAMP_DIMS_RESOLVER,
  gridSize = DEFAULT_GRID_SIZE,
): boolean {
  for (const o of objects || []) {
    if (!isVisionBlockerObject(o)) continue;
    for (const s of getObjectOpaqueSegments(o, getStampDims, gridSize)) {
      if (segmentsIntersect(ax, ay, bx, by, s.x1, s.y1, s.x2, s.y2)) return false;
    }
  }
  return true;
}
