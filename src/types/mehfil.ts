import { Timestamp } from 'firebase/firestore';

export const BOOTSTRAPPED_OWNER_EMAIL = 'dushmandestroyers@gmail.com';
export const DEFAULT_RESTAURANT_ID = 'mehfil';

export const SCHEMA_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  ORDER_NUMBER_REGEX: /^[A-Z0-9-]+$/,
  COUPON_CODE_REGEX: /^[A-Z0-9_-]+$/,
  NAME_MAX: 120,
  CATEGORY_NAME_MAX: 80,
  DESCRIPTION_MAX: 600,
  SHORT_DESC_MAX: 240,
  PHONE_MAX: 24,
  EMAIL_MAX: 160,
  ADDRESS_MAX: 300,
  LANDMARK_MAX: 200,
  INSTRUCTIONS_MAX: 400,
  IMAGE_URL_MAX: 500,
  COUPON_MAX: 32,
} as const;

export type SpiceLevel = 'Mild' | 'Medium' | 'Spicy' | 'Extra Spicy';
export type OrderType = 'delivery' | 'takeaway';
export type PaymentMethod = 'ONLINE' | 'UPI' | 'COD';
export type PaymentStatus = 'pending' | 'paid' | 'cod_pending' | 'collected' | 'refunded';
export type UserRole = 'customer' | 'owner' | 'delivery';

export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'rejected'
  | 'cancelled';

export interface RestaurantConfig {
  id: string;
  name: string;
  tagline: string;
  description: string;
  phone: string;
  email: string;
  address: string;
  openingTime: string;
  closingTime: string;
  isAcceptingOrders: boolean;
  deliveryCharge: number;
  freeDeliveryAbove: number;
  taxPercent: number;
  upiId: string;
  updatedAt?: Timestamp | Date;
}

export interface MenuCategory {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CustomizationOption {
  label: string;
  priceDelta: number;
}

export interface CustomizationGroup {
  name: string;
  required?: boolean;
  options: CustomizationOption[];
}

export interface FoodItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  categoryName: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  isVeg: boolean;
  spiceLevel: SpiceLevel;
  isAvailable: boolean;
  isFeatured: boolean;
  preparationTimeMins: number;
  customizations: CustomizationGroup[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Coupon {
  id: string;
  restaurantId: string;
  code: string;
  description: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrderAmount: number;
  maxDiscount: number;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  phone: string;
  defaultAddress: string;
  landmark: string;
  updatedAt?: Timestamp;
}

export interface DeliveryPerson {
  id: string;
  restaurantId: string;
  name: string;
  phone: string;
  email: string;
  uid?: string;
  vehicleNumber: string;
  isActive: boolean;
  isAvailable: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CartItem {
  cartKey: string;
  itemId: string;
  name: string;
  price: number;
  customizationDelta: number;
  customizationSummary: string;
  quantity: number;
  imageUrl: string;
  isVeg: boolean;
}

export interface OrderItemSummary {
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  customizationText: string;
}

export interface StatusHistoryEntry {
  status: OrderStatus;
  atIso: string;
  note: string;
  actorRole: 'customer' | 'owner' | 'delivery';
}

export type DeliveryDispatchMode = 'none' | 'in_house' | 'third_party_manual';

export interface Order {
  id: string;
  orderNumber: string;
  restaurantId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  orderType: OrderType;
  deliveryAddress: string;
  deliveryLandmark: string;
  specialInstructions: string;
  itemsSummary: OrderItemSummary[];
  subtotal: number;
  discountAmount: number;
  couponCode: string;
  deliveryCharge: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentConfirmationId?: string;
  paymentGateway?: string;
  status: OrderStatus;
  deliveryMode?: DeliveryDispatchMode;
  isManualDeliveryBooking?: boolean;
  deliveryPersonId: string;
  deliveryPersonName: string;
  deliveryPersonPhone: string;
  deliveryPersonUid: string;
  deliveryPersonEmail: string;
  thirdPartyPartner?: string;
  thirdPartyBookingId?: string;
  thirdPartyCharge?: number;
  thirdPartyTrackingUrl?: string;
  statusHistory: StatusHistoryEntry[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  restaurantId: string;
  customerId: string;
  amount: number;
  method: PaymentMethod;
  status: PaymentStatus;
  transactionRef: string;
  deliveryPersonEmail: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Reservation {
  id: string;
  restaurantId: string;
  customerId: string;
  name: string;
  phone: string;
  date: string;
  time: string;
  guests: number;
  seatingPreference: 'floor' | 'table';
  notes: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  createdAt?: Timestamp;
}

export interface ContactMessage {
  id: string;
  restaurantId: string;
  customerId: string;
  name: string;
  phone: string;
  email: string;
  occasion?: string;
  eventDate?: string;
  expectedGuests?: number;
  message: string;
  status: 'unread' | 'resolved';
  createdAt?: Timestamp;
}
