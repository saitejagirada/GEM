/**
 * Native Document Download & Open-With Service
 *
 * Downloads official GeM attachments (.xlsx, .xls, .docx, .doc, .csv, .zip, .pdf)
 * into the app's private cache with verified GeM headers & exact file extension,
 * then immediately hands the file to the OS via FileProvider / QuickLook:
 * - Android: `ReactNativeBlobUtil.android.actionViewIntent(path, mime)` opens
 *   directly in the user's preferred app (Excel, Sheets, Word, Docs, WPS, PDF viewer)
 *   or pops up Android's native "Open with..." app chooser when multiple apps match.
 * - iOS: `ReactNativeBlobUtil.ios.openDocument(path)` opens iOS QuickLook / Open-In.
 */

import { GeMLiveSyncService } from './GeMLiveSyncService.ts';
import { PortalDocService } from './PortalDocService.ts';
import type { OfficialBidFileFormat } from '../types/index.ts';

function getReactNativeApis(): {
  platformOs: string;
  openUrl: (url: string) => Promise<unknown>;
} {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native') as {
      Platform?: { OS?: string };
      Linking?: { openURL?: (url: string) => Promise<unknown> };
    };
    return {
      platformOs: rn?.Platform?.OS || 'unknown',
      openUrl: (url: string) =>
        rn?.Linking?.openURL ? rn.Linking.openURL(url) : Promise.resolve(),
    };
  } catch {
    return { platformOs: 'node', openUrl: () => Promise.resolve() };
  }
}

const DOWNLOAD_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36';
const MAX_OPEN_DOC_TIMEOUT_MS = 25000;

export interface ResolvedDocumentMeta {
  ext: string;
  mimeType: string;
  format: OfficialBidFileFormat;
  filename: string;
}

export interface DocumentOpenResult {
  ok: boolean;
  reason?: 'OPENED' | 'NO_APP' | 'UNSAFE_URL' | 'DOWNLOAD_FAILED' | 'UNAVAILABLE' | 'WEB_OPENED';
  localPath?: string;
  filename?: string;
  mimeType?: string;
  message?: string;
}

const EXT_TO_MIME: Record<string, { mimeType: string; format: OfficialBidFileFormat }> = {
  xlsx: {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    format: 'XLSX',
  },
  xls: {
    mimeType: 'application/vnd.ms-excel',
    format: 'XLSX',
  },
  csv: {
    mimeType: 'text/csv',
    format: 'CSV',
  },
  docx: {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    format: 'DOC',
  },
  doc: {
    mimeType: 'application/msword',
    format: 'DOC',
  },
  rtf: {
    mimeType: 'application/rtf',
    format: 'DOC',
  },
  zip: {
    mimeType: 'application/zip',
    format: 'ZIP',
  },
  pdf: {
    mimeType: 'application/pdf',
    format: 'PDF',
  },
  png: {
    mimeType: 'image/png',
    format: 'IMAGE',
  },
  jpg: {
    mimeType: 'image/jpeg',
    format: 'IMAGE',
  },
  jpeg: {
    mimeType: 'image/jpeg',
    format: 'IMAGE',
  },
};

const FORMAT_DEFAULT_EXT: Record<OfficialBidFileFormat, string> = {
  PDF: 'pdf',
  XLSX: 'xlsx',
  CSV: 'csv',
  DOC: 'docx',
  ZIP: 'zip',
  IMAGE: 'png',
  WEB: 'html',
};

