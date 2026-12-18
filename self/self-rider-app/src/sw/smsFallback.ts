export interface OfflineSmsBeaconInput {
  riderId: string;
  lat: number;
  lng: number;
  peakG: number;
  crashScore: number;
  speedKmh: number;
  gatewayPhone?: string;
}

const OFFLINE_QUEUE_KEY = 'resqnet_self_offline_beacons_v1';

export function formatOfflineSmsBeacon(input: OfflineSmsBeaconInput): string {
  return [
    'RESQNET1',
    input.riderId,
    `${input.lat.toFixed(6)},${input.lng.toFixed(6)}`,
    input.peakG.toFixed(1),
    Math.round(input.crashScore).toString(),
    Math.round(input.speedKmh).toString(),
  ].join('|');
}

export function buildSmsFallbackHref(input: OfflineSmsBeaconInput): string {
  const gateway = input.gatewayPhone ?? '+919900001122';
  const body = formatOfflineSmsBeacon(input);
  return `sms:${gateway}?body=${encodeURIComponent(body)}`;
}

export function queueOfflineBeacon(input: OfflineSmsBeaconInput): string {
  const payload = formatOfflineSmsBeacon(input);
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    list.push(payload);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list.slice(-10)));
  } catch {
    // Ignore storage quota errors in restricted webviews
  }
  return payload;
}

export function getQueuedOfflineBeacons(): string[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function clearQueuedOfflineBeacons(): void {
  try {
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
  } catch {
    // Ignore
  }
}
