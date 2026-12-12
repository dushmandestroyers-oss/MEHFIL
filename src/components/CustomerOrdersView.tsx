import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Package,
  Phone,
  RotateCcw,
  Truck,
  XCircle,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  cancelPendingOrderByCustomer,
  isSafeHttpUrl,
  saveUserPrivateInfo,
} from '../services/firestoreService';
import { Order, OrderStatus } from '../types/mehfil';
import { CustomerAuthModal } from './CustomerAuthModal';

const STATUS_META: Record<OrderStatus, { label: string; description: string; tone: string }> = {
  pending: {
    label: 'Order Placed',
    description: 'Waiting for Mehfil kitchen confirmation',
    tone: 'text-amber-800',
  },
  accepted: {
    label: 'Accepted',
    description: 'Kitchen has accepted your order',
    tone: 'text-sky-800',
  },
  preparing: {
    label: 'Preparing',
    description: 'Chefs are firing and preparing your dishes',
    tone: 'text-amber-800',
  },
  ready: {
    label: 'Food Ready',
    description: 'Packed fresh and ready for pickup',
    tone: 'text-emerald-800',
  },
  out_for_delivery: {
    label: 'Out for Delivery',
    description: 'Delivery partner is on the way to you',
    tone: 'text-sky-800',
  },
  delivered: {
    label: 'Delivered',
    description: 'Order completed — enjoy your meal',
    tone: 'text-emerald-800',
  },
  rejected: {
    label: 'Declined by Kitchen',
    description: 'Kitchen could not fulfill this order',
    tone: 'text-red-700',
  },
  cancelled: {
    label: 'Cancelled',
    description: 'Order was cancelled',
    tone: 'text-stone-600',
  },
};

const DELIVERY_STEPS: OrderStatus[] = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
];

const TAKEAWAY_STEPS: OrderStatus[] = ['pending', 'accepted', 'preparing', 'ready', 'delivered'];

function getTimeMs(order: Order): number {
  const ts = order.createdAt as unknown as { toMillis?: () => number } | undefined;
  return ts?.toMillis ? ts.toMillis() : 0;
}

interface CustomerOrdersViewProps {
  highlightedOrderId: string | null;
  onReorderCompleted: () => void;
  onBrowseMenu: () => void;
}

