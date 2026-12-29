import { isAuthApiError } from "@supabase/supabase-js";
import { APP_LABEL, authClient as supabase } from "./client";
const STAFF_EMAIL_DOMAINS = ["fts.co.jp"];
function readClaims(accessToken) {
  try {
    const payload = accessToken.split(".")[1] ?? "";
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json);
  } catch {
    return {};
  }
}
export function tokenIsAal2(accessToken) {
  return accessToken != null && readClaims(accessToken).aal === "aal2";
}
export function sessionPassesMfa(session) {
  const claims = readClaims(session.access_token);
  if (claims.aal === "aal2") return true;
  // Microsoft か、パスワード（残っているアプリだけ）。社外ならどちらも useSessionGuard が6桁コードを求める
  const viaStaffLogin = (claims.amr ?? []).some(m => m.method === 'oauth' || m.method === 'password')
  const domain = (claims.email ?? "").split("@")[1]?.toLowerCase() ?? "";
  return viaStaffLogin && STAFF_EMAIL_DOMAINS.includes(domain);
}
export async function findVerifiedTotp() {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return data.totp[0] ?? null;
}
export const TOTP_ISSUER = "FTS Apps";
export async function enrollTotp() {
  const { data: list, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) throw listError;
  for (const f of list.all) {
    if (f.factor_type === "totp" && f.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: TOTP_ISSUER,
    friendlyName: `${APP_LABEL} ${(/* @__PURE__ */ new Date()).toISOString()}`
  });
  if (error) throw error;
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}
export function isWrongCode(e) {
  return isAuthApiError(e) && (e.code === "mfa_verification_failed" || e.code === "mfa_challenge_expired");
}
export async function verifyTotp(factorId, code) {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw error;
}
