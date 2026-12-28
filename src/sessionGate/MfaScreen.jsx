import { useEffect, useRef, useState } from "react";
import { signOutHere } from "./client";
import { enrollTotp, findVerifiedTotp, isWrongCode, verifyTotp } from "./mfa";
const errorMessage = (e) => e instanceof Error ? e.message : String(e);
export default function MfaScreen() {
  const [step, setStep] = useState({ kind: "loading" });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        const factor = await findVerifiedTotp();
        if (factor) {
          setStep({ kind: "verify", factorId: factor.id });
        } else {
          setStep({ kind: "enroll", ...await enrollTotp() });
        }
      } catch (e) {
        setStep({ kind: "failed", text: errorMessage(e) });
      }
    })();
  }, []);
  return <div className="sg-overlay">
      <MfaCard step={step} onVerify={verifyTotp} onSignOut={() => void signOutHere()} />
    </div>;
}
export function MfaCard({
  step,
  onVerify,
  onSignOut
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (step.kind !== "enroll" && step.kind !== "verify") return;
    setBusy(true);
    setError(null);
    try {
      await onVerify(step.factorId, code);
    } catch (e2) {
      if (isWrongCode(e2)) {
        setError("コードが違うか、時間切れです。アプリに表示されている最新の6桁を入れてください。");
        setCode("");
      } else {
        setError(`確認できませんでした。もう一度お試しください。（${errorMessage(e2)}）`);
      }
    } finally {
      setBusy(false);
    }
  };
  return <div className="sg-card">
      <h1>2段階認証</h1>

      {step.kind === "loading" && <span className="sg-spinner" role="status" aria-label="確認中" />}

      {step.kind === "failed" && <p style={{ color: "var(--sg-danger)" }}>
          2段階認証の準備ができませんでした。いったんログアウトして、やり直してください。（{step.text}）
        </p>}

      {step.kind === "enroll" && <>
          <p>
            はじめに、スマートフォンの認証アプリ（Microsoft Authenticator、Google 認証システムなど）でこの QR コードを読み取ってください。
          </p>
          <img className="sg-qr mfa-qr" src={step.qrCode} alt="認証アプリ登録用の QR コード" />
          <details className="sg-secret">
            <summary>QR コードを読み取れないとき</summary>
            <p>アプリで「キーを手入力」を選び、次の文字列を入れてください。</p>
            <code className="sg-key">{step.secret}</code>
          </details>
        </>}

      {step.kind === "verify" && <p>認証アプリに表示されている6桁のコードを入れてください。</p>}

      {(step.kind === "enroll" || step.kind === "verify") && <form className="sg-form" onSubmit={submit}>
          <input
    className="sg-code mfa-code"
    inputMode="numeric"
    autoComplete="one-time-code"
    pattern="\d{6}"
    required
    placeholder="6桁のコード"
    value={code}
    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
  />
          <button type="submit" className="sg-btn" disabled={busy || code.length !== 6}>
            {busy && <span className="sg-spinner sg-spinner-small" role="status" aria-label="確認中" />}
            {step.kind === "enroll" ? "登録してログイン" : "ログイン"}
          </button>
        </form>}

      {error && <p style={{ color: "var(--sg-danger)" }}>{error}</p>}

      <p className="sg-note">スマートフォンを替えた・なくした場合は、管理者に登録の解除を頼んでください。</p>
      <button type="button" className="sg-link" onClick={onSignOut}>
        ログアウト
      </button>
    </div>;
}
