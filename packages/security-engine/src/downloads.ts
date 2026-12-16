/** Download checks: file type, file name tricks, MIME type and source. Pure. */
import type { Finding } from '@noad/shared-types';

export interface DownloadFacts {
  /** The final download URL. */
  url: string;
  /** The file name the browser will save (no folders). */
  filename: string;
  /** The MIME type from the server, if known. */
  mime?: string;
  /** True when the download host is on an enabled threat list. */
  threatListed?: boolean;
}

/** Types that run code when opened (Windows, macOS, Linux, Android, scripts, disk images). */
export const DANGEROUS_EXTENSIONS: ReadonlySet<string> = new Set([
  'exe',
  'msi',
  'msix',
  'msixbundle',
  'appx',
  'appxbundle',
  'scr',
  'pif',
  'com',
  'bat',
  'cmd',
  'cpl',
  'vbs',
  'vbe',
  'js',
  'jse',
  'wsf',
  'wsh',
  'ps1',
  'psm1',
  'hta',
  'jar',
  'lnk',
  'reg',
  'scf',
  'url',
  'inf',
  'msc',
  'gadget',
  'application',
  'iso',
  'img',
  'vhd',
  'vhdx',
  'dmg',
  'pkg',
  'app',
  'command',
  'apk',
  'xapk',
  'sh',
  'run',
  'deb',
  'rpm',
  'appimage',
  'chm',
  'library-ms',
  'settingcontent-ms',
]);

/** Office formats that can hold macros. */
const MACRO_EXTENSIONS = new Set([
  'docm',
  'dotm',
  'xlsm',
  'xltm',
  'xlam',
  'pptm',
  'potm',
  'ppam',
  'ppsm',
  'sldm',
]);

/** Types that people expect to be documents or media. */
const DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'odt',
  'ods',
  'odp',
  'rtf',
  'txt',
  'csv',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'bmp',
  'tif',
  'tiff',
  'heic',
  'svg',
  'mp3',
  'mp4',
  'mov',
  'avi',
  'mkv',
  'wav',
  'zip',
  'rar',
  '7z',
  'html',
  'htm',
  'eml',
  'msg',
]);

/** MIME types that only executables use. */
const EXECUTABLE_MIMES = new Set([
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-msi',
  'application/x-ms-installer',
  'application/vnd.microsoft.portable-executable',
  'application/x-dosexec',
  'application/x-executable',
  'application/vnd.android.package-archive',
  'application/x-apple-diskimage',
  'application/hta',
  'application/x-sh',
  'application/x-bat',
]);

/** MIME types for which a dangerous extension is a disguise. */
const DOCUMENT_MIME =
  /^(?:image\/|audio\/|video\/|text\/plain|application\/pdf|application\/(?:msword|vnd\.openxmlformats|vnd\.ms-))/;

const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/;

function extensions(filename: string): string[] {
  const base = filename.replace(/^.*[\\/]/, '').toLowerCase();
  const parts = base.split('.');
  return parts.length > 1 ? parts.slice(1).map((p) => p.trim()) : [];
}

/** Findings for one download. */
export function analyzeDownload(facts: DownloadFacts): Finding[] {
  const findings: Finding[] = [];
  const name = facts.filename.replace(/^.*[\\/]/, '');
  const exts = extensions(name);
  const ext = exts.at(-1) ?? '';
  const prior = exts.length > 1 ? (exts.at(-2) ?? '') : '';
  const dangerous = DANGEROUS_EXTENSIONS.has(ext);
  const mime = (facts.mime ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  let url: URL | null = null;
  try {
    url = new URL(facts.url);
  } catch {
    // Keep going: the name checks do not need the URL.
  }

  if (facts.threatListed === true) {
    findings.push({
      code: 'download-threat-host',
      confidence: 'high',
      message: `The file comes from ${url?.hostname ?? 'a host'} on a malware list.`,
      evidence: url?.hostname ?? facts.url,
    });
  }
  if (BIDI_CONTROLS.test(name)) {
    findings.push({
      code: 'download-bidi-name',
      confidence: 'high',
      message: 'The file name has hidden text-direction characters that disguise its real type.',
      evidence: name.replace(BIDI_CONTROLS, '⟨?⟩'),
    });
  }
  if (dangerous && DOCUMENT_EXTENSIONS.has(prior)) {
    findings.push({
      code: 'download-double-extension',
      confidence: 'high',
      message: `The file "${name}" looks like a .${prior} file but is a .${ext} program.`,
      evidence: name,
    });
  } else if (dangerous && /\s{3,}\.[^.]+$|\.\S+\s{3,}\S/.test(name)) {
    findings.push({
      code: 'download-padded-name',
      confidence: 'medium',
      message: `The file name "${name.replace(/\s+/g, ' ')}" uses many spaces to hide its real type.`,
      evidence: name,
    });
  }
  if (dangerous) {
    findings.push({
      code: 'download-dangerous-type',
      confidence: 'low',
      message: `A .${ext} file can run code on your computer. Open it only if you trust the source.`,
      evidence: ext,
    });
    if (DOCUMENT_MIME.test(mime)) {
      findings.push({
        code: 'download-mime-mismatch',
        confidence: 'medium',
        message: `The server says the file is ${mime}, but it is a .${ext} program.`,
        evidence: mime,
      });
    }
  } else if (EXECUTABLE_MIMES.has(mime) && DOCUMENT_EXTENSIONS.has(ext)) {
    findings.push({
      code: 'download-mime-mismatch',
      confidence: 'medium',
      message: `The file is named .${ext}, but the server says it is a program (${mime}).`,
      evidence: mime,
    });
  }
  if (MACRO_EXTENSIONS.has(ext)) {
    findings.push({
      code: 'download-macro-document',
      confidence: 'low',
      message: `A .${ext} document can contain macros. Do not enable macros unless you trust the source.`,
      evidence: ext,
    });
  }
  if (url?.protocol === 'http:' && (dangerous || EXECUTABLE_MIMES.has(mime))) {
    findings.push({
      code: 'download-over-http',
      confidence: 'medium',
      message:
        'The program was downloaded without encryption (HTTP), so it could have been changed on the way.',
      evidence: url.origin,
    });
  }
  return findings;
}
