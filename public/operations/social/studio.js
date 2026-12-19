import { sydney, sydneyTime } from './time.js';

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-panel]')];
const boxes = [...document.querySelectorAll('[name=platform]')];
const sessionKey = 'prohouseRentalOwner';
const api = '/api/social/posts';
const owner = '/api/rental-v2/owner/';
const labels = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };
const dateLabel = new Intl.DateTimeFormat('en-AU', {
  timeZone: sydney, weekday: 'short', day: 'numeric', month: 'short',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
});
let current = null;
let month = sydneyTime(Date.now()).slice(0, 7);
let offset = 0;
let busy = false;
let dirty = false;
let mediaURL;

async function call(url, { method = 'GET', json, file, revision, raw } = {}) {
  const headers = new Headers();
  const token = sessionStorage.getItem(sessionKey);
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (revision) headers.set('If-Match', '"' + revision + '"');
  if (json) headers.set('Content-Type', 'application/json');
  const response = await fetch(url, {
    method, headers, cache: 'no-store', body: file || (json && JSON.stringify(json))
  });
  if (url.startsWith(api) && response.status === 403) {
    sessionStorage.removeItem(sessionKey);
    setSignedIn(false);
  }
  if (response.ok && raw) return response.blob();
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || data.message || 'Request failed.');
  return data;
}

async function run(work) {
  if (busy) return;
  busy = true;
  for (const name of ['desk', 'signin', 'signout']) $(name).inert = true;
  $('notice').textContent = '';
  try {
    await work();
  } catch (error) {
    $('notice').textContent = error.message;
  } finally {
    for (const name of ['desk', 'signin', 'signout']) $(name).inert = false;
    busy = false;
  }
}

function setSignedIn(signedIn) {
  $('signin').hidden = signedIn;
  $('desk').hidden = !signedIn;
  $('signout').hidden = !signedIn;
  if (!signedIn) {
    edit(null);
    $('posts').replaceChildren();
    $('days').replaceChildren();
    $('events').replaceChildren();
  }
}

function showPanel(panel) {
  for (const tab of tabs) {
    $(tab.dataset.panel).hidden = tab.dataset.panel !== panel;
    if (tab.dataset.panel === panel) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
}

function clearPreview() {
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  mediaURL = null;
  $('media-preview').replaceChildren();
}

function paintPost() {
  $('composer-title').textContent = current ? 'Edit post' : 'Create post';
  $('post-status').textContent = current ? (current.scheduledAt ? 'Planned' : 'Draft') : 'Unsaved';
  $('save-draft').textContent = current?.scheduledAt ? 'Move to draft' : 'Save draft';
  $('delete-post').hidden = !current;
  $('attached').hidden = !current?.media;
  $('media-name').textContent = current?.media?.name || '';
  clearPreview();
}

function edit(post) {
  current = post;
  $('caption').value = post?.caption || '';
  $('hashtags').value = post?.hashtags || '';
  $('schedule').value = post?.scheduledAt ? sydneyTime(post.scheduledAt) : '';
  $('media').value = '';
  for (const box of boxes) box.checked = post?.platforms.includes(box.value) || false;
  dirty = false;
  paintPost();
}

function canDiscard() {
  return !dirty || confirm('Discard unsaved edits to this post?');
}

function postButton(post) {
  const button = document.createElement('button');
  button.className = 'secondary';
  const title = document.createElement('span');
  title.textContent = post.caption.trim().split('\n')[0].slice(0, 85) || 'Untitled post';
  const detail = document.createElement('small');
  detail.textContent = [
    post.scheduledAt ? 'Planned · ' + dateLabel.format(new Date(post.scheduledAt)) : 'Draft',
    ...post.platforms.map(platform => labels[platform])
  ].join(' · ');
  button.append(title, detail);
  button.onclick = () => {
    if (!canDiscard()) return;
    run(async () => {
      edit(await call(api + '/' + post.id));
      showPanel('create');
      $('caption').focus();
    });
  };
  return button;
}

function renderCalendar(posts) {
  const [year, number] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1));
  $('month-title').textContent = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'UTC', month: 'long', year: 'numeric'
  }).format(first);
  const days = $('days');
  const today = sydneyTime(Date.now()).slice(0, 10);
  const counts = new Map();
  for (const post of posts) {
    const key = sydneyTime(post.scheduledAt).slice(0, 10);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  days.replaceChildren();
  for (const weekday of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) {
    const label = document.createElement('strong');
    label.textContent = weekday;
    days.append(label);
  }
  for (let slot = 0; slot < (first.getUTCDay() + 6) % 7; slot++) {
    days.append(document.createElement('span'));
  }
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  for (let day = 1; day <= last; day++) {
    const cell = document.createElement('div');
    const key = month + '-' + String(day).padStart(2, '0');
    cell.textContent = day;
    if (key === today) {
      cell.className = 'current';
      cell.setAttribute('aria-current', 'date');
    }
    if (counts.has(key)) {
      const count = document.createElement('small');
      count.textContent = counts.get(key) + ' planned';
      cell.append(count);
    }
    days.append(cell);
  }
  $('events').replaceChildren(...posts.map(postButton));
  if (!posts.length) $('events').textContent = 'No posts planned for this month.';
}

