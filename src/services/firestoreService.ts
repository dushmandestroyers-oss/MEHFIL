import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { User as FirebaseUser } from 'firebase/auth';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_COUPONS,
  DEFAULT_DELIVERY_PERSONS,
  DEFAULT_FOOD_ITEMS,
  DEFAULT_RESTAURANT_CONFIG,
} from '../data/defaultCatalog';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  CartItem,
  ContactMessage,
  Coupon,
  DEFAULT_RESTAURANT_ID,
  DeliveryPerson,
  FoodItem,
  MenuCategory,
  Order,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  Reservation,
  RestaurantConfig,
  SCHEMA_LIMITS,
  StatusHistoryEntry,
  UserPrivateInfo,
} from '../types/mehfil';

export function sanitizeId(input: string, fallbackPrefix = 'id'): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

export function clampStr(val: string | undefined, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

export function isSafeHttpUrl(url: string | undefined): boolean {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return false;
  return /^https?:\/\/.+/i.test(trimmed);
}

export function generateOrderNumber(): string {
  const num = Math.floor(10000 + Math.random() * 89999);
  return `MF-${num}`;
}

export function calculateCouponDiscount(coupon: Coupon | null, subtotal: number): number {
  if (!coupon || !coupon.isActive || subtotal < coupon.minOrderAmount) return 0;
  if (coupon.discountType === 'flat') {
    return Math.min(coupon.discountValue, subtotal);
  }
  const pct = (subtotal * coupon.discountValue) / 100;
  const capped = coupon.maxDiscount > 0 ? Math.min(pct, coupon.maxDiscount) : pct;
  return Math.round(Math.min(capped, subtotal));
}

export async function syncUserOnSignIn(user: FirebaseUser): Promise<void> {
  const userPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;
  const isBootstrappedOwner =
    user.email?.toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase() && user.emailVerified;

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const displayName = clampStr(
      user.displayName || user.email?.split('@')[0] || user.phoneNumber || 'Mehfil Guest',
      SCHEMA_LIMITS.NAME_MAX,
    );

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        role: isBootstrappedOwner ? 'owner' : 'customer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }

    const privRef = doc(db, 'users', user.uid, 'private', 'info');
    const privSnap = await getDoc(privRef);
    const verifiedPhone = clampStr(user.phoneNumber || '', SCHEMA_LIMITS.PHONE_MAX);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        uid: user.uid,
        email: clampStr(user.email || '', SCHEMA_LIMITS.EMAIL_MAX),
        phone: verifiedPhone,
        defaultAddress: '',
        landmark: '',
        updatedAt: serverTimestamp(),
      });
    } else if (verifiedPhone) {
      const existingData = privSnap.data() as Partial<UserPrivateInfo>;
      if (!existingData.phone) {
        await setDoc(
          privRef,
          {
            uid: user.uid,
            email: clampStr(existingData.email || user.email || '', SCHEMA_LIMITS.EMAIL_MAX),
            phone: verifiedPhone,
            defaultAddress: clampStr(existingData.defaultAddress || '', SCHEMA_LIMITS.ADDRESS_MAX),
            landmark: clampStr(existingData.landmark || '', SCHEMA_LIMITS.LANDMARK_MAX),
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        );
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${userPath} / ${privatePath}`);
  }
}

export async function saveUserPrivateInfo(
  uid: string,
  payload: Pick<UserPrivateInfo, 'email'> &
    Partial<Pick<UserPrivateInfo, 'phone' | 'defaultAddress' | 'landmark'>>,
): Promise<void> {
  const path = `users/${uid}/private/info`;
  try {
    const data: Record<string, unknown> = {
      uid,
      email: clampStr(payload.email, SCHEMA_LIMITS.EMAIL_MAX),
      updatedAt: serverTimestamp(),
    };
    if (payload.phone !== undefined) {
      data.phone = clampStr(payload.phone, SCHEMA_LIMITS.PHONE_MAX);
    }
    if (payload.defaultAddress !== undefined) {
      data.defaultAddress = clampStr(payload.defaultAddress, SCHEMA_LIMITS.ADDRESS_MAX);
    }
    if (payload.landmark !== undefined) {
      data.landmark = clampStr(payload.landmark, SCHEMA_LIMITS.LANDMARK_MAX);
    }
    await setDoc(doc(db, 'users', uid, 'private', 'info'), data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCartToFirestore(
  uid: string,
  items: CartItem[],
  specialInstructions: string,
): Promise<void> {
  const path = `carts/${uid}`;
  try {
    await setDoc(doc(db, 'carts', uid), {
      userId: uid,
      items: items.slice(0, 50),
      specialInstructions: clampStr(specialInstructions, SCHEMA_LIMITS.INSTRUCTIONS_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedInitialMehfilCatalog(forceSync = false): Promise<void> {
  const path = `restaurants/${DEFAULT_RESTAURANT_ID}`;
  try {
    if (!forceSync) {
      const existingRestaurant = await getDoc(doc(db, 'restaurants', DEFAULT_RESTAURANT_ID));
      if (existingRestaurant.exists()) return;
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'restaurants', DEFAULT_RESTAURANT_ID), {
      ...DEFAULT_RESTAURANT_CONFIG,
      updatedAt: serverTimestamp(),
    });

    for (const cat of DEFAULT_CATEGORIES) {
      batch.set(doc(db, 'categories', cat.id), {
        ...cat,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const item of DEFAULT_FOOD_ITEMS) {
      batch.set(doc(db, 'foodItems', item.id), {
        ...item,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const coupon of DEFAULT_COUPONS) {
      batch.set(doc(db, 'coupons', coupon.id), {
        ...coupon,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const dp of DEFAULT_DELIVERY_PERSONS) {
      batch.set(doc(db, 'deliveryPersons', dp.id), {
        ...dp,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface PlaceOrderInput {
  customerId: string;
  customerName: string;
  customerPhone: string;
  orderType: OrderType;
  deliveryAddress: string;
  deliveryLandmark: string;
  specialInstructions: string;
  cartItems: CartItem[];
  subtotal: number;
  discountAmount: number;
  couponCode: string;
  deliveryCharge: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  transactionRef: string;
  paymentGateway?: string;
}

export async function placeCustomerOrder(
  input: PlaceOrderInput,
): Promise<{ orderId: string; orderNumber: string }> {
  const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const orderNumber = generateOrderNumber();
  const paymentId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const isPaidOnline = input.paymentMethod === 'ONLINE' || input.paymentMethod === 'UPI';
  const paymentStatus: PaymentStatus = isPaidOnline ? 'paid' : 'cod_pending';
  const cleanConfirmationId = isPaidOnline
    ? clampStr(input.transactionRef || `PAY-${orderNumber}`, 120)
    : '';
  const cleanGateway = isPaidOnline
    ? clampStr(input.paymentGateway || 'Razorpay Test Mode', 80)
    : 'Cash on Delivery';

  const itemsSummary = input.cartItems.slice(0, 50).map((ci) => {
    const unitPrice = ci.price + ci.customizationDelta;
    return {
      itemId: ci.itemId,
      name: clampStr(ci.name, SCHEMA_LIMITS.NAME_MAX),
      quantity: ci.quantity,
      unitPrice,
      lineTotal: unitPrice * ci.quantity,
      customizationText: clampStr(ci.customizationSummary, SCHEMA_LIMITS.SHORT_DESC_MAX),
    };
  });

  const initialHistory: StatusHistoryEntry[] = [
    {
      status: 'pending',
      atIso: new Date().toISOString(),
      note: 'Order placed by customer',
      actorRole: 'customer',
    },
  ];

  const batch = writeBatch(db);
  const orderRef = doc(db, 'orders', orderId);

  batch.set(orderRef, {
    id: orderId,
    orderNumber,
    restaurantId: DEFAULT_RESTAURANT_ID,
    customerId: input.customerId,
    customerName: clampStr(input.customerName, SCHEMA_LIMITS.NAME_MAX),
    customerPhone: clampStr(input.customerPhone, SCHEMA_LIMITS.PHONE_MAX),
    orderType: input.orderType,
    deliveryAddress:
      input.orderType === 'delivery'
        ? clampStr(input.deliveryAddress, SCHEMA_LIMITS.ADDRESS_MAX)
        : 'Takeaway Pickup at Mehfil Counter',
    deliveryLandmark: clampStr(input.deliveryLandmark, SCHEMA_LIMITS.LANDMARK_MAX),
    specialInstructions: clampStr(input.specialInstructions, SCHEMA_LIMITS.INSTRUCTIONS_MAX),
    itemsSummary,
    subtotal: Number(input.subtotal),
    discountAmount: Number(input.discountAmount),
    couponCode: clampStr(input.couponCode.toUpperCase(), SCHEMA_LIMITS.COUPON_MAX),
    deliveryCharge: Number(input.deliveryCharge),
    taxAmount: Number(input.taxAmount),
    totalAmount: Number(input.totalAmount),
    paymentMethod: input.paymentMethod,
    paymentStatus,
    paymentConfirmationId: cleanConfirmationId,
    paymentGateway: cleanGateway,
    status: 'pending',
    deliveryMode: 'none',
    isManualDeliveryBooking: true,
    deliveryPersonId: '',
    deliveryPersonName: '',
    deliveryPersonPhone: '',
    deliveryPersonUid: '',
    deliveryPersonEmail: '',
    thirdPartyPartner: '',
    thirdPartyBookingId: '',
    thirdPartyCharge: 0,
    thirdPartyTrackingUrl: '',
    statusHistory: initialHistory,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  itemsSummary.forEach((line, idx) => {
    const lineId = `line_${idx + 1}_${sanitizeId(line.itemId).slice(0, 40)}`;
    batch.set(doc(db, 'orders', orderId, 'orderItems', lineId), {
      id: lineId,
      orderId,
      customerId: input.customerId,
      foodItemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      customizationText: line.customizationText,
    });
  });

  batch.set(doc(db, 'payments', paymentId), {
    id: paymentId,
    orderId,
    orderNumber,
    restaurantId: DEFAULT_RESTAURANT_ID,
    customerId: input.customerId,
    amount: Number(input.totalAmount),
    method: input.paymentMethod,
    status: paymentStatus,
    transactionRef: isPaidOnline ? cleanConfirmationId : 'COD',
    deliveryPersonEmail: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'carts', input.customerId), {
    userId: input.customerId,
    items: [],
    specialInstructions: '',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { orderId, orderNumber };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
  }
}

export async function updateOrderByOwner(
  order: Order,
  nextStatus: OrderStatus,
  note: string,
  extraFields?: Partial<
    Pick<
      Order,
      | 'deliveryPersonId'
      | 'deliveryPersonName'
      | 'deliveryPersonPhone'
      | 'deliveryPersonUid'
      | 'deliveryPersonEmail'
      | 'paymentStatus'
    >
  >,
): Promise<void> {
  const path = `orders/${order.id}`;
  const updatedHistory: StatusHistoryEntry[] = [
    ...order.statusHistory.slice(-18),
    {
      status: nextStatus,
      atIso: new Date().toISOString(),
      note,
      actorRole: 'owner',
    },
  ];
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: nextStatus,
      statusHistory: updatedHistory,
      ...(extraFields || {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignDeliveryPersonToOrder(
  order: Order,
  rider: DeliveryPerson,
  autoOutForDelivery = false,
): Promise<void> {
  const path = `orders/${order.id}`;
  const nextStatus: OrderStatus = autoOutForDelivery ? 'out_for_delivery' : order.status;
  const updatedHistory: StatusHistoryEntry[] = [
    ...order.statusHistory.slice(-18),
    {
      status: nextStatus,
      atIso: new Date().toISOString(),
      note: `Assigned to restaurant delivery staff ${rider.name} (${rider.phone})`,
      actorRole: 'owner',
    },
  ];
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      deliveryMode: 'in_house',
      isManualDeliveryBooking: true,
      deliveryPersonId: rider.id,
      deliveryPersonName: clampStr(rider.name, SCHEMA_LIMITS.NAME_MAX),
      deliveryPersonPhone: clampStr(rider.phone, SCHEMA_LIMITS.PHONE_MAX),
      deliveryPersonUid: clampStr(rider.uid || '', 128),
      deliveryPersonEmail: clampStr(rider.email, SCHEMA_LIMITS.EMAIL_MAX),
      thirdPartyPartner: '',
      thirdPartyBookingId: '',
      thirdPartyCharge: 0,
      thirdPartyTrackingUrl: '',
      status: nextStatus,
      statusHistory: updatedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignManualInHouseStaffToOrder(
  order: Order,
  staffName: string,
  staffPhone: string,
  autoOutForDelivery = false,
): Promise<void> {
  const path = `orders/${order.id}`;
  const cleanName = clampStr(staffName, SCHEMA_LIMITS.NAME_MAX);
  const cleanPhone = clampStr(staffPhone, SCHEMA_LIMITS.PHONE_MAX);
  const nextStatus: OrderStatus = autoOutForDelivery ? 'out_for_delivery' : order.status;
  const updatedHistory: StatusHistoryEntry[] = [
    ...order.statusHistory.slice(-18),
    {
      status: nextStatus,
      atIso: new Date().toISOString(),
      note: `Assigned to restaurant staff ${cleanName} (${cleanPhone})`,
      actorRole: 'owner',
    },
  ];
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      deliveryMode: 'in_house',
      isManualDeliveryBooking: true,
      deliveryPersonId: 'manual_staff',
      deliveryPersonName: cleanName,
      deliveryPersonPhone: cleanPhone,
      deliveryPersonUid: '',
      deliveryPersonEmail: '',
      thirdPartyPartner: '',
      thirdPartyBookingId: '',
      thirdPartyCharge: 0,
      thirdPartyTrackingUrl: '',
      status: nextStatus,
      statusHistory: updatedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignThirdPartyDeliveryToOrder(
  order: Order,
  input: {
    partner: string;
    bookingId: string;
    charge: number;
    trackingUrl: string;
    autoOutForDelivery?: boolean;
  },
): Promise<void> {
  const path = `orders/${order.id}`;
  const cleanPartner = clampStr(input.partner, 80);
  const cleanBookingId = clampStr(input.bookingId, 80);
  const cleanCharge = Math.max(0, Math.min(50000, Number(input.charge) || 0));
  const rawUrl = clampStr(input.trackingUrl, SCHEMA_LIMITS.IMAGE_URL_MAX);
  const cleanUrl = rawUrl ? (isSafeHttpUrl(rawUrl) ? rawUrl : '') : '';
  const nextStatus: OrderStatus = input.autoOutForDelivery ? 'out_for_delivery' : order.status;
  const updatedHistory: StatusHistoryEntry[] = [
    ...order.statusHistory.slice(-18),
    {
      status: nextStatus,
      atIso: new Date().toISOString(),
      note: `Manual 3rd-party booking: ${cleanPartner}${cleanBookingId ? ` (#${cleanBookingId})` : ''}`,
      actorRole: 'owner',
    },
  ];
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      deliveryMode: 'third_party_manual',
      isManualDeliveryBooking: true,
      deliveryPersonId: '',
      deliveryPersonName: '',
      deliveryPersonPhone: '',
      deliveryPersonUid: '',
      deliveryPersonEmail: '',
      thirdPartyPartner: cleanPartner,
      thirdPartyBookingId: cleanBookingId,
      thirdPartyCharge: cleanCharge,
      thirdPartyTrackingUrl: cleanUrl,
      status: nextStatus,
      statusHistory: updatedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelPendingOrderByCustomer(order: Order): Promise<void> {
  const path = `orders/${order.id}`;
  const updatedHistory: StatusHistoryEntry[] = [
    ...order.statusHistory.slice(-18),
    {
      status: 'cancelled',
      atIso: new Date().toISOString(),
      note: 'Cancelled by customer before acceptance',
      actorRole: 'customer',
    },
  ];
  try {
    await updateDoc(doc(db, 'orders', order.id), {
      status: 'cancelled',
      statusHistory: updatedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOrderByDeliveryRider(
  order: Order,
  riderUid: string,
  nextStatus: 'out_for_delivery' | 'delivered',
  note: string,
  collectCod: boolean,
): Promise<void> {
  const path = `orders/${order.id}`;
  const updatedHistory: StatusHistoryEntry[] = [
    ...order.statusHistory.slice(-18),
    {
      status: nextStatus,
      atIso: new Date().toISOString(),
      note,
      actorRole: 'delivery',
    },
  ];
  const payload: Record<string, unknown> = {
    status: nextStatus,
    statusHistory: updatedHistory,
    deliveryPersonUid: riderUid,
    updatedAt: serverTimestamp(),
  };
  if (nextStatus === 'delivered' && collectCod && order.paymentMethod === 'COD') {
    payload.paymentStatus = 'collected';
  }
  try {
    await updateDoc(doc(db, 'orders', order.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveRestaurantSettings(config: RestaurantConfig): Promise<void> {
  const path = `restaurants/${config.id}`;
  try {
    await setDoc(doc(db, 'restaurants', config.id), {
      id: config.id,
      name: clampStr(config.name, SCHEMA_LIMITS.NAME_MAX),
      tagline: clampStr(config.tagline, 200),
      description: clampStr(config.description, SCHEMA_LIMITS.DESCRIPTION_MAX),
      phone: clampStr(config.phone, SCHEMA_LIMITS.PHONE_MAX),
      email: clampStr(config.email, SCHEMA_LIMITS.EMAIL_MAX),
      address: clampStr(config.address, SCHEMA_LIMITS.ADDRESS_MAX),
      openingTime: clampStr(config.openingTime, 10),
      closingTime: clampStr(config.closingTime, 10),
      isAcceptingOrders: Boolean(config.isAcceptingOrders),
      deliveryCharge: Number(config.deliveryCharge),
      freeDeliveryAbove: Number(config.freeDeliveryAbove),
      taxPercent: Number(config.taxPercent),
      upiId: clampStr(config.upiId, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCategory(
  cat: Omit<MenuCategory, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `categories/${cat.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'categories', cat.id), {
        id: cat.id,
        restaurantId: cat.restaurantId,
        name: clampStr(cat.name, SCHEMA_LIMITS.CATEGORY_NAME_MAX),
        description: clampStr(cat.description, SCHEMA_LIMITS.ADDRESS_MAX),
        sortOrder: Number(cat.sortOrder),
        isActive: Boolean(cat.isActive),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'categories', cat.id), {
        name: clampStr(cat.name, SCHEMA_LIMITS.CATEGORY_NAME_MAX),
        description: clampStr(cat.description, SCHEMA_LIMITS.ADDRESS_MAX),
        sortOrder: Number(cat.sortOrder),
        isActive: Boolean(cat.isActive),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeCategory(categoryId: string): Promise<void> {
  const path = `categories/${categoryId}`;
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveFoodItem(
  item: Omit<FoodItem, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `foodItems/${item.id}`;
  const cleanPayload = {
    id: item.id,
    restaurantId: item.restaurantId,
    categoryId: item.categoryId,
    categoryName: clampStr(item.categoryName, SCHEMA_LIMITS.CATEGORY_NAME_MAX),
    name: clampStr(item.name, SCHEMA_LIMITS.NAME_MAX),
    description: clampStr(item.description, SCHEMA_LIMITS.DESCRIPTION_MAX),
    price: Number(item.price),
    imageUrl: clampStr(item.imageUrl, SCHEMA_LIMITS.IMAGE_URL_MAX),
    isVeg: Boolean(item.isVeg),
    spiceLevel: item.spiceLevel,
    isAvailable: Boolean(item.isAvailable),
    isFeatured: Boolean(item.isFeatured),
    preparationTimeMins: Math.max(1, Math.min(240, Number(item.preparationTimeMins || 20))),
    customizations: (item.customizations || []).slice(0, 10),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'foodItems', item.id), {
        ...cleanPayload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'foodItems', item.id), cleanPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleFoodAvailability(itemId: string, isAvailable: boolean): Promise<void> {
  const path = `foodItems/${itemId}`;
  try {
    await updateDoc(doc(db, 'foodItems', itemId), {
      isAvailable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeFoodItem(itemId: string): Promise<void> {
  const path = `foodItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'foodItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCoupon(
  coupon: Omit<Coupon, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `coupons/${coupon.id}`;
  const payload = {
    id: coupon.id,
    restaurantId: coupon.restaurantId,
    code: clampStr(
      coupon.code.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
      SCHEMA_LIMITS.COUPON_MAX,
    ),
    description: clampStr(coupon.description, SCHEMA_LIMITS.SHORT_DESC_MAX),
    discountType: coupon.discountType,
    discountValue: Math.max(1, Number(coupon.discountValue)),
    minOrderAmount: Math.max(0, Number(coupon.minOrderAmount)),
    maxDiscount: Math.max(0, Number(coupon.maxDiscount)),
    isActive: Boolean(coupon.isActive),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'coupons', coupon.id), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'coupons', coupon.id), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeCoupon(couponId: string): Promise<void> {
  const path = `coupons/${couponId}`;
  try {
    await deleteDoc(doc(db, 'coupons', couponId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveDeliveryPerson(
  dp: Omit<DeliveryPerson, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
): Promise<void> {
  const path = `deliveryPersons/${dp.id}`;
  const payload = {
    id: dp.id,
    restaurantId: dp.restaurantId,
    name: clampStr(dp.name, SCHEMA_LIMITS.NAME_MAX),
    phone: clampStr(dp.phone, SCHEMA_LIMITS.PHONE_MAX),
    email: clampStr(dp.email.toLowerCase(), SCHEMA_LIMITS.EMAIL_MAX),
    uid: clampStr(dp.uid || '', 128),
    vehicleNumber: clampStr(dp.vehicleNumber, 40),
    isActive: Boolean(dp.isActive),
    isAvailable: Boolean(dp.isAvailable),
    updatedAt: serverTimestamp(),
  };
  try {
    if (isNew) {
      await setDoc(doc(db, 'deliveryPersons', dp.id), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'deliveryPersons', dp.id), payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function linkDeliveryRiderUid(
  dpId: string,
  uid: string,
  isAvailable: boolean,
): Promise<void> {
  const path = `deliveryPersons/${dpId}`;
  try {
    await updateDoc(doc(db, 'deliveryPersons', dpId), {
      uid,
      isAvailable,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeDeliveryPerson(dpId: string): Promise<void> {
  const path = `deliveryPersons/${dpId}`;
  try {
    await deleteDoc(doc(db, 'deliveryPersons', dpId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitReservation(
  input: Omit<Reservation, 'id' | 'restaurantId' | 'status' | 'createdAt'>,
): Promise<{ reservationId: string }> {
  const id = `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `reservations/${id}`;
  try {
    await setDoc(doc(db, 'reservations', id), {
      id,
      restaurantId: DEFAULT_RESTAURANT_ID,
      customerId: clampStr(input.customerId, 128),
      name: clampStr(input.name, SCHEMA_LIMITS.NAME_MAX),
      phone: clampStr(input.phone, SCHEMA_LIMITS.PHONE_MAX),
      date: clampStr(input.date, 20),
      time: clampStr(input.time, 20),
      guests: Math.max(1, Math.min(100, Number(input.guests || 2))),
      seatingPreference: input.seatingPreference,
      notes: clampStr(input.notes, SCHEMA_LIMITS.INSTRUCTIONS_MAX),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    return { reservationId: id };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateReservationStatus(
  resId: string,
  status: 'confirmed' | 'cancelled',
): Promise<void> {
  const path = `reservations/${resId}`;
  try {
    await updateDoc(doc(db, 'reservations', resId), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitContactMessage(
  msg: Omit<ContactMessage, 'id' | 'restaurantId' | 'status' | 'createdAt'>,
): Promise<void> {
  const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `contactMessages/${id}`;
  try {
    const payload: Record<string, unknown> = {
      id,
      restaurantId: DEFAULT_RESTAURANT_ID,
      customerId: clampStr(msg.customerId, 128),
      name: clampStr(msg.name, SCHEMA_LIMITS.NAME_MAX),
      phone: clampStr(msg.phone, SCHEMA_LIMITS.PHONE_MAX),
      email: clampStr(msg.email, SCHEMA_LIMITS.EMAIL_MAX),
      message: clampStr(msg.message, SCHEMA_LIMITS.DESCRIPTION_MAX),
      status: 'unread',
      createdAt: serverTimestamp(),
    };
    if (msg.occasion) payload.occasion = clampStr(msg.occasion, 120);
    if (msg.eventDate) payload.eventDate = clampStr(msg.eventDate, 24);
    if (typeof msg.expectedGuests === 'number') {
      payload.expectedGuests = Math.max(1, Math.min(2000, msg.expectedGuests));
    }
    await setDoc(doc(db, 'contactMessages', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveContactMessage(msgId: string): Promise<void> {
  const path = `contactMessages/${msgId}`;
  try {
    await updateDoc(doc(db, 'contactMessages', msgId), {
      status: 'resolved',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function uploadDishImage(file: File, ownerToken?: string): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ownerToken) {
    headers.Authorization = `Bearer ${ownerToken}`;
  }

  const resp = await fetch('/api/upload-image', {
    method: 'POST',
    headers,
    body: JSON.stringify({ dataUrl }),
  });

  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Image upload failed');
  }
  const data = (await resp.json()) as { imageUrl: string };
  return data.imageUrl;
}

export { collection };
