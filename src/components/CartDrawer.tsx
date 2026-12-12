import { useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import {
  calculateCouponDiscount,
  placeCustomerOrder,
  saveUserPrivateInfo,
} from '../services/firestoreService';
import { OrderType, PaymentMethod } from '../types/mehfil';
import { CustomerAuthModal } from './CustomerAuthModal';
import { DishImage } from './DishImage';

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      name: string;
      description: string;
      order_id: string;
      prefill?: { name?: string; email?: string; contact?: string };
      theme?: { color?: string };
      handler: (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => void;
      modal?: { ondismiss?: () => void };
    }) => { open: () => void };
  }
}

interface RazorpayTestSession {
  mode: 'razorpay_sdk' | 'razorpay_test_checkout';
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
}

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  onOrderConfirmed: (orderId: string, orderNumber: string) => void;
  initialOrderType?: OrderType;
}

export function CartDrawer({
  open,
  onClose,
  onOrderConfirmed,
  initialOrderType = 'delivery',
}: CartDrawerProps) {
  const { user, privateInfo, authError, refreshUserContext } = useAuth();
  const {
    restaurant,
    coupons,
    cartItems,
    cartSubtotal,
    specialInstructions,
    setSpecialInstructions,
    updateCartQuantity,
    removeFromCart,
    clearCart,
  } = useStore();

  const [step, setStep] = useState<'cart' | 'checkout'>('cart');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [couponFeedback, setCouponFeedback] = useState('');

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderType, setOrderType] = useState<OrderType>(initialOrderType);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryLandmark, setDeliveryLandmark] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('ONLINE');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [testCheckoutSession, setTestCheckoutSession] = useState<RazorpayTestSession | null>(null);
  const [testPayChannel, setTestPayChannel] = useState<'UPI' | 'Card' | 'NetBanking'>('UPI');
  const [testUpiHandle, setTestUpiHandle] = useState('success@razorpay');
  const [verifyingTestPay, setVerifyingTestPay] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.displayName || '');
      if (user.phoneNumber) {
        setCustomerPhone((prev) => prev || user.phoneNumber || '');
      }
    }
    if (privateInfo) {
      setCustomerPhone((prev) => prev || privateInfo.phone || '');
      setDeliveryAddress((prev) => prev || privateInfo.defaultAddress || '');
      setDeliveryLandmark((prev) => prev || privateInfo.landmark || '');
    }
  }, [user, privateInfo]);

  useEffect(() => {
    if (open) {
      setOrderType(initialOrderType);
    } else {
      setStep('cart');
      setCheckoutError('');
      setTestCheckoutSession(null);
      setVerifyingTestPay(false);
    }
  }, [open, initialOrderType]);

  if (!open) return null;

  const activeCoupons = coupons.filter((c) => c.isActive);
  const appliedCoupon =
    activeCoupons.find((c) => c.code.toUpperCase() === appliedCouponCode.toUpperCase()) || null;
  const discountAmount = calculateCouponDiscount(appliedCoupon, cartSubtotal);
  const netSubtotal = Math.max(0, cartSubtotal - discountAmount);

  const deliveryFee =
    orderType === 'takeaway'
      ? 0
      : cartSubtotal >= restaurant.freeDeliveryAbove
        ? 0
        : restaurant.deliveryCharge;

  const taxAmount = Math.round((netSubtotal * restaurant.taxPercent) / 100);
  const totalAmount = Math.max(0, netSubtotal + deliveryFee + taxAmount);

  const handleApplyCoupon = (codeOverride?: string) => {
    const code = (codeOverride ?? couponInput).trim().toUpperCase();
    if (!code) {
      setAppliedCouponCode('');
      setCouponFeedback('');
      return;
    }
    const found = activeCoupons.find((c) => c.code.toUpperCase() === code);
    if (!found) {
      setCouponFeedback('Coupon code not recognized or expired.');
      return;
    }
    if (cartSubtotal < found.minOrderAmount) {
      setCouponFeedback(`Minimum order of ₹${found.minOrderAmount} required for ${found.code}.`);
      return;
    }
    setAppliedCouponCode(found.code);
    setCouponInput(found.code);
    setCouponFeedback(`Applied ${found.code} successfully.`);
  };

  const finalizeOrderSubmission = async (
    confirmedPaymentId: string,
    confirmedGateway: string,
  ) => {
    if (!user) return;
    await saveUserPrivateInfo(user.uid, {
      email: user.email || '',
      phone: customerPhone.trim(),
      defaultAddress: deliveryAddress.trim(),
      landmark: deliveryLandmark.trim(),
    });
    await refreshUserContext();

    const res = await placeCustomerOrder({
      customerId: user.uid,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      orderType,
      deliveryAddress: deliveryAddress.trim(),
      deliveryLandmark: deliveryLandmark.trim(),
      specialInstructions,
      cartItems,
      subtotal: cartSubtotal,
      discountAmount,
      couponCode: appliedCoupon ? appliedCoupon.code : '',
      deliveryCharge: deliveryFee,
      taxAmount,
      totalAmount,
      paymentMethod,
      transactionRef: confirmedPaymentId,
      paymentGateway: confirmedGateway,
    });

    clearCart();
    setTestCheckoutSession(null);
    onClose();
    onOrderConfirmed(res.orderId, res.orderNumber);
  };

  const handleCompleteTestCheckout = async () => {
    if (!testCheckoutSession) return;
    setVerifyingTestPay(true);
    setCheckoutError('');
    try {
      const verifyResp = await fetch('/api/payments/razorpay/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: testCheckoutSession.mode,
          razorpayOrderId: testCheckoutSession.razorpayOrderId,
          methodLabel: testPayChannel,
        }),
      });
      const verifyData = (await verifyResp.json().catch(() => ({}))) as {
        verified?: boolean;
        paymentConfirmationId?: string;
        gateway?: string;
        error?: string;
      };
      if (!verifyResp.ok || !verifyData.verified || !verifyData.paymentConfirmationId) {
        throw new Error(verifyData.error || 'Payment confirmation failed.');
      }
      await finalizeOrderSubmission(
        verifyData.paymentConfirmationId,
        verifyData.gateway || `Razorpay Test Mode (${testPayChannel})`,
      );
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to verify online payment.');
    } finally {
      setVerifyingTestPay(false);
    }
  };

  const handleConfirmOrder = async () => {
    setCheckoutError('');
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!restaurant.isAcceptingOrders) {
      setCheckoutError('Mehfil is currently pausing online orders. Please check back shortly.');
      return;
    }
    if (!customerName.trim()) {
      setCheckoutError('Please enter your full name.');
      return;
    }
    if (customerPhone.trim().length < 7) {
      setCheckoutError('Please enter a valid mobile number.');
      return;
    }
    if (orderType === 'delivery' && deliveryAddress.trim().length < 8) {
      setCheckoutError('Please enter your complete delivery address.');
      return;
    }

    setSubmitting(true);
    try {
      if (paymentMethod === 'COD') {
        await finalizeOrderSubmission('COD', 'Cash on Delivery');
        return;
      }

      // Initialize Razorpay order on server
      const createResp = await fetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountInRupees: totalAmount,
          receipt: `mehfil_${Date.now()}`,
        }),
      });
      const createData = (await createResp.json().catch(() => ({}))) as Partial<RazorpayTestSession> & {
        error?: string;
      };
      if (!createResp.ok || !createData.razorpayOrderId || !createData.mode) {
        throw new Error(createData.error || 'Could not start online payment checkout.');
      }

      const session: RazorpayTestSession = {
        mode: createData.mode,
        keyId: createData.keyId || 'rzp_test_mode',
        razorpayOrderId: createData.razorpayOrderId,
        amountPaise: createData.amountPaise || Math.round(totalAmount * 100),
        currency: createData.currency || 'INR',
      };

      if (session.mode === 'razorpay_sdk' && typeof window.Razorpay === 'function') {
        await new Promise<void>((resolve, reject) => {
          const rzp = new window.Razorpay!({
            key: session.keyId,
            amount: session.amountPaise,
            currency: session.currency,
            name: restaurant.name || 'Mehfil Arabic Restaurant',
            description: 'Online Food Order',
            order_id: session.razorpayOrderId,
            prefill: {
              name: customerName.trim(),
              email: user.email || '',
              contact: customerPhone.trim(),
            },
            theme: { color: '#9E221D' },
            handler: (response) => {
              void (async () => {
                try {
                  const vResp = await fetch('/api/payments/razorpay/verify', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      mode: 'razorpay_sdk',
                      razorpayOrderId: response.razorpay_order_id,
                      razorpayPaymentId: response.razorpay_payment_id,
                      razorpaySignature: response.razorpay_signature,
                      methodLabel: 'UPI / Card / NetBanking',
                    }),
                  });
                  const vData = (await vResp.json().catch(() => ({}))) as {
                    verified?: boolean;
                    paymentConfirmationId?: string;
                    gateway?: string;
                    error?: string;
                  };
                  if (!vResp.ok || !vData.verified || !vData.paymentConfirmationId) {
                    throw new Error(vData.error || 'Payment verification failed.');
                  }
                  await finalizeOrderSubmission(
                    vData.paymentConfirmationId,
                    vData.gateway || 'Razorpay (Test Mode)',
                  );
                  resolve();
                } catch (err) {
                  reject(err);
                }
              })();
            },
            modal: {
              ondismiss: () => {
                reject(new Error('Payment cancelled before completion.'));
              },
            },
          });
          rzp.open();
        });
      } else {
        // Built-in Razorpay Test Mode Checkout modal (server-verified order & confirmation ID)
        setTestCheckoutSession(session);
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to place order right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Your Order Bag"
    >
      <div className="bg-white w-full max-w-md h-full flex flex-col border-l border-stone-200 shadow-2xl">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="font-['Cormorant_Garamond'] text-2xl font-semibold text-[#1C1917]">
              {step === 'cart' ? 'Your Bag' : 'Checkout'}
            </h2>
            <p className="text-xs text-stone-500">
              {cartItems.length === 0
                ? 'Empty bag'
                : `${cartItems.reduce((s, i) => s + i.quantity, 0)} items · Mehfil Kitchen`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bag"
            className="w-9 h-9 rounded-lg border border-stone-200 flex items-center justify-center text-stone-600 hover:bg-stone-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {cartItems.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16">
              <ShoppingBag className="w-10 h-10 text-stone-300 mb-3" strokeWidth={1.5} />
              <p className="font-['Cormorant_Garamond'] text-2xl font-semibold text-[#1C1917] mb-1">
                Your bag is empty
              </p>
              <p className="text-sm text-stone-500 max-w-xs">
                Explore our slow-cooked biryanis, charcoal kebabs, and curries to begin your order.
              </p>
            </div>
          ) : step === 'cart' ? (
            <div className="space-y-6">
              <div className="divide-y divide-stone-200">
                {cartItems.map((item) => {
                  const unit = item.price + item.customizationDelta;
                  return (
                    <div key={item.cartKey} className="py-4 first:pt-0 flex gap-3.5">
                      <div className="w-16 h-16 rounded-lg overflow-hidden shrink-0 bg-stone-100 border border-stone-200">
                        <DishImage
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[#1C1917] truncate">
                            {item.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.cartKey)}
                            aria-label={`Remove ${item.name}`}
                            className="text-stone-400 hover:text-red-700 p-0.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {item.customizationSummary && (
                          <p className="text-xs text-stone-500 mt-0.5 line-clamp-2">
                            {item.customizationSummary}
                          </p>
                        )}
                        <div className="flex items-center justify-between mt-2.5">
                          <div className="flex items-center border border-stone-200 rounded-md">
                            <button
                              type="button"
                              onClick={() => updateCartQuantity(item.cartKey, -1)}
                              aria-label="Decrease quantity"
                              className="w-7 h-7 flex items-center justify-center text-stone-600 hover:bg-stone-100"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-7 text-center font-mono tabular-nums text-xs font-medium">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQuantity(item.cartKey, 1)}
                              aria-label="Increase quantity"
                              className="w-7 h-7 flex items-center justify-center text-stone-600 hover:bg-stone-100"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="font-mono tabular-nums text-sm font-semibold text-[#1C1917]">
                            ₹{unit * item.quantity}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor="cooking-instructions"
                  className="block text-xs font-medium text-stone-600 mb-1.5"
                >
                  Special Cooking Instructions
                </label>
                <textarea
                  id="cooking-instructions"
                  rows={2}
                  maxLength={400}
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  placeholder="E.g., Less spicy, extra raita, no onions..."
                  className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
                />
              </div>

              <div className="border-t border-stone-200 pt-5">
                <label
                  htmlFor="coupon-code-input"
                  className="block text-xs font-medium text-stone-600 mb-1.5"
                >
                  Offers &amp; Coupons
                </label>
                <div className="flex gap-2">
                  <input
                    id="coupon-code-input"
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Enter coupon code"
                    className="flex-1 px-3 py-2 text-sm font-mono uppercase border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
                  />
                  <button
                    type="button"
                    onClick={() => handleApplyCoupon()}
                    className="px-4 py-2 text-xs font-semibold border border-stone-300 rounded-lg hover:bg-stone-100 transition-colors"
                  >
                    Apply
                  </button>
                </div>
                {couponFeedback && (
                  <p
                    className={`text-xs mt-1.5 ${
                      appliedCoupon ? 'text-emerald-700' : 'text-amber-800'
                    }`}
                  >
                    {couponFeedback}
                  </p>
                )}
                {activeCoupons.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {activeCoupons.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleApplyCoupon(c.code)}
                        className="text-xs px-2.5 py-1 border border-stone-200 rounded-md text-stone-700 hover:border-[#B45309] transition-colors font-mono"
                      >
                        {c.code}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-[#FAF9F6] border border-stone-200 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">₹{cartSubtotal}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount ({appliedCoupon?.code})</span>
                    <span className="font-mono tabular-nums">-₹{discountAmount}</span>
                  </div>
                )}
                <div className="flex justify-between text-stone-600">
                  <span>
                    Delivery Fee{' '}
                    {orderType === 'delivery' && cartSubtotal < restaurant.freeDeliveryAbove
                      ? `(Free above ₹${restaurant.freeDeliveryAbove})`
                      : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    {deliveryFee === 0 ? 'Free' : `₹${deliveryFee}`}
                  </span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Taxes ({restaurant.taxPercent}%)</span>
                  <span className="font-mono tabular-nums">₹{taxAmount}</span>
                </div>
                <div className="flex justify-between font-semibold text-[#1C1917] pt-2 border-t border-stone-200">
                  <span>Total Bill</span>
                  <span className="font-mono tabular-nums">₹{totalAmount}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <button
                type="button"
                onClick={() => setStep('cart')}
                className="text-xs font-medium text-stone-600 hover:text-[#1C1917] underline"
              >
                ← Back to Bag Review
              </button>

              {!user && (
                <div className="p-4 bg-[#FAF9F6] border border-stone-200 rounded-lg">
                  <p className="text-sm font-medium text-[#1C1917] mb-1">
                    Sign in to confirm your order
                  </p>
                  <p className="text-xs text-stone-600 mb-3">
                    Verify your mobile number via SMS OTP or sign in with Google to track live
                    kitchen updates and save your delivery details.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="w-full py-2.5 px-4 bg-[#1C1917] text-white text-xs font-medium rounded-lg hover:bg-stone-800 transition-colors"
                  >
                    Sign in with Mobile OTP / Google
                  </button>
                  {authError && (
                    <p className="mt-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2">
                      {authError}
                    </p>
                  )}
                </div>
              )}

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
                  Fulfillment Mode
                </p>
                <div className="grid grid-cols-2 gap-2 p-1 bg-stone-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setOrderType('delivery')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors ${
                      orderType === 'delivery'
                        ? 'bg-white text-[#1C1917] shadow-sm'
                        : 'text-stone-600'
                    }`}
                  >
                    Doorstep Delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrderType('takeaway')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors ${
                      orderType === 'takeaway'
                        ? 'bg-white text-[#1C1917] shadow-sm'
                        : 'text-stone-600'
                    }`}
                  >
                    Pickup / Takeaway
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="chk-name" className="block text-xs font-medium text-stone-600 mb-1">
                    Full Name
                  </label>
                  <input
                    id="chk-name"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Your name"
                    className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
                  />
                </div>
                <div>
                  <label htmlFor="chk-phone" className="block text-xs font-medium text-stone-600 mb-1">
                    Mobile Number
                  </label>
                  <input
                    id="chk-phone"
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+91 98XXX XXXXX"
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
                  />
                </div>

                {orderType === 'delivery' && (
                  <>
                    <div>
                      <label
                        htmlFor="chk-address"
                        className="block text-xs font-medium text-stone-600 mb-1"
                      >
                        Delivery Address &amp; House / Flat No.
                      </label>
                      <textarea
                        id="chk-address"
                        rows={2}
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="Flat 402, Jubilee Residency, Road No. 12..."
                        className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="chk-landmark"
                        className="block text-xs font-medium text-stone-600 mb-1"
                      >
                        Location / Landmark (Optional)
                      </label>
                      <input
                        id="chk-landmark"
                        type="text"
                        value={deliveryLandmark}
                        onChange={(e) => setDeliveryLandmark(e.target.value)}
                        placeholder="Near Metro Pillar 14, Gate 2"
                        className="w-full px-3 py-2 text-sm border border-stone-200 rounded-lg focus:outline-none focus:border-[#B45309]"
                      />
                    </div>
                  </>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2">
                  Payment Method
                </p>
                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('ONLINE')}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      paymentMethod !== 'COD'
                        ? 'border-[#9E221D] bg-red-50/40'
                        : 'border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1C1917] inline-flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-[#9E221D]" />
                        Online Payment (UPI / Cards / NetBanking)
                      </span>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-stone-900 text-white">
                        Razorpay Test
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 mt-1">
                      Instant payment confirmation via GPay, PhonePe, Paytm, Visa/Mastercard, or
                      NetBanking
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('COD')}
                    className={`p-3.5 rounded-lg border text-left transition-colors ${
                      paymentMethod === 'COD'
                        ? 'border-[#9E221D] bg-red-50/40'
                        : 'border-stone-200 hover:border-stone-300'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[#1C1917]">Cash on Delivery (COD)</p>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      Pay in cash at your doorstep or pickup counter
                    </p>
                  </button>
                </div>

                {paymentMethod !== 'COD' ? (
                  <div className="mt-3 p-3.5 bg-[#FAF9F6] border border-stone-200 rounded-lg flex items-start gap-2.5 text-xs text-stone-700">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <p>
                      Clicking Pay opens Razorpay Test Mode Checkout to complete your{' '}
                      <strong className="font-mono">₹{totalAmount}</strong> payment and generate a
                      verified payment confirmation ID before sending your order to Mehfil Kitchen.
                    </p>
                  </div>
                ) : (
                  <p className="mt-2.5 text-xs text-stone-600 bg-[#FAF9F6] border border-stone-200 rounded-lg p-3">
                    Please keep <strong className="font-mono">₹{totalAmount}</strong> ready for our
                    delivery partner upon arrival.
                  </p>
                )}
              </div>

              {checkoutError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {checkoutError}
                </p>
              )}
            </div>
          )}
        </div>

        {cartItems.length > 0 && (
          <div className="p-5 border-t border-stone-200 bg-white">
            {step === 'cart' ? (
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="w-full py-3 px-5 bg-[#1C1917] text-white text-sm font-medium rounded-lg hover:bg-stone-800 transition-colors flex items-center justify-between"
              >
                <span>Proceed to Checkout</span>
                <span className="font-mono tabular-nums">₹{totalAmount}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmOrder()}
                className="w-full py-3 px-5 bg-[#9E221D] text-white text-sm font-semibold rounded-lg hover:bg-[#841B17] disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
              >
                {paymentMethod !== 'COD' ? (
                  <ShieldCheck className="w-4 h-4" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>
                  {!user
                    ? 'Sign in with Mobile OTP / Google'
                    : submitting
                      ? 'Initializing Payment...'
                      : paymentMethod !== 'COD'
                        ? `Pay ₹${totalAmount} via Razorpay`
                        : `Confirm COD Order · ₹${totalAmount}`}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Razorpay Test Mode Checkout Overlay */}
      {testCheckoutSession && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Razorpay Test Mode Checkout"
        >
          <div className="bg-white text-slate-900 w-full max-w-sm rounded-xl overflow-hidden shadow-2xl border border-slate-200">
            <div className="bg-[#0D2366] text-white p-5 flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-widest text-sky-200">
                  Razorpay Checkout · Test Mode
                </p>
                <h3 className="text-lg font-semibold mt-0.5">
                  {restaurant.name || 'Mehfil Arabic Restaurant'}
                </h3>
                <p className="font-mono text-xl font-bold mt-1">₹{totalAmount}.00</p>
              </div>
              <button
                type="button"
                disabled={verifyingTestPay}
                onClick={() => setTestCheckoutSession(null)}
                aria-label="Cancel payment"
                className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="text-xs text-slate-500 flex items-center justify-between font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
                <span>Order Ref</span>
                <span className="text-slate-800">{testCheckoutSession.razorpayOrderId}</span>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Select Test Payment Method
                </p>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg text-xs">
                  {(['UPI', 'Card', 'NetBanking'] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setTestPayChannel(ch)}
                      className={`py-2 rounded-md font-medium transition-colors ${
                        testPayChannel === ch
                          ? 'bg-white text-[#0D2366] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>

              {testPayChannel === 'UPI' && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">
                    Test UPI ID (GPay / PhonePe / Paytm)
                  </label>
                  <input
                    type="text"
                    value={testUpiHandle}
                    onChange={(e) => setTestUpiHandle(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              {testPayChannel === 'Card' && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1 font-mono text-slate-700">
                  <p className="font-sans font-semibold text-slate-900">Razorpay Test Visa Card</p>
                  <p>4111 •••• •••• 1111 · Exp 12/29</p>
                </div>
              )}

              {testPayChannel === 'NetBanking' && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1 text-slate-700">
                  <p className="font-semibold text-slate-900">Test Bank Instant Approval</p>
                  <p>HDFC / SBI / ICICI / Axis Test Sandbox</p>
                </div>
              )}

              {checkoutError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md p-2.5">
                  {checkoutError}
                </p>
              )}

              <button
                type="button"
                disabled={verifyingTestPay}
                onClick={() => void handleCompleteTestCheckout()}
                className="w-full py-3 px-4 bg-[#0D2366] hover:bg-[#091A4D] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {verifyingTestPay
                    ? 'Verifying Payment...'
                    : `Complete Test Payment · ₹${totalAmount}`}
                </span>
              </button>

              <p className="text-[11px] text-center text-slate-400">
                Test Mode payment — generates a verified confirmation ID before order submission.
              </p>
            </div>
          </div>
        </div>
      )}
      <CustomerAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        title="Sign in to Complete Checkout"
        subtitle="Verify your mobile number via SMS OTP or continue with Google to send your order to Mehfil Kitchen."
      />
    </div>
  );
}
