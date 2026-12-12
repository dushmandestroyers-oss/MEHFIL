import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  ChefHat,
  Clock,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  PackageCheck,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  assignDeliveryPersonToOrder,
  assignManualInHouseStaffToOrder,
  assignThirdPartyDeliveryToOrder,
  isSafeHttpUrl,
  removeCoupon,
  removeDeliveryPerson,
  resolveContactMessage,
  sanitizeId,
  saveCoupon,
  saveDeliveryPerson,
  saveRestaurantSettings,
  seedInitialMehfilCatalog,
  updateOrderByOwner,
  updateReservationStatus,
} from '../services/firestoreService';
import {
  ContactMessage,
  Coupon,
  DEFAULT_RESTAURANT_ID,
  DeliveryPerson,
  Order,
  OrderStatus,
  Reservation,
  RestaurantConfig,
} from '../types/mehfil';
import { OwnerMenuManager } from './OwnerMenuManager';

interface OwnerDashboardProps {
  onBackToStorefront: () => void;
}

function getOrderMs(o: Order): number {
  const ts = o.createdAt as unknown as { toMillis?: () => number } | undefined;
  return ts?.toMillis ? ts.toMillis() : 0;
}

function getReservationMs(r: Reservation): number {
  const ts = r.createdAt as unknown as { toMillis?: () => number } | undefined;
  return ts?.toMillis ? ts.toMillis() : 0;
}

function playNotificationChime(frequency = 880): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    }
  } catch {
    // ignore browser audio autoplay restrictions
  }
}

