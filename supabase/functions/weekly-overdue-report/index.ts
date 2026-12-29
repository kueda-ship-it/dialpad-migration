import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { refuseStatus } from "./guard.ts";

const CARRIER_LABELS: Record<string, string> = {
    "Softbank": "ソフトバンク",
    "NTT": "NTT",
    "": "キャリア未設定",
};
const CARRIER_ORDER = ["Softbank", "NTT", ""];

Deno.serve(async (req: Request) => {
    // 定期実行（pg_cron）だけが呼ぶ
    const refused = await refuseStatus(req, {
        url: Deno.env.get("SUPABASE_URL") ?? "",
        serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
        allowUser: false,
    });
    if (refused) return new Response(JSON.stringify({ error: "unauthorized" }), { status: refused });

    const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // アプリの「1ヶ月超過」フィルタと同一条件:
    // 対応済 + 対応日から1ヶ月経過 + 電話未休止
    const { data, error } = await supabase
        .from("projects")
        .select("unit_id, name, phone_number, support_date, carrier, hikari_collab")
        .eq("status", "対応済")
        .is("line_suspended_date", null)
        .not("support_date", "is", null);

    if (error) {
        return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    }

    const now = new Date();
    const overdue = (data ?? [])
        .filter((p) => {
            const deadline = new Date(p.support_date);
            deadline.setMonth(deadline.getMonth() + 1);
            return now >= deadline;
        })
        .sort((a, b) => a.support_date.localeCompare(b.support_date));

    const to = (Deno.env.get("REPORT_TO") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const apiKey = Deno.env.get("RESEND_API_KEY");
    if (!apiKey || to.length === 0) {
        return new Response(
            JSON.stringify({ error: "RESEND_API_KEY / REPORT_TO が未設定です", overdue_count: overdue.length }),
            { status: 500 },
        );
    }

    const dateStr = now.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo" });
    const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const groups = CARRIER_ORDER
        .map((key) => ({
            key,
            label: CARRIER_LABELS[key],
            items: overdue.filter((p) => (p.carrier ?? "") === key),
        }))
        .filter((g) => g.items.length > 0);

    const hikariCount = overdue.filter((p) => p.hikari_collab).length;
    const summary = groups.map((g) => `${g.label}: ${g.items.length}件`).join(" / ")
        + `（うち光コラボ: ${hikariCount}件）`;

    const sections = groups.map((g) => {
        const rows = g.items
            .map((p) =>
                `<tr><td>${esc(p.unit_id)}</td><td>${esc(p.name)}</td><td>${esc(p.phone_number)}</td><td>${esc(p.support_date)}</td><td style="text-align:center">${
                    p.hikari_collab ? '<b style="color:#0284c7">○</b>' : "―"
                }</td></tr>`
            )
            .join("");
        return `<h3 style="margin:16px 0 6px">${esc(g.label)}（${g.items.length}件）</h3>
<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;font-size:13px">
<tr style="background:#f0f0f0"><th>号機</th><th>物件名</th><th>電話番号</th><th>対応日</th><th>光コラボ</th></tr>${rows}</table>`;
    }).join("");

    const html = overdue.length === 0
        ? `<p>現在、1ヶ月超過（対応済・未休止）の物件はありません。</p>`
        : `<p>対応日から1ヶ月以上経過し、電話回線が未休止の物件は <b>${overdue.length}件</b> です。<br>内訳 — ${esc(summary)}</p>
${sections}
<p><a href="https://dialpad-migration.vercel.app">Dialpad Migration Manager</a>（PROJECTS → LINE: 1ヶ月超過）</p>`;

    // CSV添付（Excel向け BOM 付き UTF-8）
    const csvLines = [
        "号機,物件名,電話番号,対応日,キャリア,光コラボ",
        ...overdue.map((p) =>
            [p.unit_id, p.name, p.phone_number, p.support_date, CARRIER_LABELS[p.carrier ?? ""] ?? p.carrier, p.hikari_collab ? "光コラボ" : ""]
                .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
                .join(",")
        ),
    ];
    const csvBytes = new TextEncoder().encode("\uFEFF" + csvLines.join("\r\n"));
    let csvB64 = "";
    for (let i = 0; i < csvBytes.length; i += 0x8000) {
        csvB64 += String.fromCharCode(...csvBytes.subarray(i, i + 0x8000));
    }
    csvB64 = btoa(csvB64);
    const ymd = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).replace(/-/g, "");

    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            from: Deno.env.get("REPORT_FROM") ?? "Dialpad Migration <onboarding@resend.dev>",
            to,
            subject: `【Dialpad移行】1ヶ月超過 ${overdue.length}件 (${dateStr})`,
            html,
            attachments: overdue.length > 0
                ? [{ filename: `overdue_${ymd}.csv`, content: csvB64 }]
                : undefined,
        }),
    });
    const resendBody = await res.text();

    return new Response(
        JSON.stringify({ sent: res.ok, overdue_count: overdue.length, hikari_count: hikariCount, resend: resendBody }),
        { status: res.ok ? 200 : 500, headers: { "Content-Type": "application/json" } },
    );
});
