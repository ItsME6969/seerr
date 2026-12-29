import type { PlexLibraryItem } from '@server/api/plexapi';
import { plexRecentScanner } from '@server/lib/scanners/plex';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';

const RETRY_DELAY_MS = 1000;
const MOVIE_DEBOUNCE_DELAY_MS = 5_000;
const SERIES_DEBOUNCE_DELAY_MS = 30_000;

interface PlexWebhookPayload {
  event?: string;
  Server?: {
    uuid?: string;
  };
  server?: {
    uuid?: string;
  };
  Metadata?: PlexWebhookMetadata;
  metadata?: PlexWebhookMetadata;
}

interface PlexWebhookMetadata extends Partial<PlexLibraryItem> {
  librarySectionID?: number | string;
}

let movieDebounceTimer: NodeJS.Timeout | undefined;
let seriesDebounceTimer: NodeJS.Timeout | undefined;
let fallbackDebounceTimer: NodeJS.Timeout | undefined;
const pendingMovies = new Map<string, PlexLibraryItem>();
const pendingSeries = new Map<string, PlexLibraryItem>();
let pendingFallbackScan = false;

function getToken(): string {
  return getSettings().main.plexWebhookToken;
}

function hasValidToken(candidate: unknown): boolean {
  const expected = getToken();
  if (typeof candidate !== 'string' || !expected) {
    return false;
  }

  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  return (
    candidateBuffer.length === expectedBuffer.length &&
    timingSafeEqual(candidateBuffer, expectedBuffer)
  );
}

function parseJsonPart(body: Buffer, contentType: string): PlexWebhookPayload {
  if (contentType.startsWith('application/json')) {
    return JSON.parse(body.toString('utf8')) as PlexWebhookPayload;
  }

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) {
    throw new Error('Plex webhook boundary is missing');
  }

  const boundary = boundaryMatch[1] ?? boundaryMatch[2];
  const parts = body.toString('utf8').split(`--${boundary}`);
  for (const part of parts) {
    const separator = part.indexOf('\r\n\r\n');
    if (separator === -1) {
      continue;
    }

    const content = part.slice(separator + 4).replace(/\r\n--?$/, '');
    if (content.trimStart().startsWith('{')) {
      return JSON.parse(content) as PlexWebhookPayload;
    }
  }

  throw new Error('Plex webhook JSON part is missing');
}

type PendingScanType = 'movie' | 'series' | 'fallback';

function schedulePendingScan(type: PendingScanType, delayMs: number): void {
  if (type === 'movie' && !movieDebounceTimer) {
    movieDebounceTimer = setTimeout(() => {
      void runPendingScan('movie');
    }, delayMs);
  } else if (type === 'series' && !seriesDebounceTimer) {
    seriesDebounceTimer = setTimeout(() => {
      void runPendingScan('series');
    }, delayMs);
  } else if (type === 'fallback' && !fallbackDebounceTimer) {
    fallbackDebounceTimer = setTimeout(() => {
      void runPendingScan('fallback');
    }, delayMs);
  }
}

async function runPendingScan(type: PendingScanType): Promise<void> {
  if (type === 'movie') {
    movieDebounceTimer = undefined;
  } else if (type === 'series') {
    seriesDebounceTimer = undefined;
  } else {
    fallbackDebounceTimer = undefined;
  }

  if (plexRecentScanner.status().running) {
    schedulePendingScan(type, RETRY_DELAY_MS);
    return;
  }

  const items =
    type === 'movie'
      ? [...pendingMovies.values()]
      : type === 'series'
        ? [...pendingSeries.values()]
        : [];
  const fallbackScan = type === 'fallback' && pendingFallbackScan;

  if (type === 'movie') {
    pendingMovies.clear();
  } else if (type === 'series') {
    pendingSeries.clear();
  } else {
    pendingFallbackScan = false;
  }

  if (!fallbackScan && items.length === 0) {
    return;
  }

  const startedAt = Date.now();
  try {
    if (fallbackScan) {
      logger.info('Starting fallback recently-added scan from Plex webhook', {
        label: 'Plex Webhook',
      });
      await plexRecentScanner.run();
    } else {
      logger.info('Starting targeted scan from Plex webhook', {
        label: 'Plex Webhook',
        itemCount: items.length,
        ratingKeys: items.map((item) => item.ratingKey),
      });
      await plexRecentScanner.runTargeted(items);
    }
  } catch (e) {
    logger.error('Plex webhook scan failed', {
      label: 'Plex Webhook',
      errorMessage: e instanceof Error ? e.message : String(e),
    });
  } finally {
    logger.info('Plex webhook scan complete', {
      label: 'Plex Webhook',
      scanType: fallbackScan ? 'fallback' : type,
      itemCount: items.length,
      durationMs: Date.now() - startedAt,
    });
  }
}

