import type { PlexLibraryItem } from '@server/api/plexapi';
import { getRepository } from '@server/datasource';
import { User } from '@server/entity/User';
import {
  queuePlexRecentScan,
  toPlexLibraryItem,
  type PlexWebhookMetadata,
} from '@server/lib/plexWebhook';
import { getSettings, type PlexSettings } from '@server/lib/settings';
import logger from '@server/logger';

const RECONNECT_DELAY_MS = 5_000;

interface PlexTimelineEntry {
  state?: number | string;
  metadataState?: string;
  type?: number | string;
  itemID?: number | string;
  sectionID?: number | string;
  ratingKey?: number | string;
  key?: string;
  title?: string;
  guid?: string;
  librarySectionID?: number | string;
  addedAt?: number;
  updatedAt?: number;
}

interface PlexNotificationContainer {
  type?: string;
  TimelineEntry?: PlexTimelineEntry | PlexTimelineEntry[];
}

interface PlexNotificationMessage {
  NotificationContainer?: PlexNotificationContainer;
}

let socket: WebSocket | undefined;
let reconnectTimer: NodeJS.Timeout | undefined;
let stopped = true;

function getWebSocketUrl(settings: PlexSettings, token: string): string {
  const protocol = settings.useSsl ? 'wss' : 'ws';
  const query = new URLSearchParams({ 'X-Plex-Token': token });
  return `${protocol}://${settings.ip}:${settings.port}/:/websockets/notifications?${query}`;
}

function getWebSocketDisplayUrl(settings: PlexSettings): string {
  const protocol = settings.useSsl ? 'wss' : 'ws';
  return `${protocol}://<plex-host>:${settings.port}/:/websockets/notifications`;
}

function mediaType(
  type: number | string | undefined
): PlexLibraryItem['type'] | undefined {
  if (typeof type === 'string') {
    if (['movie', 'show', 'season', 'episode'].includes(type)) {
      return type as PlexLibraryItem['type'];
    }

    const numericType = Number(type);
    if (!Number.isNaN(numericType)) {
      return mediaType(numericType);
    }
  }

  return {
    1: 'movie',
    2: 'show',
    3: 'season',
    4: 'episode',
  }[Number(type)] as PlexLibraryItem['type'] | undefined;
}

function ratingKey(entry: PlexTimelineEntry): string | undefined {
  if (entry.itemID !== undefined) {
    return String(entry.itemID);
  }

  if (entry.ratingKey !== undefined) {
    return String(entry.ratingKey);
  }

  return entry.key?.match(/\/library\/metadata\/(\d+)/)?.[1];
}

function isPotentialLibraryEvent(data: string): boolean {
  return (
    /"type"\s*:\s*"timeline"/.test(data) &&
    (/(?:"state"\s*:\s*(?:0|"0"))/.test(data) ||
      /"metadataState"\s*:\s*"(?:created|updated)"/.test(data))
  );
}

function parsePlexNotificationMessage(
  parsed: PlexNotificationMessage
): PlexWebhookMetadata[] {
  const container = parsed.NotificationContainer;

  if (container?.type !== 'timeline') {
    return [];
  }

  const entries = Array.isArray(container.TimelineEntry)
    ? container.TimelineEntry
    : container.TimelineEntry
      ? [container.TimelineEntry]
      : [];

  return entries.flatMap((entry) => {
    const isLibraryChange =
      Number(entry.state) === 0 ||
      (Number(entry.state) === 5 &&
        (entry.metadataState === 'created' ||
          entry.metadataState === 'updated'));
    if (!isLibraryChange) {
      return [];
    }

    const key = ratingKey(entry);
    const type = mediaType(entry.type);
    if (!key || !type) {
      return [];
    }

    return [
      {
        ratingKey: key,
        title: entry.title?.trim() || `Plex item ${key}`,
        type,
        guid: entry.guid,
        librarySectionID: entry.sectionID ?? entry.librarySectionID,
        addedAt: entry.addedAt,
        updatedAt: entry.updatedAt,
      },
    ];
  });
}

export function parsePlexNotification(message: string): PlexWebhookMetadata[] {
  return parsePlexNotificationMessage(
    JSON.parse(message) as PlexNotificationMessage
  );
}

