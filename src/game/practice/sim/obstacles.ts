// Browser-side adapter exposing the same API as the server's obstacles.ts,
// backed by the client arena layout (which the server's colliders are generated from).
import {
  ARENA_COLLIDERS,
  ARENA_SPAWN_POINTS,
  BOUNDARY_LIMIT,
  EYE_HEIGHT,
  isRayBlockedByColliders,
  isSpawnPositionSafe,
  SpawnPoint,
} from "../../arena/ArenaLayout";

export { ARENA_SPAWN_POINTS, BOUNDARY_LIMIT, EYE_HEIGHT, isRayBlockedByColliders };
export const OBSTACLES = ARENA_COLLIDERS;

export function getSafeSpawnPoint(avoid: { x: number; z: number }[] = []): SpawnPoint {
  const safe = ARENA_SPAWN_POINTS.filter((p) => isSpawnPositionSafe(p.x, p.z, 1.2));
  const pool = safe.length > 0 ? safe : ARENA_SPAWN_POINTS;
  if (avoid.length === 0) return pool[Math.floor(Math.random() * pool.length)];
  const scored = pool
    .map((p) => ({ p, score: Math.min(...avoid.map((a) => Math.hypot(p.x - a.x, p.z - a.z))) }))
    .sort((a, b) => b.score - a.score);
  const top = scored.slice(0, Math.min(3, scored.length));
  return top[Math.floor(Math.random() * top.length)].p;
}