export function stripFileScheme(uriOrPath: string): string {
  const trimmed = (uriOrPath || '').trim();
  if (trimmed.startsWith('file://')) {
    return decodeURIComponent(trimmed.replace(/^file:\/\//i, ''));
  }
  return trimmed;
}

export function extractFilenameFromDisposition(disposition?: string | null): string | undefined {
  if (!disposition) return undefined;
  const starMatch = disposition.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')?([^;\r\n]+)/i);
  if (starMatch?.[1]) {
    try {
      return decodeURIComponent(starMatch[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return starMatch[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  const plainMatch = disposition.match(/filename\s*=\s*["']?([^"';\r\n]+)["']?/i);
  return plainMatch?.[1]?.trim();
}

export function sanitizeDownloadFilename(rawName: string, fallbackExt: string): string {
  const base = (rawName || 'tender-document')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  const cleanExt = fallbackExt.replace(/^\./, '').toLowerCase() || 'pdf';
  const extMatch = base.match(/\.([a-z0-9]{2,5})$/i);
  if (extMatch && EXT_TO_MIME[extMatch[1].toLowerCase()]) {
    return base;
  }
  return `${base || 'tender-document'}.${cleanExt}`;
}

export function resolveDocumentMimeAndExt(params: {
  url?: string;
  filename?: string | null;
  contentType?: string | null;
  contentDisposition?: string | null;
  hintedFormat?: OfficialBidFileFormat | null;
}): ResolvedDocumentMeta {
  const dispName = extractFilenameFromDisposition(params.contentDisposition);
  const candidateName = dispName || params.filename || '';
  const urlPath = (params.url || '').split('?')[0].split('#')[0];
  const urlBasename = urlPath.split('/').pop() || '';
  const ct = (params.contentType || '').split(';')[0].trim().toLowerCase();

  // 1. Explicit extension from Content-Disposition or known filename
  const nameExtMatch = (candidateName || urlBasename).match(/\.([a-z0-9]{2,5})$/i);
  const nameExt = nameExtMatch?.[1]?.toLowerCase();
  if (nameExt && EXT_TO_MIME[nameExt]) {
    const info = EXT_TO_MIME[nameExt];
    return {
      ext: nameExt,
      mimeType: info.mimeType,
      format: info.format,
      filename: sanitizeDownloadFilename(candidateName || urlBasename || `document.${nameExt}`, nameExt),
    };
  }

  // 2. HTTP Content-Type header inspection
  if (ct.includes('spreadsheetml') || ct.includes('excel') || ct.includes('ms-excel')) {
    const ext = ct.includes('spreadsheetml') ? 'xlsx' : 'xls';
    return {
      ext,
      mimeType: EXT_TO_MIME[ext].mimeType,
      format: 'XLSX',
      filename: sanitizeDownloadFilename(candidateName || `boq-sheet.${ext}`, ext),
    };
  }
  if (ct.includes('wordprocessingml') || ct.includes('msword')) {
    const ext = ct.includes('wordprocessingml') ? 'docx' : 'doc';
    return {
      ext,
      mimeType: EXT_TO_MIME[ext].mimeType,
      format: 'DOC',
      filename: sanitizeDownloadFilename(candidateName || `tender-doc.${ext}`, ext),
    };
  }
  if (ct.includes('csv')) {
    return {
      ext: 'csv',
      mimeType: EXT_TO_MIME.csv.mimeType,
      format: 'CSV',
      filename: sanitizeDownloadFilename(candidateName || 'tender-data.csv', 'csv'),
    };
  }
  if (ct.includes('zip') || ct.includes('compressed')) {
    return {
      ext: 'zip',
      mimeType: EXT_TO_MIME.zip.mimeType,
      format: 'ZIP',
      filename: sanitizeDownloadFilename(candidateName || 'tender-archive.zip', 'zip'),
    };
  }
  if (ct.includes('pdf')) {
    return {
      ext: 'pdf',
      mimeType: EXT_TO_MIME.pdf.mimeType,
      format: 'PDF',
      filename: sanitizeDownloadFilename(candidateName || 'tender-document.pdf', 'pdf'),
    };
  }

  // 3. Fallback to hinted format or URL inference
  const inferred =
    params.hintedFormat ||
    (params.url ? PortalDocService.inferFileFormat(params.url) : 'PDF');
  const fallbackExt = FORMAT_DEFAULT_EXT[inferred] || 'pdf';
  const mapped = EXT_TO_MIME[fallbackExt] || {
    mimeType: 'application/octet-stream',
    format: inferred,
  };
  return {
    ext: fallbackExt,
    mimeType: mapped.mimeType,
    format: mapped.format,
    filename: sanitizeDownloadFilename(candidateName || `tender-document.${fallbackExt}`, fallbackExt),
  };
}

interface BlobUtilLike {
  fs: {
    dirs: { CacheDir?: string; DocumentDir?: string };
    exists(path: string): Promise<boolean>;
    mv(from: string, to: string): Promise<boolean>;
    unlink(path: string): Promise<void>;
    mkdir(path: string): Promise<void>;
    ls?(path: string): Promise<string[]>;
  };
  config(opts: Record<string, unknown>): {
    fetch(
      method: string,
      url: string,
      headers?: Record<string, string>
    ): Promise<{
      path(): string;
      info(): { status?: number; headers?: Record<string, string> };
    }>;
  };
  android?: {
    actionViewIntent(path: string, mime: string, chooserTitle?: string | null): Promise<boolean | null>;
  };
  ios?: {
    openDocument(path: string): Promise<void>;
    previewDocument?(path: string): void;
  };
}

function getBlobUtil(): BlobUtilLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-blob-util');
    const resolved = (mod?.default || mod) as BlobUtilLike | undefined;
    return resolved && resolved.fs && typeof resolved.config === 'function' ? resolved : null;
  } catch {
    return null;
  }
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  target: string
): string | undefined {
  if (!headers) return undefined;
  const lower = target.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

const MAX_CACHED_OPEN_DOCS = 15;
const OPEN_DOC_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Pure helper computing which timestamp-prefixed cached open-doc filenames
 * should be pruned (older than 24h OR beyond the newest 15 files).
 */
export function selectCachedDocsToPrune(
  filenames: string[],
  nowMs: number = Date.now(),
  maxKeep: number = MAX_CACHED_OPEN_DOCS,
  maxAgeMs: number = OPEN_DOC_MAX_AGE_MS
): string[] {
  const parsed = filenames.map((name) => {
    const match = name.match(/^(\d{10,15})-/);
    const ts = match ? Number(match[1]) : 0;
    return { name, ts: Number.isFinite(ts) ? ts : 0 };
  });
  // Sort newest first
  parsed.sort((a, b) => b.ts - a.ts);

  const toDelete: string[] = [];
  for (let idx = 0; idx < parsed.length; idx++) {
    const item = parsed[idx];
    const isExpired = item.ts > 0 && nowMs - item.ts > maxAgeMs;
    if (idx >= maxKeep || isExpired) {
      toDelete.push(item.name);
    }
  }
  return toDelete;
}

async function pruneOpenDocsCache(blobUtil: BlobUtilLike, openDir: string): Promise<void> {
  if (typeof blobUtil.fs.ls !== 'function') return;
  try {
    const entries = await blobUtil.fs.ls(openDir);
    if (!Array.isArray(entries) || entries.length === 0) return;
    const stale = selectCachedDocsToPrune(entries);
    for (const file of stale) {
      await blobUtil.fs.unlink(`${openDir}/${file}`).catch(() => undefined);
    }
  } catch {
    // Non-fatal cache housekeeping
  }
}

export class DocumentOpenerService {
  /**
   * Opens an already-downloaded local file in the user's preferred app or OS chooser.
   * On Android, passing `chooserTitle = null` triggers ACTION_VIEW with FLAG_ACTIVITY_NEW_TASK
   * so Android opens the default app directly or shows the system "Open with..." chooser.
   */
  public static async openLocalFile(
    localUriOrPath: string,
    mimeType: string,
    filename?: string
  ): Promise<DocumentOpenResult> {
    const blobUtil = getBlobUtil();
    const cleanPath = stripFileScheme(localUriOrPath);
    if (!blobUtil || !cleanPath) {
      return {
        ok: false,
        reason: 'UNAVAILABLE',
        localPath: cleanPath,
        filename,
        mimeType,
        message: 'Native document opener is unavailable on this build.',
      };
    }

    const { platformOs } = getReactNativeApis();
    try {
      if (platformOs === 'android' && blobUtil.android?.actionViewIntent) {
        try {
          await blobUtil.android.actionViewIntent(cleanPath, mimeType, null);
          return { ok: true, reason: 'OPENED', localPath: cleanPath, filename, mimeType };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err || '');
          // If no exact-MIME handler exists, let Android's generic chooser offer installed file/office viewers
          if (msg.includes('ENOAPP') || msg.toLowerCase().includes('no app')) {
            try {
              await blobUtil.android.actionViewIntent(cleanPath, '*/*', null);
              return { ok: true, reason: 'OPENED', localPath: cleanPath, filename, mimeType };
            } catch {
              return {
                ok: false,
                reason: 'NO_APP',
                localPath: cleanPath,
                filename,
                mimeType,
                message: `No app installed to open ${filename || 'this file'}. Install Excel, Google Sheets, Word, or Google Docs to view it.`,
              };
            }
          }
          throw err;
        }
      }

      if (platformOs === 'ios' && blobUtil.ios?.openDocument) {
        await blobUtil.ios.openDocument(cleanPath);
        return { ok: true, reason: 'OPENED', localPath: cleanPath, filename, mimeType };
      }

      return {
        ok: false,
        reason: 'UNAVAILABLE',
        localPath: cleanPath,
        filename,
        mimeType,
      };
    } catch (err) {
      return {
        ok: false,
        reason: 'DOWNLOAD_FAILED',
        localPath: cleanPath,
        filename,
        mimeType,
        message: err instanceof Error ? err.message : 'Unable to open file in an external app.',
      };
    }
  }

  /**
   * Downloads a verified official GeM document (.xlsx, .xls, .docx, .doc, .csv, .zip, .pdf)
   * with proper GeM session cookies & headers, then immediately opens it in the matching
   * installed mobile app (or pops up the OS "Open with..." app chooser).
   */
  public static async downloadAndOpenRemoteDocument(params: {
    url: string;
    label?: string;
    filename?: string | null;
    format?: OfficialBidFileFormat | null;
  }): Promise<DocumentOpenResult> {
    const url = (params.url || '').trim();
    if (!url || !PortalDocService.isSafeGemUrl(url)) {
      return {
        ok: false,
        reason: 'UNSAFE_URL',
        message: 'Document link is not from a verified official GeM domain.',
      };
    }

    const initialMeta = resolveDocumentMimeAndExt({
      url,
      filename: params.filename,
      hintedFormat: params.format,
    });

    const { openUrl } = getReactNativeApis();
    // Pure HTML web pages (like SLA / GTC web links) should open in browser directly
    if (initialMeta.format === 'WEB') {
      await openUrl(url).catch(() => undefined);
      return { ok: true, reason: 'WEB_OPENED', filename: initialMeta.filename };
    }

    const blobUtil = getBlobUtil();
    if (!blobUtil || !blobUtil.fs.dirs.CacheDir) {
      await openUrl(url).catch(() => undefined);
      return {
        ok: false,
        reason: 'UNAVAILABLE',
        message: 'Opened in browser because native file opener is unavailable.',
      };
    }

    try {
      const openDir = `${blobUtil.fs.dirs.CacheDir}/gem-open-docs`;
      const dirExists = await blobUtil.fs.exists(openDir).catch(() => false);
      if (!dirExists) {
        await blobUtil.fs.mkdir(openDir).catch(() => undefined);
      } else {
        void pruneOpenDocsCache(blobUtil, openDir);
      }

      const headers: Record<string, string> = {
        'User-Agent': DOWNLOAD_USER_AGENT,
        Referer: 'https://bidplus.gem.gov.in/',
        Accept: '*/*',
      };
      const cookie = GeMLiveSyncService.getCachedCookieHeader();
      if (cookie) {
        headers.Cookie = cookie;
      }

      const stamp = Date.now();
      const tempPath = `${openDir}/${stamp}-${initialMeta.filename}`;

      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      const res = await Promise.race([
        blobUtil
          .config({
            fileCache: true,
            path: tempPath,
          })
          .fetch('GET', url, headers),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('Document download timed out. Please try again.')),
            MAX_OPEN_DOC_TIMEOUT_MS
          );
        }),
      ]).finally(() => {
        if (timeoutId) clearTimeout(timeoutId);
      });

      const info = res.info();
      const status = Number(info?.status || 0);
      if (status >= 400) {
        await blobUtil.fs.unlink(res.path()).catch(() => undefined);
        return {
          ok: false,
          reason: 'DOWNLOAD_FAILED',
          message: `Official portal returned HTTP ${status} for this document.`,
        };
      }

      const contentType = getHeaderCaseInsensitive(info?.headers, 'content-type');
      const contentDisposition = getHeaderCaseInsensitive(info?.headers, 'content-disposition');

      // If GeM returned an HTML web page instead of a binary document, open in browser
      if (contentType && contentType.toLowerCase().includes('text/html') && !contentDisposition) {
        await blobUtil.fs.unlink(res.path()).catch(() => undefined);
        await openUrl(url).catch(() => undefined);
        return { ok: true, reason: 'WEB_OPENED' };
      }

      const finalMeta = resolveDocumentMimeAndExt({
        url,
        filename: params.filename || params.label,
        contentType,
        contentDisposition,
        hintedFormat: params.format,
      });

      let finalPath = res.path();
      const desiredPath = `${openDir}/${stamp}-${finalMeta.filename}`;
      if (desiredPath !== finalPath) {
        const moved = await blobUtil.fs.mv(finalPath, desiredPath).catch(() => false);
        if (moved) {
          finalPath = desiredPath;
        }
      }

      return await this.openLocalFile(finalPath, finalMeta.mimeType, finalMeta.filename);
    } catch (err) {
      return {
        ok: false,
        reason: 'DOWNLOAD_FAILED',
        message: err instanceof Error ? err.message : 'Unable to download this document right now.',
      };
    }
  }
}
