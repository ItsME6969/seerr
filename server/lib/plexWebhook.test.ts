import type { PlexLibraryItem } from '@server/api/plexapi';
import { plexWebhookHandler } from '@server/lib/plexWebhook';
import { plexRecentScanner } from '@server/lib/scanners/plex';
import { getSettings } from '@server/lib/settings';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

const TOKEN = 'test-plex-webhook-token';
const SERVER_ID = 'test-plex-server-id';

function response() {
  const result = { statusCode: 200, body: undefined as unknown };
  return {
    result,
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(body: unknown) {
      result.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

function request(
  payload: unknown,
  options: { contentType?: string; token?: string } = {}
) {
  return {
    query: { token: options.token ?? TOKEN },
    body: Buffer.from(JSON.stringify(payload)),
    header(name: string) {
      return name.toLowerCase() === 'content-type'
        ? (options.contentType ?? 'application/json')
        : undefined;
    },
  };
}

function movie(ratingKey = 'movie-1'): PlexLibraryItem {
  return {
    ratingKey,
    title: 'Webhook Movie',
    guid: 'plex://movie/webhook-movie',
    type: 'movie',
    addedAt: 1_700_000_000,
    updatedAt: 1_700_000_000,
    Media: [],
  };
}

describe('Plex webhook handler', () => {
  beforeEach(() => {
    const settings = getSettings();
    settings.main.plexWebhookToken = TOKEN;
    settings.plex.machineId = SERVER_ID;
    settings.plex.libraries = [
      { id: '1', name: 'Movies', enabled: true, type: 'movie' },
      { id: '2', name: 'Disabled', enabled: false, type: 'movie' },
    ];
    mock.timers.enable({ apis: ['setTimeout'] });
  });

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
  });

  it('rejects an invalid token', () => {
    const res = response();

    plexWebhookHandler(
      request({ event: 'library.new' }, { token: 'wrong-token' }) as never,
      res as never
    );

    assert.equal(res.result.statusCode, 401);
  });

  it('rejects a webhook from an unknown or missing Plex server', () => {
    for (const payload of [
      { event: 'library.new', Metadata: movie() },
      {
        event: 'library.new',
        Server: { uuid: 'other-server' },
        Metadata: movie(),
      },
    ]) {
      const res = response();
      plexWebhookHandler(request(payload) as never, res as never);
      assert.equal(res.result.statusCode, 403);
    }
  });

  it('ignores events and disabled libraries', () => {
    const run = mock.method(plexRecentScanner, 'run');
    const targeted = mock.method(plexRecentScanner, 'runTargeted');

    const nonLibraryEvent = response();
    plexWebhookHandler(
      request({ event: 'media.play', Server: { uuid: SERVER_ID } }) as never,
      nonLibraryEvent as never
    );
    assert.equal(nonLibraryEvent.result.statusCode, 204);

    const disabledLibrary = response();
    plexWebhookHandler(
      request({
        event: 'library.new',
        Server: { uuid: SERVER_ID },
        Metadata: { ...movie(), librarySectionID: '2' },
      }) as never,
      disabledLibrary as never
    );
    assert.equal(disabledLibrary.result.statusCode, 204);
    assert.equal(run.mock.callCount(), 0);
    assert.equal(targeted.mock.callCount(), 0);
  });

  it('parses multipart payloads and coalesces metadata into one targeted scan', async () => {
    const targeted = mock.method(
      plexRecentScanner,
      'runTargeted',
      async () => undefined
    );
    const boundary = 'plex-test-boundary';
    const payload = JSON.stringify({
      event: 'library.new',
      Server: { uuid: SERVER_ID },
      Metadata: movie(),
    });
    const multipartRequest = request(
      {},
      {
        contentType: `multipart/form-data; boundary=${boundary}`,
      }
    );
    multipartRequest.body = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n${payload}\r\n--${boundary}--\r\n`
    );
    const multipartResponse = response();
    plexWebhookHandler(multipartRequest as never, multipartResponse as never);

    const secondResponse = response();
    plexWebhookHandler(
      request({
        event: 'library.new',
        Server: { uuid: SERVER_ID },
        Metadata: { ...movie('movie-2'), librarySectionID: '1' },
      }) as never,
      secondResponse as never
    );

    assert.equal(multipartResponse.result.statusCode, 202);
    assert.equal(secondResponse.result.statusCode, 202);
    mock.timers.tick(30_000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(targeted.mock.callCount(), 1);
    const [items] = targeted.mock.calls[0]?.arguments ?? [];
    assert.deepEqual(
      (items as PlexLibraryItem[]).map((item) => item.ratingKey),
      ['movie-1', 'movie-2']
    );
  });

  it('falls back to the recently-added scan when metadata is insufficient', async () => {
    const run = mock.method(plexRecentScanner, 'run', async () => undefined);
    const res = response();

    plexWebhookHandler(
      request({
        event: 'library.new',
        Server: { uuid: SERVER_ID },
        Metadata: { title: 'Incomplete metadata', librarySectionID: '1' },
      }) as never,
      res as never
    );

    assert.equal(res.result.statusCode, 202);
    mock.timers.tick(30_000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(run.mock.callCount(), 1);
  });

  it('debounces movies for 5 seconds and series for 30 seconds independently', async () => {
    const targeted = mock.method(
      plexRecentScanner,
      'runTargeted',
      async () => undefined
    );

    const send = (metadata: Record<string, unknown>) => {
      const res = response();
      plexWebhookHandler(
        request({
          event: 'library.new',
          Server: { uuid: SERVER_ID },
          Metadata: { librarySectionID: '1', ...metadata },
        }) as never,
        res as never
      );
      assert.equal(res.result.statusCode, 202);
    };

    send({ ...movie('movie-fast'), type: 'movie' });
    send({
      ratingKey: 'show-slow',
      title: 'Webhook Show',
      guid: 'plex://show/webhook-show',
      type: 'show',
    });

    mock.timers.tick(4_999);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(targeted.mock.callCount(), 0);

    mock.timers.tick(1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(targeted.mock.callCount(), 1);
    assert.equal(
      (targeted.mock.calls[0]?.arguments[0] as PlexLibraryItem[])[0]?.type,
      'movie'
    );

    mock.timers.tick(24_999);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(targeted.mock.callCount(), 1);

    mock.timers.tick(1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(targeted.mock.callCount(), 2);
    assert.equal(
      (targeted.mock.calls[1]?.arguments[0] as PlexLibraryItem[])[0]?.type,
      'show'
    );
  });

  it('targets Plex movie metadata without optional guid or Media fields', async () => {
    const targeted = mock.method(
      plexRecentScanner,
      'runTargeted',
      async () => undefined
    );
    const res = response();

    plexWebhookHandler(
      request({
        event: 'library.new',
        Server: { uuid: SERVER_ID },
        Metadata: {
          ratingKey: 'movie-with-minimal-metadata',
          title: 'Minimal Movie Metadata',
          type: 'movie',
          librarySectionID: '1',
        },
      }) as never,
      res as never
    );

    assert.equal(res.result.statusCode, 202);
    mock.timers.tick(30_000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(targeted.mock.callCount(), 1);
  });
});
