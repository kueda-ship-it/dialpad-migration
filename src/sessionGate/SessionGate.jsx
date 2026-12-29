// アプリ全体の門番（社外では6桁コードを求め、2時間操作が無いとログアウトする）。
// 原本: construction-chart src/components/SessionGate.tsx と、ほかのアプリの src/sessionGate/（型を外しただけの同じもの）
import { useCallback, useEffect, useRef, useState } from "react";
import { onSession, signOutHere } from "./client";
import { sessionPassesMfa, tokenIsAal2 } from "./mfa";
import { clearActivityClock, SESSION_EXPIRED_FLAG, useSessionGuard } from "./useSessionGuard";
import MfaScreen from "./MfaScreen";
import "./sessionGate.css";
const NOTICE = {
  idle: "社外で2時間操作が無かったため、ログアウトしました。もう一度ログインしてください。",
  moved: "社外での利用に切り替わったため、もう一度ログインしてください。"
};
function takeNotice() {
  try {
    const reason = window.sessionStorage.getItem(SESSION_EXPIRED_FLAG);
    window.sessionStorage.removeItem(SESSION_EXPIRED_FLAG);
    return NOTICE[reason ?? ""] ?? null;
  } catch {
    return null;
  }
}
const AUTH_WAIT_MS = 5e3;
export default function SessionGate({ children }) {
  const [phase, setPhase] = useState("loading");
  const [passed, setPassed] = useState(false);
  const [notice, setNotice] = useState(null);
  const codeRequired = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setPhase((p) => p === "loading" ? "signedOut" : p), AUTH_WAIT_MS);
    const unsubscribe = onSession((session) => {
      window.clearTimeout(timer);
      if (!session) {
        clearActivityClock();
        codeRequired.current = false;
        setPassed(false);
        const text = takeNotice();
        if (text) setNotice(text);
        setPhase("signedOut");
        return;
      }
      setNotice(null);
      const aal2 = tokenIsAal2(session.access_token);
      setPassed(aal2);
      setPhase(!sessionPassesMfa(session) || codeRequired.current && !aal2 ? "mfa" : "in");
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);
  const needCode = useCallback(() => {
    codeRequired.current = true;
    setPhase("mfa");
  }, []);
  const expire = useCallback(() => {
    clearActivityClock();
    void signOutHere().catch(() => {
    });
  }, []);
  const checking = useSessionGuard(phase === "in", passed, needCode, expire);
  if (phase === "mfa") return <MfaScreen />;
  if (phase === "loading" || checking) {
    return <div className="sg-overlay">
        <span className="sg-spinner" role="status" aria-label="読み込み中" />
      </div>;
  }
  return <>
      {children}
      {phase === "signedOut" && notice && <div className="sg-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="sg-link" onClick={() => setNotice(null)}>閉じる</button>
        </div>}
    </>;
}
