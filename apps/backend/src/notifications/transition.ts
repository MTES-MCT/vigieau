import {
  ZONE_TYPES,
  type SubscriptionSituation,
  type ZoneType,
} from '../zones/zone-publication-reader';

export const LEVELS = [
  'pas_restriction',
  'vigilance',
  'alerte',
  'alerte_renforcee',
  'crise',
] as const;
export type Level = (typeof LEVELS)[number];

function known(value: string): value is Level {
  return LEVELS.some((level) => level === value);
}

export function transition(
  previous: Partial<Record<ZoneType, string>> | null,
  subscribed: string[],
  current: SubscriptionSituation,
) {
  const changed: ZoneType[] = [];
  const target: Partial<Record<ZoneType, string>> = {};
  let initialize = false;
  let unavailable = false;
  for (const type of ZONE_TYPES) {
    const before = previous?.[type];
    const after = current[type];
    const tracked = subscribed.includes(type);
    if (!known(after)) {
      if (tracked) unavailable = true;
      if (known(before)) target[type] = before;
      continue;
    }
    target[type] = after;
    if (!tracked) continue;
    if (!known(before)) initialize = true;
    else if (before !== after) changed.push(type);
  }
  return { changed, initialize, unavailable, target, current };
}
