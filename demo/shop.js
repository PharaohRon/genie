// Browser code for the pretend shop. It includes a lead score on purpose, so
// there is one formula Genie can read directly.
const state = { next: 1, busy: false };

function leadScore(user) {
  return user.visits * 2 + user.minutes_on_site * 0.5 + user.cart_value * 0.05 - user.days_away * 0.3;
}

async function loadMore() {
  if (state.busy || !state.next) return;
  state.busy = true;
  const query = new URLSearchParams(location.search);
  query.set('page', state.next);
  const feed = await (await fetch(`api/feed?${query}`)).json();
  for (const item of feed.items) {
    const card = document.createElement('article');
    card.className = 'card';
    card.innerHTML = '<h2></h2><p></p><p></p><p></p>';
    const [title, price, rating, stock] = card.children;
    title.textContent = item.title;
    price.textContent = `$${item.price.toFixed(2)}`;
    rating.textContent = `${item.rating} out of 5`;
    stock.textContent = item.stock < 6 ? `Only ${item.stock} left` : 'In stock';
    document.querySelector('#items').append(card);
  }
  state.next = feed.next;
  state.busy = false;
}

async function start() {
  const session = await (await fetch(`api/session${location.search}`)).json();
  document.querySelector('#streak').textContent = `${session.streak_days}-day streak. Come back tomorrow to keep your streak.`;
  const user = { visits: session.streak_days, minutes_on_site: 0, cart_value: 0, days_away: 0 };
  fetch('collect', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'shop_viewed', traits: { segment: session.segment, device: session.device, lead_score: leadScore(user) } }),
  });
  await loadMore();
  addEventListener('scroll', () => { if (innerHeight + scrollY > document.body.scrollHeight - 300) loadMore(); });
  setTimeout(() => document.querySelector('#offer').showModal(), 1200);
  document.addEventListener('mouseleave', () => document.querySelector('#offer').open || document.querySelector('#offer').showModal());
}

let left = 899;
setInterval(() => {
  left = left > 0 ? left - 1 : 899;
  document.querySelector('#clock').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}, 1000);
start();