export function CustomerOrdersView({
  highlightedOrderId,
  onReorderCompleted,
  onBrowseMenu,
}: CustomerOrdersViewProps) {
  const { authReady, user, privateInfo, refreshUserContext } = useAuth();
  const { reorderItems } = useStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveAlert, setLiveAlert] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const previousStatusMap = useRef<Record<string, OrderStatus>>({});
  const isFirstSnapshot = useRef(true);

  const [phoneInput, setPhoneInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [landmarkInput, setLandmarkInput] = useState('');
  const [profileSaved, setProfileSaved] = useState(false);

  useEffect(() => {
    if (privateInfo) {
      setPhoneInput(privateInfo.phone || user?.phoneNumber || '');
      setAddressInput(privateInfo.defaultAddress || '');
      setLandmarkInput(privateInfo.landmark || '');
    } else if (user?.phoneNumber) {
      setPhoneInput((prev) => prev || user.phoneNumber || '');
    }
  }, [privateInfo, user]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setOrders([]);
      setLoading(false);
      return;
    }

    const ordersPath = 'orders';
    const q = query(
      collection(db, ordersPath),
      where('customerId', '==', user.uid),
      limit(30),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Order)
          .sort((a, b) => getTimeMs(b) - getTimeMs(a));

        if (!isFirstSnapshot.current) {
          list.forEach((ord) => {
            const prev = previousStatusMap.current[ord.id];
            if (prev && prev !== ord.status) {
              setLiveAlert(
                `Order ${ord.orderNumber} updated: ${STATUS_META[ord.status]?.label || ord.status}`,
              );
            }
          });
        }
        isFirstSnapshot.current = false;
        const nextMap: Record<string, OrderStatus> = {};
        list.forEach((o) => {
          nextMap[o.id] = o.status;
        });
        previousStatusMap.current = nextMap;

        setOrders(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, ordersPath),
    );

    return unsub;
  }, [authReady, user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    await saveUserPrivateInfo(user.uid, {
      email: user.email || '',
      phone: phoneInput,
      defaultAddress: addressInput,
      landmark: landmarkInput,
    });
    await refreshUserContext();
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 2500);
  };

  if (!user) {
    return (
      <section className="max-w-3xl mx-auto px-6 py-16 text-center">
        <Package className="w-10 h-10 text-stone-300 mx-auto mb-4" strokeWidth={1.5} />
        <h2 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-[#1C1917] mb-2">
          Track Live Orders &amp; Order History
        </h2>
        <p className="text-sm text-stone-600 max-w-md mx-auto mb-6">
          Sign in with your mobile number (SMS OTP) or Google account to view real-time kitchen
          updates, manage saved delivery addresses, and reorder your favorites in one click.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-6 py-3 bg-[#1C1917] text-white text-sm font-medium rounded-lg hover:bg-stone-800 transition-colors"
        >
          Sign in with Mobile OTP / Google
        </button>

        <CustomerAuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          title="Track Your Mehfil Orders"
          subtitle="Verify your mobile number via SMS OTP or sign in with Google to view live kitchen and delivery updates."
        />
      </section>
    );
  }

  const activeOrders = orders.filter(
    (o) => !['delivered', 'rejected', 'cancelled'].includes(o.status),
  );
  const pastOrders = orders.filter((o) =>
    ['delivered', 'rejected', 'cancelled'].includes(o.status),
  );
  const confirmedOrder = highlightedOrderId
    ? orders.find((o) => o.id === highlightedOrderId)
    : undefined;

  return (
    <section className="max-w-6xl mx-auto px-6 py-12 space-y-12">
      {confirmedOrder && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 bg-emerald-50 border border-emerald-200 text-emerald-950 px-5 py-4 rounded-xl"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">
                Order Confirmed · ID <span className="font-mono">{confirmedOrder.orderNumber}</span>
              </p>
              <p className="text-xs text-emerald-800 mt-0.5">
                Sent directly to Mehfil Kitchen. Live status updates appear below automatically.
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded bg-white border border-emerald-200 text-emerald-900">
            ₹{confirmedOrder.totalAmount} ·{' '}
            {confirmedOrder.paymentMethod === 'COD' ? 'COD' : 'Paid Online'}
            {confirmedOrder.paymentConfirmationId
              ? ` (${confirmedOrder.paymentConfirmationId})`
              : ''}
          </span>
        </div>
      )}

      {liveAlert && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 bg-[#1C1917] text-white px-5 py-3.5 rounded-lg shadow-sm"
        >
          <div className="flex items-center gap-3 text-sm">
            <Bell className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{liveAlert}</span>
          </div>
          <button
            type="button"
            onClick={() => setLiveAlert(null)}
            className="text-xs text-stone-300 hover:text-white underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        <div className="lg:col-span-2 space-y-8">
          <div>
            <h2 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-[#1C1917]">
              Live Order Tracking
            </h2>
            <p className="text-sm text-stone-500 mt-1">
              Updates automatically as our kitchen and delivery partners progress your order.
            </p>
          </div>

          {loading ? (
            <div className="space-y-4">
              <div className="h-44 rounded-xl bg-stone-100 animate-pulse" />
              <div className="h-32 rounded-xl bg-stone-100 animate-pulse" />
            </div>
          ) : activeOrders.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-xl p-8 text-center">
              <Clock className="w-8 h-8 text-stone-300 mx-auto mb-3" strokeWidth={1.5} />
              <p className="text-base font-semibold text-[#1C1917]">No active orders right now</p>
              <p className="text-sm text-stone-500 mt-1 mb-5">
                Place an order from the Mehfil menu to watch live preparation and delivery steps.
              </p>
              <button
                type="button"
                onClick={onBrowseMenu}
                className="px-5 py-2.5 bg-[#1C1917] text-white text-xs font-medium rounded-lg hover:bg-stone-800 transition-colors"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {activeOrders.map((order) => {
                const steps = order.orderType === 'takeaway' ? TAKEAWAY_STEPS : DELIVERY_STEPS;
                const currentIdx = steps.indexOf(order.status);
                const meta = STATUS_META[order.status];
                const isHighlighted = highlightedOrderId === order.id;

                return (
                  <div
                    key={order.id}
                    className={`bg-white border rounded-xl p-6 transition-colors ${
                      isHighlighted ? 'border-[#B45309]' : 'border-stone-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-stone-200">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 mb-1">
                          <span className="font-mono font-semibold text-[#1C1917]">
                            {order.orderNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{order.orderType}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              order.paymentMethod === 'COD'
                                ? 'font-medium text-amber-800'
                                : 'font-semibold text-emerald-700'
                            }
                          >
                            {order.paymentMethod === 'COD'
                              ? `COD (${order.paymentStatus.replace('_', ' ')})`
                              : 'Paid Online'}
                          </span>
                          {order.paymentConfirmationId && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px] text-stone-600">
                                Ref: {order.paymentConfirmationId}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className={`text-lg font-semibold ${meta.tone}`}>{meta.label}</h3>
                        <p className="text-xs text-stone-500 mt-0.5">{meta.description}</p>
                      </div>

                      <div className="text-right">
                        <p className="font-mono tabular-nums text-lg font-semibold text-[#1C1917]">
                          ₹{order.totalAmount}
                        </p>
                        {order.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void cancelPendingOrderByCustomer(order)}
                            className="mt-1.5 text-xs text-red-700 hover:underline inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel Order
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Step Progress Tracker */}
                    <div className="py-5 border-b border-stone-200 overflow-x-auto">
                      <div className="flex items-center justify-between min-w-[480px] gap-2">
                        {steps.map((st, idx) => {
                          const completed = idx <= currentIdx;
                          const isCurrent = idx === currentIdx;
                          return (
                            <div key={st} className="flex-1 flex flex-col items-center text-center">
                              <div
                                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-mono border ${
                                  completed
                                    ? 'bg-[#1C1917] text-white border-[#1C1917]'
                                    : 'bg-white text-stone-400 border-stone-300'
                                } ${isCurrent ? 'ring-4 ring-amber-500/20' : ''}`}
                              >
                                {completed ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                              </div>
                              <span
                                className={`mt-2 text-[11px] font-medium ${
                                  completed ? 'text-[#1C1917]' : 'text-stone-400'
                                }`}
                              >
                                {STATUS_META[st].label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {(order.deliveryMode === 'third_party_manual' || order.thirdPartyPartner) ? (
                      <div className="py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-stone-800">
                            <Truck className="w-4 h-4 text-[#B45309]" />
                            <span>
                              Courier Partner: <strong>{order.thirdPartyPartner}</strong>
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
                              Manual Third-Party Booking
                            </span>
                          </div>
                          <p className="text-xs text-stone-500 pl-6">
                            {order.thirdPartyBookingId ? (
                              <>
                                Booking ID:{' '}
                                <span className="font-mono text-stone-700">
                                  {order.thirdPartyBookingId}
                                </span>
                              </>
                            ) : null}
                            {typeof order.thirdPartyCharge === 'number' &&
                            order.thirdPartyCharge > 0
                              ? ` · Courier Fee: ₹${order.thirdPartyCharge}`
                              : ''}
                          </p>
                        </div>
                        {isSafeHttpUrl(order.thirdPartyTrackingUrl) && (
                          <a
                            href={order.thirdPartyTrackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-950 rounded-md hover:bg-amber-100"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Track Courier Link
                          </a>
                        )}
                      </div>
                    ) : (
                      order.deliveryPersonName && (
                        <div className="py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3 text-sm">
                          <div className="flex flex-wrap items-center gap-2.5 text-stone-700">
                            <Truck className="w-4 h-4 text-[#B45309]" />
                            <span>
                              Restaurant Delivery Staff: <strong>{order.deliveryPersonName}</strong>
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-stone-100 text-stone-700">
                              In-House Fleet
                            </span>
                          </div>
                          {order.deliveryPersonPhone && (
                            <a
                              href={`tel:${order.deliveryPersonPhone}`}
                              className="inline-flex items-center gap-1.5 text-xs font-mono text-[#B45309] hover:underline"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              {order.deliveryPersonPhone}
                            </a>
                          )}
                        </div>
                      )
                    )}

                    <div className="pt-4 space-y-2 text-sm">
                      {order.itemsSummary.map((line, idx) => (
                        <div key={`${order.id}_${idx}`} className="flex justify-between gap-4">
                          <div className="text-stone-700">
                            <span className="font-mono text-xs mr-2">{line.quantity}×</span>
                            <span>{line.name}</span>
                            {line.customizationText && (
                              <span className="text-xs text-stone-500 ml-1.5">
                                ({line.customizationText})
                              </span>
                            )}
                          </div>
                          <span className="font-mono tabular-nums text-stone-800 shrink-0">
                            ₹{line.lineTotal}
                          </span>
                        </div>
                      ))}
                      {order.specialInstructions && (
                        <p className="text-xs text-stone-500 pt-2">
                          Cooking note: {order.specialInstructions}
                        </p>
                      )}
                      {order.orderType === 'delivery' && (
                        <p className="text-xs text-stone-500 flex items-center gap-1.5 pt-1">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span>{order.deliveryAddress}</span>
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Past Orders & Reorder */}
          {pastOrders.length > 0 && (
            <div className="pt-6 space-y-4">
              <h3 className="font-['Cormorant_Garamond'] text-2xl font-semibold text-[#1C1917]">
                Order History
              </h3>
              <div className="space-y-3">
                {pastOrders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-white border border-stone-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-xs text-stone-500">
                        <span className="font-mono font-semibold text-[#1C1917]">
                          {order.orderNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={STATUS_META[order.status].tone}>
                          {STATUS_META[order.status].label}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">₹{order.totalAmount}</span>
                      </div>
                      <p className="text-sm text-stone-700 mt-1">
                        {order.itemsSummary.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        reorderItems(order.itemsSummary);
                        onReorderCompleted();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-stone-300 rounded-lg hover:bg-stone-100 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reorder
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Saved Customer Profile */}
        <aside className="bg-white border border-stone-200 rounded-xl p-6">
          <h3 className="font-['Cormorant_Garamond'] text-2xl font-semibold text-[#1C1917]">
            Saved Profile
          </h3>
          <p className="text-xs text-stone-500 mt-1 mb-5">
            Signed in as {user.phoneNumber || user.email || 'Mehfil Guest'}
          </p>
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3.5">
            <div>
              <label htmlFor="prof-phone" className="block text-xs font-medium text-stone-600 mb-1">
                Mobile Number
              </label>
              <input
                id="prof-phone"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+91 98XXX XXXXX"
                className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
              />
            </div>
            <div>
              <label htmlFor="prof-addr" className="block text-xs font-medium text-stone-600 mb-1">
                Default Delivery Address
              </label>
              <textarea
                id="prof-addr"
                rows={3}
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="House no., street, neighborhood..."
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
              />
            </div>
            <div>
              <label htmlFor="prof-land" className="block text-xs font-medium text-stone-600 mb-1">
                Landmark
              </label>
              <input
                id="prof-land"
                type="text"
                value={landmarkInput}
                onChange={(e) => setLandmarkInput(e.target.value)}
                placeholder="Near gate / metro pillar"
                className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-[#1C1917] text-white text-xs font-medium rounded-lg hover:bg-stone-800 transition-colors"
            >
              {profileSaved ? 'Saved Successfully' : 'Save Delivery Details'}
            </button>
          </form>
        </aside>
      </div>
    </section>
  );
}