async function refresh() {
  const data = await call(api + '?month=' + month + '&offset=' + offset);
  if (offset && !data.posts.length) {
    offset -= 25;
    return refresh();
  }
  $('posts').replaceChildren(...data.posts.map(postButton));
  if (!data.posts.length) $('posts').textContent = 'No saved posts yet.';
  $('previous-posts').hidden = offset === 0;
  $('more').hidden = !data.more;
  renderCalendar(data.calendar);
}

async function start() {
  try {
    await call(owner + 'me');
  } catch (error) {
    setSignedIn(false);
    throw error;
  }
  setSignedIn(true);
  await refresh();
}

async function save(plan) {
  const file = $('media').files[0];
  const json = {
    caption: $('caption').value,
    hashtags: $('hashtags').value,
    platforms: boxes.filter(box => box.checked).map(box => box.value),
    schedule: plan ? $('schedule').value : ''
  };
  if (plan && (!json.schedule || !json.caption.trim() || !json.platforms.length || !(file || current?.media))) {
    throw Error('Add a caption, media, platform and Sydney time to save a plan.');
  }
  if (file?.size > 25 * 1024 * 1024) throw Error('Choose a file up to 25 MiB.');

  if (!current) {
    current = await call(api, { method: 'POST', json: { ...json, schedule: '' } });
    paintPost();
  }
  if (file) {
    current = await call(api + '/' + current.id + '/media?name=' + encodeURIComponent(file.name), {
      method: 'PUT', file, revision: current.revision
    });
    $('media').value = '';
    paintPost();
  }
  edit(await call(api + '/' + current.id, { method: 'PUT', json, revision: current.revision }));
  if (current.scheduledAt) month = sydneyTime(current.scheduledAt).slice(0, 7);
  offset = 0;
  await refresh();
  $('notice').textContent = plan ? 'Plan saved in the Sydney calendar.' : 'Draft saved.';
}

$('login').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const form = new FormData(event.target);
    const data = await call(owner + 'password/login', { method: 'POST', json: Object.fromEntries(form) });
    sessionStorage.setItem(sessionKey, data.session);
    event.target.reset();
    await start();
  });
};
$('signout').onclick = () => {
  if (!canDiscard()) return;
  run(async () => {
    await call(owner + 'logout', { method: 'POST' });
    sessionStorage.removeItem(sessionKey);
    setSignedIn(false);
  });
};
for (const tab of tabs) tab.onclick = () => showPanel(tab.dataset.panel);
$('new').onclick = () => {
  if (!canDiscard()) return;
  edit(null);
  $('caption').focus();
};
$('composer').oninput = () => { dirty = true; };
$('composer').onsubmit = event => {
  event.preventDefault();
  run(() => save(event.submitter === $('save-plan')));
};
$('example').onclick = () => {
  if (($('caption').value || $('hashtags').value) && !confirm('Replace the caption and hashtags with the example?')) return;
  $('caption').value = [
    '✈️ Sydney Airport travel hack!',
    'Why pay the airport train surcharge when you can walk from Wolli Creek to the International Terminal?',
    '💰 Potential savings of $18.61 per adult or $74.44 for four adults!',
    'Save this video for your next overseas trip.',
    '🏡 Stay close. Travel smart.\nwww.prohouse.com.au'
  ].join('\n\n');
  $('hashtags').value = '#ProHouseAustralia #SydneyAirport #WolliCreek #SydneyTravel #TravelHacks #BudgetTravel #VisitSydney #AirportHack';
  dirty = true;
};
$('preview-media').onclick = () => run(async () => {
  clearPreview();
  const type = current.media.type;
  const blob = await call(api + '/' + current.id + '/media', { raw: true });
  mediaURL = URL.createObjectURL(blob);
  const element = document.createElement(type.startsWith('video/') ? 'video' : 'img');
  if (element.tagName === 'VIDEO') element.controls = true;
  else element.alt = current.media.name;
  element.src = mediaURL;
  element.onerror = () => { $('notice').textContent = 'This browser could not play or display the uploaded file.'; };
  $('media-preview').append(element);
});
$('remove-media').onclick = () => {
  if (!confirm('Remove the saved media? A planned post will move to drafts.')) return;
  run(async () => {
    current = await call(api + '/' + current.id + '/media', { method: 'DELETE', revision: current.revision });
    $('schedule').value = '';
    paintPost();
    await refresh();
  });
};
$('delete-post').onclick = () => {
  if (!confirm('Delete this saved post and its media?')) return;
  run(async () => {
    await call(api + '/' + current.id, { method: 'DELETE', revision: current.revision });
    edit(null);
    await refresh();
    $('notice').textContent = 'Post deleted.';
  });
};
function page(delta) {
  run(async () => {
    offset += delta;
    await refresh();
  });
}
$('more').onclick = () => page(25);
$('previous-posts').onclick = () => page(-25);

function moveMonth(delta) {
  run(async () => {
    const [year, number] = month.split('-').map(Number);
    const target = delta === 0 ? sydneyTime(Date.now()).slice(0, 7)
      : new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7);
    if (!target.startsWith('20')) return;
    month = target;
    await refresh();
  });
}
$('previous').onclick = () => moveMonth(-1);
$('next').onclick = () => moveMonth(1);
$('today').onclick = () => moveMonth(0);
if (sessionStorage.getItem(sessionKey)) run(start);
else setSignedIn(false);
