// Notification channels. Webhook is fully implemented; email/Telegram are scaffolded.

export interface NotificationPayload {
  severity: string;
  message: string;
  serverId?: string | null;
  metric?: string;
  value?: number;
  ts?: string;
}

export async function sendNotification(channel: string | null, payload: NotificationPayload): Promise<boolean> {
  if (!channel) return false;
  // Webhook channel: POST JSON.
  if (channel.startsWith('http://') || channel.startsWith('https://')) {
    try {
      const res = await fetch(channel, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'fleetpanel', ...payload }),
      });
      return res.ok;
    } catch (err) {
      console.warn('[fleetpanel] webhook notification failed:', (err as Error).message);
      return false;
    }
  }
  // `console` channel for local testing.
  if (channel === 'console') {
    console.log('[fleetpanel] notification:', payload);
    return true;
  }
  // TODO: `email:user@example.com` via SMTP; `telegram:<chatId>` via Telegram Bot API.
  console.warn('[fleetpanel] unsupported notification channel:', channel);
  return false;
}
