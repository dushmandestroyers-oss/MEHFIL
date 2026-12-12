# Mehfil Arabic Restaurant — Complete Online Ordering & Management System

A full-stack, real-time restaurant online ordering, table reservation, kitchen command, and delivery partner dispatch platform built with **React**, **TypeScript**, **Tailwind CSS**, **Express**, and **Firebase (Authentication + Cloud Firestore)**.

---

## 1. Architecture & Three Separate Portals

1. **Customer Storefront (`/`)**
   - Premium dark Arabic/Arabian theme with ornate dome hero atmosphere and a photo-rich two-column Digital Menu (sticky category sidebar, `Delivery` / `Pick up` mode toggle, search bar, `All` / `Veg` / `Non-Veg` filters, real dish photos, inline `+ Add` / quantity stepper, and dish customization modal).
   - Persistent shopping basket, coupon codes, **Online Payment (UPI / Cards / NetBanking via Razorpay Test Mode Checkout)** & **Cash on Delivery (COD)**, Floor/Table seating reservations, Mini-Hall event quote requests, and real-time order status tracking (`onSnapshot`) with 1-click reorder.
   - Clearly visible **Owner Login** link in the header and footer (`/owner/login`) and **Delivery Portal** link in the footer (`/delivery`).
2. **Protected Restaurant Owner Portal (`/owner/login` & `/owner/dashboard`)**
   - Protected by a two-step gate:
     1. **Server-verified Owner PIN** (`OWNER_PORTAL_PIN` environment secret, or first-run PIN setup where you can choose a private PIN—e.g. a temporary demo PIN such as `1234` during local evaluation, changeable anytime in Settings).
     2. **Authorized Owner Google Sign-In** verified against Firestore security rules.
   - Real-time incoming order feed across devices (`where('restaurantId', '==', 'mehfil')`) showing customer details, phone, address, ordered items, quantities, customizations, special instructions, payment status (**Paid Online** + confirmation ID, or **COD**), **Today's Revenue**, and **Total Sales**.
   - Full order lifecycle (`Accept Order`, `Reject Order`, `Start Preparing`, `Mark Food Ready`, `Out for Delivery`, `Mark Delivered`), dual delivery dispatch (**Restaurant-Owned Delivery Staff** OR **Manual Third-Party Delivery Booking** clearly marked as manual with no fake API integrations), Menu & Category CRUD with authenticated image uploads, Coupons, Operating Hours, Pause/Resume Online Orders, Reservations, and Mini-Hall Inquiries.
3. **Delivery Partner Portal (`/delivery`)**
   - Separate rider login matched by verified email in `deliveryPersons` for restaurant-owned fleet riders.
   - Real-time assigned deliveries with customer phone link, delivery address, itemized contents, COD collection amount, `Mark Picked Up & Out for Delivery`, and `Mark Delivered`.

---

## 2. Project Structure

```text
├── server.ts                         # Express backend (Owner PIN auth, Razorpay checkout, image upload, ZIP download, Vite/dist serving)
├── Dockerfile                        # Production container image for Google Cloud Run
├── firebase.json                     # Firebase Hosting + Firestore rules/indexes config
├── firebase-applet-config.json       # Firebase Web SDK project configuration
├── firebase-blueprint.json           # Firestore schema & collection blueprint
├── firestore.rules                   # Hardened multi-restaurant & role-scoped Firestore security rules
├── firestore.indexes.json            # Composite Firestore indexes for live queries
├── package.json                      # Dependencies & scripts
├── .env.example                      # Environment variable template (no secrets committed)
├── public/images/                    # Production dish & hero photography served at /images/*
└── src/
    ├── App.tsx                       # Route shells: /, /owner/login, /owner/dashboard, /delivery
    ├── index.css                     # Tailwind CSS v4 tokens & accessibility styles
    ├── lib/firebase.ts               # Firebase Auth & Firestore initialization + error handling
    ├── types/mehfil.ts               # Strongly-typed domain models & validation constants
    ├── data/defaultCatalog.ts        # Default Mehfil Arabic Restaurant menu, hours, coupons, & riders
    ├── services/firestoreService.ts  # Atomic writeBatch orders, menu CRUD, reservations, & uploads
    ├── context/
    │   ├── AuthContext.tsx           # Google Auth state, private PII sync, owner & rider role resolution
    │   └── StoreContext.tsx          # Real-time Firestore menu/settings listeners & persistent cart sync
    └── components/
        ├── CustomerStorefront.tsx    # Arabian hero, experience showcase, photo-rich sidebar menu, reservations
        ├── CustomerOrdersView.tsx    # Real-time customer order tracker, status alerts, history & reorder
        ├── DishModal.tsx             # Dish customization & quantity selector
        ├── CartDrawer.tsx            # Shopping basket, coupons, Razorpay Online / COD checkout
        ├── OwnerDashboard.tsx        # Real-time owner command portal (/owner/login & /owner/dashboard)
        ├── OwnerMenuManager.tsx      # Menu item & category manager with image upload
        ├── DeliveryPortal.tsx        # Delivery partner dispatch & COD collection portal
        ├── DishImage.tsx             # Resilient dish image renderer
        └── ErrorBoundary.tsx         # Application & Firestore error boundary
```