function handleMessage(data: string): void {
  if (!isPotentialLibraryEvent(data)) {
    return;
  }

  let message: PlexNotificationMessage;
  try {
    message = JSON.parse(data) as PlexNotificationMessage;
  } catch (e) {
    logger.debug('Ignored invalid Plex WebSocket notification', {
      label: 'Plex WebSocket',
      errorMessage: e instanceof Error ? e.message : String(e),
    });
    return;
  }

  let metadata: PlexWebhookMetadata[];
  try {
    metadata = parsePlexNotificationMessage(message);
  } catch {
    return;
  }

  const settings = getSettings();
  for (const entry of metadata) {
    const libraryId = entry.librarySectionID;
    const library = settings.plex.libraries.find(
      (configuredLibrary) => configuredLibrary.id === String(libraryId)
    );
    if (libraryId !== undefined && (!library || !library.enabled)) {
      logger.debug('Ignored Plex library WebSocket notification', {
        label: 'Plex WebSocket',
        reason: library ? 'library-disabled' : 'library-not-configured',
        title: entry.title,
        ratingKey: entry.ratingKey,
        type: entry.type,
        librarySectionID: libraryId,
      });
      continue;
    }

    const item = toPlexLibraryItem(entry);
    if (!item) {
      logger.debug('Ignored incomplete Plex library WebSocket notification', {
        label: 'Plex WebSocket',
        title: entry.title,
        ratingKey: entry.ratingKey,
        type: entry.type,
        librarySectionID: libraryId,
      });
      continue;
    }

    logger.info('Received Plex library WebSocket notification', {
      label: 'Plex WebSocket',
      title: item.title,
      ratingKey: item.ratingKey,
      type: item.type,
      librarySectionID: libraryId,
    });
    queuePlexRecentScan(item);
  }
}

async function connect(): Promise<void> {
  if (stopped) {
    return;
  }

  const settings = getSettings();
  if (!settings.main.plexWebSocketEnabled) {
    logger.info('Plex WebSocket listener is disabled in settings', {
      label: 'Plex WebSocket',
    });
    return;
  }

  if (!settings.plex.ip || !settings.plex.port) {
    logger.info('Plex WebSocket listener is waiting for Plex configuration', {
      label: 'Plex WebSocket',
    });
    return;
  }

  try {
    const admin = await getRepository(User).findOne({
      select: { id: true, plexToken: true },
      where: { id: 1 },
    });
    if (!admin?.plexToken) {
      logger.info('Plex WebSocket listener is waiting for the Plex token', {
        label: 'Plex WebSocket',
      });
      return;
    }

    logger.info('Connecting to Plex WebSocket notifications', {
      label: 'Plex WebSocket',
      url: getWebSocketDisplayUrl(settings.plex),
    });
    const nextSocket = new WebSocket(
      getWebSocketUrl(settings.plex, admin.plexToken)
    );
    socket = nextSocket;

    nextSocket.addEventListener('open', () => {
      logger.info('Connected to Plex WebSocket notifications', {
        label: 'Plex WebSocket',
      });
    });
    nextSocket.addEventListener('message', (event) => {
      if (typeof event.data === 'string') {
        handleMessage(event.data);
      }
    });
    nextSocket.addEventListener('error', () => {
      logger.warn('Plex WebSocket notification connection error', {
        label: 'Plex WebSocket',
        url: getWebSocketDisplayUrl(settings.plex),
      });
    });
    nextSocket.addEventListener('close', (event) => {
      if (socket === nextSocket) {
        socket = undefined;
      }
      if (!stopped && !reconnectTimer) {
        logger.warn('Plex WebSocket notification connection closed', {
          label: 'Plex WebSocket',
          reconnectInMs: RECONNECT_DELAY_MS,
          closeCode: event.code,
          closeReason: event.reason || undefined,
          wasClean: event.wasClean,
        });
        reconnectTimer = setTimeout(() => {
          reconnectTimer = undefined;
          void connect();
        }, RECONNECT_DELAY_MS);
      }
    });
  } catch (e) {
    logger.warn('Unable to connect to Plex WebSocket notifications', {
      label: 'Plex WebSocket',
      errorMessage: e instanceof Error ? e.message : String(e),
      reconnectInMs: RECONNECT_DELAY_MS,
    });
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined;
      void connect();
    }, RECONNECT_DELAY_MS);
  }
}

export function startPlexWebSocketListener(): void {
  stopped = false;
  logger.info('Starting Plex WebSocket notification listener', {
    label: 'Plex WebSocket',
  });
  void connect();
}

export function stopPlexWebSocketListener(): void {
  stopped = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }
  socket?.close();
  socket = undefined;
}

export function restartPlexWebSocketListener(): void {
  stopPlexWebSocketListener();
  startPlexWebSocketListener();
}
