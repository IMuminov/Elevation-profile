import type { Stop } from '../loads/api';
import { placeOf } from '../loads/summary';
import { zoneForState } from '../loads/time';

export function destinationTime(ts: number, destination?: Stop | null) {
  const timeZone = zoneForState(placeOf(destination)?.state);
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(ts);
  return timeZone ? time : time + ' (device time)';
}
