import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_COUPONS,
  DEFAULT_FOOD_ITEMS,
  DEFAULT_RESTAURANT_CONFIG,
} from '../data/defaultCatalog';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { saveCartToFirestore } from '../services/firestoreService';
import {
  CartItem,
  Coupon,
  DEFAULT_RESTAURANT_ID,
  FoodItem,
  MenuCategory,
  OrderItemSummary,
  RestaurantConfig,
} from '../types/mehfil';
import { useAuth } from './AuthContext';

interface StoreContextValue {
  restaurant: RestaurantConfig;
  isCloudCatalogLive: boolean;
  categories: MenuCategory[];
  foodItems: FoodItem[];
  coupons: Coupon[];
  catalogLoading: boolean;
  cartItems: CartItem[];
  specialInstructions: string;
  cartCount: number;
  cartSubtotal: number;
  addToCart: (item: Omit<CartItem, 'cartKey'>) => void;
  updateCartQuantity: (cartKey: string, delta: number) => void;
  removeFromCart: (cartKey: string) => void;
  setSpecialInstructions: (text: string) => void;
  clearCart: () => void;
  reorderItems: (orderItems: OrderItemSummary[]) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const LOCAL_CART_KEY = 'mehfil_guest_cart_v1';

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const { authReady, user } = useAuth();
  const [restaurant, setRestaurant] = useState<RestaurantConfig>(DEFAULT_RESTAURANT_CONFIG);
  const [isCloudCatalogLive, setIsCloudCatalogLive] = useState(false);
  const [categories, setCategories] = useState<MenuCategory[]>(
    DEFAULT_CATEGORIES as MenuCategory[],
  );
  const [foodItems, setFoodItems] = useState<FoodItem[]>(DEFAULT_FOOD_ITEMS as FoodItem[]);
  const [coupons, setCoupons] = useState<Coupon[]>(DEFAULT_COUPONS as Coupon[]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_CART_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { items?: CartItem[] };
        return Array.isArray(parsed.items) ? parsed.items : [];
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [specialInstructions, setSpecialInstructionsState] = useState<string>('');
  const skipNextRemoteSave = useRef(false);

  // Real-time restaurant settings listener
  useEffect(() => {
    const restPath = `restaurants/${DEFAULT_RESTAURANT_ID}`;
    const unsub = onSnapshot(
      doc(db, 'restaurants', DEFAULT_RESTAURANT_ID),
      (snap) => {
        if (snap.exists()) {
          setRestaurant(snap.data() as RestaurantConfig);
          setIsCloudCatalogLive(true);
        } else {
          setRestaurant(DEFAULT_RESTAURANT_CONFIG);
          setIsCloudCatalogLive(false);
        }
        setCatalogLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.GET, restPath),
    );
    return unsub;
  }, []);

  // Real-time categories listener
  useEffect(() => {
    const catPath = 'categories';
    const q = query(collection(db, catPath), orderBy('sortOrder', 'asc'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setCategories(snap.docs.map((d) => d.data() as MenuCategory));
        } else {
          setCategories(DEFAULT_CATEGORIES as MenuCategory[]);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, catPath),
    );
    return unsub;
  }, []);

  // Real-time food items listener
  useEffect(() => {
    const itemsPath = 'foodItems';
    const q = query(collection(db, itemsPath), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setFoodItems(snap.docs.map((d) => d.data() as FoodItem));
        } else {
          setFoodItems(DEFAULT_FOOD_ITEMS as FoodItem[]);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, itemsPath),
    );
    return unsub;
  }, []);

  // Real-time coupons listener
  useEffect(() => {
    const couponPath = 'coupons';
    const q = query(collection(db, couponPath), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setCoupons(snap.docs.map((d) => d.data() as Coupon));
        } else {
          setCoupons(DEFAULT_COUPONS as Coupon[]);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, couponPath),
    );
    return unsub;
  }, []);

  // Sync user's cloud cart when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    const cartPath = `carts/${user.uid}`;
    const unsub = onSnapshot(
      doc(db, 'carts', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { items?: CartItem[]; specialInstructions?: string };
          if (Array.isArray(data.items) && data.items.length > 0) {
            skipNextRemoteSave.current = true;
            setCartItems(data.items);
            setSpecialInstructionsState(data.specialInstructions || '');
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, cartPath),
    );
    return unsub;
  }, [authReady, user]);

  // Persist cart changes locally + to Firestore (debounced) when signed in
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_CART_KEY, JSON.stringify({ items: cartItems }));
    } catch {
      // ignore
    }

    if (!authReady || !user) return;
    if (skipNextRemoteSave.current) {
      skipNextRemoteSave.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void saveCartToFirestore(user.uid, cartItems, specialInstructions);
    }, 500);

    return () => window.clearTimeout(timer);
  }, [authReady, user, cartItems, specialInstructions]);

  const addToCart = useCallback((item: Omit<CartItem, 'cartKey'>) => {
    const cartKey = `${item.itemId}__${item.customizationSummary || 'standard'}`;
    setCartItems((prev) => {
      const idx = prev.findIndex((p) => p.cartKey === cartKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + item.quantity };
        return next;
      }
      return [...prev, { ...item, cartKey }];
    });
  }, []);

  const updateCartQuantity = useCallback((cartKey: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey ? { ...item, quantity: item.quantity + delta } : item,
        )
        .filter((item) => item.quantity > 0),
    );
  }, []);

  const removeFromCart = useCallback((cartKey: string) => {
    setCartItems((prev) => prev.filter((item) => item.cartKey !== cartKey));
  }, []);

  const setSpecialInstructions = useCallback((text: string) => {
    setSpecialInstructionsState(text.slice(0, 400));
  }, []);

  const clearCart = useCallback(() => {
    setCartItems([]);
    setSpecialInstructionsState('');
  }, []);

  const reorderItems = useCallback(
    (orderItems: OrderItemSummary[]) => {
      const nextCart: CartItem[] = orderItems.map((oi) => {
        const catalogMatch = foodItems.find((f) => f.id === oi.itemId);
        return {
          cartKey: `${oi.itemId}__${oi.customizationText || 'standard'}`,
          itemId: oi.itemId,
          name: catalogMatch?.name || oi.name,
          price: oi.unitPrice,
          customizationDelta: 0,
          customizationSummary: oi.customizationText || '',
          quantity: oi.quantity,
          imageUrl: catalogMatch?.imageUrl || '',
          isVeg: catalogMatch?.isVeg ?? false,
        };
      });
      setCartItems(nextCart);
    },
    [foodItems],
  );

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cartItems.reduce(
    (sum, item) => sum + (item.price + item.customizationDelta) * item.quantity,
    0,
  );

  return (
    <StoreContext.Provider
      value={{
        restaurant,
        isCloudCatalogLive,
        categories,
        foodItems,
        coupons,
        catalogLoading,
        cartItems,
        specialInstructions,
        cartCount,
        cartSubtotal,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        setSpecialInstructions,
        clearCart,
        reorderItems,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
