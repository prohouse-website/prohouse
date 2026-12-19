export const sydney = 'Australia/Sydney';
const wallClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: sydney, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export function sydneyTime(instant) {
  return wallClock.format(new Date(instant)).replace(' ', 'T');
}

export function toInstant(local) {
  if (typeof local !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) {
    throw new Error('Choose a date and time in Sydney.');
  }
  const wall = Date.parse(local + 'Z');
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== local) {
    throw new Error('Choose a valid Sydney date and time.');
  }
  const offsets = new Set([-24, 0, 24].map(hours => {
    const sample = wall + hours * 3_600_000;
    return Date.parse(sydneyTime(sample) + 'Z') - sample;
  }));
  const matches = [...offsets].map(offset => wall - offset).filter(value => sydneyTime(value) === local);
  if (matches.length !== 1) {
    throw new Error('That Sydney time is skipped or repeated during daylight saving. Choose another time.');
  }
  return new Date(matches[0]).toISOString();
}
