export const CSV_HEADERS = ['号機ID', '物件名', '住所', '電話番号', 'ステータス', 'メンテ月', '対応日', 'マスタ更新', 'ロッカータイプ', '備考', '電話休止日', '現地対応'];

const REQUIRED_HEADER_COUNT = 10;
const STATUSES = ['対応済', '対応予定', '未対応', 'リスケ'];
// 置換文字（文字化け）と制御文字。タブ・改行は許可
// eslint-disable-next-line no-control-regex
const BAD_CHARS =/[�\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const startsWith = (bytes, sig) => sig.every((b, i) => bytes[i] === b);

const BINARY_SIGNATURES = [
    { sig: [0x50, 0x4B, 0x03, 0x04], label: 'Excelブック（.xlsx）などの圧縮ファイル' },
    { sig: [0xD0, 0xCF, 0x11, 0xE0], label: '古いExcel（.xls）または保護（暗号化）されたファイル' },
    { sig: [0x25, 0x50, 0x44, 0x46], label: 'PDF' },
];

export class CsvImportError extends Error {}

export const decodeCsvBytes = (buffer) => {
    const bytes = new Uint8Array(buffer);
    if (!bytes.length) throw new CsvImportError('ファイルが空です。');

    for (const { sig, label } of BINARY_SIGNATURES) {
        if (startsWith(bytes, sig)) {
            throw new CsvImportError(`このファイルはCSVではありません（${label}）。\nExcelで開き「名前を付けて保存」→「CSV UTF-8（コンマ区切り）」で保存し直してください。`);
        }
    }
    const head = bytes.subarray(0, Math.min(bytes.length, 8192));
    if (head.includes(0x00)) {
        throw new CsvImportError('このファイルはCSVではありません（テキストでないデータが含まれています）。\nExcelで「CSV UTF-8（コンマ区切り）」で保存し直してください。');
    }

    const hasBom = startsWith(bytes, [0xEF, 0xBB, 0xBF]);
    try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(hasBom ? bytes.subarray(3) : bytes), encoding: 'UTF-8' };
    } catch {
        // Excel の「CSV（コンマ区切り）」は Shift_JIS で保存される
    }
    try {
        return { text: new TextDecoder('shift_jis', { fatal: true }).decode(bytes), encoding: 'Shift_JIS' };
    } catch {
        throw new CsvImportError('文字コードを判別できませんでした（UTF-8・Shift_JIS のどちらでもありません）。\nExcelで「CSV UTF-8（コンマ区切り）」で保存し直してください。');
    }
};

export const parseCsvText = (text) => {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { cell += '"'; i++; }
                else inQuotes = false;
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(cell); cell = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); cell = '';
            if (row.length > 1 || row[0] !== '') rows.push(row);
            row = [];
        } else {
            cell += ch;
        }
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
};

export const checkHeader = (header) => {
    const cells = header.map(c => (c ?? '').trim());
    const mismatch = CSV_HEADERS.slice(0, REQUIRED_HEADER_COUNT).findIndex((h, i) => cells[i] !== h);
    if (mismatch !== -1) {
        throw new CsvImportError(
            `1行目の見出しがこのアプリのCSV形式と違います（${mismatch + 1}列目: 「${cells[mismatch] ?? ''}」、正しくは「${CSV_HEADERS[mismatch]}」）。\n` +
            '一覧の「CSV」ボタンで出力したファイルを編集して取り込んでください。'
        );
    }
    return cells.length;
};

const normalizeDate = (v) => {
    const m = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    if (y < 2000 || y > 2100) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const parseFlag = (v, trueWords, falseWords) => {
    if (v === '' ) return { ok: true, value: false };
    if (trueWords.includes(v)) return { ok: true, value: true };
    if (falseWords.includes(v)) return { ok: true, value: false };
    return { ok: false };
};

export const validateRow = (cols, headerLength) => {
    const errors = [];
    if (cols.length !== headerLength) errors.push(`列の数が見出しと違います（${cols.length}列 / 見出し${headerLength}列）`);
    const badIdx = cols.findIndex(c => BAD_CHARS.test(c));
    if (badIdx !== -1) errors.push(`${CSV_HEADERS[badIdx] ?? `${badIdx + 1}列目`}に読めない文字があります`);

    const get = (i) => cols[i] ?? '';
    const unit_id = get(0);
    if (!/^\d{3,10}$/.test(unit_id)) errors.push('号機IDは数字だけで入れてください');
    const name = get(1);
    if (!name) errors.push('物件名が空です');
    if (name.length > 200) errors.push('物件名が長すぎます');

    const statusRaw = get(4);
    if (statusRaw && !STATUSES.includes(statusRaw)) errors.push(`ステータス「${statusRaw}」は使えません（${STATUSES.join('・')}）`);

    const month = get(5);
    if (month) {
        const parts = month.split(',').map(s => s.trim());
        if (!parts.every(p => /^\d{1,2}$/.test(p) && Number(p) >= 1 && Number(p) <= 12)) errors.push(`メンテ月「${month}」は1〜12の数字で入れてください`);
    }

    const dateCol = (i, label) => {
        const v = get(i);
        if (!v) return '';
        const d = normalizeDate(v);
        if (!d) errors.push(`${label}「${v}」は日付として読めません（例: 2026-12-07）`);
        return d || '';
    };
    const support_date = dateCol(6, '対応日');
    const line_suspended_date = dateCol(10, '電話休止日');

    const master = parseFlag(get(7), ['完了', 'true', 'TRUE'], ['未完了', 'false', 'FALSE']);
    if (!master.ok) errors.push(`マスタ更新「${get(7)}」は「完了」か「未完了」で入れてください`);
    const onsite = parseFlag(get(11), ['現地なし', 'true', 'TRUE'], ['現地あり', 'false', 'FALSE']);
    if (!onsite.ok) errors.push(`現地対応「${get(11)}」は「現地あり」か「現地なし」で入れてください`);

    return {
        errors,
        data: {
            unit_id,
            name,
            address: get(2),
            phone: get(3),
            status: statusRaw || '未対応',
            maintenance_month: month,
            support_date,
            master_update_done: master.value ?? false,
            locker_type: get(8),
            notes: get(9),
            line_suspended_date,
            no_onsite: onsite.value ?? false,
        },
    };
};

export const readProjectsCsv = async (file) => {
    const { text, encoding } = decodeCsvBytes(await file.arrayBuffer());
    if (BAD_CHARS.test(text.replace(/[\r\n\t]/g, ''))) {
        throw new CsvImportError('ファイルの中に読めない文字が含まれています（文字化けの可能性）。\nExcelで「CSV UTF-8（コンマ区切り）」で保存し直してください。');
    }
    const rows = parseCsvText(text);
    if (rows.length < 2) throw new CsvImportError('データ行がありません。');
    const headerLength = checkHeader(rows[0]);
    const seen = new Map();
    const parsed = [];
    for (let i = 1; i < rows.length; i++) {
        const cols = rows[i].map(c => (c ?? '').trim());
        if (cols.every(c => c === '')) continue;
        const { errors, data } = validateRow(cols, headerLength);
        if (data.unit_id && seen.has(data.unit_id)) errors.push(`号機IDが${seen.get(data.unit_id)}行目と重複しています`);
        else if (data.unit_id) seen.set(data.unit_id, i + 1);
        parsed.push({ line: i + 1, cols, errors, ...data });
    }
    if (!parsed.length) throw new CsvImportError('データ行がありません。');
    return { encoding, rows: parsed };
};
