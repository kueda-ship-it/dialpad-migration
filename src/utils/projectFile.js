/* 物件一覧の出力（CSV / Excel）と取込（CSV / Excel）の読み込み・検証 */

/* ─── 回線区分 ─────────────────────────────────────────────────────────── */
// フルタイム光 = 光コラボ（hikari_collab）、光単独 = NTT 直契約の光回線。アナログは事業者に関係なくまとめる
export const LINE_CATEGORIES = ['フルタイム光', '光単独', 'ソフトバンク', 'アナログ', '未登録'];
export const LINE_CATEGORY_CHOICES = LINE_CATEGORIES.filter(c => c !== '未登録');
const isAnalog = (p) => (p.line_type || '').includes('アナログ');
export const lineCategoryOf = (p) => {
    if (p.hikari_collab) return 'フルタイム光';
    if (isAnalog(p)) return 'アナログ';
    if (p.carrier === 'NTT') return '光単独';
    if (p.carrier === 'Softbank') return 'ソフトバンク';
    return '未登録';
};

// 区分を選び直したときに DB の hikari_collab / carrier / line_type をどう書くか。
// base は編集前の物件。元と同じ区分に戻したときは元の値をそのまま使う
export const lineFieldsFor = (category, base) => {
    const original = { hikari_collab: !!base.hikari_collab, carrier: base.carrier ?? null, line_type: base.line_type || '' };
    if (category === lineCategoryOf(base)) return original;
    const digitalType = isAnalog(base) ? 'Ethernet' : original.line_type;
    switch (category) {
        case 'フルタイム光': return { hikari_collab: true, carrier: 'NTT', line_type: digitalType };
        case '光単独': return { hikari_collab: false, carrier: 'NTT', line_type: digitalType };
        case 'ソフトバンク': return { hikari_collab: false, carrier: 'Softbank', line_type: digitalType };
        case 'アナログ': return base.carrier === 'Softbank'
            ? { hikari_collab: false, carrier: 'Softbank', line_type: 'おとくライン(アナログ)' }
            : { hikari_collab: false, carrier: 'NTT', line_type: 'アナログ(加入電話)' };
        default: return original;
    }
};

export const FILE_KINDS = {
    full: {
        label: '全項目',
        filePrefix: 'projects',
        // 回線区分は出力だけ（取込では読まない）
        headers: ['号機ID', '物件名', '住所', '電話番号', 'ステータス', 'メンテ月', '対応日', 'マスタ更新', 'ロッカータイプ', '備考', '電話休止日', '現地対応', '回線区分'],
        // 現地対応列を追加する前に出力したファイルも読めるように、先頭10列が一致すればよい
        requiredHeaderCount: 10,
        toRow: (p) => [
            p.id, p.name, p.address || '', p.phone || '',
            p.status || '', p.maintenance_month || '', p.support_date || '',
            p.master_update_done ? '完了' : '未完了',
            p.locker_type || '', p.notes || '',
            p.line_suspended_date || '',
            p.no_onsite ? '現地なし' : '現地あり',
            lineCategoryOf(p),
        ],
        colWidths: [10, 36, 40, 14, 10, 10, 12, 10, 14, 30, 12, 10, 12],
    },
    line: {
        label: '回線解約用',
        filePrefix: '回線解約',
        headers: ['号機ID', '物件名', '回線番号', '休止日', '回線区分'],
        requiredHeaderCount: 4,
        toRow: (p) => [p.id, p.name, p.phone || '', p.line_suspended_date || '', lineCategoryOf(p)],
        colWidths: [10, 40, 14, 12, 12],
    },
};

