// Bridge authenticated Hostex booking events to the user's ChatGPT Gmail trigger.
// Destination is a Worker secret; no booking/guest details are sent or persisted.
const END = Date.parse('2027-01-31T13:00:00Z'); // 1 February 00:00 AEDT
const EVENT = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
const emailAddress = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export function shouldWakeYield(payload, env, now = Date.now()) {
  if (!(typeof env.YIELD_WAKEUP_EMAIL === 'string' && emailAddress.test(env.YIELD_WAKEUP_EMAIL) &&
        env.RESEND_API_KEY && Number.isFinite(now) && now < END &&
        typeof payload?.event_id === 'string' && EVENT.test(payload.event_id))) return false;
  const envelope = payload.data ?? payload.reservation ?? payload;
  const stay = envelope.reservation ?? envelope;
  // Narrow the wake-up to the approved property/date scope when Hostex includes
  // these fields. For thin event payloads, ChatGPT verifies the booking in Hostex.
  if (stay.property_id != null && !['12493596','12583434','12583435'].includes(String(stay.property_id))) return false;
  const isDate = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x);
  if (isDate(stay.check_in_date) && stay.check_in_date > '2027-01-31') return false;
  if (isDate(stay.check_out_date) && stay.check_out_date <= '2027-01-02') return false;
  // Some reservation updates explicitly identify a transition into accepted status.
  // No general reservation-update notifications: those would wake the agent unnecessarily.
  if (payload.event === 'reservation_created') return true;
  if (payload.event !== 'reservation_updated') return false;
  const previous = stay.previous_status ?? stay.old_status ?? envelope.previous_status ?? payload.previous_status;
  const status = stay.status ?? envelope.status;
  return status === 'accepted' && ['wait_accept','wait_pay','pending','unconfirmed'].includes(previous);
}

export async function sendYieldWakeup(payload, env, { sendFetch = fetch, now = Date.now(), sleep = wait } = {}) {
  if (!shouldWakeYield(payload, env, now)) return false;
  const id = payload.event_id.toUpperCase();
  const message = {
    from: 'ProHouse Yield <no-reply@prohouse.com.au>',
    to: [env.YIELD_WAKEUP_EMAIL],
    subject: 'ProHouse Auto Yield: Hostex reservation ' + id,
    text: 'Verified Hostex reservation event. Check January availability directly in Hostex and apply the approved yield rules. No guest data is included.'
  };
  // Retry transient transport failures only, using Resend's idempotency key for
  // duplicate Hostex deliveries. The webhook response itself is not delayed.
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await sendFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY,
          'Content-Type': 'application/json', 'Idempotency-Key': 'hostex-yield/' + id },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(5000)
      });
    } catch {
      if (attempt === 2) throw Error('Yield wake-up transport failed');
      await sleep(500 * (attempt + 1)); continue;
    }
    if (response.ok) return true;
    if ((response.status !== 429 && response.status < 500) || attempt === 2)
      throw Error('Yield wake-up delivery failed (HTTP ' + response.status + ')');
    await sleep(500 * (attempt + 1));
  }
  return false;
}
