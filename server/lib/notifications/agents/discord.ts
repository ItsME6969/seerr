import {
  DISCORD_SNOWFLAKE_REGEX,
  EmbedColors,
} from '@server/constants/discord';
import { IssueStatus, IssueTypeName } from '@server/constants/issue';
import { getRepository } from '@server/datasource';
import { User } from '@server/entity/User';
import { getIntl } from '@server/i18n';
import globalMessages from '@server/i18n/globalMessages';
import type { NotificationAgentDiscord } from '@server/lib/settings';
import { NotificationAgentKey, getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import type { AvailableLocale } from '@server/types/languages';
import axios from 'axios';
import {
  Notification,
  hasNotificationType,
  shouldSendAdminNotification,
} from '..';
import type { NotificationAgent, NotificationPayload } from './agent';
import { BaseAgent } from './agent';

const isValidSnowflake = (id: string): boolean =>
  DISCORD_SNOWFLAKE_REGEX.test(id);

const DEFAULT_AVATAR_URL =
  'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/seerr.png';
const LOCAL_AVATAR_PATH = '/images/seerr-discord.png';

const getRequesterTagDiscordId = (
  requesterTag?: string
): string | undefined => {
  const match = requesterTag?.match(/(?:^|-)(\d{17,20})$/);
  return match && isValidSnowflake(match[1]) ? match[1] : undefined;
};

const getDiscordUserProfileLink = (
  user: User | undefined,
  discordId?: string
): string | undefined => {
  const id = discordId ?? user?.settings?.discordIds?.find(isValidSnowflake);

  return id
    ? `[${user?.displayName ?? 'Discord user'}](https://discord.com/users/${id})`
    : user?.displayName;
};

interface DiscordImageEmbed {
  url?: string;
  proxy_url?: string;
  height?: number;
  width?: number;
}

interface Field {
  name: string;
  value: string;
  inline?: boolean;
}
interface DiscordRichEmbed {
  title?: string;
  type?: 'rich';
  description?: string;
  url?: string;
  timestamp?: string;
  color?: number;
  footer?: {
    text: string;
    icon_url?: string;
    proxy_icon_url?: string;
  };
  image?: DiscordImageEmbed;
  thumbnail?: DiscordImageEmbed;
  provider?: {
    name?: string;
    url?: string;
  };
  author?: {
    name?: string;
    url?: string;
    icon_url?: string;
    proxy_icon_url?: string;
  };
  fields?: Field[];
}

interface DiscordWebhookPayload {
  embeds: DiscordRichEmbed[];
  username?: string;
  avatar_url?: string;
  tts: boolean;
  content?: string;
  allowed_mentions?: {
    parse?: ('users' | 'roles' | 'everyone')[];
    roles?: string[];
    users?: string[];
  };
}

class DiscordAgent
  extends BaseAgent<NotificationAgentDiscord>
  implements NotificationAgent
{
  protected getSettings(): NotificationAgentDiscord {
    if (this.settings) {
      return this.settings;
    }

    const settings = getSettings();

    return settings.notifications.agents.discord;
  }

  public buildEmbed(
    type: Notification,
    payload: NotificationPayload,
    locale?: AvailableLocale
  ): DiscordRichEmbed {
    const intl = getIntl(locale);
    const settings = getSettings();
    const { applicationUrl } = settings.main;
    const { embedPoster, options } = settings.notifications.agents.discord;
    const includeRequestStatusLink = options.includeRequestStatusLink ?? false;

    const appUrl = includeRequestStatusLink
      ? applicationUrl || `http://localhost:${process.env.port || 5055}`
      : undefined;

    let color = EmbedColors.DARK_PURPLE;
    const fields: Field[] = [];

    if (payload.request) {
      const requestedBy =
        getDiscordUserProfileLink(
          payload.request.requestedBy,
          getRequesterTagDiscordId(payload.request.requesterTag)
        ) ?? payload.request.requestedBy.displayName;

      fields.push({
        name: intl.formatMessage(globalMessages.requestedBy),
        value: requestedBy ?? payload.request.requestedBy.displayName,
        inline: true,
      });

      let status = '';
      switch (type) {
        case Notification.MEDIA_PENDING:
          color = EmbedColors.ORANGE;
          status = appUrl
            ? `[${intl.formatMessage(globalMessages.pendingApproval)}](${appUrl}/requests)`
            : intl.formatMessage(globalMessages.pendingApproval);
          break;
        case Notification.MEDIA_APPROVED:
        case Notification.MEDIA_AUTO_APPROVED:
          color = EmbedColors.PURPLE;
          status = intl.formatMessage(globalMessages.processing);
          break;
        case Notification.MEDIA_AVAILABLE:
          color = EmbedColors.GREEN;
          status = intl.formatMessage(globalMessages.available);
          break;
        case Notification.MEDIA_DECLINED:
          color = EmbedColors.RED;
          status = intl.formatMessage(globalMessages.declined);
          break;
        case Notification.MEDIA_FAILED:
          color = EmbedColors.RED;
          status = intl.formatMessage(globalMessages.failed);
          break;
      }

      if (status) {
        fields.push({
          name: intl.formatMessage(globalMessages.requestStatus),
          value: status,
          inline: true,
        });
      }
    } else if (payload.comment) {
      fields.push({
        name: intl.formatMessage(globalMessages.commentFrom, {
          userName:
            getDiscordUserProfileLink(payload.comment.user) ??
            payload.comment.user.displayName,
        }),
        value: payload.comment.message,
        inline: false,
      });
    } else if (payload.issue) {
      fields.push(
        {
          name: intl.formatMessage(globalMessages.reportedBy),
          value:
            getDiscordUserProfileLink(payload.issue.createdBy) ??
            payload.issue.createdBy.displayName,
          inline: true,
        },
        {
          name: intl.formatMessage(globalMessages.issueType),
          value: IssueTypeName[payload.issue.issueType],
          inline: true,
        },
        {
          name: intl.formatMessage(globalMessages.issueStatus),
          value:
            payload.issue.status === IssueStatus.OPEN
              ? intl.formatMessage(globalMessages.open)
              : intl.formatMessage(globalMessages.resolved),
          inline: true,
        }
      );

      switch (type) {
        case Notification.ISSUE_CREATED:
        case Notification.ISSUE_REOPENED:
          color = EmbedColors.RED;
          break;
        case Notification.ISSUE_COMMENT:
          color = EmbedColors.ORANGE;
          break;
        case Notification.ISSUE_RESOLVED:
          color = EmbedColors.GREEN;
          break;
      }
    }

    for (const extra of payload.extra ?? []) {
      fields.push({
        name: extra.name,
        value: extra.value,
        inline: true,
      });
    }

    const url = applicationUrl
      ? payload.issue
        ? `${applicationUrl}/issues/${payload.issue.id}`
        : payload.media
          ? `${applicationUrl}/${payload.media.mediaType}/${payload.media.tmdbId}`
          : undefined
      : undefined;

    return {
      title: payload.subject,
      url,
      description: payload.message,
      color,
      timestamp: new Date().toISOString(),
      fields,
      thumbnail: embedPoster
        ? {
            url: payload.image,
          }
        : undefined,
    };
  }

  public shouldSend(): boolean {
    const settings = this.getSettings();

    if (settings.enabled && settings.options.webhookUrl) {
      return true;
    }

    return false;
  }

  public async send(
    type: Notification,
    payload: NotificationPayload
  ): Promise<boolean> {
    const settings = this.getSettings();

    if (
      !payload.notifySystem ||
      !hasNotificationType(type, settings.types ?? 0)
    ) {
      return true;
    }

    logger.debug('Sending Discord notification', {
      label: 'Notifications',
      type: Notification[type],
      subject: payload.subject,
    });

    const userMentions: string[] = [];

    try {
      const { applicationUrl } = getSettings().main;
      const defaultAvatarUrl = applicationUrl
        ? `${applicationUrl.replace(/\/$/, '')}${LOCAL_AVATAR_PATH}`
        : DEFAULT_AVATAR_URL;

      if (settings.options.enableMentions) {
        const userToMention =
          payload.notifyUser ??
          payload.request?.requestedBy ??
          payload.comment?.user ??
          payload.issue?.createdBy;
        const requesterTagDiscordId = getRequesterTagDiscordId(
          payload.request?.requesterTag
        );

        if (userToMention) {
          if (requesterTagDiscordId) {
            userMentions.push(`<@${requesterTagDiscordId}>`);
          } else if (
            userToMention.settings?.hasNotificationType(
              NotificationAgentKey.DISCORD,
              type
            ) &&
            userToMention.settings.discordIds?.length
          ) {
            const validIds =
              userToMention.settings.discordIds.filter(isValidSnowflake);
            userMentions.push(...validIds.map((id) => `<@${id}>`));
          }
        }

        if (payload.notifyAdmin) {
          const userRepository = getRepository(User);
          const users = await userRepository.find();

          userMentions.push(
            ...users
              .filter(
                (user) =>
                  user.settings?.hasNotificationType(
                    NotificationAgentKey.DISCORD,
                    type
                  ) &&
                  user.settings.discordIds?.length &&
                  shouldSendAdminNotification(type, user, payload)
              )
              .flatMap((user) =>
                user
                  .settings!.discordIds.filter((id) => isValidSnowflake(id))
                  .map((id) => `<@${id}>`)
              )
          );
        }
      }

      const uniqueUserMentions = [...new Set(userMentions)];
      const allowedUserIds = uniqueUserMentions.map((mention) =>
        mention.replace(/[<@>]/g, '')
      );

      const allowedRoleIds: string[] = [];

      if (
        settings.options.webhookRoleId &&
        isValidSnowflake(settings.options.webhookRoleId)
      ) {
        uniqueUserMentions.push(`<@&${settings.options.webhookRoleId}>`);
        allowedRoleIds.push(settings.options.webhookRoleId);
      }

      // Discord webhooks go to a channel, not per-user,
      // so if use user locale is set, we'll use the locale of the user being notified
      // if not, we'll use the default locale set in the notification settings
      const locale = settings.options.useUserLocale
        ? (payload.notifyUser?.settings?.locale as AvailableLocale)
        : (settings.options.locale as AvailableLocale);

      const webhookUrl = new URL(settings.options.webhookUrl);
      if (settings.options.webhookThreadId) {
        webhookUrl.searchParams.set(
          'thread_id',
          settings.options.webhookThreadId
        );
      }

      const embed = this.buildEmbed(type, payload, locale);
      const content = [
        uniqueUserMentions.join(' '),
        payload.event ? `**${payload.event}**` : undefined,
      ]
        .filter(Boolean)
        .join('\n');

      await axios.post(webhookUrl.toString(), {
        username: settings.options.botUsername
          ? settings.options.botUsername
          : getSettings().main.applicationTitle,
        avatar_url: settings.options.botAvatarUrl || defaultAvatarUrl,
        embeds: [embed],
        content,
        allowed_mentions: {
          users: allowedUserIds,
          roles: allowedRoleIds,
        },
      } as DiscordWebhookPayload);

      return true;
    } catch (e) {
      logger.error('Error sending Discord notification', {
        label: 'Notifications',
        type: Notification[type],
        subject: payload.subject,
        errorMessage: e.message,
        response: e?.response?.data,
      });

      return false;
    }
  }
}

export default DiscordAgent;
