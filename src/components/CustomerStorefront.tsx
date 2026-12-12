import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  Clock,
  LogOut,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Star,
  Truck,
  User,
} from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/defaultCatalog';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { submitReservation } from '../services/firestoreService';
import { FoodItem, OrderType } from '../types/mehfil';
import { CartDrawer } from './CartDrawer';
import { CustomerAuthModal } from './CustomerAuthModal';
import { CustomerOrdersView } from './CustomerOrdersView';
import { DishImage } from './DishImage';
import { DishModal } from './DishModal';

export function CustomerStorefront() {
  const { user, signOutUser } = useAuth();
  const {
    restaurant,
    categories,
    foodItems,
    coupons,
    cartItems,
    cartCount,
    cartSubtotal,
    addToCart,
    updateCartQuantity,
  } = useStore();

  const [activeTab, setActiveTab] = useState<'storefront' | 'menu' | 'orders'>('storefront');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [preferredOrderType, setPreferredOrderType] = useState<OrderType>('delivery');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDish, setSelectedDish] = useState<FoodItem | null>(null);
  const [bagOpen, setBagOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Table / Floor Reservation State
  const [resName, setResName] = useState('');
  const [resPhone, setResPhone] = useState('');
  const [resDate, setResDate] = useState('');
  const [resTime, setResTime] = useState('19:30');
  const [resGuests, setResGuests] = useState('2');
  const [resSeating, setResSeating] = useState<'floor' | 'table'>('floor');
  const [resNotes, setResNotes] = useState('');
  const [resBusy, setResBusy] = useState(false);
  const [resSent, setResSent] = useState(false);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive),
    [categories],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return foodItems.filter((item) => {
      if (selectedCategory !== 'all' && item.categoryId !== selectedCategory) return false;
      if (dietFilter === 'veg' && !item.isVeg) return false;
      if (dietFilter === 'nonveg' && item.isVeg) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.categoryName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [foodItems, selectedCategory, dietFilter, searchQuery]);

  // Count per category respecting diet & search filters for the sidebar badges
  const categoryCountMap = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map: Record<string, number> = { all: 0 };
    foodItems.forEach((item) => {
      if (dietFilter === 'veg' && !item.isVeg) return;
      if (dietFilter === 'nonveg' && item.isVeg) return;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.categoryName.toLowerCase().includes(q)
      ) {
        return;
      }
      map.all = (map.all || 0) + 1;
      map[item.categoryId] = (map[item.categoryId] || 0) + 1;
    });
    return map;
  }, [foodItems, dietFilter, searchQuery]);

  // Group filtered dishes by category in catalog order
  const groupedMenuSections = useMemo(() => {
    const groups: { id: string; name: string; description: string; items: FoodItem[] }[] = [];
    activeCategories.forEach((cat) => {
      const items = filteredItems.filter((i) => i.categoryId === cat.id);
      if (items.length > 0) {
        groups.push({ id: cat.id, name: cat.name, description: cat.description, items });
      }
    });
    const knownCatIds = new Set(activeCategories.map((c) => c.id));
    const uncategorized = filteredItems.filter((i) => !knownCatIds.has(i.categoryId));
    if (uncategorized.length > 0) {
      groups.push({
        id: 'other',
        name: 'House Specials',
        description: 'Freshly prepared dishes from Mehfil Kitchen.',
        items: uncategorized,
      });
    }
    return groups;
  }, [activeCategories, filteredItems]);

  // Showcase dishes matching Section 01
  const featuredMandi =
    foodItems.find((i) => i.id === 'item_royal_mutton_mandi') || foodItems[0];
  const featuredTikka =
    foodItems.find((i) => i.id === 'item_chicken_tikka') || foodItems[1];
  const featuredKunafa =
    foodItems.find((i) => i.id === 'item_warm_kunafa') || foodItems[2];

  const activePromo = coupons.find((c) => c.isActive);

  const quickAddDish = (dish: FoodItem, openDrawer = true) => {
    if (!dish.isAvailable || !restaurant.isAcceptingOrders) {
      setSelectedDish(dish);
      return;
    }
    addToCart({
      itemId: dish.id,
      name: dish.name,
      price: dish.price,
      customizationDelta: 0,
      customizationSummary: '',
      quantity: 1,
      imageUrl: dish.imageUrl,
      isVeg: dish.isVeg,
    });
    if (openDrawer) setBagOpen(true);
  };

  const getDefaultCartItemForDish = (dishId: string) =>
    cartItems.find((c) => c.itemId === dishId && c.customizationSummary === '');

  const handleReservationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resName.trim() || !resPhone.trim() || !resDate) return;
    setResBusy(true);
    try {
      await submitReservation({
        customerId: user?.uid || '',
        name: resName.trim(),
        phone: resPhone.trim(),
        date: resDate,
        time: resTime,
        guests: Number(resGuests) || 2,
        seatingPreference: resSeating,
        notes: resNotes.trim(),
      });
      setResSent(true);
      setResNotes('');
    } finally {
      setResBusy(false);
    }
  };

  const scrollToSection = (id: string) => {
    setActiveTab('storefront');
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }, 40);
  };

  const openMenuTab = () => {
    setActiveTab('menu');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#11100E] text-[#F5EFE6]">
      {/* Slim announcement / paused banner */}
      {!restaurant.isAcceptingOrders ? (
        <div className="bg-[#9E221D] text-white text-xs py-2 px-4 text-center">
          Online ordering is temporarily paused by Mehfil Kitchen. Table reservations and menu
          browsing remain open.
        </div>
      ) : (
        activePromo &&
        !bannerDismissed && (
          <div className="bg-[#1A1714] border-b border-white/10 text-stone-200 text-xs py-2 px-4 flex items-center justify-center gap-4">
            <span>
              Use code <strong className="font-mono text-[#C8A46B]">{activePromo.code}</strong> —{' '}
              {activePromo.description}
            </span>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              className="text-stone-400 hover:text-white underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )
      )}

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 bg-[#11100E]/95 backdrop-blur-md border-b border-white/10">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => {
              setActiveTab('storefront');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-left leading-none whitespace-nowrap shrink-0"
          >
            <span className="block font-['Cormorant_Garamond'] text-2xl font-bold tracking-tight text-[#FAF6EF]">
              {restaurant.name}
            </span>
            <span className="block text-[9px] tracking-[0.22em] uppercase text-[#C8A46B] mt-0.5">
              Arabic Restaurant
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium tracking-wider uppercase text-stone-300">
            <button
              type="button"
              onClick={() => scrollToSection('experience')}
              className="whitespace-nowrap shrink-0 hover:text-[#FAF6EF] transition-colors"
            >
              The Experience
            </button>
            <button
              type="button"
              onClick={openMenuTab}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#FAF6EF] ${
                activeTab === 'menu' ? 'text-[#C8A46B] underline underline-offset-4' : ''
              }`}
            >
              Digital Menu
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('reservations')}
              className="whitespace-nowrap shrink-0 hover:text-[#FAF6EF] transition-colors"
            >
              Reservations
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#FAF6EF] ${
                activeTab === 'orders' ? 'text-[#C8A46B] underline underline-offset-4' : ''
              }`}
            >
              Live Orders
            </button>
            <button
              type="button"
              onClick={() => (user ? void signOutUser() : setAuthModalOpen(true))}
              className="whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 text-stone-300 hover:text-[#FAF6EF]"
            >
              {user ? <LogOut className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
              <span>{user ? 'Sign Out' : 'Sign In'}</span>
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="px-4 py-2 bg-[#9E221D] hover:bg-[#841B17] text-white text-xs font-semibold tracking-wider uppercase rounded-full transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums">
                Basket{cartCount > 0 ? ` (${cartCount}) · ₹${cartSubtotal}` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Secondary Row */}
        <div className="md:hidden border-t border-white/10 px-3 py-2 flex items-center justify-around gap-2 text-[11px] font-medium uppercase tracking-wider text-stone-300">
          <button
            type="button"
            onClick={openMenuTab}
            className={activeTab === 'menu' ? 'text-[#C8A46B]' : ''}
          >
            Menu
          </button>
          <button type="button" onClick={() => scrollToSection('reservations')}>
            Reserve
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={activeTab === 'orders' ? 'text-[#C8A46B]' : ''}
          >
            Orders
          </button>
          <button
            type="button"
            onClick={() => (user ? void signOutUser() : setAuthModalOpen(true))}
          >
            {user ? 'Sign Out' : 'Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {activeTab === 'orders' ? (
          <div className="bg-[#F6F2EA] text-[#1C1917] min-h-[75vh]">
            <CustomerOrdersView
              highlightedOrderId={highlightedOrderId}
              onReorderCompleted={() => setBagOpen(true)}
              onBrowseMenu={openMenuTab}
            />
          </div>
        ) : activeTab === 'menu' ? (
          <section
            id="digital-menu"
            className="bg-[#F6F2EA] text-[#1C1917] py-14 min-h-[75vh]"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6">
              {/* Section Header + Delivery/Pick Up Mode Bar */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 pb-6 border-b border-stone-300/70">
                <div>
                  <p className="text-xs font-semibold tracking-[0.2em] uppercase text-[#9E221D] mb-1">
                    Mehfil Digital Menu
                  </p>
                  <h2 className="font-['Cormorant_Garamond'] text-4xl font-semibold text-[#1C1917]">
                    Order Fresh from Mehfil Kitchen
                  </h2>
                  <p className="text-sm text-stone-600 mt-1">
                    Authentic Arabian mandi, charcoal grills, dum biryanis, curries &amp; warm
                    kunafa with live order tracking.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {/* Delivery / Pick up Toggle */}
                  <div
                    role="group"
                    aria-label="Order fulfillment mode"
                    className="inline-flex items-center p-1 bg-white border border-[#9E221D]/45 rounded-xl shadow-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setPreferredOrderType('delivery')}
                      className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                        preferredOrderType === 'delivery'
                          ? 'bg-[#9E221D] text-white shadow-xs'
                          : 'text-stone-700 hover:text-[#1C1917]'
                      }`}
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Delivery</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreferredOrderType('takeaway')}
                      className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        preferredOrderType === 'takeaway'
                          ? 'bg-[#9E221D] text-white shadow-xs'
                          : 'text-stone-700 hover:text-[#1C1917]'
                      }`}
                    >
                      Pick up
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setBagOpen(true)}
                    className="px-4 py-2 bg-[#1C1917] hover:bg-stone-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-2 transition-colors"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 text-[#E2BC6B]" />
                    <span className="font-mono tabular-nums">
                      {cartCount > 0 ? `${cartCount} items · ₹${cartSubtotal}` : 'View Basket'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Search Bar + All / Veg / Non-Veg Controls */}
              <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="flex-1 flex items-center bg-white border border-stone-300 rounded-xl overflow-hidden shadow-xs focus-within:border-[#9E221D]">
                  <span className="w-11 h-11 bg-[#9E221D] text-white flex items-center justify-center shrink-0">
                    <Search className="w-4 h-4" />
                  </span>
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search mandi, chicken tikka, biryani, paneer, kunafa..."
                    aria-label="Search Mehfil menu items"
                    className="flex-1 px-4 py-2.5 text-sm bg-transparent focus:outline-none"
                  />
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-white border border-stone-200 rounded-xl shadow-xs shrink-0 self-start sm:self-auto">
                  {(['all', 'veg', 'nonveg'] as const).map((diet) => (
                    <button
                      key={diet}
                      type="button"
                      onClick={() => setDietFilter(diet)}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                        dietFilter === diet
                          ? 'border-[#9E221D] text-[#9E221D] bg-[#9E221D]/5'
                          : 'border-transparent text-stone-600 hover:text-[#1C1917]'
                      }`}
                    >
                      {diet !== 'all' && (
                        <span
                          className={`inline-flex items-center justify-center w-3 h-3 border rounded-[2px] ${
                            diet === 'veg' ? 'border-emerald-700' : 'border-[#9E221D]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              diet === 'veg' ? 'bg-emerald-700' : 'bg-[#9E221D]'
                            }`}
                          />
                        </span>
                      )}
                      <span>{diet === 'all' ? 'All' : diet === 'veg' ? 'Veg' : 'Non-Veg'}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Mobile Horizontal Category Chips */}
              <div className="lg:hidden flex items-center gap-2 overflow-x-auto py-4">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategory === 'all'
                      ? 'bg-[#9E221D] text-white border-[#9E221D]'
                      : 'bg-white text-stone-700 border-stone-300'
                  }`}
                >
                  All ({categoryCountMap.all || 0})
                </button>
                {activeCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      selectedCategory === cat.id
                        ? 'bg-[#9E221D] text-white border-[#9E221D]'
                        : 'bg-white text-stone-700 border-stone-300'
                    }`}
                  >
                    {cat.name} ({categoryCountMap[cat.id] || 0})
                  </button>
                ))}
              </div>

              {/* Desktop 2-Column Layout: Sticky Left Category Sidebar + Right Category-Grouped Photo Grid */}
              <div className="mt-4 lg:mt-6 flex flex-col lg:flex-row items-start gap-6">
                {/* Left Sticky Category Sidebar */}
                <aside className="hidden lg:block w-64 shrink-0 sticky top-20 bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-xs">
                  <div className="px-5 py-3.5 bg-stone-100/90 border-b border-stone-200">
                    <h3 className="text-sm font-bold text-[#1C1917] tracking-tight">Categories</h3>
                  </div>
                  <nav aria-label="Menu categories" className="divide-y divide-stone-100">
                    <button
                      type="button"
                      onClick={() => setSelectedCategory('all')}
                      className={`w-full px-5 py-3.5 text-left text-sm flex items-center justify-between transition-colors ${
                        selectedCategory === 'all'
                          ? 'border-l-4 border-[#9E221D] bg-[#9E221D]/10 text-[#9E221D] font-semibold'
                          : 'border-l-4 border-transparent text-stone-700 hover:bg-stone-50 font-medium'
                      }`}
                    >
                      <span>All Courses</span>
                      <span className="px-2 py-0.5 text-xs font-mono rounded-full bg-white border border-stone-200 text-stone-700">
                        {categoryCountMap.all || 0}
                      </span>
                    </button>
                    {activeCategories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`w-full px-5 py-3.5 text-left text-sm flex items-center justify-between transition-colors ${
                          selectedCategory === cat.id
                            ? 'border-l-4 border-[#9E221D] bg-[#9E221D]/10 text-[#9E221D] font-semibold'
                            : 'border-l-4 border-transparent text-stone-700 hover:bg-stone-50 font-medium'
                        }`}
                      >
                        <span className="truncate pr-2">{cat.name}</span>
                        <span className="px-2 py-0.5 text-xs font-mono rounded-full bg-white border border-stone-200 text-stone-700 shrink-0">
                          {categoryCountMap[cat.id] || 0}
                        </span>
                      </button>
                    ))}
                  </nav>
                </aside>

                {/* Right Photo-Rich Dish Grid Grouped by Category */}
                <div className="flex-1 min-w-0 w-full">
                  {groupedMenuSections.length === 0 ? (
                    <div className="bg-white border border-stone-200 rounded-2xl p-12 text-center">
                      <p className="font-['Cormorant_Garamond'] text-2xl font-semibold text-[#1C1917]">
                        No dishes match your filter
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCategory('all');
                          setDietFilter('all');
                          setSearchQuery('');
                        }}
                        className="mt-4 px-5 py-2 text-xs font-semibold bg-[#9E221D] text-white rounded-lg hover:bg-[#841B17]"
                      >
                        Reset Filters
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-10">
                      {groupedMenuSections.map((group) => (
                        <div key={group.id}>
                          <div className="flex items-baseline justify-between gap-4 pb-3 mb-5 border-b border-stone-300/70">
                            <div className="border-l-4 border-[#9E221D] pl-3">
                              <h3 className="text-base sm:text-lg font-bold tracking-wide uppercase text-[#1C1917]">
                                {group.name}
                              </h3>
                              {group.description && (
                                <p className="text-xs text-stone-500 mt-0.5">{group.description}</p>
                              )}
                            </div>
                            <span className="text-xs font-mono text-stone-500 shrink-0">
                              {group.items.length} {group.items.length === 1 ? 'dish' : 'dishes'}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                            {group.items.map((item) => {
                              const defaultCartEntry = getDefaultCartItemForDish(item.id);
                              const hasCustomizations = item.customizations.length > 0;
                              const canOrder = item.isAvailable && restaurant.isAcceptingOrders;

                              return (
                                <article
                                  key={item.id}
                                  className="bg-white border border-stone-200 rounded-2xl p-3.5 flex flex-col justify-between shadow-xs hover:shadow-md hover:border-stone-300 transition-all duration-200"
                                >
                                  <div>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedDish(item)}
                                      className="relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-stone-100 block group"
                                    >
                                      <DishImage
                                        src={item.imageUrl}
                                        alt={item.name}
                                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                                      />
                                      {!item.isAvailable && (
                                        <span className="absolute inset-0 bg-black/55 text-white text-xs font-semibold uppercase tracking-wider flex items-center justify-center">
                                          Currently Sold Out
                                        </span>
                                      )}
                                    </button>

                                    <div className="mt-3.5 px-0.5">
                                      <div className="flex items-start gap-2">
                                        <span
                                          aria-label={item.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
                                          className={`mt-1 inline-flex items-center justify-center w-3.5 h-3.5 border rounded-[2px] shrink-0 ${
                                            item.isVeg ? 'border-emerald-700' : 'border-[#9E221D]'
                                          }`}
                                        >
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full ${
                                              item.isVeg ? 'bg-emerald-700' : 'bg-[#9E221D]'
                                            }`}
                                          />
                                        </span>
                                        <h4 className="text-sm font-semibold text-[#1C1917] leading-snug">
                                          {item.name}
                                        </h4>
                                      </div>

                                      <p className="text-xs text-stone-500 leading-relaxed mt-1.5 line-clamp-2">
                                        {item.description}
                                      </p>

                                      <div className="mt-2 flex items-center gap-2 text-[11px] text-stone-400">
                                        <span>{item.spiceLevel}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>{item.preparationTimeMins} min</span>
                                        {hasCustomizations && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <button
                                              type="button"
                                              onClick={() => setSelectedDish(item)}
                                              className="inline-flex items-center gap-1 text-[#9E221D] font-medium hover:underline"
                                            >
                                              <SlidersHorizontal className="w-3 h-3" />
                                              Customize
                                            </button>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between gap-2 px-0.5">
                                    <span className="font-mono tabular-nums text-base font-bold text-[#1C1917]">
                                      ₹{item.price}.00
                                    </span>

                                    {!canOrder ? (
                                      <span className="text-[11px] font-medium text-stone-400">
                                        {!item.isAvailable ? 'Unavailable' : 'Paused'}
                                      </span>
                                    ) : defaultCartEntry ? (
                                      <div className="inline-flex items-center border border-[#9E221D] rounded-lg bg-[#9E221D]/5 overflow-hidden">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateCartQuantity(defaultCartEntry.cartKey, -1)
                                          }
                                          aria-label={`Decrease quantity of ${item.name}`}
                                          className="w-8 h-8 flex items-center justify-center text-[#9E221D] hover:bg-[#9E221D]/15 transition-colors"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <span className="w-7 text-center font-mono text-xs font-bold text-[#9E221D] tabular-nums">
                                          {defaultCartEntry.quantity}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateCartQuantity(defaultCartEntry.cartKey, 1)
                                          }
                                          aria-label={`Increase quantity of ${item.name}`}
                                          className="w-8 h-8 flex items-center justify-center text-[#9E221D] hover:bg-[#9E221D]/15 transition-colors"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => quickAddDish(item, false)}
                                        className="px-4 py-1.5 text-xs font-semibold rounded-lg border border-[#9E221D] text-[#9E221D] hover:bg-[#9E221D] hover:text-white transition-colors whitespace-nowrap"
                                      >
                                        + Add
                                      </button>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <>
            {/* HERO SECTION — Ornate Golden-Ochre & Cobalt Arabian Patterned Dome Atmosphere */}
            <section className="relative overflow-hidden border-b border-white/10 bg-[#141009]">
              <div className="absolute inset-0">
                {/* Warm amber-gold dome radiance transitioning to cobalt arch rim */}
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_54%_10%,#A67B28_0%,#5C3E12_36%,#1A2744_72%,#0E0C0A_100%)] opacity-85" />
                <DishImage
                  src={HERO_BANNER_IMAGE}
                  alt="Mehfil Arabic Dining Room"
                  className="w-full h-full object-cover opacity-20 mix-blend-luminosity"
                />
                {/* Ornate Arabian Dome Scalloped Medallion & Cobalt Rim SVG */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 1440 760"
                  preserveAspectRatio="xMidYMin slice"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  <defs>
                    <pattern
                      id="arabian-dome-petals"
                      width="88"
                      height="112"
                      patternUnits="userSpaceOnUse"
                    >
                      {/* Golden ochre scalloped petal tiles with deep indigo/crimson arabesque core */}
                      <path
                        d="M44 2 C66 24 84 44 84 68 C84 92 66 108 44 110 C22 108 4 92 4 68 C4 44 22 24 44 2 Z"
                        fill="#7B5616"
                        fillOpacity="0.46"
                        stroke="#E0B654"
                        strokeWidth="1.2"
                      />
                      <path
                        d="M44 14 C60 32 74 48 74 68 C74 86 60 98 44 100 C28 98 14 86 14 68 C14 48 28 32 44 14 Z"
                        fill="#141826"
                        fillOpacity="0.72"
                        stroke="#C89B3C"
                        strokeWidth="0.9"
                      />
                      <path
                        d="M44 26 L56 48 L66 68 L52 84 L44 92 L36 84 L22 68 L32 48 Z"
                        fill="#8E261C"
                        fillOpacity="0.48"
                        stroke="#E9C670"
                        strokeWidth="0.75"
                      />
                      <circle cx="44" cy="62" r="9" fill="#C89B3C" fillOpacity="0.42" stroke="#F4D78B" strokeWidth="0.7" />
                      <circle cx="44" cy="62" r="3" fill="#F6DF9D" fillOpacity="0.75" />
                      {/* Interlocking half-petals at edges */}
                      <path
                        d="M0 56 C12 44 12 20 0 8 M88 56 C76 44 76 20 88 8"
                        fill="none"
                        stroke="#DFB654"
                        strokeWidth="0.85"
                        strokeOpacity="0.65"
                      />
                    </pattern>
                    <radialGradient id="dome-apex" cx="54%" cy="6%" r="65%">
                      <stop offset="0%" stopColor="#F5CC6A" stopOpacity="0.34" />
                      <stop offset="48%" stopColor="#A6741D" stopOpacity="0.12" />
                      <stop offset="85%" stopColor="#122B63" stopOpacity="0.45" />
                      <stop offset="100%" stopColor="#0C0A08" stopOpacity="0.92" />
                    </radialGradient>
                    <radialGradient id="lantern-glow" cx="56%" cy="56%" r="28%">
                      <stop offset="0%" stopColor="#F3CE68" stopOpacity="0.32" />
                      <stop offset="55%" stopColor="#B88622" stopOpacity="0.1" />
                      <stop offset="100%" stopColor="#000000" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  <rect width="1440" height="760" fill="url(#arabian-dome-petals)" opacity="0.82" />
                  {/* Concentric Arabian dome arches & cobalt-blue frieze band */}
                  <g fill="none" strokeLinecap="round">
                    <circle cx="780" cy="40" r="190" stroke="#E2B95A" strokeWidth="1.2" strokeOpacity="0.35" />
                    <circle cx="780" cy="40" r="360" stroke="#E2B95A" strokeWidth="1.4" strokeOpacity="0.32" />
                    <circle cx="780" cy="40" r="545" stroke="#1E4A9E" strokeWidth="16" strokeOpacity="0.42" />
                    <circle cx="780" cy="40" r="545" stroke="#E6C26B" strokeWidth="1.5" strokeOpacity="0.55" />
                    <circle cx="780" cy="40" r="566" stroke="#C8A46B" strokeWidth="1" strokeOpacity="0.4" />
                    <circle cx="780" cy="40" r="690" stroke="#183878" strokeWidth="20" strokeOpacity="0.48" />
                    <circle cx="780" cy="40" r="690" stroke="#D9B155" strokeWidth="1.2" strokeOpacity="0.42" />
                  </g>
                  {/* Subtle glowing hanging Arabian lantern silhouette in center-right */}
                  <rect width="1440" height="760" fill="url(#dome-apex)" />
                  <rect width="1440" height="760" fill="url(#lantern-glow)" />
                </svg>
                {/* Editorial left-to-right readability vignette */}
                <div className="absolute inset-0 bg-gradient-to-r from-[#0F0D0B]/95 via-[#0F0D0B]/65 to-[#0F0D0B]/25" />
                <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#11100E] to-transparent" />
              </div>

              <div className="relative max-w-6xl mx-auto px-6 py-20 lg:py-28">
                <div className="max-w-2xl">
                  <p className="inline-flex items-center gap-3 text-xs font-medium tracking-[0.22em] uppercase text-[#E2BC6B] mb-5">
                    <span className="w-8 h-px bg-[#E2BC6B]" aria-hidden="true" />
                    <span>Anantapur&apos;s Home of Mandi</span>
                  </p>
                  <h1 className="font-['Cormorant_Garamond'] text-5xl sm:text-6xl lg:text-7xl font-semibold text-[#FAF6EF] leading-[1.02] tracking-tight drop-shadow-sm">
                    The True Taste of Arabia in Anantapur
                  </h1>
                  <p className="text-base sm:text-lg text-stone-200 leading-relaxed mt-6 max-w-xl">
                    {restaurant.description}
                  </p>

                  <div className="mt-9 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={openMenuTab}
                      className="px-7 py-3.5 bg-[#9E221D] hover:bg-[#841B17] text-white text-xs font-semibold tracking-[0.16em] uppercase rounded-full inline-flex items-center gap-2 transition-colors whitespace-nowrap shadow-lg shadow-black/30"
                    >
                      <span>Order Online</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollToSection('reservations')}
                      className="px-7 py-3.5 bg-[#16130E]/75 hover:bg-[#221D15] text-[#FAF6EF] border border-[#C8A46B]/60 text-xs font-semibold tracking-[0.16em] uppercase rounded-full inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <span>Reserve Seating</span>
                      <Calendar className="w-3.5 h-3.5 text-[#E2BC6B]" />
                    </button>
                  </div>

                  <div className="mt-12 pt-6 border-t border-white/15 flex flex-wrap items-center justify-between gap-4 text-xs text-stone-300">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Star className="w-3.5 h-3.5 text-[#E2BC6B] fill-[#E2BC6B]" />
                        <strong className="text-[#FAF6EF]">4.4</strong> on Zomato
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">₹200–1,200 per person</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Open till {restaurant.closingTime === '22:30' ? '10:30 pm' : restaurant.closingTime}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => scrollToSection('experience')}
                  className="hidden lg:inline-flex items-center gap-1.5 absolute right-6 bottom-8 text-[11px] font-medium tracking-[0.22em] uppercase text-stone-300 hover:text-[#E2BC6B] transition-colors"
                >
                  <span>Scroll to Explore</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>

            {/* 01. THE MEHFIL EXPERIENCE — Asymmetric 3-Card Culinary Collage */}
            <section id="experience" className="bg-[#11100E] border-b border-white/10 py-20">
              <div className="max-w-6xl mx-auto px-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
                  <div>
                    <p className="text-xs font-medium tracking-[0.18em] uppercase text-[#C8A46B] mb-2">
                      01. The Mehfil Experience
                    </p>
                    <h2 className="font-['Cormorant_Garamond'] text-4xl sm:text-5xl font-semibold text-[#FAF6EF] leading-tight">
                      Made for the art of gathering.
                    </h2>
                  </div>
                  <p className="text-sm text-stone-400 max-w-sm leading-relaxed">
                    From the first saffron note to the last sweet spoonful, every plate is a warm
                    invitation to stay a little longer.
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                  {/* Large Signature Left Card: Royal Mutton Mandi */}
                  {featuredMandi && (
                    <div className="lg:col-span-7 relative rounded-xl overflow-hidden border border-white/10 bg-[#1A1714] min-h-[380px] flex flex-col justify-end group">
                      <DishImage
                        src={featuredMandi.imageUrl}
                        alt={featuredMandi.name}
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
                      <div className="relative p-7">
                        <p className="text-xs font-medium text-[#C8A46B] mb-1">
                          Signature platter
                        </p>
                        <h3 className="font-['Cormorant_Garamond'] text-3xl sm:text-4xl font-semibold text-white">
                          {featuredMandi.name}
                        </h3>
                        <p className="text-sm text-stone-300 mt-1.5 max-w-md">
                          {featuredMandi.description}
                        </p>
                        <div className="mt-5 flex items-center gap-4">
                          <span className="font-mono tabular-nums text-lg font-semibold text-white">
                            ₹{featuredMandi.price}
                          </span>
                          <button
                            type="button"
                            onClick={() => quickAddDish(featuredMandi)}
                            className="px-4 py-2 bg-[#9E221D] hover:bg-[#841B17] text-white text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors"
                          >
                            <span>Add to basket</span>
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Right Stacked Pair: Chicken Tikka + Warm Kunafa */}
                  <div className="lg:col-span-5 flex flex-col gap-6">
                    {[featuredTikka, featuredKunafa]
                      .filter((d): d is FoodItem => Boolean(d))
                      .map((dish, idx) => (
                        <div
                          key={dish.id}
                          className="relative flex-1 rounded-xl overflow-hidden border border-white/10 bg-[#1A1714] min-h-[180px] flex flex-col justify-end group"
                        >
                          <DishImage
                            src={dish.imageUrl}
                            alt={dish.name}
                            className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
                          <div className="relative p-6 flex items-end justify-between gap-4">
                            <div>
                              <p className="text-[11px] font-medium tracking-widest uppercase text-[#C8A46B]">
                                {idx === 0 ? 'From the Grill' : 'End on a Sweet Note'}
                              </p>
                              <h3 className="font-['Cormorant_Garamond'] text-2xl font-semibold text-white mt-0.5">
                                {dish.name}
                              </h3>
                              <p className="font-mono tabular-nums text-sm font-semibold text-stone-200 mt-1">
                                ₹{dish.price}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => quickAddDish(dish)}
                              aria-label={`Add ${dish.name} to basket`}
                              className="w-10 h-10 rounded-full bg-white/15 hover:bg-[#9E221D] text-white border border-white/25 flex items-center justify-center transition-colors shrink-0"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </section>

            {/* RESERVATIONS SECTION (Warm Cream Canvas) */}
            <section id="reservations" className="bg-[#F6F2EA] text-[#1C1917] py-20">
              <div className="max-w-6xl mx-auto px-6 space-y-20">
                {/* Table / Floor Reservation */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                  <div className="lg:col-span-5">
                    <p className="text-xs font-medium tracking-[0.18em] uppercase text-[#9E221D] mb-2">
                      Reservations
                    </p>
                    <h2 className="font-['Cormorant_Garamond'] text-4xl font-semibold text-[#1C1917]">
                      Reserve your preferred seating.
                    </h2>
                    <p className="text-sm text-stone-600 mt-3 leading-relaxed">
                      We call to confirm every request. Choose between traditional Majlis floor
                      seating or standard dining tables.
                    </p>

                    <div className="mt-6 space-y-3 text-sm text-stone-700">
                      <p className="flex items-center gap-2.5 font-mono">
                        <Phone className="w-4 h-4 text-[#9E221D]" />
                        {restaurant.phone}
                      </p>
                      <p className="flex items-center gap-2.5">
                        <Clock className="w-4 h-4 text-[#9E221D]" />
                        Every day, 11:00 am – 10:30 pm
                      </p>
                    </div>
                  </div>

                  <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl p-6 sm:p-8">
                    {resSent ? (
                      <div className="py-8 text-center">
                        <h3 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-[#1C1917]">
                          Reservation Requested
                        </h3>
                        <p className="text-sm text-stone-600 mt-2 mb-5">
                          Our team at Mehfil Anantapur has received your {resSeating} seating request
                          and will confirm by phone shortly.
                        </p>
                        <button
                          type="button"
                          onClick={() => setResSent(false)}
                          className="text-xs font-semibold uppercase tracking-wider text-[#9E221D] underline"
                        >
                          Make another reservation
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={(e) => void handleReservationSubmit(e)} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                              Name
                            </label>
                            <input
                              type="text"
                              required
                              value={resName}
                              onChange={(e) => setResName(e.target.value)}
                              placeholder="Your full name"
                              className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                              Phone
                            </label>
                            <input
                              type="tel"
                              required
                              value={resPhone}
                              onChange={(e) => setResPhone(e.target.value)}
                              placeholder="098853 36700"
                              className="w-full px-3.5 py-2.5 text-sm font-mono border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                              Date
                            </label>
                            <input
                              type="date"
                              required
                              value={resDate}
                              onChange={(e) => setResDate(e.target.value)}
                              className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                              Time
                            </label>
                            <select
                              value={resTime}
                              onChange={(e) => setResTime(e.target.value)}
                              className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg bg-white focus:outline-none focus:border-[#9E221D]"
                            >
                              {['12:30', '13:30', '19:00', '19:30', '20:30', '21:30'].map((t) => (
                                <option key={t} value={t}>
                                  {t}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                              Guests
                            </label>
                            <select
                              value={resGuests}
                              onChange={(e) => setResGuests(e.target.value)}
                              className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg bg-white focus:outline-none focus:border-[#9E221D]"
                            >
                              {['2', '4', '6', '8', '12', '20'].map((g) => (
                                <option key={g} value={g}>
                                  {g} guests
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                              Seating Preference
                            </label>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => setResSeating('floor')}
                                className={`py-2.5 text-xs font-semibold uppercase tracking-wider rounded-lg border transition-colors ${
                                  resSeating === 'floor'
                                    ? 'bg-[#9E221D] text-white border-[#9E221D]'
                                    : 'bg-white text-stone-700 border-stone-300'
                                }`}
                              >
                                Floor
                              </button>
                              <button
                                type="button"
                                onClick={() => setResSeating('table')}
                                className={`py-2.5 text-xs font-semibold uppercase tracking-wider rounded-lg border transition-colors ${
                                  resSeating === 'table'
                                    ? 'bg-[#9E221D] text-white border-[#9E221D]'
                                    : 'bg-white text-stone-700 border-stone-300'
                                }`}
                              >
                                Table
                              </button>
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-stone-500 mb-1">
                            Anything we should know? (Optional)
                          </label>
                          <input
                            type="text"
                            value={resNotes}
                            onChange={(e) => setResNotes(e.target.value)}
                            placeholder="Birthday, accessibility, favourite corner..."
                            className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg focus:outline-none focus:border-[#9E221D]"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={resBusy}
                          className="w-full py-3 bg-[#9E221D] hover:bg-[#841B17] text-white text-xs font-semibold tracking-wider uppercase rounded-lg transition-colors"
                        >
                          {resBusy ? 'Submitting...' : 'Request this table'}
                        </button>
                        <p className="text-[11px] text-center text-stone-500">
                          No payment required. Your table is confirmed by phone.
                        </p>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Dark Obsidian Footer Matching Video */}
      <footer className="bg-[#11100E] text-stone-300 border-t border-white/10">
        <div className="max-w-6xl mx-auto px-6 py-14 grid grid-cols-1 md:grid-cols-3 gap-10">
          <div>
            <p className="font-['Cormorant_Garamond'] text-3xl font-semibold text-[#FAF6EF]">
              {restaurant.name}
            </p>
            <p className="text-xs text-stone-400 mt-2 leading-relaxed max-w-xs">
              Authentic Arabian dining, generous hospitality and the warmth of a table shared.
            </p>
            <p className="font-mono text-sm text-[#FAF6EF] mt-4 inline-flex items-center gap-2">
              <Phone className="w-3.5 h-3.5 text-[#C8A46B]" />
              {restaurant.phone}
            </p>
          </div>

          <div className="space-y-3 text-sm">
            <p className="text-xs font-semibold tracking-widest uppercase text-[#C8A46B]">
              Find Us
            </p>
            <p className="flex items-start gap-2 text-stone-300">
              <MapPin className="w-4 h-4 text-[#C8A46B] mt-0.5 shrink-0" />
              <span>{restaurant.address}</span>
            </p>
            <p className="flex items-center gap-2 text-stone-400 text-xs">
              <Clock className="w-3.5 h-3.5 text-[#C8A46B]" />
              <span>Open daily · closes 10:30 pm</span>
            </p>
          </div>

          <div className="space-y-3 text-sm">
            <p className="text-xs font-semibold tracking-widest uppercase text-[#C8A46B]">
              What Guests Say
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <span>Swiggy</span>
                <span className="font-mono text-[#FAF6EF]">4.3 ★</span>
              </div>
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <span>Zomato</span>
                <span className="font-mono text-[#FAF6EF]">4.4 ★</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Justdial</span>
                <span className="font-mono text-[#FAF6EF]">4.0 ★</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-white/10">
          <div className="max-w-6xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] tracking-wider uppercase text-stone-400">
            <p>© {new Date().getFullYear()} Mehfil Arabic Restaurant · Anantapur</p>
            <span className="text-stone-500">Open daily · 11:00 am – 10:30 pm</span>
          </div>
        </div>
      </footer>

      <DishModal
        item={selectedDish}
        onClose={() => setSelectedDish(null)}
        onAdded={() => setBagOpen(true)}
      />

      <CartDrawer
        open={bagOpen}
        onClose={() => setBagOpen(false)}
        initialOrderType={preferredOrderType}
        onOrderConfirmed={(orderId) => {
          setHighlightedOrderId(orderId);
          setActiveTab('orders');
        }}
      />

      <CustomerAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}
