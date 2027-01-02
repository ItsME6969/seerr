import { parsePlexNotification } from '@server/lib/plexWebSocket';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

describe('Plex WebSocket notifications', () => {
  it('parses created movie timeline entries', () => {
    const items = parsePlexNotification(
      JSON.stringify({
        NotificationContainer: {
          type: 'timeline',
          TimelineEntry: {
            state: 0,
            type: 1,
            ratingKey: 681,
            title: 'Home Alone',
            librarySectionID: 3,
          },
        },
      })
    );

    assert.deepEqual(items, [
      {
        type: 'movie',
        ratingKey: '681',
        title: 'Home Alone',
        guid: undefined,
        librarySectionID: 3,
        addedAt: undefined,
        updatedAt: undefined,
      },
    ]);
  });

  it('parses show entries and extracts the rating key from the metadata path', () => {
    const items = parsePlexNotification(
      JSON.stringify({
        NotificationContainer: {
          type: 'timeline',
          TimelineEntry: [
            {
              state: '0',
              type: 2,
              key: '/library/metadata/682',
              title: 'The Test Show',
            },
          ],
        },
      })
    );

    assert.equal(items[0]?.ratingKey, '682');
    assert.equal(items[0]?.type, 'show');
  });

  it('ignores non-created and non-timeline notifications', () => {
    assert.deepEqual(
      parsePlexNotification(
        JSON.stringify({
          NotificationContainer: {
            type: 'playing',
            TimelineEntry: { state: 0, type: 1, ratingKey: '1' },
          },
        })
      ),
      []
    );
    assert.deepEqual(
      parsePlexNotification(
        JSON.stringify({
          NotificationContainer: {
            type: 'timeline',
            TimelineEntry: { state: 5, type: 1, ratingKey: '1' },
          },
        })
      ),
      []
    );
  });

  it('accepts the completed timeline state for a newly created item', () => {
    const items = parsePlexNotification(
      JSON.stringify({
        NotificationContainer: {
          type: 'timeline',
          TimelineEntry: {
            state: 5,
            metadataState: 'created',
            type: 1,
            ratingKey: '683',
            title: 'Newly Indexed Movie',
          },
        },
      })
    );

    assert.equal(items[0]?.ratingKey, '683');
  });

  it('accepts metadata updates for an existing item', () => {
    const items = parsePlexNotification(
      JSON.stringify({
        NotificationContainer: {
          type: 'timeline',
          TimelineEntry: {
            state: 5,
            metadataState: 'updated',
            type: 1,
            ratingKey: '683',
            title: 'Existing Movie With A New Version',
          },
        },
      })
    );

    assert.equal(items[0]?.ratingKey, '683');
  });

  it('parses Plex itemID and sectionID timeline fields', () => {
    const items = parsePlexNotification(
      JSON.stringify({
        NotificationContainer: {
          type: 'timeline',
          TimelineEntry: {
            state: 0,
            metadataState: 'created',
            type: 1,
            itemID: '684',
            sectionID: '3',
            title: 'Plex Timeline Movie',
          },
        },
      })
    );

    assert.equal(items[0]?.ratingKey, '684');
    assert.equal(items[0]?.librarySectionID, '3');
  });

  it('uses the rating key when Plex sends an empty initial title', () => {
    const items = parsePlexNotification(
      JSON.stringify({
        NotificationContainer: {
          type: 'timeline',
          TimelineEntry: {
            state: 0,
            metadataState: 'created',
            type: 1,
            itemID: '685',
            sectionID: '3',
            title: '',
          },
        },
      })
    );

    assert.equal(items[0]?.title, 'Plex item 685');
  });
});
