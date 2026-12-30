# NEXVIAN — Shop Beyond Limits

A modern, full-stack e-commerce storefront built with **Node.js, Express, MongoDB, and Vanilla JavaScript**. Designed with an "Obsidian Glass" interface, Cash on Delivery checkout, 50 seeded products with images, user profile management with photo upload, live admin dashboard, dark/light theme, and a ⌘K command palette.

---

## Features

### Storefront
- **50 seeded products** across 6 categories (Audio, Wearables, Desk, Accessories, Smart Home, Gaming) with product images
- **Product filters**: live search, category chips, min/max price, sort (Newest, Price low→high, Price high→low, Top rated), In stock toggle, Reset
- **Product page**: stock urgency bar, quantity stepper, rating summary + histogram, interactive star review picker, related products
- **Wishlist** and **Save for later** from cart
- **Cart** with promo codes (`NEX10` = 10% off, `FREESHIP` = free shipping), ₹99 flat shipping, free over ₹5,000, mini-cart popup on add
- **Cash on Delivery checkout** — creates order directly, decrements stock, redirects to Order Details
- **Order timeline** (COD flow): `Order placed → Packed → Shipped → Delivered → Payment collected (COD)`
- **Order actions**: Reorder items, Download printable invoice, live status polling
- **Command palette** (`Ctrl / ⌘ + K`) — search products, categories, and pages with keyboard navigation and a close `×` button
- **Dark / Light theme toggle** — persisted in `localStorage`, follows OS preference on first visit
- **Responsive** — mobile drawer menu, sticky mobile Add to cart bar, adaptive product grid
- **Accessibility** — skip link, ARIA labels, focus-visible rings, focus trap in modals and palette, reduced-motion support

### User Account & Profile
- **Sign in / Create account** page with live validation, password strength meter, show/hide password, loading state, and error shake
- **Profile page (`#/profile`)**:
  - Direct **profile photo upload** via pencil button on avatar (auto-resized to 400px JPEG via canvas)
  - Editable **Full name, Phone number, Profession, Address, City, State**
  - Stats: total orders, total spent
  - Change password
  - Sign out

### Admin Dashboard (`#/admin`, admin role only)
- Stat cards: **Revenue, Orders, Avg. order value, Low stock count**
- **Revenue sparkline** (SVG, last 7 days)
- **Products**: create/edit in a modal (name, category, description, image URL, price, stock), live text filter, delete with confirm dialog
- **Orders**: customer name/email, total, status dropdown (COD flow), date
- **Users**: toggle role between `customer` and `admin` (cannot change own role)

### Visuals & Motion
- **Obsidian Glass** design system — glassmorphism cards, ambient gradient background, subtle film grain
- **3D particle orb** on the hero (adapts to dark/light theme)
- **Card tilt + cursor spotlight** on hover
- **Skeleton loaders** on async views
- **Toast notifications**, GSAP page transitions, scroll progress bar

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 20.6+, Express 5 |
| Database | MongoDB + Mongoose 8 |
| Auth | JWT (7-day token) + bcryptjs |
| Frontend | Vanilla JS (hash router), CSS custom properties, GSAP (CDN) |
| Checkout | Cash on Delivery |
| Security | Helmet, express-rate-limit on `/api/auth` |

No build tools, no frameworks, no bundler.

---

## Project Structure

NEXVIAN/
│
├── public/                        # Frontend (served by Express static)
│   ├── index.html                 # App shell (header, palette, drawer, minicart, toast)
│   ├── style.css                  # Obsidian Glass design system + dark/light themes
│   ├── app.js                     # Hash router, views, cart/wishlist, filters, forms, COD checkout
│   └── fx.js                      # Hero particle orb, scroll reveals, card tilt, progress bar
│
├── server.js                      # Express API, MongoDB models, auth, COD order, admin, 50-product seed
├── package.json                   # Dependencies & start script (node --env-file=.env server.js)
├── package-lock.json              # Dependency lockfile
├── .env.example                   # Example environment variables
├── .env                           # Local environment config (not committed)
├── .gitignore                     # Ignore node_modules, .env, logs
├── README.md                      # Project documentation
└── LICENSE                        # License file


## Getting Started

```bash
npm install
cp .env.example .env   # fill in MONGO_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm start              # http://localhost:3000

