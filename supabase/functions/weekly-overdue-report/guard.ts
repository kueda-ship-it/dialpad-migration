// 呼び出し元の確認。verify_jwt=true でも公開キー（anon）は通るため、関数の中で確かめる。
//   定期実行（pg_cron）: 見出し x-cron-key の合言葉を、DB の edge_cron_key_ok（service_role だけが実行できる）で照合する
//   画面: ログインした人の access token を auth に渡して本人か確かめる（allowUser が true のときだけ）

export interface GuardOptions { url: string; serviceKey: string; allowUser: boolean }

/** 通してよければ null、断るときは返す HTTP ステータス（401 = 本人と確かめられない、503 = 確かめる先が動いていない） */
export async function refuseStatus(req: Request, { url, serviceKey, allowUser }: GuardOptions): Promise<401 | 503 | null> {
  try {
    const cronKey = req.headers.get('x-cron-key')
    if (cronKey) {
      const res = await fetch(`${url}/rest/v1/rpc/edge_cron_key_ok`, {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_key: cronKey }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) return 503
      return (await res.json()) === true ? null : 401
    }
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!allowUser || !token) return 401
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status >= 500) return 503
    if (!res.ok) return 401
    const user = await res.json() as { id?: string }
    return user?.id ? null : 401
  } catch {
    return 503
  }
}
