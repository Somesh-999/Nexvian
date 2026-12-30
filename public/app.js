/* ============================================================
   NEXVIAN 2.0 — app.js (Cash on Delivery + Full Store)
   ============================================================ */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const load = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };

let me = load('me', null);
let cart = load('cart', []);
let wish = load('wish', []);
let recent = load('recent', []);
let timer, found = {}, adminData, filters = {};
let paletteOpen = false, palSel = 0, palItems = [];
let miniTimer, modalEl = null, promoApplied = null;

const PROMOS = {
  NEX10: { off: 0.10, label: '10% off' },
  FREESHIP: { ship: 0, label: 'Free shipping' }
};
const SHIP_FLAT = 99, FREE_SHIP_OVER = 5000;

const save = () => {
  Object.assign(localStorage, {
    me: JSON.stringify(me),
    cart: JSON.stringify(cart),
    wish: JSON.stringify(wish),
    recent: JSON.stringify(recent.slice(0, 8))
  });
  nav();
};

const toast = (m, type = '') => {
  const t = $('#toast');
  t.textContent = m;
  t.className = 'on ' + type;
  clearTimeout(t._t);
  t._t = setTimeout(() => { t.className = ''; }, 3000);
};

async function api(url, method = 'GET', body) {
  const r = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(me && { Authorization: 'Bearer ' + me.token }) },
    body: body && JSON.stringify(body)
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && me) { me = null; save(); location.hash = '#/login'; }
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}

function nav() {
  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const links = [
    ['#/', 'Shop'],
    ['#/wishlist', `Wishlist${wish.length ? ` (${wish.length})` : ''}`],
    ['#/cart', `Cart${cartCount ? ` (${cartCount})` : ''}`]
  ];
  if (me) {
    links.push(['#/orders', 'Orders']);
    links.push(['#/profile', 'Profile']);
    if (me.user.role === 'admin') links.push(['#/admin', 'Admin']);
  }
  const cur = location.hash || '#/';
  const html = links.map(([h, t]) =>
    `<a href="${h}" ${cur === h ? 'aria-current="page"' : ''}>${t}</a>`
  ).join('') + (me
    ? `<button class="ghost" data-a="logout">Sign out</button>`
    : `<a href="#/login">Sign in</a>`);

  $('#nav').innerHTML = html;
  const dnav = $('#drawer-nav');
  if (dnav) dnav.innerHTML = html.replace(/<a /g, '<a data-close-drawer ');
  const hp = $('#hdr-profile');
  if (hp) hp.style.display = me ? 'grid' : 'none';
  $('#hdr')?.classList.toggle('scrolled', scrollY > 8);
}

function card(p) {
  found[p._id] = p;
  const inWish = wish.includes(p._id);
  return `<article class="card" data-cat="${esc(p.category)}">
    <a href="#/p/${p._id}" aria-label="${esc(p.name)}">${art(p)}</a>
    <h3><a href="#/p/${p._id}">${esc(p.name)}</a></h3>
    <div class="meta">${p.rating ? `★ ${p.rating.toFixed(1)}` : 'No reviews yet'} · ${esc(p.category)}</div>
    <div><span class="price">${money(p.price)}</span></div>
    <div class="row">
      <button data-a="add" data-id="${p._id}" ${p.stock ? '' : 'disabled'}>${p.stock ? 'Add to cart' : 'Sold out'}</button>
      <button class="ghost" data-a="wish" data-id="${p._id}" aria-label="${inWish ? 'Remove from wishlist' : 'Save to wishlist'}">${inWish ? '♥' : '♡'}</button>
    </div>
  </article>`;
}

function art(p) {
  const img = p.image
    ? `<img class="prod-img" src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" onerror="this.style.display='none'">`
    : '';
  return `<div class="art">
    <div class="prod-img-fallback"><span class="glyph" aria-hidden="true">${esc((p.name || '?')[0])}</span></div>
    ${img}
    ${p.stock === 0 ? '<div class="soldout">Sold out</div>' : ''}
    ${p.stock > 0 && p.stock < 5 ? `<span class="badge">Only ${p.stock} left</span>` : ''}
  </div>`;
}

async function grid(showSkel) {
  const list = $('#list');
  if (!list) return;
  if (showSkel) list.innerHTML = skeletonGrid(8);
  const d = await api('/products?' + new URLSearchParams(filters));
  if (!$('#list')) return;
  const chips = $('#chips');
  if (chips) {
    chips.innerHTML = ['', ...d.categories].map(c =>
      `<button data-a="cat" data-id="${esc(c)}" aria-pressed="${c === (filters.category || '')}">${esc(c || 'Everything')}</button>`
    ).join('');
  }
  const catSel = $('#cat');
  if (catSel && catSel.length < 2) {
    catSel.insertAdjacentHTML('beforeend', d.categories.map(c => `<option>${esc(c)}</option>`).join(''));
  }
  $('#list').innerHTML = d.items.map(card).join('') || `<div class="empty" style="grid-column:1/-1">
    <div class="em-icon">◇</div><h3>No products match</h3>
    <p>Try a wider search or clear your filters.</p>
    <button class="ghost" data-a="clearfilters">Clear filters</button></div>`;
}

function cartTotals() {
  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const discount = promoApplied && PROMOS[promoApplied] ? Math.round(subtotal * (PROMOS[promoApplied].off || 0)) : 0;
  const shipBase = subtotal >= FREE_SHIP_OVER || (promoApplied && PROMOS[promoApplied].ship === 0) ? 0 : SHIP_FLAT;
  return { subtotal, discount, ship: shipBase, total: subtotal - discount + shipBase };
}

const orderCard = o => `<article class="order-card">
  <div class="top">
    <span class="oid">#${esc(o._id.slice(-8).toUpperCase())}</span>
    <span class="status-pill" data-s="${esc(o.status)}">${esc(o.status)}</span>
  </div>
  <div class="total">${money(o.total)}</div>
  <p style="color:var(--muted);font-size:.86rem;margin:0">${o.items.map(i => esc(i.name) + ' × ' + i.qty).join(', ')}</p>
  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <span style="font-size:.78rem;color:var(--muted);font-family:'JetBrains Mono',monospace">${new Date(o.createdAt).toLocaleString()}</span>
    <a class="btn ghost sm" href="#/orders/${o._id}">View details →</a>
  </div>
</article>`;

