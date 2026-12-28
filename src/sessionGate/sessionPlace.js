import { authClient } from "./client";
export const IDLE_LIMIT_MS = 2 * 60 * 60 * 1e3;
const PLACE_TIMEOUT_MS = 5e3;
export async function fetchSessionPlace() {
  try {
    const { data, error } = await authClient.rpc("auth_session_place").abortSignal(AbortSignal.timeout(PLACE_TIMEOUT_MS));
    if (error) return null;
    const place = data;
    return place === "inside" || place === "outside" || place === "moved" ? place : null;
  } catch {
    return null;
  }
}
export function expireReason(place, idleMs) {
  if (place === "moved") return "moved";
  if (place === "outside" && idleMs >= IDLE_LIMIT_MS) return "idle";
  return null;
}