function isSameLocalDay(ms: number): boolean {
  if (!ms) return false;
  const d = new Date(ms);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Food Ready',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export function OwnerDashboard({ onBackToStorefront }: OwnerDashboardProps) {
  const { authReady, user, isOwner, authError, signInWithGoogle, signOutUser } = useAuth();
  const { restaurant, isCloudCatalogLive, coupons } = useStore();

  const [tab, setTab] = useState<'orders' | 'reservations' | 'menu' | 'settings' | 'team'>(
    'orders',
  );
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [orders, setOrders] = useState<Order[]>([]);
  const [riders, setRiders] = useState<DeliveryPerson[]>([]);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [selectedRiderMap, setSelectedRiderMap] = useState<Record<string, string>>({});
  const [dispatchModeMap, setDispatchModeMap] = useState<
    Record<string, 'in_house' | 'third_party'>
  >({});
  const [manualStaffMap, setManualStaffMap] = useState<
    Record<string, { name: string; phone: string }>
  >({});
  const [inHouseMarkOutMap, setInHouseMarkOutMap] = useState<Record<string, boolean>>({});
  const [thirdPartyMap, setThirdPartyMap] = useState<
    Record<
      string,
      { partner: string; bookingId: string; charge: string; trackingUrl: string; markOut: boolean }
    >
  >({});
  const [assigningOrderMap, setAssigningOrderMap] = useState<Record<string, boolean>>({});
  const [dispatchErrorMap, setDispatchErrorMap] = useState<Record<string, string>>({});
  const [dispatchSuccessMap, setDispatchSuccessMap] = useState<Record<string, string>>({});
  const [reservationBusyMap, setReservationBusyMap] = useState<Record<string, boolean>>({});
  const [reservationError, setReservationError] = useState('');
  const seededOnce = useRef(false);
  const seenOrderIds = useRef<Set<string>>(new Set());
  const ordersBootstrapped = useRef(false);
  const [incomingOrderAlert, setIncomingOrderAlert] = useState<string | null>(null);
  const seenReservationIds = useRef<Set<string>>(new Set());
  const reservationsBootstrapped = useRef(false);
  const [incomingReservationAlert, setIncomingReservationAlert] = useState<string | null>(null);

  // Server-verified Owner PIN gate state (Bearer token held strictly in memory)
  const [pinStatusLoading, setPinStatusLoading] = useState(true);
  const [pinSource, setPinSource] = useState<'env' | 'claimed' | 'unconfigured'>('unconfigured');
  const [ownerPinToken, setOwnerPinToken] = useState<string>('');
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);

  // Change PIN form state (Settings tab)
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [pinChangeMsg, setPinChangeMsg] = useState('');
  const [pinChangeErr, setPinChangeErr] = useState('');

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<RestaurantConfig>(restaurant);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [syncingPreset, setSyncingPreset] = useState(false);

  // Coupon form state
  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'flat'>('percent');
  const [couponVal, setCouponVal] = useState('15');
  const [couponMin, setCouponMin] = useState('400');
  const [couponMax, setCouponMax] = useState('150');
  const [couponDesc, setCouponDesc] = useState('');

  // Delivery partner form state
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [riderEmail, setRiderEmail] = useState('');
  const [riderVehicle, setRiderVehicle] = useState('');

  useEffect(() => {
    setSettingsForm(restaurant);
  }, [restaurant]);

  // Check server-side Owner PIN gate status on mount
  useEffect(() => {
    let active = true;
    fetch('/api/owner/pin-status')
      .then((r) => r.json())
      .then((data: { source?: 'env' | 'claimed' | 'unconfigured' }) => {
        if (!active) return;
        setPinSource(data.source || 'unconfigured');
      })
      .catch(() => {
        if (!active) return;
        setPinSource('unconfigured');
      })
      .finally(() => {
        if (active) setPinStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isPinUnlocked = ownerPinToken.length > 0;

  // Keep browser URL synchronized between /owner/login and /owner/dashboard
  useEffect(() => {
    if (pinStatusLoading || !authReady) return;
    const desiredPath = isPinUnlocked && user && isOwner ? '/owner/dashboard' : '/owner/login';
    if (window.location.pathname !== desiredPath) {
      window.history.replaceState({}, '', desiredPath);
    }
  }, [pinStatusLoading, authReady, isPinUnlocked, user, isOwner]);

  // Initialize Mehfil catalog in Firestore once when verified owner unlocks portal
  useEffect(() => {
    if (
      !isPinUnlocked ||
      !authReady ||
      !user ||
      !isOwner ||
      isCloudCatalogLive ||
      seededOnce.current
    ) {
      return;
    }
    seededOnce.current = true;
    void seedInitialMehfilCatalog(false);
  }, [isPinUnlocked, authReady, user, isOwner, isCloudCatalogLive]);

  // Real-time orders listener for Owner (scoped by restaurantId for Firestore security rules)
  useEffect(() => {
    if (!isPinUnlocked || !authReady || !user || !isOwner) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'orders'),
        where('restaurantId', '==', DEFAULT_RESTAURANT_ID),
        limit(100),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => getOrderMs(b) - getOrderMs(a));

        if (ordersBootstrapped.current) {
          const brandNew = list.find(
            (o) => !seenOrderIds.current.has(o.id) && o.status === 'pending',
          );
          if (brandNew) {
            const payBadge = brandNew.paymentMethod === 'COD' ? 'COD' : 'Paid Online';
            setIncomingOrderAlert(
              `New order ${brandNew.orderNumber} from ${brandNew.customerName} · ₹${brandNew.totalAmount} (${payBadge})`,
            );
            playNotificationChime(880);
          }
        }
        ordersBootstrapped.current = true;
        seenOrderIds.current = new Set(list.map((o) => o.id));
        setOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders'),
    );
    return unsub;
  }, [isPinUnlocked, authReady, user, isOwner]);

  // Real-time delivery persons listener
  useEffect(() => {
    if (!isPinUnlocked || !authReady || !user || !isOwner) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'deliveryPersons'),
        where('restaurantId', '==', DEFAULT_RESTAURANT_ID),
        limit(40),
      ),
      (snap) => {
        setRiders(snap.docs.map((d) => d.data() as DeliveryPerson));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'deliveryPersons'),
    );
    return unsub;
  }, [isPinUnlocked, authReady, user, isOwner]);

  // Real-time contact messages listener
  useEffect(() => {
    if (!isPinUnlocked || !authReady || !user || !isOwner) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'contactMessages'),
        where('restaurantId', '==', DEFAULT_RESTAURANT_ID),
        limit(40),
      ),
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as ContactMessage));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'contactMessages'),
    );
    return unsub;
  }, [isPinUnlocked, authReady, user, isOwner]);

  // Real-time reservations listener with live incoming notification
  useEffect(() => {
    if (!isPinUnlocked || !authReady || !user || !isOwner) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'reservations'),
        where('restaurantId', '==', DEFAULT_RESTAURANT_ID),
        limit(50),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Reservation)
          .sort((a, b) => getReservationMs(b) - getReservationMs(a));

        if (reservationsBootstrapped.current) {
          const brandNewRes = list.find(
            (r) => !seenReservationIds.current.has(r.id) && r.status === 'pending',
          );
          if (brandNewRes) {
            setIncomingReservationAlert(
              `New table reservation from ${brandNewRes.name} (${brandNewRes.guests} guests · ${brandNewRes.date} at ${brandNewRes.time} · ${brandNewRes.seatingPreference.toUpperCase()} seating)`,
            );
            playNotificationChime(660);
          }
        }
        reservationsBootstrapped.current = true;
        seenReservationIds.current = new Set(list.map((r) => r.id));
        setReservations(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reservations'),
    );
    return unsub;
  }, [isPinUnlocked, authReady, user, isOwner]);

  const pendingReservationsCount = useMemo(
    () => reservations.filter((r) => r.status === 'pending').length,
    [reservations],
  );

  const metrics = useMemo(() => {
    const counts = {
      total: orders.length,
      todayRevenue: 0,
      totalSales: 0,
      pending: 0,
      accepted: 0,
      preparing: 0,
      completed: 0,
      cancelled: 0,
    };
    orders.forEach((o) => {
      if (o.status === 'pending') counts.pending += 1;
      else if (o.status === 'accepted') counts.accepted += 1;
      else if (o.status === 'preparing' || o.status === 'ready' || o.status === 'out_for_delivery')
        counts.preparing += 1;
      else if (o.status === 'delivered') counts.completed += 1;
      else if (o.status === 'cancelled' || o.status === 'rejected') counts.cancelled += 1;

      if (o.status !== 'cancelled' && o.status !== 'rejected') {
        counts.totalSales += o.totalAmount;
        if (isSameLocalDay(getOrderMs(o))) {
          counts.todayRevenue += o.totalAmount;
        }
      }
    });
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'all') return orders;
    if (statusFilter === 'cancelled') {
      return orders.filter((o) => o.status === 'cancelled' || o.status === 'rejected');
    }
    return orders.filter((o) => o.status === statusFilter);
  }, [orders, statusFilter]);

  const handlePinGateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    const trimmed = pinInput.trim();
    if (trimmed.length < 4) {
      setPinError('Please enter at least 4 digits or characters.');
      return;
    }
    if (pinSource === 'unconfigured' && trimmed !== pinConfirmInput.trim()) {
      setPinError('PIN entries do not match.');
      return;
    }
    setPinSubmitting(true);
    try {
      const endpoint =
        pinSource === 'unconfigured' ? '/api/owner/pin-setup' : '/api/owner/pin-verify';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: trimmed }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };
      if (!resp.ok || !data.token) {
        setPinError(data.error || 'Unable to verify Owner PIN.');
        return;
      }
      setOwnerPinToken(data.token);
      if (pinSource === 'unconfigured') setPinSource('claimed');
      setPinInput('');
      setPinConfirmInput('');
    } catch {
      setPinError('Network error while checking Owner PIN.');
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleChangeOwnerPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeErr('');
    setPinChangeMsg('');
    if (newPinInput.trim().length < 4) {
      setPinChangeErr('New PIN must be at least 4 characters.');
      return;
    }
    try {
      const resp = await fetch('/api/owner/pin-change', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerPinToken}`,
        },
        body: JSON.stringify({
          currentPin: currentPinInput.trim(),
          newPin: newPinInput.trim(),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setPinChangeErr(data.error || 'Could not update Owner PIN.');
        return;
      }
      setOwnerPinToken(data.token);
      setCurrentPinInput('');
      setNewPinInput('');
      setPinChangeMsg('Owner PIN updated successfully.');
    } catch {
      setPinChangeErr('Network error while updating PIN.');
    }
  };

  if (pinStatusLoading || !authReady) {
    return (
      <div className="min-h-screen bg-[#11100E] flex items-center justify-center text-sm text-stone-300">
        Verifying owner access...
      </div>
    );
  }

  // Gate 1: Server-verified Owner PIN / Password Login (or first-run setup)
  if (!isPinUnlocked) {
    const isSetup = pinSource === 'unconfigured';
    return (
      <div className="min-h-screen bg-[#11100E] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-xl p-8 shadow-lg">
          <div className="w-10 h-10 rounded-lg bg-[#9E221D]/10 text-[#9E221D] flex items-center justify-center mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#9E221D] mb-1">
            Mehfil Owner Portal · /owner/login
          </p>
          <h1 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-slate-900 mb-2">
            {isSetup ? 'Set Owner Portal PIN' : 'Owner Sign In'}
          </h1>
          <p className="text-sm text-slate-600 mb-4 leading-relaxed">
            {isSetup
              ? 'First-time setup: create a private PIN or password to protect /owner/dashboard. For a safe demo walkthrough, you may set a temporary PIN such as 1234 and update it anytime inside Settings.'
              : 'Step 1 of 2: Enter your restaurant owner PIN to unlock the /owner/dashboard management console.'}
          </p>
          <div className="mb-5 p-3 rounded-lg bg-stone-50 border border-stone-200 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">2-Step Secure Owner Access</p>
            <p>
              1. Verify your server-side Owner PIN (set via <code className="font-mono">OWNER_PORTAL_PIN</code>{' '}
              or first-run setup).
            </p>
            <p>2. Sign in with your authorized owner Google account to sync live Firestore orders.</p>
          </div>

          <form onSubmit={(e) => void handlePinGateSubmit(e)} className="space-y-3.5">
            <div>
              <label htmlFor="owner-pin-input" className="block text-xs font-medium text-slate-700 mb-1">
                {isSetup ? 'Create Owner PIN / Password' : 'Owner PIN / Password'}
              </label>
              <input
                id="owner-pin-input"
                type="password"
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                required
                minLength={4}
                maxLength={32}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder={isSetup ? 'e.g. 1234' : 'Enter PIN'}
                className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
              />
            </div>

            {isSetup && (
              <div>
                <label
                  htmlFor="owner-pin-confirm"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Confirm PIN / Password
                </label>
                <input
                  id="owner-pin-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={4}
                  maxLength={32}
                  value={pinConfirmInput}
                  onChange={(e) => setPinConfirmInput(e.target.value)}
                  placeholder="Re-enter PIN"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                />
              </div>
            )}

            {pinError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {pinError}
              </p>
            )}

            <button
              type="submit"
              disabled={pinSubmitting}
              className="w-full py-3 px-4 bg-[#9E221D] text-white text-sm font-semibold rounded-lg hover:bg-[#841B17] disabled:opacity-60 transition-colors"
            >
              {pinSubmitting
                ? 'Verifying...'
                : isSetup
                  ? 'Save PIN & Continue'
                  : 'Unlock Owner Dashboard'}
            </button>
          </form>

          <button
            type="button"
            onClick={onBackToStorefront}
            className="w-full mt-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            ← Return to Public Storefront
          </button>
        </div>
      </div>
    );
  }

  // Gate 2: Firebase Owner Account Verification for Live Firestore Access
  if (!user) {
    return (
      <div className="min-h-screen bg-[#11100E] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-xl p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 mb-2">
            PIN Verified · Step 2 of 2
          </p>
          <h1 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-slate-900 mb-2">
            Connect Owner Google Account
          </h1>
          <p className="text-sm text-slate-600 mb-6 leading-relaxed">
            Sign in with your authorized restaurant owner Google account to sync live incoming
            orders, menu items, pricing, reservations, and delivery staff from Firestore.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full py-3 px-4 bg-[#9E221D] text-white text-sm font-medium rounded-lg hover:bg-[#841B17] transition-colors"
          >
            Sign in with Google
          </button>
          {authError && (
            <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              {authError}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setOwnerPinToken('');
              onBackToStorefront();
            }}
            className="w-full mt-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            ← Lock &amp; Return to Storefront
          </button>
        </div>
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <ShieldAlert className="w-8 h-8 text-red-700 mb-3" />
          <h1 className="text-xl font-semibold text-slate-900 mb-2">Owner Access Restricted</h1>
          <p className="text-sm text-slate-600 mb-6">
            Signed in as <strong className="font-mono">{user.email}</strong>, which does not hold
            restaurant owner permissions.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onBackToStorefront}
              className="flex-1 py-2.5 px-4 bg-slate-900 text-white text-xs font-medium rounded-lg"
            >
              Customer Storefront
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="py-2.5 px-4 border border-slate-300 text-xs font-medium rounded-lg text-slate-700"
            >
              Switch Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveRestaurantSettings(settingsForm);
    setSettingsSaved(true);
    window.setTimeout(() => setSettingsSaved(false), 2500);
  };

  const handleSyncAnantapurPreset = async () => {
    setSyncingPreset(true);
    try {
      await seedInitialMehfilCatalog(true);
    } finally {
      setSyncingPreset(false);
    }
  };

  const handleToggleOnlineOrders = async () => {
    await saveRestaurantSettings({
      ...restaurant,
      isAcceptingOrders: !restaurant.isAcceptingOrders,
    });
  };

  const handleAddCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;
    const cleanCode = couponCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const id = `coupon_${sanitizeId(cleanCode.toLowerCase())}_${Date.now().toString().slice(-4)}`;
    await saveCoupon(
      {
        id,
        restaurantId: DEFAULT_RESTAURANT_ID,
        code: cleanCode,
        description:
          couponDesc.trim() ||
          `${couponType === 'percent' ? `${couponVal}% off` : `Flat ₹${couponVal} off`} on orders ₹${couponMin}+`,
        discountType: couponType,
        discountValue: Number(couponVal) || 10,
        minOrderAmount: Number(couponMin) || 0,
        maxDiscount: Number(couponMax) || 0,
        isActive: true,
      },
      true,
    );
    setCouponCode('');
    setCouponDesc('');
  };

  const handleAddRider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!riderName.trim() || !riderEmail.trim()) return;
    const id = `dp_${sanitizeId(riderName.toLowerCase()).slice(0, 25)}_${Date.now().toString().slice(-4)}`;
    await saveDeliveryPerson(
      {
        id,
        restaurantId: DEFAULT_RESTAURANT_ID,
        name: riderName.trim(),
        phone: riderPhone.trim() || '+91 98000 00000',
        email: riderEmail.trim().toLowerCase(),
        uid: '',
        vehicleNumber: riderVehicle.trim() || 'AP-02-0000',
        isActive: true,
        isAvailable: true,
      },
      true,
    );
    setRiderName('');
    setRiderPhone('');
    setRiderEmail('');
    setRiderVehicle('');
  };

  const handleAssignRegisteredRider = async (
    order: Order,
    rider: DeliveryPerson,
    markOut: boolean,
  ) => {
    if (assigningOrderMap[order.id]) return;
    setDispatchErrorMap((prev) => ({ ...prev, [order.id]: '' }));
    setDispatchSuccessMap((prev) => ({ ...prev, [order.id]: '' }));

    const alreadySameRider =
      order.deliveryMode === 'in_house' &&
      order.deliveryPersonId === rider.id &&
      (!markOut || order.status === 'out_for_delivery');

    if (alreadySameRider) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]: `${rider.name} is already assigned to order ${order.orderNumber}.`,
      }));
      return;
    }

    setAssigningOrderMap((prev) => ({ ...prev, [order.id]: true }));
    try {
      await assignDeliveryPersonToOrder(order, rider, markOut);
      setDispatchSuccessMap((prev) => ({
        ...prev,
        [order.id]: `Assigned ${rider.name} (${rider.phone}) to ${order.orderNumber}${
          markOut ? ' and marked Out for Delivery' : ''
        }.`,
      }));
    } catch (err) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]:
          err instanceof Error ? err.message : 'Failed to save rider assignment. Please retry.',
      }));
    } finally {
      setAssigningOrderMap((prev) => ({ ...prev, [order.id]: false }));
    }
  };

  const handleAssignManualStaff = async (
    order: Order,
    staffName: string,
    staffPhone: string,
    markOut: boolean,
  ) => {
    if (assigningOrderMap[order.id]) return;
    setDispatchErrorMap((prev) => ({ ...prev, [order.id]: '' }));
    setDispatchSuccessMap((prev) => ({ ...prev, [order.id]: '' }));

    const cleanName = staffName.trim();
    const cleanPhone = staffPhone.trim();
    if (!cleanName || cleanPhone.replace(/\D/g, '').length < 7) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]: 'Enter both staff name and a valid mobile number (at least 7 digits).',
      }));
      return;
    }

    const alreadySameManualStaff =
      order.deliveryMode === 'in_house' &&
      order.deliveryPersonId === 'manual_staff' &&
      order.deliveryPersonName.trim().toLowerCase() === cleanName.toLowerCase() &&
      order.deliveryPersonPhone.replace(/\s+/g, '') === cleanPhone.replace(/\s+/g, '') &&
      (!markOut || order.status === 'out_for_delivery');

    if (alreadySameManualStaff) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]: `${cleanName} (${cleanPhone}) is already assigned to this order.`,
      }));
      return;
    }

    setAssigningOrderMap((prev) => ({ ...prev, [order.id]: true }));
    try {
      await assignManualInHouseStaffToOrder(order, cleanName, cleanPhone, markOut);
      setDispatchSuccessMap((prev) => ({
        ...prev,
        [order.id]: `Assigned ${cleanName} (${cleanPhone}) to ${order.orderNumber}${
          markOut ? ' and marked Out for Delivery' : ''
        }.`,
      }));
    } catch (err) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]:
          err instanceof Error ? err.message : 'Failed to assign staff. Please retry.',
      }));
    } finally {
      setAssigningOrderMap((prev) => ({ ...prev, [order.id]: false }));
    }
  };

  const handleAssignThirdParty = async (
    order: Order,
    draft: {
      partner: string;
      bookingId: string;
      charge: string;
      trackingUrl: string;
      markOut: boolean;
    },
  ) => {
    if (assigningOrderMap[order.id]) return;
    setDispatchErrorMap((prev) => ({ ...prev, [order.id]: '' }));
    setDispatchSuccessMap((prev) => ({ ...prev, [order.id]: '' }));

    if (!draft.partner.trim() || !draft.bookingId.trim()) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]: 'Enter both the third-party partner name and booking ID.',
      }));
      return;
    }
    if (draft.trackingUrl.trim() && !isSafeHttpUrl(draft.trackingUrl)) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]: 'Tracking link must begin with http:// or https://.',
      }));
      return;
    }

    const alreadySameBooking =
      order.deliveryMode === 'third_party_manual' &&
      (order.thirdPartyPartner ?? '').trim().toLowerCase() === draft.partner.trim().toLowerCase() &&
      (order.thirdPartyBookingId ?? '').trim() === draft.bookingId.trim() &&
      (!draft.markOut || order.status === 'out_for_delivery');

    if (alreadySameBooking) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]: `Booking ${draft.bookingId.trim()} with ${draft.partner.trim()} is already saved on this order.`,
      }));
      return;
    }

    setAssigningOrderMap((prev) => ({ ...prev, [order.id]: true }));
    try {
      await assignThirdPartyDeliveryToOrder(order, {
        partner: draft.partner,
        bookingId: draft.bookingId,
        charge: Number(draft.charge) || 0,
        trackingUrl: draft.trackingUrl,
        autoOutForDelivery: draft.markOut,
      });
      setDispatchSuccessMap((prev) => ({
        ...prev,
        [order.id]: `Saved ${draft.partner.trim()} booking #${draft.bookingId.trim()}${
          draft.markOut ? ' and marked Out for Delivery' : ''
        }.`,
      }));
    } catch (err) {
      setDispatchErrorMap((prev) => ({
        ...prev,
        [order.id]:
          err instanceof Error ? err.message : 'Failed to save third-party booking.',
      }));
    } finally {
      setAssigningOrderMap((prev) => ({ ...prev, [order.id]: false }));
    }
  };

  const handleUpdateReservation = async (
    reservationId: string,
    nextStatus: 'confirmed' | 'cancelled',
  ) => {
    if (reservationBusyMap[reservationId]) return;
    setReservationError('');
    setReservationBusyMap((prev) => ({ ...prev, [reservationId]: true }));
    try {
      await updateReservationStatus(reservationId, nextStatus);
    } catch (err) {
      setReservationError(
        err instanceof Error ? err.message : 'Unable to update reservation status.',
      );
    } finally {
      setReservationBusyMap((prev) => ({ ...prev, [reservationId]: false }));
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full md:w-64 bg-[#11100E] text-stone-100 flex flex-col justify-between p-5 shrink-0">
        <div>
          <div className="pb-5 border-b border-white/10">
            <p className="font-['Cormorant_Garamond'] text-2xl font-bold text-white">Mehfil</p>
            <p className="text-xs text-stone-400 mt-0.5">Owner Command Portal</p>
          </div>

          <nav className="mt-5 space-y-1">
            {[
              { id: 'orders', label: 'Live Orders', badge: metrics.pending },
              { id: 'reservations', label: 'Reservations', badge: pendingReservationsCount },
              { id: 'menu', label: 'Menu & Categories', badge: 0 },
              { id: 'settings', label: 'Hours, Delivery & Offers', badge: 0 },
              { id: 'team', label: 'Delivery Team & Inbox', badge: 0 },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors flex items-center justify-between gap-2 ${
                  tab === item.id
                    ? 'bg-[#9E221D] text-white'
                    : 'text-stone-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span
                    className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-full ${
                      tab === item.id
                        ? 'bg-white text-[#9E221D]'
                        : 'bg-amber-500 text-stone-950'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-6 border-t border-white/10 space-y-3">
          <button
            type="button"
            onClick={() => void handleToggleOnlineOrders()}
            className={`w-full py-2.5 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors ${
              restaurant.isAcceptingOrders
                ? 'bg-emerald-900/60 text-emerald-200 border border-emerald-700/60 hover:bg-emerald-900'
                : 'bg-red-900/60 text-red-200 border border-red-700/60 hover:bg-red-900'
            }`}
          >
            {restaurant.isAcceptingOrders ? (
              <>
                <PauseCircle className="w-4 h-4" />
                <span>Pause Online Orders</span>
              </>
            ) : (
              <>
                <PlayCircle className="w-4 h-4" />
                <span>Resume Online Orders</span>
              </>
            )}
          </button>

          <a
            href="/api/download-source"
            download="mehfil-complete-source.zip"
            className="w-full py-2 px-3 rounded-lg border border-white/15 text-xs font-medium text-stone-200 hover:bg-white/10 inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Source ZIP</span>
          </a>

          <div className="flex items-center justify-between text-xs text-stone-400 pt-1">
            <button type="button" onClick={onBackToStorefront} className="hover:text-white">
              View Storefront
            </button>
            <button
              type="button"
              onClick={() => {
                setOwnerPinToken('');
                void signOutUser();
              }}
              className="inline-flex items-center gap-1 hover:text-white"
            >
              <LogOut className="w-3.5 h-3.5" />
              Lock &amp; Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">
              Mehfil Owner /{' '}
              {tab === 'orders'
                ? 'Live Orders'
                : tab === 'reservations'
                  ? 'Table Reservations'
                  : tab === 'menu'
                    ? 'Menu Management'
                    : tab === 'settings'
                      ? 'Operations & Offers'
                      : 'Delivery Team & Inbox'}
            </p>
            <h1 className="text-2xl font-semibold text-slate-900 mt-0.5">
              {tab === 'orders' && 'Real-Time Kitchen Orders'}
              {tab === 'reservations' && 'Table & Majlis Reservations'}
              {tab === 'menu' && 'Menu & Category Catalog'}
              {tab === 'settings' && 'Hours, Delivery Fees & Coupons'}
              {tab === 'team' && 'Delivery Riders & Customer Inbox'}
            </h1>
          </div>
          <div className="text-xs font-medium text-slate-600">
            Online Ordering:{' '}
            <span
              className={
                restaurant.isAcceptingOrders
                  ? 'text-emerald-700 font-semibold'
                  : 'text-red-700 font-semibold'
              }
            >
              {restaurant.isAcceptingOrders ? 'Active & Open' : 'Paused'}
            </span>
          </div>
        </div>

        {incomingOrderAlert && (
          <div
            role="status"
            className="flex items-center justify-between gap-4 bg-[#9E221D] text-white px-5 py-3.5 rounded-xl shadow-sm"
          >
            <div className="flex items-center gap-3 text-sm font-medium">
              <Bell className="w-4 h-4 text-amber-200 shrink-0" />
              <span>{incomingOrderAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => setIncomingOrderAlert(null)}
              className="text-xs text-white/80 hover:text-white underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {(incomingReservationAlert || (pendingReservationsCount > 0 && tab !== 'reservations')) && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-4 bg-amber-50 border border-amber-300 text-amber-950 px-5 py-3.5 rounded-xl shadow-xs"
          >
            <div className="flex items-center gap-3 text-sm font-medium">
              <Calendar className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                {incomingReservationAlert ||
                  `${pendingReservationsCount} pending table ${
                    pendingReservationsCount === 1 ? 'reservation' : 'reservations'
                  } awaiting your approval.`}
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {tab !== 'reservations' && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('reservations');
                    setIncomingReservationAlert(null);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-700 text-white hover:bg-amber-800 transition-colors"
                >
                  Review Reservations
                </button>
              )}
              {incomingReservationAlert && (
                <button
                  type="button"
                  onClick={() => setIncomingReservationAlert(null)}
                  className="text-xs text-amber-800 hover:text-amber-950 underline"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              {[
                { label: 'Total Orders', value: metrics.total, tone: 'text-slate-900' },
                { label: "Today's Revenue", value: `₹${metrics.todayRevenue}`, tone: 'text-emerald-700' },
                { label: 'Total Sales', value: `₹${metrics.totalSales}`, tone: 'text-slate-900' },
                { label: 'Pending', value: metrics.pending, tone: 'text-amber-700' },
                { label: 'Accepted', value: metrics.accepted, tone: 'text-sky-700' },
                { label: 'Preparing / Active', value: metrics.preparing, tone: 'text-amber-700' },
                { label: 'Completed', value: metrics.completed, tone: 'text-emerald-700' },
                { label: 'Cancelled', value: metrics.cancelled, tone: 'text-red-700' },
              ].map((stat) => (
                <div key={stat.label} className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">{stat.label}</p>
                  <p className={`text-xl font-semibold font-mono tabular-nums mt-1 ${stat.tone}`}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-lg w-fit">
              {[
                { key: 'all', label: 'All' },
                { key: 'pending', label: 'Pending' },
                { key: 'accepted', label: 'Accepted' },
                { key: 'preparing', label: 'Preparing' },
                { key: 'ready', label: 'Ready' },
                { key: 'out_for_delivery', label: 'Out for Delivery' },
                { key: 'delivered', label: 'Delivered' },
                { key: 'cancelled', label: 'Cancelled' },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStatusFilter(f.key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === f.key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                <Clock className="w-8 h-8 text-slate-300 mx-auto mb-3" />
                <p className="text-base font-semibold text-slate-900">No orders in this queue</p>
                <p className="text-sm text-slate-500 mt-1">
                  New orders placed by customers will appear here automatically in real time.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredOrders.map((order) => {
                  const validAssignedRiderId = riders.some((r) => r.id === order.deliveryPersonId)
                    ? order.deliveryPersonId
                    : '';
                  const chosenRiderId =
                    selectedRiderMap[order.id] ?? (validAssignedRiderId || riders[0]?.id || '');
                  const chosenRider = riders.find((r) => r.id === chosenRiderId);

                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-slate-900 text-sm">
                              {order.orderNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#9E221D]">
                              {STATUS_LABELS[order.status]}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{order.orderType}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                order.paymentMethod === 'COD'
                                  ? 'px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-medium'
                                  : 'px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold'
                              }
                            >
                              {order.paymentMethod === 'COD'
                                ? `COD (${order.paymentStatus.replace('_', ' ')})`
                                : 'Paid Online'}
                            </span>
                            {order.paymentConfirmationId && (
                              <span className="font-mono text-[11px] text-slate-600">
                                Ref: {order.paymentConfirmationId}
                              </span>
                            )}
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-700">
                            <span className="font-semibold text-slate-900">
                              {order.customerName}
                            </span>
                            <a
                              href={`tel:${order.customerPhone}`}
                              className="inline-flex items-center gap-1 font-mono text-xs text-slate-600 hover:text-slate-900"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              {order.customerPhone}
                            </a>
                            <span className="inline-flex items-center gap-1 text-xs text-slate-600">
                              <MapPin className="w-3.5 h-3.5 shrink-0" />
                              {order.deliveryAddress}
                              {order.deliveryLandmark ? ` (${order.deliveryLandmark})` : ''}
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <p className="text-xs text-slate-500">Total Bill</p>
                          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
                            ₹{order.totalAmount}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Order Items
                          </p>
                          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg px-4">
                            {order.itemsSummary.map((line, i) => (
                              <div
                                key={`${order.id}_line_${i}`}
                                className="py-2.5 flex justify-between gap-4 text-sm"
                              >
                                <div>
                                  <span className="font-mono text-xs font-semibold mr-2">
                                    {line.quantity}×
                                  </span>
                                  <span className="font-medium text-slate-900">{line.name}</span>
                                  {line.customizationText && (
                                    <p className="text-xs text-slate-500 ml-6">
                                      {line.customizationText}
                                    </p>
                                  )}
                                </div>
                                <span className="font-mono tabular-nums text-slate-800 shrink-0">
                                  ₹{line.lineTotal}
                                </span>
                              </div>
                            ))}
                          </div>
                          {order.specialInstructions && (
                            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                              <strong>Customer Instructions:</strong> {order.specialInstructions}
                            </p>
                          )}
                        </div>

                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-xs">
                          <div className="flex justify-between text-slate-600">
                            <span>Subtotal</span>
                            <span className="font-mono tabular-nums">₹{order.subtotal}</span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>Discount {order.couponCode ? `(${order.couponCode})` : ''}</span>
                            <span className="font-mono tabular-nums text-emerald-700">
                              -₹{order.discountAmount}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>Delivery Charge</span>
                            <span className="font-mono tabular-nums">₹{order.deliveryCharge}</span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>Tax</span>
                            <span className="font-mono tabular-nums">₹{order.taxAmount}</span>
                          </div>
                          <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-200">
                            <span>Grand Total</span>
                            <span className="font-mono tabular-nums">₹{order.totalAmount}</span>
                          </div>
                          {(order.deliveryMode === 'third_party_manual' || order.thirdPartyPartner) ? (
                            <div className="pt-2 border-t border-slate-200 text-slate-700 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900">
                                  {order.thirdPartyPartner}
                                </span>
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                                  Manual 3P Booking
                                </span>
                              </div>
                              {order.thirdPartyBookingId && (
                                <p className="font-mono text-[11px] text-slate-600">
                                  Booking ID: {order.thirdPartyBookingId}
                                </p>
                              )}
                              {typeof order.thirdPartyCharge === 'number' &&
                                order.thirdPartyCharge > 0 && (
                                  <p className="font-mono text-[11px] text-slate-600">
                                    3P Courier Charge: ₹{order.thirdPartyCharge}
                                  </p>
                                )}
                              {isSafeHttpUrl(order.thirdPartyTrackingUrl) && (
                                <a
                                  href={order.thirdPartyTrackingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9E221D] hover:underline"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Open Courier Tracking
                                </a>
                              )}
                            </div>
                          ) : (
                            order.deliveryPersonName && (
                              <div className="pt-2 border-t border-slate-200 text-slate-700 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span>
                                    Staff: <strong>{order.deliveryPersonName}</strong>
                                  </span>
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200 text-slate-800">
                                    In-House Fleet
                                  </span>
                                </div>
                                {order.deliveryPersonPhone && (
                                  <p className="font-mono text-[11px] text-slate-500">
                                    {order.deliveryPersonPhone}
                                  </p>
                                )}
                              </div>
                            )
                          )}
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={order.status !== 'pending'}
                          onClick={() =>
                            void updateOrderByOwner(
                              order,
                              'accepted',
                              'Order accepted by Mehfil kitchen',
                            )
                          }
                          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-100 disabled:text-slate-400 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept Order
                        </button>

                        <button
                          type="button"
                          disabled={
                            order.status === 'delivered' ||
                            order.status === 'rejected' ||
                            order.status === 'cancelled'
                          }
                          onClick={() =>
                            void updateOrderByOwner(order, 'rejected', 'Order declined by kitchen')
                          }
                          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:border-slate-200 disabled:text-slate-400 disabled:bg-transparent inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject Order
                        </button>

                        <button
                          type="button"
                          disabled={order.status !== 'accepted'}
                          onClick={() =>
                            void updateOrderByOwner(order, 'preparing', 'Kitchen started preparing')
                          }
                          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <ChefHat className="w-3.5 h-3.5" />
                          Start Preparing
                        </button>

                        <button
                          type="button"
                          disabled={order.status !== 'preparing'}
                          onClick={() =>
                            void updateOrderByOwner(order, 'ready', 'Food is packed and ready')
                          }
                          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          Mark Food Ready
                        </button>

                        <button
                          type="button"
                          disabled={order.status !== 'ready' || order.orderType === 'takeaway'}
                          onClick={() =>
                            void updateOrderByOwner(
                              order,
                              'out_for_delivery',
                              'Dispatched for delivery',
                            )
                          }
                          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-800 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          Out for Delivery
                        </button>

                        <button
                          type="button"
                          disabled={
                            order.status !== 'out_for_delivery' &&
                            !(order.orderType === 'takeaway' && order.status === 'ready')
                          }
                          onClick={() =>
                            void updateOrderByOwner(
                              order,
                              'delivered',
                              'Marked delivered by owner',
                              order.paymentMethod === 'COD'
                                ? { paymentStatus: 'collected' }
                                : undefined,
                            )
                          }
                          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-slate-100 disabled:text-slate-400 whitespace-nowrap"
                        >
                          Mark Delivered
                        </button>
                      </div>

                      {order.orderType === 'delivery' &&
                        !['delivered', 'rejected', 'cancelled'].includes(order.status) && (() => {
                          const activeDispatchMode =
                            dispatchModeMap[order.id] ??
                            (order.deliveryMode === 'third_party_manual'
                              ? 'third_party'
                              : 'in_house');
                          const manualStaff = manualStaffMap[order.id] || {
                            name:
                              order.deliveryMode === 'in_house' &&
                              order.deliveryPersonId === 'manual_staff'
                                ? order.deliveryPersonName
                                : '',
                            phone:
                              order.deliveryMode === 'in_house' &&
                              order.deliveryPersonId === 'manual_staff'
                                ? order.deliveryPersonPhone
                                : '',
                          };
                          const tpDraft = thirdPartyMap[order.id] || {
                            partner: order.thirdPartyPartner || 'Porter',
                            bookingId: order.thirdPartyBookingId || '',
                            charge:
                              typeof order.thirdPartyCharge === 'number' &&
                              order.thirdPartyCharge > 0
                                ? String(order.thirdPartyCharge)
                                : '',
                            trackingUrl: order.thirdPartyTrackingUrl || '',
                            markOut: false,
                          };
                          const dispatchErr = dispatchErrorMap[order.id] || '';
                          const dispatchSuccess = dispatchSuccessMap[order.id] || '';
                          const isAssigning = Boolean(assigningOrderMap[order.id]);
                          const markOutInHouse = Boolean(inHouseMarkOutMap[order.id]);
                          const isChosenRiderAlreadyAssigned = Boolean(
                            chosenRider &&
                              order.deliveryMode === 'in_house' &&
                              order.deliveryPersonId === chosenRider.id &&
                              (!markOutInHouse || order.status === 'out_for_delivery'),
                          );

                          return (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                                    Delivery Dispatch Assignment
                                  </p>
                                  {order.deliveryMode === 'in_house' && order.deliveryPersonName && (
                                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
                                      Assigned: {order.deliveryPersonName}
                                      {order.deliveryPersonPhone
                                        ? ` (${order.deliveryPersonPhone})`
                                        : ''}
                                    </span>
                                  )}
                                </div>
                                <div className="inline-flex rounded-md bg-slate-200/70 p-0.5 text-xs">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDispatchModeMap((prev) => ({
                                        ...prev,
                                        [order.id]: 'in_house',
                                      }))
                                    }
                                    className={`px-2.5 py-1 rounded font-medium transition-colors ${
                                      activeDispatchMode === 'in_house'
                                        ? 'bg-white text-slate-900 shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Restaurant Staff
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDispatchModeMap((prev) => ({
                                        ...prev,
                                        [order.id]: 'third_party',
                                      }))
                                    }
                                    className={`px-2.5 py-1 rounded font-medium transition-colors ${
                                      activeDispatchMode === 'third_party'
                                        ? 'bg-white text-slate-900 shadow-sm'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    3rd-Party Partner (Manual)
                                  </button>
                                </div>
                              </div>

                              {activeDispatchMode === 'in_house' ? (
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      aria-label="Select registered delivery rider"
                                      value={chosenRiderId}
                                      onChange={(e) => {
                                        setSelectedRiderMap((prev) => ({
                                          ...prev,
                                          [order.id]: e.target.value,
                                        }));
                                        setDispatchErrorMap((prev) => ({
                                          ...prev,
                                          [order.id]: '',
                                        }));
                                        setDispatchSuccessMap((prev) => ({
                                          ...prev,
                                          [order.id]: '',
                                        }));
                                      }}
                                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                                    >
                                      {riders.length === 0 && (
                                        <option value="">No registered riders</option>
                                      )}
                                      {riders.map((r) => (
                                        <option key={r.id} value={r.id}>
                                          {r.name} ({r.phone})
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={!chosenRider || isAssigning || isChosenRiderAlreadyAssigned}
                                      onClick={() => {
                                        if (!chosenRider) return;
                                        void handleAssignRegisteredRider(
                                          order,
                                          chosenRider,
                                          markOutInHouse,
                                        );
                                      }}
                                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 disabled:opacity-45 whitespace-nowrap"
                                    >
                                      {isAssigning
                                        ? 'Saving...'
                                        : isChosenRiderAlreadyAssigned
                                          ? 'Rider Assigned'
                                          : 'Assign Registered Rider'}
                                    </button>
                                    {order.status !== 'out_for_delivery' && (
                                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer ml-1">
                                        <input
                                          type="checkbox"
                                          checked={markOutInHouse}
                                          onChange={(e) =>
                                            setInHouseMarkOutMap((prev) => ({
                                              ...prev,
                                              [order.id]: e.target.checked,
                                            }))
                                          }
                                        />
                                        <span>Also mark Out for Delivery</span>
                                      </label>
                                    )}
                                  </div>

                                  <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <input
                                      type="text"
                                      value={manualStaff.name}
                                      onChange={(e) =>
                                        setManualStaffMap((prev) => ({
                                          ...prev,
                                          [order.id]: { ...manualStaff, name: e.target.value },
                                        }))
                                      }
                                      placeholder="Or staff name (e.g. Imran)"
                                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                                    />
                                    <input
                                      type="tel"
                                      value={manualStaff.phone}
                                      onChange={(e) =>
                                        setManualStaffMap((prev) => ({
                                          ...prev,
                                          [order.id]: { ...manualStaff, phone: e.target.value },
                                        }))
                                      }
                                      placeholder="Staff phone (+91 ...)"
                                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                                    />
                                    <button
                                      type="button"
                                      disabled={isAssigning}
                                      onClick={() =>
                                        void handleAssignManualStaff(
                                          order,
                                          manualStaff.name,
                                          manualStaff.phone,
                                          markOutInHouse,
                                        )
                                      }
                                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      {isAssigning ? 'Saving...' : 'Assign Staff (Name & Phone)'}
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-2.5">
                                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                                    Manual Third-Party Booking — details below are logged manually
                                    by the restaurant (no live external courier API connection).
                                  </p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                                    <input
                                      type="text"
                                      list={`tp-partners-${order.id}`}
                                      value={tpDraft.partner}
                                      onChange={(e) =>
                                        setThirdPartyMap((prev) => ({
                                          ...prev,
                                          [order.id]: { ...tpDraft, partner: e.target.value },
                                        }))
                                      }
                                      placeholder="Partner (Porter, Rapido...)"
                                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                                    />
                                    <datalist id={`tp-partners-${order.id}`}>
                                      <option value="Porter" />
                                      <option value="Rapido Parcel" />
                                      <option value="Dunzo" />
                                      <option value="Shadowfax" />
                                      <option value="Borzo" />
                                    </datalist>
                                    <input
                                      type="text"
                                      value={tpDraft.bookingId}
                                      onChange={(e) =>
                                        setThirdPartyMap((prev) => ({
                                          ...prev,
                                          [order.id]: { ...tpDraft, bookingId: e.target.value },
                                        }))
                                      }
                                      placeholder="Manual Booking ID"
                                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                                    />
                                    <input
                                      type="number"
                                      min={0}
                                      value={tpDraft.charge}
                                      onChange={(e) =>
                                        setThirdPartyMap((prev) => ({
                                          ...prev,
                                          [order.id]: { ...tpDraft, charge: e.target.value },
                                        }))
                                      }
                                      placeholder="Partner Charge (₹)"
                                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                                    />
                                    <input
                                      type="url"
                                      value={tpDraft.trackingUrl}
                                      onChange={(e) =>
                                        setThirdPartyMap((prev) => ({
                                          ...prev,
                                          [order.id]: { ...tpDraft, trackingUrl: e.target.value },
                                        }))
                                      }
                                      placeholder="Tracking Link (https://...)"
                                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={tpDraft.markOut}
                                        onChange={(e) =>
                                          setThirdPartyMap((prev) => ({
                                            ...prev,
                                            [order.id]: { ...tpDraft, markOut: e.target.checked },
                                          }))
                                        }
                                      />
                                      <span>Also mark order Out for Delivery</span>
                                    </label>
                                    <button
                                      type="button"
                                      disabled={isAssigning}
                                      onClick={() => void handleAssignThirdParty(order, tpDraft)}
                                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#9E221D] text-white hover:bg-[#841B17] disabled:opacity-50 whitespace-nowrap"
                                    >
                                      {isAssigning ? 'Saving...' : 'Save Manual 3P Booking'}
                                    </button>
                                  </div>
                                </div>
                              )}

                              {dispatchErr && (
                                <p className="text-xs text-red-700">{dispatchErr}</p>
                              )}
                              {dispatchSuccess && (
                                <p className="text-xs text-emerald-700 font-medium">
                                  {dispatchSuccess}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'reservations' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Pending Approval</p>
                <p className="text-2xl font-semibold font-mono text-amber-700 mt-1">
                  {pendingReservationsCount}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Accepted &amp; Confirmed</p>
                <p className="text-2xl font-semibold font-mono text-emerald-700 mt-1">
                  {reservations.filter((r) => r.status === 'confirmed').length}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Rejected / Cancelled</p>
                <p className="text-2xl font-semibold font-mono text-red-700 mt-1">
                  {reservations.filter((r) => r.status === 'cancelled').length}
                </p>
              </div>
            </div>

            {reservationError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                {reservationError}
              </p>
            )}

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Incoming Table &amp; Floor Reservations ({reservations.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Customer reservations stay Pending Approval until you Accept or Reject them.
                  Status updates sync instantly to signed-in customers.
                </p>
              </div>

              {reservations.length === 0 ? (
                <div className="py-10 text-center">
                  <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-slate-800">
                    No table reservations submitted yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    New customer reservations will appear here immediately with an alert chime.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {reservations.map((r) => {
                    const isBusy = Boolean(reservationBusyMap[r.id]);
                    return (
                      <div
                        key={r.id}
                        className={`py-4 flex flex-wrap items-center justify-between gap-4 ${
                          r.status === 'pending' ? 'bg-amber-50/40 -mx-6 px-6' : ''
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-slate-900">{r.name}</p>
                            <a
                              href={`tel:${r.phone}`}
                              className="inline-flex items-center gap-1 font-mono text-xs text-slate-600 hover:text-slate-900"
                            >
                              <Phone className="w-3 h-3" />
                              {r.phone}
                            </a>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                                r.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                  : r.status === 'confirmed'
                                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                                    : 'bg-red-100 text-red-800 border border-red-200'
                              }`}
                            >
                              {r.status === 'pending'
                                ? 'Pending Approval'
                                : r.status === 'confirmed'
                                  ? 'Accepted'
                                  : 'Rejected'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700">
                            <strong>{r.date}</strong> at <strong>{r.time}</strong> ·{' '}
                            <strong>{r.guests} guests</strong> ·{' '}
                            <span className="uppercase font-semibold text-[#9E221D]">
                              {r.seatingPreference}
                            </span>{' '}
                            seating
                          </p>
                          {r.notes && (
                            <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded px-2.5 py-1.5 inline-block">
                              Note: {r.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {r.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateReservation(r.id, 'confirmed')}
                                className="px-3.5 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {isBusy ? 'Saving...' : 'Accept'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUpdateReservation(r.id, 'cancelled')}
                                className="px-3.5 py-2 text-xs font-semibold border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                                Reject
                              </button>
                            </>
                          ) : (
                            <span className="text-xs text-slate-500">
                              {r.status === 'confirmed'
                                ? 'Confirmed by Owner'
                                : 'Rejected by Owner'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'menu' && <OwnerMenuManager ownerToken={ownerPinToken} />}

        {tab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-slate-900">
                  Restaurant Hours &amp; Charges
                </h3>
                <button
                  type="button"
                  disabled={syncingPreset}
                  onClick={() => void handleSyncAnantapurPreset()}
                  className="text-xs font-medium text-[#9E221D] hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {syncingPreset ? 'Syncing...' : 'Sync Anantapur Menu'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Opening Time
                  </label>
                  <input
                    type="time"
                    value={settingsForm.openingTime}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, openingTime: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Closing Time
                  </label>
                  <input
                    type="time"
                    value={settingsForm.closingTime}
                    onChange={(e) =>
                      setSettingsForm((s) => ({ ...s, closingTime: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Delivery Fee (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={settingsForm.deliveryCharge}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        deliveryCharge: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Free Above (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={settingsForm.freeDeliveryAbove}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        freeDeliveryAbove: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Tax (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={settingsForm.taxPercent}
                    onChange={(e) =>
                      setSettingsForm((s) => ({
                        ...s,
                        taxPercent: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">UPI ID</label>
                <input
                  type="text"
                  value={settingsForm.upiId}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, upiId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Kitchen Phone
                </label>
                <input
                  type="text"
                  value={settingsForm.phone}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, phone: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
                <input
                  type="text"
                  value={settingsForm.address}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, address: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
              >
                {settingsSaved ? 'Settings Saved to Cloud' : 'Save Restaurant Settings'}
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <h3 className="text-base font-semibold text-slate-900">
                Offers &amp; Discount Coupons
              </h3>

              <div className="space-y-2.5">
                {coupons.map((c: Coupon) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-3 p-3 border border-slate-200 rounded-lg"
                  >
                    <div>
                      <p className="font-mono text-sm font-semibold text-slate-900">{c.code}</p>
                      <p className="text-xs text-slate-500">{c.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void saveCoupon({ ...c, isActive: !c.isActive }, false)}
                        className={`text-xs px-2.5 py-1 rounded border ${
                          c.isActive
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 text-slate-500'
                        }`}
                      >
                        {c.isActive ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeCoupon(c.id)}
                        aria-label={`Remove ${c.code}`}
                        className="p-1 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => void handleAddCoupon(e)}
                className="pt-4 border-t border-slate-200 space-y-3"
              >
                <p className="text-xs font-semibold text-slate-700">Create New Offer</p>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    placeholder="Code (e.g. MANDI15)"
                    className="px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-lg"
                  />
                  <select
                    value={couponType}
                    onChange={(e) => setCouponType(e.target.value as 'percent' | 'flat')}
                    className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  >
                    <option value="percent">Percentage (%)</option>
                    <option value="flat">Flat Amount (₹)</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <input
                    type="number"
                    min={1}
                    value={couponVal}
                    onChange={(e) => setCouponVal(e.target.value)}
                    placeholder="Value"
                    className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    value={couponMin}
                    onChange={(e) => setCouponMin(e.target.value)}
                    placeholder="Min Order ₹"
                    className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    value={couponMax}
                    onChange={(e) => setCouponMax(e.target.value)}
                    placeholder="Max Cap ₹"
                    className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <input
                  type="text"
                  value={couponDesc}
                  onChange={(e) => setCouponDesc(e.target.value)}
                  placeholder="Short offer description"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Publish Coupon
                </button>
              </form>
            </div>

            {/* Owner Portal PIN Security Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 lg:col-span-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#9E221D]" />
                <h3 className="text-base font-semibold text-slate-900">
                  Owner Portal PIN Protection
                </h3>
              </div>
              {pinSource === 'env' ? (
                <p className="text-xs text-slate-600">
                  Your Owner PIN is managed securely via the <code className="font-mono">OWNER_PORTAL_PIN</code>{' '}
                  environment secret. Update that secret in your hosting settings to rotate the PIN.
                </p>
              ) : (
                <form
                  onSubmit={(e) => void handleChangeOwnerPin(e)}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Current PIN
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPinInput}
                      onChange={(e) => setCurrentPinInput(e.target.value)}
                      placeholder="Current PIN"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      New PIN (min 4 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={32}
                      value={newPinInput}
                      onChange={(e) => setNewPinInput(e.target.value)}
                      placeholder="New PIN"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="py-2 px-4 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                  >
                    Update Owner PIN
                  </button>
                  {pinChangeErr && (
                    <p className="text-xs text-red-700 sm:col-span-3">{pinChangeErr}</p>
                  )}
                  {pinChangeMsg && (
                    <p className="text-xs text-emerald-700 sm:col-span-3">{pinChangeMsg}</p>
                  )}
                </form>
              )}
            </div>
          </div>
        )}

        {tab === 'team' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Delivery Team</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Riders sign into the Delivery Partner portal using their registered Google email.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {riders.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-3 p-3.5 border border-slate-200 rounded-lg"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{r.name}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          {r.phone} · {r.vehicleNumber}
                        </p>
                        <p className="text-xs text-slate-500">{r.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeDeliveryPerson(r.id)}
                        aria-label={`Remove ${r.name}`}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => void handleAddRider(e)}
                  className="pt-4 border-t border-slate-200 space-y-3"
                >
                  <p className="text-xs font-semibold text-slate-700">Register Delivery Partner</p>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={riderName}
                      onChange={(e) => setRiderName(e.target.value)}
                      placeholder="Full name"
                      className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <input
                      type="tel"
                      required
                      value={riderPhone}
                      onChange={(e) => setRiderPhone(e.target.value)}
                      placeholder="Mobile number"
                      className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="email"
                      required
                      value={riderEmail}
                      onChange={(e) => setRiderEmail(e.target.value)}
                      placeholder="Google login email"
                      className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <input
                      type="text"
                      value={riderVehicle}
                      onChange={(e) => setRiderVehicle(e.target.value)}
                      placeholder="Vehicle no."
                      className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800"
                  >
                    Add Delivery Person
                  </button>
                </form>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-base font-semibold text-slate-900">
                  Mini-Hall &amp; Customer Inquiries ({messages.length})
                </h3>
                {messages.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No mini-hall quotes or inquiries yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {messages.map((m) => (
                      <div key={m.id} className="p-4 border border-slate-200 rounded-lg space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-semibold text-slate-900">
                            {m.name} {m.occasion ? `· ${m.occasion}` : ''}
                          </span>
                          <span>{m.status === 'resolved' ? 'Resolved' : 'Unread'}</span>
                        </div>
                        <p className="text-sm text-slate-700">{m.message}</p>
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span className="font-mono">{m.phone || m.email}</span>
                          {m.status === 'unread' && (
                            <button
                              type="button"
                              onClick={() => void resolveContactMessage(m.id)}
                              className="text-[#9E221D] hover:underline font-medium"
                            >
                              Mark Resolved
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
