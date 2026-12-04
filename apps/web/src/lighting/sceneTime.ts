import type { Vec3 } from '../geom/types';

export const DAY_MINUTES = 24 * 60;
export const MINUTE_MS = 60_000;
const DAY_MS = DAY_MINUTES * MINUTE_MS;
const RAD = Math.PI / 180;
const REGIONAL_LATITUDE = 49 * RAD;
const HOME_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'CET',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
});

export interface SceneTime {
  day: number;
  minute: number;
  offset: number;
}

export function homeTime(now: number): SceneTime {
  const parts = HOME_TIME.formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const day = Date.UTC(read('year'), read('month') - 1, read('day'));
  const minute = read('hour') * 60 + read('minute');
  return {
    day,
    minute,
    offset: (day + minute * MINUTE_MS) / MINUTE_MS - Math.floor(now / MINUTE_MS),
  };
}

export function atSceneMinute(time: SceneTime, minute: number): SceneTime {
  const wall = time.day + minute * MINUTE_MS;
  const summer = homeTime(wall - 120 * MINUTE_MS);
  const winter = homeTime(wall - 60 * MINUTE_MS);
  const offset =
    time.offset === summer.offset && summer.minute === minute
      ? summer.offset
      : winter.minute === minute
        ? winter.offset
        : summer.offset;
  return { day: time.day, minute, offset };
}

export const wrapMinute = (minute: number) => ((minute % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

export function clockText(minute: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
}

export function clockMinute(text: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : undefined;
}

export function solarDirection(time: SceneTime, northBearing: number): Vec3 {
  const year = new Date(time.day).getUTCFullYear();
  const dayOfYear = (time.day - Date.UTC(year, 0, 0)) / DAY_MS;
  const season = (2 * Math.PI * (dayOfYear - 81)) / 365.2422;
  const declination = 23.44 * RAD * Math.sin(season);
  const equationOfTime =
    9.87 * Math.sin(2 * season) - 7.53 * Math.cos(season) - 1.5 * Math.sin(season);
  const hourAngle = ((time.minute - (time.offset - 60) + equationOfTime - 720) * RAD) / 4;
  const east = -Math.cos(declination) * Math.sin(hourAngle);
  const south =
    Math.sin(REGIONAL_LATITUDE) * Math.cos(declination) * Math.cos(hourAngle) -
    Math.cos(REGIONAL_LATITUDE) * Math.sin(declination);
  const up =
    Math.sin(REGIONAL_LATITUDE) * Math.sin(declination) +
    Math.cos(REGIONAL_LATITUDE) * Math.cos(declination) * Math.cos(hourAngle);
  const bearing = northBearing * RAD;
  return [
    east * Math.cos(bearing) - south * Math.sin(bearing),
    up,
    east * Math.sin(bearing) + south * Math.cos(bearing),
  ];
}