const STATUSES = ['対応済', '対応予定', '未対応', 'リスケ'];
// 置換文字（文字化け）と制御文字。タブ・改行は許可
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[�\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const RESAVE_HINT = 'Excelで開き「名前を付けて保存」→「CSV UTF-8（コンマ区切り）」か「Excel ブック（.xlsx）」で保存し直してください。';

/* ─── 地域 ─────────────────────────────────────────────────────────────── */
const KANTO_PREFECTURES = ['東京都', '神奈川県', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県'];
export const REGION_SHEETS = ['関東', '関東以外'];
export const regionOf = (address) => {
    const a = (address || '').trim();
    return KANTO_PREFECTURES.some(pref => a.startsWith(pref)) ? '関東' : '関東以外';
};

/* ─── 出力 ─────────────────────────────────────────────────────────────── */
const localDate = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const triggerDownload = (blob, fileName) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const fileBaseName = (def, label) => [def.filePrefix, label, localDate()].filter(Boolean).join('_');

export const exportProjectsCsv = (projects, kind, label = '') => {
    const def = FILE_KINDS[kind];
    const rows = [def.headers, ...projects.map(def.toRow)];
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${fileBaseName(def, label)}.csv`);
};

export const exportProjectsXlsx = async (projects, kind, label = '') => {
    const XLSX = await import('xlsx');
    const def = FILE_KINDS[kind];
    const wb = XLSX.utils.book_new();
    for (const region of REGION_SHEETS) {
        const list = projects.filter(p => regionOf(p.address) === region);
        // すべて文字列で入れる（電話番号の先頭の0・号機IDを数値に変換させない）
        const aoa = [def.headers, ...list.map(p => def.toRow(p).map(v => String(v ?? '')))];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = def.colWidths.map(wch => ({ wch }));
        ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(list.length, 1), c: def.headers.length - 1 } }) };
        XLSX.utils.book_append_sheet(wb, ws, region);
    }
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    triggerDownload(
        new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        `${fileBaseName(def, label)}.xlsx`,
    );
};

/* ─── 取込: ファイルを表にする ─────────────────────────────────────────── */
export class ImportFileError extends Error {}

const startsWith = (bytes, sig) => sig.every((b, i) => bytes[i] === b);
const ZIP_SIG = [0x50, 0x4B, 0x03, 0x04];
const REJECT_SIGNATURES = [
    { sig: [0xD0, 0xCF, 0x11, 0xE0], label: '古いExcel（.xls）または保護（暗号化）されたファイル' },
    { sig: [0x25, 0x50, 0x44, 0x46], label: 'PDF' },
];

export const decodeCsvBytes = (bytes) => {
    const head = bytes.subarray(0, Math.min(bytes.length, 8192));
    if (head.includes(0x00)) {
        throw new ImportFileError(`このファイルはCSVではありません（テキストでないデータが含まれています）。\n${RESAVE_HINT}`);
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
        throw new ImportFileError(`文字コードを判別できませんでした（UTF-8・Shift_JIS のどちらでもありません）。\n${RESAVE_HINT}`);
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

const readXlsx = async (buffer) => {
    const XLSX = await import('xlsx');
    let wb;
    try {
        wb = XLSX.read(buffer, { type: 'array', cellDates: true });
    } catch {
        throw new ImportFileError(`Excelファイルを開けませんでした（壊れているか、保護されている可能性があります）。\n${RESAVE_HINT}`);
    }
    // 日付セルはセルの表示形式（m/d/yy など）に左右されないよう Date で受けて自分で整形する
    const cellText = (c) => {
        if (c instanceof Date) {
            const d = new Date(c.getTime() + 12 * 3600 * 1000);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
        return String(c ?? '');
    };
    const sheets = wb.SheetNames.map(name => ({
        name,
        rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false })
            .map(r => r.map(cellText)),
    })).filter(s => s.rows.some(r => r.some(c => c.trim() !== '')));
    if (!sheets.length) throw new ImportFileError('Excelファイルにデータがありません。');
    return { format: 'Excel', sheets };
};

export const readTable = async (file) => {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!bytes.length) throw new ImportFileError('ファイルが空です。');
    if (startsWith(bytes, ZIP_SIG)) return readXlsx(buffer);
    for (const { sig, label } of REJECT_SIGNATURES) {
        if (startsWith(bytes, sig)) throw new ImportFileError(`このファイルは取り込めません（${label}）。\n${RESAVE_HINT}`);
    }
    const { text, encoding } = decodeCsvBytes(bytes);
    if (BAD_CHARS.test(text.replace(/[\r\n\t]/g, ''))) {
        throw new ImportFileError(`ファイルの中に読めない文字が含まれています（文字化けの可能性）。\n${RESAVE_HINT}`);
    }
    return { format: `CSV・${encoding}`, sheets: [{ name: '', rows: parseCsvText(text) }] };
};

/* ─── 取込: 行の検証 ───────────────────────────────────────────────────── */
export const checkHeader = (header, kind, sheetName = '') => {
    const def = FILE_KINDS[kind];
    const cells = header.map(c => (c ?? '').trim());
    const where = sheetName ? `シート「${sheetName}」の` : '';
    const mismatch = def.headers.slice(0, def.requiredHeaderCount).findIndex((h, i) => cells[i] !== h);
    if (mismatch !== -1) {
        const other = Object.entries(FILE_KINDS).find(([k, d]) => k !== kind && d.headers.slice(0, d.requiredHeaderCount).every((h, i) => cells[i] === h));
        throw new ImportFileError(other
            ? `${where}見出しは「${other[1].label}」の形式です。取込ボタンで「${other[1].label}」を選んでください。`
            : `${where}1行目の見出しが「${def.label}」の形式と違います（${mismatch + 1}列目: 「${cells[mismatch] ?? ''}」、正しくは「${def.headers[mismatch]}」）。\n` +
              `出力ボタンの「${def.label}」で出したファイルを編集して取り込んでください。`);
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
    if (v === '') return { ok: true, value: false };
    if (trueWords.includes(v)) return { ok: true, value: true };
    if (falseWords.includes(v)) return { ok: true, value: false };
    return { ok: false };
};

const makeChecker = (cols, headers, headerLength) => {
    const errors = [];
    if (cols.length !== headerLength) errors.push(`列の数が見出しと違います（${cols.length}列 / 見出し${headerLength}列）`);
    const badIdx = cols.findIndex(c => BAD_CHARS.test(c));
    if (badIdx !== -1) errors.push(`${headers[badIdx] ?? `${badIdx + 1}列目`}に読めない文字があります`);
    const get = (i) => cols[i] ?? '';
    const unitId = () => {
        const v = get(0);
        if (!/^\d{3,10}$/.test(v)) errors.push('号機IDは数字だけで入れてください');
        return v;
    };
    const phone = (i, label) => {
        const raw = get(i);
        const v = raw.replace(/[-\s]/g, '');
        if (!v) return '';
        if (/^[1-9]\d{8,9}$/.test(v)) errors.push(`${label}「${raw}」の先頭の0が消えています（Excelで開くと消えます）`);
        else if (!/^0\d{9,10}$/.test(v)) errors.push(`${label}「${raw}」は0から始まる10〜11桁の数字で入れてください`);
        return v;
    };
    const date = (i, label) => {
        const v = get(i);
        if (!v) return '';
        const d = normalizeDate(v);
        if (!d) errors.push(`${label}「${v}」は日付として読めません（例: 2026-12-07）`);
        return d || '';
    };
    return { errors, get, unitId, phone, date };
};

const validateFullRow = (cols, headerLength) => {
    const { headers } = FILE_KINDS.full;
    const { errors, get, unitId, phone, date } = makeChecker(cols, headers, headerLength);
    const unit_id = unitId();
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
            phone: phone(3, '電話番号'),
            status: statusRaw || '未対応',
            maintenance_month: month,
            support_date: date(6, '対応日'),
            master_update_done: master.value ?? false,
            locker_type: get(8),
            notes: get(9),
            line_suspended_date: date(10, '電話休止日'),
            no_onsite: onsite.value ?? false,
        },
    };
};

const validateLineRow = (cols, headerLength) => {
    const { headers } = FILE_KINDS.line;
    const { errors, get, unitId, phone, date } = makeChecker(cols, headers, headerLength);
    return {
        errors,
        data: {
            unit_id: unitId(),
            name: get(1),
            phone: phone(2, '回線番号'),
            line_suspended_date: date(3, '休止日'),
        },
    };
};

export const parseImportTable = (table, kind) => {
    const validate = kind === 'line' ? validateLineRow : validateFullRow;
    const seen = new Map();
    const parsed = [];
    for (const sheet of table.sheets) {
        if (!sheet.rows.length) continue;
        const headerLength = checkHeader(sheet.rows[0], kind, sheet.name);
        for (let i = 1; i < sheet.rows.length; i++) {
            const cols = sheet.rows[i].map(c => (c ?? '').trim());
            if (cols.every(c => c === '')) continue;
            const where = sheet.name ? `${sheet.name} ${i + 1}行目` : `${i + 1}行目`;
            const { errors, data } = validate(cols, headerLength);
            if (data.unit_id && seen.has(data.unit_id)) errors.push(`号機IDが${seen.get(data.unit_id)}と重複しています`);
            else if (data.unit_id) seen.set(data.unit_id, where);
            parsed.push({ where, cols, errors, ...data });
        }
    }
    if (!parsed.length) throw new ImportFileError('データ行がありません。');
    return parsed;
};

export const readImportFile = async (file, kind) => {
    const table = await readTable(file);
    return { format: table.format, rows: parseImportTable(table, kind) };
};
