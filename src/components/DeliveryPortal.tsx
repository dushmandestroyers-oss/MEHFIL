import { useEffect, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  LogOut,
  MapPin,
  Package,
  Phone,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  linkDeliveryRiderUid,
  updateOrderByDeliveryRider,
} from '../services/firestoreService';
import { DEFAULT_RESTAURANT_ID, Order } from '../types/mehfil';

interface DeliveryPortalProps {
  onBackToStorefront: () => void;
}

function getOrderMs(o: Order): number {
  const ts = o.createdAt as unknown as { toMillis?: () => number } | undefined;
  return ts?.toMillis ? ts.toMillis() : 0;
}

export function DeliveryPortal({ onBackToStorefront }: DeliveryPortalProps) {
  const { authReady, user, isOwner, deliveryProfile, authError, signInWithGoogle, signOutUser } =
    useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeliveryOrder, setConfirmDeliveryOrder] = useState<Order | null>(null);
  const [codConfirmed, setCodConfirmed] = useState(false);
  const [lastCompletedMessage, setLastCompletedMessage] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const isAuthorizedRider = Boolean(deliveryProfile) || isOwner;

  useEffect(() => {
    if (!authReady || !user || !isAuthorizedRider) {
      setOrders([]);
      setLoading(false);
      return;
    }

    const emailLower = (user.email || '').toLowerCase();
    const q = deliveryProfile
      ? query(
          collection(db, 'orders'),
          where('deliveryPersonEmail', '==', emailLower),
          limit(40),
        )
      : query(
          collection(db, 'orders'),
          where('restaurantId', '==', DEFAULT_RESTAURANT_ID),
          limit(60),
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Order)
          .filter((o) => o.orderType === 'delivery' && (deliveryProfile || o.deliveryPersonId))
          .sort((a, b) => getOrderMs(b) - getOrderMs(a));
        setOrders(list);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders'),
    );

    return unsub;
  }, [authReady, user, isAuthorizedRider, deliveryProfile]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Verifying delivery partner session...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-800 mb-2">
            Mehfil Dispatch
          </p>
          <h1 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-slate-900 mb-2">
            Delivery Partner Login
          </h1>
          <p className="text-sm text-slate-600 mb-6 leading-relaxed">
            Sign in with the Google email registered by Mehfil Kitchen to view assigned deliveries,
            collect COD payments, and update live drop-off statuses.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full py-3 px-4 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors"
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
            onClick={onBackToStorefront}
            className="w-full mt-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            ← Return to Customer Storefront
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthorizedRider) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8">
          <ShieldAlert className="w-8 h-8 text-amber-700 mb-3" />
          <h1 className="text-xl font-semibold text-slate-900 mb-2">
            Delivery Partner Not Registered
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            The email <strong className="font-mono">{user.email}</strong> is not currently listed in
            Mehfil&apos;s active delivery team. Ask the restaurant owner to add your email in the
            Owner Portal under Delivery Team.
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

  const activeDeliveries = orders.filter(
    (o) => !['delivered', 'rejected', 'cancelled'].includes(o.status),
  );
  const completedDeliveries = orders.filter((o) => o.status === 'delivered');

  const handleMarkPickedUp = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      await updateOrderByDeliveryRider(
        order,
        user.uid,
        'out_for_delivery',
        `Picked up & out for delivery by ${deliveryProfile?.name || user.displayName || 'Delivery Partner'}`,
        false,
      );
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCompleteDelivery = async () => {
    if (!confirmDeliveryOrder) return;
    if (
      confirmDeliveryOrder.paymentMethod === 'COD' &&
      confirmDeliveryOrder.paymentStatus !== 'collected' &&
      !codConfirmed
    ) {
      return;
    }

    setBusyOrderId(confirmDeliveryOrder.id);
    try {
      await updateOrderByDeliveryRider(
        confirmDeliveryOrder,
        user.uid,
        'delivered',
        `Delivered to customer${confirmDeliveryOrder.paymentMethod === 'COD' ? ' · COD collected' : ''}`,
        confirmDeliveryOrder.paymentMethod === 'COD',
      );
      setLastCompletedMessage(
        `Order ${confirmDeliveryOrder.orderNumber} delivered successfully.`,
      );
      setConfirmDeliveryOrder(null);
      setCodConfirmed(false);
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div>
            <p className="font-['Cormorant_Garamond'] text-2xl font-bold text-slate-900">
              Mehfil Dispatch
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs">
            {deliveryProfile && (
              <button
                type="button"
                onClick={() =>
                  void linkDeliveryRiderUid(
                    deliveryProfile.id,
                    user.uid,
                    !deliveryProfile.isAvailable,
                  )
                }
                className={`px-3 py-1.5 rounded-md border font-medium ${
                  deliveryProfile.isAvailable
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-100 text-slate-600'
                }`}
              >
                {deliveryProfile.isAvailable ? 'On Duty' : 'Off Duty'}
              </button>
            )}
            <button
              type="button"
              onClick={onBackToStorefront}
              className="text-slate-600 hover:text-slate-900"
            >
              Storefront
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-8 space-y-8">
        {lastCompletedMessage && (
          <div className="bg-emerald-900 text-white px-5 py-3.5 rounded-xl flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>{lastCompletedMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setLastCompletedMessage(null)}
              className="text-xs underline text-emerald-200"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Assigned Active</p>
            <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
              {activeDeliveries.length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">Completed Deliveries</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
              {completedDeliveries.length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">COD To Collect (Active)</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-amber-800 mt-1">
              ₹
              {activeDeliveries
                .filter((o) => o.paymentMethod === 'COD' && o.paymentStatus !== 'collected')
                .reduce((s, o) => s + o.totalAmount, 0)}
            </p>
          </div>
        </div>

        <section className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">Active Assigned Orders</h2>

          {loading ? (
            <div className="h-36 rounded-xl bg-slate-200/70 animate-pulse" />
          ) : activeDeliveries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-900">No active deliveries assigned</p>
              <p className="text-xs text-slate-500 mt-1">
                Orders assigned to you by Mehfil Kitchen will appear here immediately.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {activeDeliveries.map((order) => {
                const isCodDue =
                  order.paymentMethod === 'COD' && order.paymentStatus !== 'collected';
                return (
                  <div
                    key={order.id}
                    className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-900 text-sm">
                            {order.orderNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-amber-800 capitalize">
                            {order.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 mt-1">
                          {order.customerName}
                        </h3>
                        <a
                          href={`tel:${order.customerPhone}`}
                          className="inline-flex items-center gap-1.5 text-xs font-mono text-sky-700 hover:underline mt-1"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          {order.customerPhone}
                        </a>
                      </div>

                      <div
                        className={`px-4 py-2.5 rounded-lg border text-right ${
                          isCodDue
                            ? 'border-amber-300 bg-amber-50'
                            : 'border-emerald-200 bg-emerald-50'
                        }`}
                      >
                        <p className="text-[11px] font-medium text-slate-600">
                          {isCodDue ? 'Collect Cash (COD)' : 'Paid Online'}
                        </p>
                        <p className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                          {isCodDue ? `₹${order.totalAmount}` : '₹0 Due'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5 text-sm text-slate-700">
                      <MapPin className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                      <div>
                        <p className="font-medium text-slate-900">{order.deliveryAddress}</p>
                        {order.deliveryLandmark && (
                          <p className="text-xs text-slate-500">
                            Landmark: {order.deliveryLandmark}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-sm">
                      {order.itemsSummary.map((line, i) => (
                        <div key={`${order.id}_dp_${i}`} className="flex justify-between">
                          <span>
                            <strong className="font-mono text-xs mr-2">{line.quantity}×</strong>
                            {line.name}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600">
                            ₹{line.lineTotal}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-3 pt-2">
                      <button
                        type="button"
                        disabled={
                          busyOrderId === order.id ||
                          order.status === 'out_for_delivery' ||
                          order.status === 'delivered'
                        }
                        onClick={() => void handleMarkPickedUp(order)}
                        className="flex-1 min-w-[200px] py-2.5 px-4 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:bg-slate-100 disabled:text-slate-400 inline-flex items-center justify-center gap-2"
                      >
                        <Truck className="w-4 h-4" />
                        <span>Mark Picked Up &amp; Out for Delivery</span>
                      </button>

                      <button
                        type="button"
                        disabled={
                          busyOrderId === order.id || order.status !== 'out_for_delivery'
                        }
                        onClick={() => {
                          setConfirmDeliveryOrder(order);
                          setCodConfirmed(false);
                        }}
                        className="flex-1 min-w-[200px] py-2.5 px-4 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:bg-slate-100 disabled:text-slate-400 inline-flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Mark Delivered</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {completedDeliveries.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Completed Deliveries</h2>
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              {completedDeliveries.map((o) => (
                <div key={o.id} className="p-4 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-mono font-semibold text-slate-900 mr-2">
                      {o.orderNumber}
                    </span>
                    <span className="text-slate-600">{o.customerName}</span>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <span className="font-mono tabular-nums font-semibold text-emerald-700 mr-2">
                      ₹{o.totalAmount}
                    </span>
                    <span>{o.paymentMethod} · Delivered</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Delivery Completion Confirmation Modal */}
      {confirmDeliveryOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-semibold text-slate-900">
              Confirm Delivery · {confirmDeliveryOrder.orderNumber}
            </h3>
            <p className="text-sm text-slate-600">
              Delivering to <strong>{confirmDeliveryOrder.customerName}</strong> at{' '}
              {confirmDeliveryOrder.deliveryAddress}.
            </p>

            {confirmDeliveryOrder.paymentMethod === 'COD' &&
              confirmDeliveryOrder.paymentStatus !== 'collected' && (
                <label className="flex items-start gap-3 p-3.5 bg-amber-50 border border-amber-200 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={codConfirmed}
                    onChange={(e) => setCodConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400"
                  />
                  <span className="text-xs text-amber-950">
                    <Banknote className="w-4 h-4 inline mr-1" />
                    I confirm I collected{' '}
                    <strong className="font-mono">₹{confirmDeliveryOrder.totalAmount}</strong> in
                    Cash on Delivery from the customer.
                  </span>
                </label>
              )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeliveryOrder(null)}
                className="flex-1 py-2.5 px-4 border border-slate-300 text-xs font-medium rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  busyOrderId === confirmDeliveryOrder.id ||
                  (confirmDeliveryOrder.paymentMethod === 'COD' &&
                    confirmDeliveryOrder.paymentStatus !== 'collected' &&
                    !codConfirmed)
                }
                onClick={() => void handleCompleteDelivery()}
                className="flex-1 py-2.5 px-4 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-50"
              >
                Confirm Delivery Complete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
