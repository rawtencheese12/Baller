// Images for the embed builder: either a URL string or an uploaded file { name, data }.
// Uploads are held as bytes and re-attached on send, because Discord's modal upload links expire.

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Identifies the file by its contents, not its name. Returns 'png', 'jpg', 'webp' or null. */
export function detectImageType(data) {
    if (data.subarray(0, 8).equals(PNG_SIGNATURE)) return 'png';
    if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
    if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    return null;
}

/** Downloads a modal upload. Returns { image } or { error } with a message for the user. */
export async function readUploadedImage(attachment, slot) {
    const tooLarge = { error: 'That image is too large. The limit is 8 MB.' };
    if (attachment.size > MAX_IMAGE_BYTES) return tooLarge;

    const response = await fetch(attachment.url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!response?.ok) return { error: 'I could not download that file. Please try uploading it again.' };

    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > MAX_IMAGE_BYTES) return tooLarge;

    const type = detectImageType(data);
    if (!type) return { error: 'Only PNG, JPG and WEBP images are accepted.' };

    return { image: { name: `${slot}.${type}`, data } };
}

export function imageUrl(image) {
    if (!image) return null;
    return typeof image === 'string' ? image : `attachment://${image.name}`;
}

export function imageFiles(...images) {
    return images
        .filter(image => image && typeof image !== 'string')
        .map(image => ({ attachment: image.data, name: image.name }));
}
