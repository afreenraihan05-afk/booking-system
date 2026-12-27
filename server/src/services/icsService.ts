// server/src/services/icsService.ts
import { DateTime } from 'luxon';

export function buildIcsContent(params: {
  bookingId: number;
  title: string;
  description: string;
  location: string;
  startUtc: Date | string;
  endUtc: Date | string;
}): string {
  const fmt = (d: Date | string) =>
    DateTime.fromJSDate(new Date(d), { zone: 'utc' }).toFormat("yyyyMMdd'T'HHmmss'Z'");

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//IT-Simplera//Booking System//EN',
    'BEGIN:VEVENT',
    `UID:booking-${params.bookingId}@itsimplera.local`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(params.startUtc)}`,
    `DTEND:${fmt(params.endUtc)}`,
    `SUMMARY:${params.title}`,
    `DESCRIPTION:${params.description}`,
    `LOCATION:${params.location || 'Online'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function buildGoogleCalendarUrl(params: {
  title: string;
  description: string;
  location: string;
  startUtc: Date | string;
  endUtc: Date | string;
}): string {
  const fmt = (d: Date | string) =>
    DateTime.fromJSDate(new Date(d), { zone: 'utc' }).toFormat("yyyyMMdd'T'HHmmss'Z'");

  const url = new URL('https://calendar.google.com/calendar/render');
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', params.title);
  url.searchParams.set('details', params.description);
  url.searchParams.set('location', params.location || 'Online');
  url.searchParams.set('dates', `${fmt(params.startUtc)}/${fmt(params.endUtc)}`);
  return url.toString();
}