---

## 3. Prerequisites & Installation

- **Node.js** `20+` (or `22+`)
- **Firebase CLI** (`npm install -g firebase-tools`) for Firebase rules/hosting deployment.
- **Google Cloud CLI (`gcloud`)** for deploying the full-stack app to Google Cloud Run.

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables (never commit .env)
cp .env.example .env
# Set OWNER_PORTAL_PIN, SESSION_SECRET, and optional RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET
```

---

## 4. Firebase Setup & Security Deployment

1. **Firebase Project Config**:
   Replace `firebase-applet-config.json` with your own Firebase Web App config when migrating to a separate Firebase project. Note that `src/lib/firebase.ts` initializes Firestore with `getFirestore(app, firebaseConfig.firestoreDatabaseId)` (use `"(default)"` for a standard Firebase project's default database).
2. **Enable Authentication**:
   In Firebase Console -> **Authentication -> Sign-in method**, enable **Google** and add your deployment domain (Cloud Run / Firebase Hosting URL) under **Authorized domains**.
3. **Owner Authorization**:
   Update `BOOTSTRAPPED_OWNER_EMAIL` in `src/types/mehfil.ts` and the owner email check in `firestore.rules` (or create an `admins/{uid}` document containing `{ uid, restaurantId: "mehfil", email, createdAt }`).
4. **Deploy Rules & Indexes**:
   ```bash
   firebase login
   firebase use <your-project-id>
   firebase deploy --only firestore:rules,firestore:indexes
   ```

---

## 5. Google Cloud Run & Firebase Hosting Deployment

### Option A: Deploy Full-Stack App to Google Cloud Run (Recommended)
Deploy both the React frontend and Express backend (`server.ts`) in a single Cloud Run service using the included `Dockerfile`:

```bash
gcloud config set project <your-gcp-project-id>

gcloud run deploy mehfil-ordering-platform \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,OWNER_PORTAL_PIN=<your-private-pin>,SESSION_SECRET=<random-32-char-secret>"
```

### Option B: Deploy Frontend & Firestore via Firebase Hosting + Cloud Run API Proxy
Once the Cloud Run service above is live, you can attach a custom domain via Firebase Hosting using the included `firebase.json`:

```bash
npm run build
firebase deploy --only hosting,firestore:rules,firestore:indexes
```

---

## 6. Local Development & Two-Device Verification

```bash
# Development (Express + Vite middleware on port 3000)
npm run dev

# Type-check & production build
npm run lint
npm run build
NODE_ENV=production npm start
```

### Two-Device Real-Time Demo Flow
1. Open `/owner/login` on Laptop / Mobile B, complete the 2-step Owner PIN + Owner Google Sign-In, and land on `/owner/dashboard`. The Mehfil catalog initializes automatically in Firestore.
2. Open `/` on Mobile A (Customer), browse the photo-rich menu, add **Royal Mutton Mandi** or **Chicken Tikka** to your basket, choose **Delivery** or **Pick up**, enter mobile number & address, complete **Online Payment (Razorpay Test Mode)** or **COD**, and place the order.
3. The order (`MF-XXXXX`) appears immediately on Mobile B/Laptop (`/owner/dashboard`) via Firestore `onSnapshot`.
4. Click **Accept Order** → **Start Preparing** → **Mark Food Ready** → assign **In-House Staff** or **Manual Third-Party Delivery** → **Out for Delivery** → **Mark Delivered**. Every update syncs instantaneously on Mobile A's **Live Orders** tracker.
