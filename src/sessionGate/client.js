import { supabase } from "../lib/supabase";
export const authClient = supabase;
export const APP_LABEL = "Dialpad 移行管理";
export const KEY_PREFIX = "dm";
export function onSession(callback) {
  const { data } = authClient.auth.onAuthStateChange((_event, session) => callback(session));
  return () => data.subscription.unsubscribe();
}
export async function signOutHere() {
  await authClient.auth.signOut({ scope: "local" });
}
