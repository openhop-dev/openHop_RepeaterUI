export interface ReleaseContent {
  summary: string;
  highlights: Array<{ id: string; title: string; description: string }>;
  fixes: string[];
  changes: Array<{ text: string; url?: string }>;
  thanks: string;
}

export interface ReleaseNotes {
  schema_version: 1;
  id: string;
  version: string;
  core_version: string;
  content: { en: ReleaseContent; de?: ReleaseContent };
  contributors: Array<{ login: string; url: string }>;
  changelog_url: string;
}

export interface ReleaseNotesResponse {
  success: true;
  installed: string;
  applicable: boolean;
  release: ReleaseNotes | null;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function content(value: unknown): value is ReleaseContent {
  return (
    record(value) &&
    typeof value.summary === 'string' &&
    typeof value.thanks === 'string' &&
    Array.isArray(value.highlights) &&
    value.highlights.every(
      (h) =>
        record(h) &&
        typeof h.id === 'string' &&
        typeof h.title === 'string' &&
        typeof h.description === 'string',
    ) &&
    Array.isArray(value.fixes) &&
    value.fixes.every((f) => typeof f === 'string') &&
    Array.isArray(value.changes) &&
    value.changes.every(
      (c) =>
        record(c) &&
        typeof c.text === 'string' &&
        (c.url === undefined || typeof c.url === 'string'),
    )
  );
}

/** Treat the bundled API response as untrusted, like any other network input. */
export function parseReleaseNotesResponse(value: unknown): ReleaseNotesResponse | null {
  if (
    !record(value) ||
    value.success !== true ||
    typeof value.installed !== 'string' ||
    typeof value.applicable !== 'boolean'
  )
    return null;
  const release = value.release;
  if (release === null)
    return {
      success: true,
      installed: value.installed,
      applicable: value.applicable,
      release: null,
    };
  if (
    !record(release) ||
    release.schema_version !== 1 ||
    typeof release.id !== 'string' ||
    !release.id ||
    typeof release.version !== 'string' ||
    typeof release.core_version !== 'string' ||
    typeof release.changelog_url !== 'string' ||
    !record(release.content) ||
    !content(release.content.en) ||
    !Array.isArray(release.contributors) ||
    !release.contributors.every(
      (c) => record(c) && typeof c.login === 'string' && typeof c.url === 'string',
    )
  )
    return null;
  return {
    success: true,
    installed: value.installed,
    applicable: value.applicable,
    release: {
      schema_version: 1,
      id: release.id,
      version: release.version,
      core_version: release.core_version,
      changelog_url: release.changelog_url,
      content: {
        en: release.content.en,
        ...(content(release.content.de) ? { de: release.content.de } : {}),
      },
      contributors: release.contributors as ReleaseNotes['contributors'],
    },
  };
}

export function stableVersionsMatch(installed: string, version: string): boolean {
  const normalize = (value: string) =>
    /^v?\d+\.\d+\.\d+$/.test(value) ? value.replace(/^v/, '') : null;
  const normalized = normalize(installed);
  return normalized !== null && normalized === normalize(version);
}

export function safeGithubUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      !url.username &&
      !url.password &&
      !url.port
    )
      return url.href;
  } catch {
    /* Invalid links remain plain text. */
  }
  return undefined;
}