const head = (t, n) => `<div class="head"><h2>${t}</h2>${n ? `<span>${n}</span>` : ''}</div>`;
const empty = (icon, t, m, cta = true) => `<div class="empty"><div class="em-icon">${icon}</div><h3>${t}</h3><p>${m}</p>${cta ? '<a class="btn" href="#/">Browse products</a>' : ''}</div>`;
const skeletonGrid = n => `<div class="grid">${Array.from({ length: n || 8 }, () => `<div class="card"><div class="skel" style="height:200px;border-radius:16px"></div><div class="skel skel-line w80"></div><div class="skel skel-line w60"></div><div class="skel skel-line w40"></div></div>`).join('')}</div>`;

const views = {
  async ''() {
    filters = {};
    app.innerHTML = `
      <section class="hero">
        <canvas id="orb" aria-hidden="true"></canvas>
        <div>
          <span class="kicker">◆ New season · 2025</span>
          <h1>Shop beyond limits</h1>
          <p>Audio, wearables and desk tech — engineered for what comes next. Free shipping over ₹5,000.</p>
          <button data-a="explore">Explore the collection</button>
        </div>
      </section>
      <div id="chips" class="row" aria-label="Categories"></div>
      <div class="filters" id="filters">
        <input name="q" placeholder="Search products…" aria-label="Search" autocomplete="off">
        <select name="category" id="cat" aria-label="Category"><option value="">All categories</option></select>
        <input name="min" type="number" placeholder="Min ₹" aria-label="Min price" min="0">
        <input name="max" type="number" placeholder="Max ₹" aria-label="Max price" min="0">
        <select name="sort" aria-label="Sort">
          <option value="">Newest</option>
          <option value="low">Price: low → high</option>
          <option value="high">Price: high → low</option>
          <option value="top">Top rated</option>
        </select>
        <label class="filter-toggle"><input type="checkbox" name="instock"> In stock</label>
        <button type="button" class="ghost filter-reset" data-a="clearfilters">Reset</button>
      </div>
      <div class="grid" id="list" aria-live="polite"></div>`;
    await grid(true);
  },

  async p(id) {
    app.innerHTML = `<div class="pd"><div class="skel" style="height:460px;border-radius:28px"></div>
      <div><div class="skel skel-line w40"></div><div class="skel skel-line w80"></div><div class="skel skel-line w60"></div></div></div>`;
    const p = await api('/products/' + id);
    found[p._id] = p;
    recent = [p._id, ...recent.filter(x => x !== p._id)].slice(0, 8);
    save();

    const related = (await api('/products?category=' + encodeURIComponent(p.category)))
      .items.filter(x => x._id !== p._id).slice(0, 4);
    const totalRev = p.reviews.length;
    const dist = [5, 4, 3, 2, 1].map(s => ({ s, n: p.reviews.filter(r => r.stars === s).length }));

    app.innerHTML = `
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="#/">Shop</a><span>/</span>
        <a href="#/" data-a="cat" data-id="${esc(p.category)}">${esc(p.category)}</a><span>/</span>
        <span aria-current="page">${esc(p.name)}</span>
      </nav>
      <div class="pd">
        <div class="pd-art">${art(p)}</div>
        <div class="pd-info">
          <span class="status-pill">${esc(p.category)}</span>
          <h1>${esc(p.name)}</h1>
          <div class="meta" style="color:var(--muted)">${p.rating ? `★ ${p.rating.toFixed(1)} · ${totalRev} review${totalRev !== 1 ? 's' : ''}` : 'No reviews yet'}</div>
          <div class="price-row"><span class="price">${money(p.price)}</span></div>
          <p class="pd-desc">${esc(p.description)}</p>
          ${p.stock > 0 ? `<div class="stockbar ${p.stock < 5 ? 'low' : ''}"><i style="width:${Math.min(100, p.stock / 20 * 100)}%"></i></div>
            <div style="font-size:.82rem;color:${p.stock < 5 ? 'var(--warn)' : 'var(--ok)'};font-weight:700">${p.stock < 5 ? `Only ${p.stock} left — order soon` : `${p.stock} in stock`}</div>` : ''}
          <div class="pd-actions">
            <div class="qty" role="group" aria-label="Quantity">
              <button data-a="pd-less" aria-label="Decrease quantity">−</button>
              <b id="pd-qty">1</b>
              <button data-a="pd-more" aria-label="Increase quantity" ${p.stock <= 1 ? 'disabled' : ''}>+</button>
            </div>
            <button data-a="add-qty" data-id="${p._id}" ${p.stock ? '' : 'disabled'}>${p.stock ? 'Add to cart' : 'Sold out'}</button>
            <button class="ghost" data-a="wish" data-id="${p._id}">${wish.includes(p._id) ? '♥ Saved' : '♡ Save'}</button>
            <button class="ghost" data-a="share" data-id="${p._id}">Share</button>
          </div>
          <div class="pd-meta">
            <div>✓ Free delivery over ₹5,000</div>
            <div>✓ 7-day easy returns</div>
            <div>✓ Cash on Delivery available</div>
          </div>
        </div>
      </div>

      <section class="reviews">
        <h2 style="font-size:1.4rem">Reviews</h2>
        ${totalRev ? `<div class="rev-summary">
          <div class="rev-big">${p.rating.toFixed(1)}<small>${totalRev} review${totalRev !== 1 ? 's' : ''}</small></div>
          <div class="rev-bars">${dist.map(d => `<div class="rev-bar"><span>${d.s} ★</span><div class="bar"><i style="width:${totalRev ? d.n / totalRev * 100 : 0}%"></i></div><span>${d.n}</span></div>`).join('')}</div>
        </div>` : ''}
        ${p.reviews.length ? p.reviews.map(r => `<div class="rev-item">
          <div class="who"><span>${esc(r.name)}</span> <span class="verified">Verified buyer</span></div>
          <div class="stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</div>
          <p>${esc(r.text)}</p>
        </div>`).join('') : '<p style="color:var(--muted)">No reviews yet. Be the first to share your thoughts.</p>'}
        <form class="box" data-f="review" data-id="${p._id}" style="margin-top:20px;max-width:560px">
          <h3 style="font-size:1.05rem">Write a review</h3>
          <div class="starpick" id="starpick" role="radiogroup" aria-label="Rating">
            ${[1,2,3,4,5].map(n => `<span data-star="${n}" role="radio" aria-checked="${n === 5}" tabindex="${n === 5 ? 0 : -1}">★</span>`).join('')}
          </div>
          <input type="hidden" name="stars" value="5">
          <label>Your review<textarea name="text" required minlength="10" maxlength="500" rows="4" placeholder="What did you think?"></textarea></label>
          <button>Post review</button>
        </form>
      </section>

      ${related.length ? `<section style="margin-top:48px"><h2 style="font-size:1.4rem">You may also like</h2>
        <div class="grid">${related.map(card).join('')}</div></section>` : ''}

      <div class="mobile-cta">
        <span class="mprice">${money(p.price)}</span>
        <button data-a="add-qty" data-id="${p._id}" ${p.stock ? '' : 'disabled'}>${p.stock ? 'Add to cart' : 'Sold out'}</button>
      </div>`;

    const pick = $('#starpick');
    if (pick) {
      const setStars = n => {
        pick.querySelectorAll('span').forEach(s => s.classList.toggle('on', +s.dataset.star <= n));
        pick.closest('form').elements.stars.value = n;
      };
      setStars(5);
      pick.addEventListener('click', e => { const s = e.target.closest('[data-star]'); if (s) setStars(+s.dataset.star); });
    }
  },

  async wishlist() {
    app.innerHTML = head('Wishlist') + skeletonGrid(4);
    const { items } = await api('/products');
    const saved = items.filter(p => wish.includes(p._id));
    app.innerHTML = head('Wishlist', saved.length + ' saved') +
      (saved.length ? `<div class="grid">${saved.map(card).join('')}</div>`
        : empty('♡', 'Nothing saved yet', 'Tap the heart on any product to keep it here for later.'));
  },

  async cart() {
    app.innerHTML = head('Your cart') + skeletonGrid(2);
    if (cart.length) {
      const { items } = await api('/products');
      for (const i of cart) {
        const p = items.find(x => x._id === i.id);
        if (p) Object.assign(i, { price: p.price, name: p.name, stock: p.stock, category: p.category, image: p.image });
      }
      save();
    }
    const count = cart.reduce((s, i) => s + i.qty, 0);
    const { subtotal, discount, ship, total } = cartTotals();
    app.innerHTML = head('Your cart', count + (count === 1 ? ' item' : ' items')) +
      (cart.length ? `
      <div class="split">
        <div>
          ${cart.map(i => `<article class="card line">
            ${art(i)}
            <div>
              <h3><a href="#/p/${i.id}">${esc(i.name)}</a></h3>
              <span style="font-size:.85rem;color:var(--muted)">${money(i.price)} each</span>
              <div class="qty">
                <button data-a="less" data-id="${i.id}">−</button>
                <b>${i.qty}</b>
                <button data-a="more" data-id="${i.id}" ${i.qty >= i.stock ? 'disabled' : ''}>+</button>
              </div>
              <div style="margin-top:8px;display:flex;gap:8px">
                <button class="ghost sm" data-a="remove" data-id="${i.id}">Remove</button>
                <button class="ghost sm" data-a="savelater" data-id="${i.id}">Save for later</button>
              </div>
            </div>
            <strong class="line-total">${money(i.price * i.qty)}</strong>
          </article>`).join('')}
        </div>
        <form class="box summary" data-f="pay" novalidate>
          <h3>Order summary</h3>
          <div class="sum-row"><span>Subtotal</span><span>${money(subtotal)}</span></div>
          ${discount ? `<div class="sum-row" style="color:var(--ok)"><span>Discount</span><span>−${money(discount)}</span></div>` : ''}
          <div class="sum-row"><span>Shipping</span><span>${ship === 0 ? 'Free' : money(ship)}</span></div>
          <div class="sum-row total"><span>Total</span><strong>${money(total)}</strong></div>
          <div class="promo">
            <input name="promo" placeholder="Promo code (try NEX10)" value="${promoApplied || ''}">
            <button type="button" class="ghost" data-a="promo">Apply</button>
          </div>
          <div id="promo-msg"></div>
          <label>Delivery address<textarea name="address" rows="4" required minlength="10" placeholder="House, street, city, PIN code"></textarea></label>
          <button class="block">Place order · Cash on Delivery · ${money(total)}</button>
          <p style="font-size:.78rem;color:var(--muted);text-align:center;margin:0">Pay in cash when your order arrives.</p>
        </form>
      </div>` : empty('◎', 'Your cart is empty', 'Add something you like and it will appear here.'));
  },

  async login(mode) {
    const reg = mode === 'register';
    app.innerHTML = `<div class="auth">
      <div class="auth-card">
        <nav class="tabs" aria-label="Account">
          <a href="#/login" ${reg ? '' : 'aria-current="page"'}>Sign in</a>
          <a href="#/login/register" ${reg ? 'aria-current="page"' : ''}>Create account</a>
        </nav>
        <h2>${reg ? 'Join NEXVIAN' : 'Welcome back'}</h2>
        <p class="sub">${reg ? 'Create an account to check out, save items and track orders.' : 'Sign in to continue where you left off.'}</p>
        <form data-f="${reg ? 'register' : 'login'}" novalidate>
          ${reg ? `<div class="field"><label>Full name<input name="name" required maxlength="60" placeholder="Your name"></label><div class="field-err" data-err="name"></div></div>` : ''}
          <div class="field"><label>Email<input name="email" type="email" required placeholder="you@example.com"></label><div class="field-err" data-err="email"></div></div>
          <div class="field">
            <label>Password<input name="password" id="pw" type="password" required minlength="8" placeholder="At least 8 characters"></label>
            <button type="button" class="eye" data-a="eye" aria-label="Show password">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            ${reg ? `<div class="meter" id="pw-meter"><i></i><i></i><i></i><i></i></div>` : ''}
            <div class="field-err" data-err="password"></div>
          </div>
          <button class="btn-auth" type="submit">${reg ? 'Create account' : 'Sign in'}</button>
          <div class="divider">or</div>
          <p class="alt">${reg ? `Already have an account? <a href="#/login">Sign in</a>` : `New to NEXVIAN? <a href="#/login/register">Create an account</a>`}</p>
        </form>
      </div>
    </div>`;

    const form = $('.auth form'), pw = $('#pw'), meter = $('#pw-meter');
    if (meter) {
      pw.addEventListener('input', () => {
        const v = pw.value; let score = 0;
        if (v.length >= 8) score++;
        if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score++;
        if (/\d/.test(v)) score++;
        if (/[^A-Za-z0-9]/.test(v)) score++;
        meter.className = 'meter' + (v ? ' s' + score : '');
      });
    }
    const showErr = (name, msg) => {
      const field = form.querySelector(`[name="${name}"]`)?.closest('.field');
      const err = form.querySelector(`[data-err="${name}"]`);
      field?.classList.toggle('err', !!msg);
      if (err) err.textContent = msg || '';
    };
    form.addEventListener('input', e => {
      const n = e.target.name; if (!n) return;
      if (n === 'email') showErr('email', e.target.value && !/^\S+@\S+\.\S+$/.test(e.target.value) ? 'Enter a valid email' : '');
      if (n === 'password') showErr('password', e.target.value && e.target.value.length < 8 ? 'At least 8 characters' : '');
      if (n === 'name') showErr('name', e.target.value && e.target.value.trim().length < 2 ? 'Enter your name' : '');
    });
  },

  async profile() {
    if (!me) { location.hash = '#/login'; return; }
    app.innerHTML = head('Profile') + `<div class="skel" style="height:280px;border-radius:28px"></div>`;
    const d = await api('/profile');
    const u = d.user;
    const initial = (u.name || '?').trim()[0].toUpperCase();
    const avatarInner = u.photo ? `<img src="${esc(u.photo)}" alt="Profile photo">` : esc(initial);
    app.innerHTML = head('Profile') + `
      <div class="profile">
        <aside class="profile-card">
          <div class="avatar-wrap">
            <div class="profile-avatar" id="avatar-preview">${avatarInner}</div>
            <button type="button" class="avatar-edit" id="avatar-edit" aria-label="Upload profile photo" title="Upload photo">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </button>
            <input type="file" id="avatar-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
          </div>
          <h3>${esc(u.name)}</h3>
          <div class="email">${esc(u.email)}</div>
          <span class="role">${esc(u.role)}</span>
          ${u.profession ? `<div style="font-size:.82rem;color:var(--muted);margin-top:6px">${esc(u.profession)}</div>` : ''}
          <div class="profile-stats">
            <div class="ps"><b>${d.orders}</b><span>Orders</span></div>
            <div class="ps"><b>${money(d.spent)}</b><span>Spent</span></div>
          </div>
          <div style="margin-top:16px;display:grid;gap:8px">
            <a class="btn ghost sm" href="#/orders">View orders</a>
            <a class="btn ghost sm" href="#/wishlist">Wishlist (${wish.length})</a>
          </div>
        </aside>
        <div class="profile-forms">
          <div class="card">
            <h3>Account details</h3>
            <p class="sub" style="color:var(--muted);font-size:.85rem">Update your personal information.</p>
            <form data-f="profile-name" novalidate>
              <div class="row2">
                <label>Full name<input name="name" value="${esc(u.name)}" required maxlength="60"></label>
                <label>Email<input value="${esc(u.email)}" disabled></label>
              </div>
              <div class="row2">
                <label>Phone number<input name="phone" value="${esc(u.phone || '')}" maxlength="20" placeholder="+91 98765 43210"></label>
                <label>Profession<input name="profession" value="${esc(u.profession || '')}" maxlength="80" placeholder="Designer, Student, Engineer…"></label>
              </div>
              <label>Address<input name="address" value="${esc(u.address || '')}" maxlength="200" placeholder="House / street / area"></label>
              <div class="row2">
                <label>City<input name="city" value="${esc(u.city || '')}" maxlength="60" placeholder="City"></label>
                <label>State<input name="state" value="${esc(u.state || '')}" maxlength="60" placeholder="State"></label>
              </div>
              <div><button>Save changes</button></div>
            </form>
          </div>
          <div class="card">
            <h3>Change password</h3>
            <p class="sub" style="color:var(--muted);font-size:.85rem">Use at least 8 characters.</p>
            <form data-f="profile-password" novalidate>
              <div class="row2">
                <label>Current password<input name="currentPassword" type="password" required></label>
                <label>New password<input name="newPassword" type="password" required minlength="8"></label>
              </div>
              <div><button>Update password</button></div>
            </form>
          </div>
          <div class="card" style="border-color:#f8717133">
            <h3>Session</h3>
            <p class="sub" style="color:var(--muted);font-size:.85rem">Sign out on this device.</p>
            <button class="danger" data-a="logout">Sign out</button>
          </div>
        </div>
      </div>`;

    const fileInput = $('#avatar-file');
    const editBtn = $('#avatar-edit');
    const preview = $('#avatar-preview');
    editBtn?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) { toast('Image must be under 8 MB', 'err'); fileInput.value = ''; return; }
      try {
        const dataUrl = await resizeImage(file, 400);
        preview.innerHTML = `<img src="${dataUrl}" alt="Profile photo">`;
        const r = await api('/profile', 'PUT', { photo: dataUrl });
        Object.assign(me.user, r.user); save();
        toast('Profile photo updated');
      } catch (e) { toast(e.message, 'err'); }
      fileInput.value = '';
    });
  },

  async orders() {
    app.innerHTML = head('Your orders') + skeletonGrid(3);
    const draw = async () => {
      const o = await api('/orders');
      if (location.hash !== '#/orders') return;
      app.innerHTML = head('Your orders', o.length + ' total') +
        (o.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${o.map(orderCard).join('')}</div>`
          : empty('◇', 'No orders yet', 'Your orders will appear here once you check out.'));
    };
    await draw();
    clearInterval(timer);
    if (location.hash === '#/orders') timer = setInterval(() => draw().catch(() => {}), 5000);
  },

  async 'orders-detail'(id) {
    app.innerHTML = head('Order details') + skeletonGrid(1);
    const list = await api('/orders');
    const o = list.find(x => x._id === id);
    if (!o) { app.innerHTML = empty('◇', 'Order not found', 'It may belong to a different account.'); return; }
        const steps = ['Pending', 'Packed', 'Shipped', 'Delivered', 'Paid'];
    const labels = {
      Pending: 'Order placed',
      Packed: 'Packed',
      Shipped: 'Shipped',
      Delivered: 'Delivered',
      Paid: 'Payment collected (COD)'
    };
    const idx = steps.indexOf(o.status);
    const cancelled = ['Cancelled', 'Refund needed'].includes(o.status);
    const timeline = cancelled
      ? `<div class="tl-step current"><div class="tl-dot"></div><div><div class="tl-label">${esc(o.status)}</div><div class="tl-time">This order was ${o.status.toLowerCase()}.</div></div></div>`
      : steps.map((s, i) => `<div class="tl-step ${i <= idx ? 'done' : ''} ${i === idx ? 'current' : ''}">
          <div class="tl-dot">${i <= idx ? '✓' : ''}</div>
          <div>
            <div class="tl-label">${labels[s] || s}</div>
            <div class="tl-time">${i === idx ? 'Current status' : i < idx ? 'Completed' : 'Upcoming'}</div>
          </div>
        </div>`).join('');
    app.innerHTML = `
      <nav class="breadcrumb"><a href="#/orders">Orders</a><span>/</span><span>#${esc(o._id.slice(-8).toUpperCase())}</span></nav>
      <div class="split">
        <div>
          <div class="card" style="margin-bottom:18px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <h2 style="font-size:1.3rem;margin:0">#${esc(o._id.slice(-8).toUpperCase())}</h2>
              <span class="status-pill" data-s="${esc(o.status)}">${esc(o.status)}</span>
            </div>
            <p style="color:var(--muted);font-size:.86rem;margin:8px 0 0">Placed ${new Date(o.createdAt).toLocaleString()}</p>
          </div>
          <div class="card">
            <h3 style="font-size:1.05rem">Items</h3>
            ${o.items.map(i => `<div class="minicart-item">
              <div style="flex:1"><div class="n">${esc(i.name)}</div><div class="p">${money(i.price)} × ${i.qty}</div></div>
              <strong style="font-family:'JetBrains Mono',monospace">${money(i.price * i.qty)}</strong>
            </div>`).join('')}
            <div class="sum-row total" style="margin-top:14px"><span>Total (Cash on Delivery)</span><strong>${money(o.total)}</strong></div>
          </div>
          <div class="card" style="margin-top:18px"><h3 style="font-size:1.05rem">Delivery address</h3><p style="color:var(--muted);margin:0">${esc(o.address)}</p></div>
        </div>
        <div>
          <div class="card"><h3 style="font-size:1.05rem">Timeline</h3><div class="timeline">${timeline}</div></div>
          <div class="card" style="margin-top:18px;display:grid;gap:10px">
            <button class="block" data-a="reorder" data-id="${esc(o._id)}">Reorder these items</button>
            <button class="block ghost" data-a="invoice" data-id="${esc(o._id)}">Download invoice</button>
          </div>
        </div>
      </div>`;
  },

  async admin() {
    app.innerHTML = head('Dashboard') + skeletonGrid(4);
    const d = adminData = await api('/admin');
    const max = Math.max(1, ...d.days.map(x => x[1]));
    const aov = d.sales ? Math.round(d.revenue / d.sales) : 0;
    let spark = '';
    if (d.days.length) {
      const w = 100, h = 90, step = d.days.length > 1 ? w / (d.days.length - 1) : w;
      const pts = d.days.map((x, i) => [i * step, h - (x[1] / max) * (h - 10) - 5]);
      const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      spark = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
        <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3b7cff" stop-opacity=".45"/><stop offset="100%" stop-color="#3b7cff" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="${path} L${w} ${h} L0 ${h} Z" fill="url(#sg)"/>
        <path d="${path}" fill="none" stroke="#5b9bff" stroke-width="2" vector-effect="non-scaling-stroke"/>
      </svg>`;
    }
    app.innerHTML = `
      ${head('Dashboard')}
      <div class="stats">
        <div class="stat"><div class="lbl">Revenue</div><div class="val">${money(d.revenue)}</div></div>
        <div class="stat"><div class="lbl">Orders</div><div class="val">${d.sales}</div></div>
        <div class="stat"><div class="lbl">Avg. order</div><div class="val">${money(aov)}</div></div>
        <div class="stat"><div class="lbl">Low stock</div><div class="val">${d.low.length}</div></div>
      </div>
      <div class="spark">${spark || '<p style="color:var(--muted)">No sales yet.</p>'}</div>
      <div class="head" style="margin-top:28px"><h2 style="font-size:1.3rem">Products</h2><button data-a="newproduct">+ New product</button></div>
      <div class="admin-actions"><input id="admin-prod-search" placeholder="Filter products…" aria-label="Filter products"></div>
      <div class="scroll"><table>
        <thead><tr><th>Name</th><th>Category</th><th>Price</th><th>Stock</th><th></th></tr></thead>
        <tbody id="admin-prod-body">
          ${d.products.map(p => `<tr class="${p.stock < 5 ? 'low-row' : ''}" data-pname="${esc(p.name.toLowerCase())}">
            <td>${esc(p.name)}</td><td>${esc(p.category)}</td>
            <td style="font-family:'JetBrains Mono',monospace">${money(p.price)}</td>
            <td>${p.stock}</td>
            <td style="white-space:nowrap">
              <button class="ghost sm" data-a="edit" data-id="${p._id}">Edit</button>
              <button class="ghost sm" data-a="del" data-id="${p._id}">Delete</button>
            </td></tr>`).join('')}
        </tbody>
      </table></div>

      <div class="head" style="margin-top:28px"><h2 style="font-size:1.3rem">Orders</h2></div>
      <div class="scroll"><table>
        <thead><tr><th>Customer</th><th>Total</th><th>Status</th><th>Placed</th></tr></thead>
        <tbody>${d.orders.map(o => `<tr>
          <td><b>${esc(o.user?.name || '—')}</b><br><span style="color:var(--muted);font-size:.8rem">${esc(o.user?.email || '')}</span></td>
          <td style="font-family:'JetBrains Mono',monospace">${money(o.total)}</td>
          <td><select data-change="orders" data-id="${o._id}">${d.statuses.map(s => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
          <td style="color:var(--muted);font-size:.8rem">${new Date(o.createdAt).toLocaleDateString()}</td>
        </tr>`).join('')}</tbody>
      </table></div>

      <div class="head" style="margin-top:28px"><h2 style="font-size:1.3rem">Users</h2></div>
      <div class="scroll"><table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
        <tbody>${d.users.map(u => `<tr>
          <td>${esc(u.name)}</td><td>${esc(u.email)}</td>
          <td><select data-change="users" data-id="${u._id}" ${u._id === me?.user?.id ? 'disabled' : ''}>
            ${['customer', 'admin'].map(r => `<option ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}
          </select></td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  }
};

async function route() {
  clearInterval(timer);
  closeDrawer(); closePalette();
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\/?/, '').split('/');
  const page = parts[0] || '';
  const id = parts[1];
  if (['orders', 'admin', 'profile'].includes(page) && !me) { location.hash = '#/login'; return; }
  try {
    if (page === 'orders' && id) await views['orders-detail'](id);
    else await (views[page] || views[''])(id);
    if (window.gsap && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.fromTo(app, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: .4, clearProps: 'all' });
    }
  } catch (e) {
    app.innerHTML = `<div class="empty"><div class="em-icon">⚠</div><h3>Something went wrong</h3><p>${esc(e.message)}</p><a class="btn ghost" href="#/">Go home</a></div>`;
  }
  nav();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function addToCart(id, qty) {
  const p = found[id];
  if (!p) return toast('Product unavailable', 'err');
  const i = cart.find(x => x.id === id);
  const current = i ? i.qty : 0;
  if (current + qty > p.stock) return toast('No more stock available', 'err');
  if (i) i.qty += qty;
  else cart.push({ id, name: p.name, price: p.price, qty, stock: p.stock, category: p.category, image: p.image });
  save(); toast('Added to cart'); showMiniCart();
}

function resizeImage(file, maxSize = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function showMiniCart() {
  const box = $('#minicart');
  const count = cart.reduce((s, i) => s + i.qty, 0);
  if (!cart.length) { box.classList.remove('on'); return; }
  const { total } = cartTotals();
  box.innerHTML = `<h4>Added to cart · ${count} item${count !== 1 ? 's' : ''}</h4>
    ${cart.slice(-3).map(i => `<div class="minicart-item"><div class="art"><img class="prod-img" src="${esc(i.image || '')}" onerror="this.style.display='none'"></div><div><div class="n">${esc(i.name)}</div><div class="p">${money(i.price)} × ${i.qty}</div></div></div>`).join('')}
    <div class="minicart-foot"><a class="btn ghost" href="#/cart">View cart</a><a class="btn" href="#/cart">Checkout · ${money(total)}</a></div>`;
  box.classList.add('on');
  clearTimeout(miniTimer);
  miniTimer = setTimeout(() => box.classList.remove('on'), 3200);
}

const actions = {
  explore() { $('#chips')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  cat(id) { filters.category = id; const s = $('#cat'); if (s) s.value = id; if (location.hash !== '#/') { location.hash = '#/'; return; } return grid(); },
  clearfilters() { filters = {}; const f = $('#filters'); if (f) f.reset(); return grid(); },
  logout() { me = null; save(); location.hash = '#/'; route(); },
  menu() { const d = $('#drawer'); const open = !d.classList.contains('on'); d.classList.toggle('on', open); d.setAttribute('aria-hidden', String(!open)); $('.menu-toggle')?.setAttribute('aria-expanded', String(open)); },
  palette() { openPalette(); },
  'close-palette'() { closePalette(); },
  theme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.theme = next;
    toast(next === 'light' ? 'Light theme on' : 'Dark theme on');
  },
  eye(b) {
    const pw = $('#pw'); if (!pw) return;
    const on = pw.type === 'password';
    pw.type = on ? 'text' : 'password';
    if (b) b.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
  },
  add(id) { addToCart(id, 1); },
  'add-qty'(id) { addToCart(id, +($('#pd-qty')?.textContent || 1)); },
  'pd-more'() { const pid = location.hash.split('/')[2], prod = found[pid], b = $('#pd-qty'); if (!prod || !b) return; const n = Math.min(prod.stock, +b.textContent + 1); b.textContent = n; $('[data-a="pd-more"]').disabled = n >= prod.stock; $('[data-a="pd-less"]').disabled = false; },
  'pd-less'() { const pid = location.hash.split('/')[2], prod = found[pid], b = $('#pd-qty'); if (!prod || !b) return; const n = Math.max(1, +b.textContent - 1); b.textContent = n; $('[data-a="pd-less"]').disabled = n <= 1; $('[data-a="pd-more"]').disabled = n >= prod.stock; },
  wish(id, b) { wish = wish.includes(id) ? wish.filter(x => x !== id) : [...wish, id]; save(); if (b) b.textContent = wish.includes(id) ? '♥ Saved' : '♡ Save'; if (location.hash === '#/wishlist') route(); },
  share(id) { const url = location.origin + location.pathname + '#/p/' + id; navigator.clipboard?.writeText(url).then(() => toast('Link copied')).catch(() => toast('Could not copy', 'err')); },
  remove(id) { cart = cart.filter(x => x.id !== id); save(); route(); },
  more(id) { const i = cart.find(x => x.id === id), p = found[id]; if (i && p && i.qty >= p.stock) return toast('No more stock available'); if (i) i.qty++; save(); route(); },
  less(id) { const i = cart.find(x => x.id === id); if (i && !--i.qty) cart = cart.filter(x => x !== i); save(); route(); },
  savelater(id) { if (!wish.includes(id)) wish.push(id); cart = cart.filter(x => x.id !== id); save(); route(); toast('Saved for later'); },
  promo() {
    const input = $('[name="promo"]'), code = (input?.value || '').trim().toUpperCase(), msg = $('#promo-msg');
    if (!code) { msg.innerHTML = ''; return; }
    if (PROMOS[code]) { promoApplied = code; msg.innerHTML = `<span class="promo-ok">✓ ${PROMOS[code].label} applied</span>`; route(); }
    else { promoApplied = null; msg.innerHTML = `<span class="promo-err">✗ Invalid promo code</span>`; }
  },
  async reorder(id) {
    const list = await api('/orders'), o = list.find(x => x._id === id); if (!o) return;
    const { items } = await api('/products'); let added = 0;
    for (const it of o.items) {
      const p = items.find(x => x.name === it.name);
      if (p && p.stock > 0) {
        const existing = cart.find(x => x.id === p._id);
        if (existing) existing.qty = Math.min(p.stock, existing.qty + it.qty);
        else cart.push({ id: p._id, name: p.name, price: p.price, qty: Math.min(p.stock, it.qty), stock: p.stock, category: p.category, image: p.image });
        added++;
      }
    }
    save(); toast(added ? `Added ${added} item${added !== 1 ? 's' : ''}` : 'Items are out of stock');
    if (added) location.hash = '#/cart';
  },
  async invoice(id) {
    const list = await api('/orders'), o = list.find(x => x._id === id); if (!o) return;
    const w = window.open('', '_blank', 'width=800,height=900'); if (!w) return toast('Popup blocked', 'err');
    const rows = o.items.map(i => `<tr><td>${esc(i.name)}</td><td>${i.qty}</td><td>${money(i.price)}</td><td>${money(i.price * i.qty)}</td></tr>`).join('');
    w.document.write(`<!doctype html><html><head><title>Invoice ${o._id.slice(-8).toUpperCase()}</title><style>body{font-family:system-ui,sans-serif;padding:40px;color:#111}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{text-align:left;padding:8px;border-bottom:1px solid #ddd}.total{font-size:18px;font-weight:700;text-align:right;margin-top:20px}</style></head><body><h1>NEXVIAN — Invoice</h1><p>Order #${esc(o._id.slice(-8).toUpperCase())} · ${new Date(o.createdAt).toLocaleString()} · ${esc(o.status)} · Cash on Delivery</p><p><b>Deliver to:</b><br>${esc(o.address)}</p><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><p class="total">Total: ${money(o.total)}</p><script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  },
  newproduct() { openProductModal(); },
  edit(id) { const p = adminData.products.find(x => x._id === id); if (p) openProductModal(p); },
  async del(id) { if (!await confirmDialog('Delete product?', 'This cannot be undone.')) return; await api('/admin/products/' + id, 'DELETE'); toast('Deleted'); route(); }
};

function openModal(html) {
  closeModal();
  const el = document.createElement('div');
  el.className = 'modal';
  el.innerHTML = `<div class="modal-panel">${html}</div>`;
  document.body.appendChild(el);
  modalEl = el;
  requestAnimationFrame(() => el.classList.add('on'));
  el.addEventListener('click', e => { if (e.target === el) closeModal(); });
  el.querySelector('button,input,select,textarea,a[href]')?.focus();
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    const f = [...el.querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
}
function closeModal() { if (!modalEl) return; modalEl.classList.remove('on'); const el = modalEl; modalEl = null; setTimeout(() => el.remove(), 250); }
function confirmDialog(title, msg) {
  return new Promise(resolve => {
    openModal(`<h3>${esc(title)}</h3><p style="color:var(--muted)">${esc(msg)}</p><div class="actions"><button class="ghost" data-d="0">Cancel</button><button class="danger" data-d="1">Delete</button></div>`);
    modalEl.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => { const v = b.dataset.d === '1'; closeModal(); resolve(v); }));
  });
}
function openProductModal(p) {
  const isEdit = !!p, v = p || { name: '', category: '', description: '', price: '', stock: '', image: '' };
  openModal(`<h3>${isEdit ? 'Edit product' : 'New product'}</h3>
    <form data-f="product" novalidate>
      <input type="hidden" name="id" value="${esc(v._id || '')}">
      <label>Name<input name="name" required value="${esc(v.name)}" maxlength="80"></label>
      <label>Category<input name="category" required value="${esc(v.category)}" placeholder="Audio, Wearables, Desk…"></label>
      <label>Description<textarea name="description" required rows="3" maxlength="500">${esc(v.description)}</textarea></label>
      <label>Image URL<input name="image" value="${esc(v.image || '')}" placeholder="https://…"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Price (₹)<input name="price" type="number" min="1" required value="${esc(v.price)}"></label>
        <label>Stock<input name="stock" type="number" min="0" required value="${esc(v.stock)}"></label>
      </div>
      <div class="actions"><button type="button" class="ghost" data-close>Cancel</button><button type="submit">${isEdit ? 'Save changes' : 'Create product'}</button></div>
    </form>`);
  modalEl.querySelector('[data-close]').addEventListener('click', closeModal);
}

const forms = {
  async login(d) {
    const btn = document.querySelector('.btn-auth'); btn?.classList.add('loading');
    try { me = await api('/auth/login', 'POST', d); save(); toast('Signed in'); location.hash = '#/'; }
    catch (e) { btn?.classList.remove('loading'); document.querySelector('.auth-card')?.classList.add('shake'); setTimeout(() => document.querySelector('.auth-card')?.classList.remove('shake'), 420); throw e; }
  },
  async register(d) {
    const btn = document.querySelector('.btn-auth'); btn?.classList.add('loading');
    try { me = await api('/auth/register', 'POST', d); save(); toast('Account created'); location.hash = '#/'; }
    catch (e) { btn?.classList.remove('loading'); document.querySelector('.auth-card')?.classList.add('shake'); setTimeout(() => document.querySelector('.auth-card')?.classList.remove('shake'), 420); throw e; }
  },
  async 'profile-name'(d) {
    const r = await api('/profile', 'PUT', d);
    Object.assign(me.user, r.user);
    save(); toast('Profile updated'); route();
  },
  async 'profile-password'(d) { await api('/profile', 'PUT', d); toast('Password updated'); route(); },
  async review(d, f) { await api(`/products/${f.dataset.id}/reviews`, 'POST', d); toast('Review posted'); route(); },
  async product({ id, ...rest }) {
    const body = { ...rest, price: +rest.price, stock: +rest.stock };
    await api('/admin/products' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', body);
    closeModal(); toast('Product saved'); route();
  },
  async pay(d) {
    if (!me) { location.hash = '#/login'; return; }
    if (!d.address || d.address.trim().length < 10) throw new Error('Please enter a full delivery address (min 10 characters)');
    const o = await api('/order', 'POST', { address: d.address, items: cart });
    cart = []; promoApplied = null; save();
    toast('Order placed — Cash on Delivery');
    location.hash = '#/orders/' + o._id;
  }
};

function openPalette() { paletteOpen = true; const el = $('#palette'); el.classList.add('on'); el.setAttribute('aria-hidden', 'false'); const inp = $('#palette-input'); inp.value = ''; inp.focus(); palSel = 0; renderPalette(''); }
function closePalette() { paletteOpen = false; const el = $('#palette'); el.classList.remove('on'); el.setAttribute('aria-hidden', 'true'); }
function renderPalette(q) {
  const results = $('#palette-results'), query = q.trim().toLowerCase();
  const pages = [
    { t: 'Shop all products', s: 'Browse collection', k: 'page', a: () => { location.hash = '#/'; } },
    { t: 'Wishlist', s: 'Saved items', k: 'page', a: () => { location.hash = '#/wishlist'; } },
    { t: 'Cart', s: 'Checkout', k: 'page', a: () => { location.hash = '#/cart'; } },
    ...(me ? [{ t: 'Orders', s: 'Order history', k: 'page', a: () => { location.hash = '#/orders'; } }, { t: 'Profile', s: 'Account settings', k: 'page', a: () => { location.hash = '#/profile'; } }] : []),
    ...(me?.user?.role === 'admin' ? [{ t: 'Admin dashboard', s: 'Manage store', k: 'page', a: () => { location.hash = '#/admin'; } }] : []),
    ...(!me ? [{ t: 'Sign in', s: 'Login / register', k: 'page', a: () => { location.hash = '#/login'; } }] : [])
  ].filter(p => !query || p.t.toLowerCase().includes(query) || p.s.toLowerCase().includes(query));
  const prods = Object.values(found).filter(p => !query || p.name.toLowerCase().includes(query) || (p.category || '').toLowerCase().includes(query)).slice(0, 8)
    .map(p => ({ t: p.name, s: `${p.category} · ${money(p.price)}`, k: 'product', img: p.image, a: () => { location.hash = '#/p/' + p._id; } }));
  palItems = [...prods, ...pages];
  if (!palItems.length) { results.innerHTML = `<div class="palette-empty">No results for "${esc(q)}"</div>`; return; }
  palSel = Math.min(palSel, palItems.length - 1);
  results.innerHTML = palItems.map((it, i) => `<div class="pr ${i === palSel ? 'sel' : ''}" data-i="${i}" role="option">
    <div class="pr-icon">${it.k === 'product' && it.img ? `<img src="${esc(it.img)}" onerror="this.remove()">` : (it.k === 'product' ? esc(it.t[0]) : '→')}</div>
    <div><div class="pr-t">${esc(it.t)}</div><div class="pr-s">${esc(it.s)}</div></div>
  </div>`).join('');
  results.querySelectorAll('.pr').forEach(el => {
    el.addEventListener('click', () => { palItems[+el.dataset.i].a(); closePalette(); });
    el.addEventListener('mousemove', () => { palSel = +el.dataset.i; highlightPal(); });
  });
}
function highlightPal() { $$('#palette-results .pr').forEach((el, i) => el.classList.toggle('sel', i === palSel)); $$('#palette-results .pr')[palSel]?.scrollIntoView({ block: 'nearest' }); }
function closeDrawer() { const d = $('#drawer'); if (!d?.classList.contains('on')) return; d.classList.remove('on'); d.setAttribute('aria-hidden', 'true'); $('.menu-toggle')?.setAttribute('aria-expanded', 'false'); }

document.addEventListener('click', async e => {
  if (e.target.closest('[data-close-drawer]')) closeDrawer();
  const b = e.target.closest('[data-a]');
  if (b) { e.preventDefault(); try { await actions[b.dataset.a](b.dataset.id, b); } catch (x) { toast(x.message, 'err'); } }
  if (!e.target.closest('#minicart') && !e.target.closest('[data-a="add"],[data-a="add-qty"]')) $('#minicart')?.classList.remove('on');
});

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target; if (!f.dataset.f) return;
  const btn = f.querySelector('button[type="submit"],button:not([type])'); if (btn) btn.disabled = true;
  try { await forms[f.dataset.f](Object.fromEntries(new FormData(f)), f); }
  catch (x) { toast(x.message, 'err'); }
  if (btn) btn.disabled = false;
});

let wait;
document.addEventListener('input', e => {
  if (e.target.closest('#filters')) {
    const n = e.target.name;
    filters[n] = e.target.type === 'checkbox' ? (e.target.checked ? '1' : '') : e.target.value;
    clearTimeout(wait); wait = setTimeout(() => grid().catch(x => toast(x.message, 'err')), 250);
  }
  if (e.target.id === 'palette-input') { palSel = 0; renderPalette(e.target.value); }
  if (e.target.id === 'admin-prod-search') {
    const q = e.target.value.toLowerCase();
    $$('#admin-prod-body tr').forEach(tr => tr.style.display = tr.dataset.pname.includes(q) ? '' : 'none');
  }
});

document.addEventListener('change', async e => {
  const s = e.target, t = s.dataset.change;
  if (!t) return;
  const key = t === 'users' ? 'role' : 'status';
  try { await api(`/admin/${t}/${s.dataset.id}`, 'PUT', { [key]: s.value }); toast('Updated'); }
  catch (x) { toast(x.message, 'err'); route(); }
});

document.addEventListener('keydown', e => {
  if (paletteOpen) {
    if (e.key === 'Escape') { closePalette(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); palSel = Math.min(palItems.length - 1, palSel + 1); highlightPal(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); palSel = Math.max(0, palSel - 1); highlightPal(); }
    if (e.key === 'Enter') { e.preventDefault(); palItems[palSel]?.a(); closePalette(); }
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape') closeDrawer();
});

addEventListener('hashchange', route);
nav();
route();