export function queuePlexRecentScan(item?: PlexLibraryItem): void {
  if (!item) {
    pendingFallbackScan = true;
    schedulePendingScan('fallback', SERIES_DEBOUNCE_DELAY_MS);
    return;
  }

  if (item.type === 'movie') {
    pendingMovies.set(item.ratingKey, item);
    schedulePendingScan('movie', MOVIE_DEBOUNCE_DELAY_MS);
  } else {
    pendingSeries.set(item.ratingKey, item);
    schedulePendingScan('series', SERIES_DEBOUNCE_DELAY_MS);
  }
}

function toPlexLibraryItem(
  metadata: PlexWebhookMetadata | undefined
): PlexLibraryItem | undefined {
  if (
    !metadata ||
    typeof metadata.ratingKey !== 'string' ||
    typeof metadata.title !== 'string' ||
    !metadata.type ||
    !['movie', 'show', 'season', 'episode'].includes(metadata.type)
  ) {
    return undefined;
  }

  return {
    ...metadata,
    // Plex may omit guid and Media from webhook metadata. The scanner will
    // fetch complete metadata by rating key when the guid is not usable.
    guid: metadata.guid ?? `plex://webhook/${metadata.ratingKey}`,
    addedAt: metadata.addedAt ?? 0,
    updatedAt: metadata.updatedAt ?? metadata.addedAt ?? 0,
    Media: metadata.Media ?? [],
  } as PlexLibraryItem;
}

export function plexWebhookHandler(req: Request, res: Response): void {
  if (!hasValidToken(req.query.token)) {
    res.status(401).json({ message: 'Invalid Plex webhook token.' });
    return;
  }

  try {
    const payload = parseJsonPart(
      Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(JSON.stringify(req.body)),
      req.header('content-type') ?? ''
    );

    const server = payload.Server ?? payload.server;
    const configuredMachineId = getSettings().plex.machineId;
    if (configuredMachineId) {
      if (!server?.uuid || server.uuid !== configuredMachineId) {
        res.status(403).json({ message: 'Unknown Plex server.' });
        return;
      }
    }

    if (payload.event !== 'library.new') {
      res.status(204).end();
      return;
    }

    const metadata = payload.Metadata ?? payload.metadata;
    const libraryId = metadata?.librarySectionID;
    if (libraryId !== undefined) {
      const library = getSettings().plex.libraries.find(
        (configuredLibrary) => configuredLibrary.id === String(libraryId)
      );
      if (!library || !library.enabled) {
        res.status(204).end();
        return;
      }
    }

    const item = toPlexLibraryItem(metadata);
    logger.info('Received Plex library webhook', {
      label: 'Plex Webhook',
      event: payload.event,
      title: metadata?.title,
      ratingKey: metadata?.ratingKey,
      type: metadata?.type,
      librarySectionID: libraryId,
      hasGuid: typeof metadata?.guid === 'string',
      hasMedia: Array.isArray(metadata?.Media),
      targeted: item !== undefined,
    });
    queuePlexRecentScan(item);
    res.status(202).json({ queued: true });
  } catch (e) {
    logger.warn('Invalid Plex webhook payload', {
      label: 'Plex Webhook',
      errorMessage: e instanceof Error ? e.message : String(e),
    });
    res.status(400).json({ message: 'Invalid Plex webhook payload.' });
  }
}
