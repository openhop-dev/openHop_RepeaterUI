import type { SystemStats } from '@/types/api';

export function getRadioWarning(stats: SystemStats | null, translate?: (key: string, params: Record<string, unknown>) => string) {
  const text = (key: string, fallback: string, params: Record<string, unknown> = {}) =>
    translate ? translate('interface.' + key, params) : fallback;
  const disconnected = stats?.modem_disconnected;
  if (disconnected?.length) {
    const kinds = new Set(disconnected.map((label) => label.split(':').pop()?.trim()));
    const transport =
      kinds.has('modem_usb') && kinds.has('modem_tcp')
        ? text('usbAndTcp', 'USB and TCP')
        : kinds.has('modem_usb')
          ? 'USB'
          : kinds.has('modem_tcp')
            ? 'TCP'
            : text('modem', 'modem');
    const multiple = disconnected.length > 1;
    const reason =
      stats?.radio_error?.trim().replace(/[.!?]+$/, '') ||
      text(multiple ? 'cannotConnectModems' : 'cannotConnectModem', `Cannot connect to the configured modem${multiple ? 's' : ''}`);
    return {
      title: text('modemDisconnected', `Modem disconnected (${disconnected.join(', ')})`, { names: disconnected.join(', ') }),
      details: `${reason}. ${text(multiple ? 'checkConnections' : 'checkConnection', `Check ${multiple ? 'their' : 'its'} ${transport} connection${multiple ? 's' : ''}.`, { transport })}`,
    };
  }
  if (String(stats?.radio_status ?? '').toLowerCase() !== 'degraded') return null;
  return {
    title: text('radioDegraded', `Radio degraded (${stats?.config?.radio_type ?? 'configured radio'})`, { radio: stats?.config?.radio_type ?? text('configuredRadio', 'configured radio') }),
    details: stats?.radio_error || text('radioInitFailed', 'Radio initialization failed'),
  };
}
