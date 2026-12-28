import { supabase } from './supabase';

// 社員マスタの組織図 PDF（156px の 2 倍）でも粗くならない大きさ
const AVATAR_SIZE_PX = 320;
const KEEP_ORIGINAL_UNDER_BYTES = 40 * 1024;
const TIMEOUT_MS = 15_000;
const EXT_BY_TYPE = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif' };

/**
 * 短い辺を 320px まで縮めて WebP にする。
 * 写真は全アプリの一覧で配信されるので、原寸のまま保存すると Supabase の通信量を使い切る（2026-12-28 に発生）。
 */
async function shrinkAvatar(file) {
    if (file.size < KEEP_ORIGINAL_UNDER_BYTES && EXT_BY_TYPE[file.type]) return file;

    let bitmap;
    try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
        throw new Error('この画像は読み込めません。JPG か PNG の写真を選択してください');
    }
    try {
        const scale = Math.min(1, AVATAR_SIZE_PX / Math.min(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('画像を縮小できませんでした');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        // WebP に書き出せない Safari では PNG が返る
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
        if (!blob) throw new Error('画像を縮小できませんでした');
        return blob;
    } finally {
        bitmap.close();
    }
}

function withTimeout(promise) {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('通信できませんでした。もう一度お試しください')), TIMEOUT_MS);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** 写真を縮小して保存し、プロフィールの avatar_url を差し替えて公開 URL を返す。 */
export async function updateAvatar(userId, file) {
    if (!file.type.startsWith('image/')) throw new Error('画像ファイルを選択してください');

    const image = await shrinkAvatar(file);
    // 毎回 URL を変える。同じ名前で上書きすると、画像を端末に残すアプリ（コンタクトは 7 日間）で古い写真が出続ける
    const path = `avatars/${userId}-${Date.now()}.${EXT_BY_TYPE[image.type] ?? 'png'}`;
    const bucket = supabase.storage.from('avatars');

    const { error: uploadError } = await withTimeout(
        bucket.upload(path, image, { contentType: image.type, cacheControl: '31536000' })
    );
    if (uploadError) throw uploadError;

    const { publicUrl } = bucket.getPublicUrl(path).data;
    const { error: updateError } = await withTimeout(
        supabase.from('profiles').update({ avatar_url: publicUrl }).eq('id', userId)
    );
    if (updateError) throw updateError;
    return publicUrl;
}
