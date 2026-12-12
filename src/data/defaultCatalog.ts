import {
  Coupon,
  DEFAULT_RESTAURANT_ID,
  DeliveryPerson,
  FoodItem,
  MenuCategory,
  RestaurantConfig,
} from '../types/mehfil';

export const HERO_BANNER_IMAGE = '/images/hero_mehfil_feast_1796888162134.jpg';

export const CURATED_DISH_IMAGES = [
  { label: 'Royal Mutton Mandi', url: '/images/dish_dum_biryani_1796888160373.jpg' },
  { label: 'Chicken Tikka & Grills', url: '/images/dish_tandoori_platter_1796888160905.jpg' },
  { label: 'Warm Kunafa & Desserts', url: '/images/dish_gulab_jamun_1796888161257.jpg' },
  { label: 'Murgh Makhani Curry', url: '/images/dish_butter_chicken_1796888159444.jpg' },
  { label: 'Paneer Tikka Masala', url: '/images/dish_paneer_masala_1796888161772.jpg' },
  { label: 'Mehfil Royal Feast', url: '/images/hero_mehfil_feast_1796888162134.jpg' },
];

export const DEFAULT_RESTAURANT_CONFIG: RestaurantConfig = {
  id: DEFAULT_RESTAURANT_ID,
  name: 'Mehfil',
  tagline: 'Arabic Restaurant · Anantapur’s Home of Mandi',
  description:
    'A grand Arabian dining room for slow afternoons, generous platters and evenings worth gathering for.',
  phone: '098853 36700',
  email: 'kitchen@mehfilanantapur.com',
  address: 'MDR77, Subash Road, beside Lalithakala Parishath, Kamalanagar, Anantapur 515001',
  openingTime: '11:00',
  closingTime: '22:30',
  isAcceptingOrders: true,
  deliveryCharge: 40,
  freeDeliveryAbove: 700,
  taxPercent: 5,
  upiId: 'mehfilanantapur@upi',
};

export const DEFAULT_CATEGORIES: Omit<MenuCategory, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'cat_mandi',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'Arabian Mandi',
    description: 'Slow-cooked meat platters over fragrant saffron mandi rice, broth & salad.',
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'cat_grill',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'From the Grill',
    description: 'Charcoal-kissed tikkas, kebabs, and Arabian faham platters.',
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'cat_biryanis',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'Royal Biryanis',
    description: 'Aged basmati slow-steamed in sealed copper handis with saffron.',
    sortOrder: 3,
    isActive: true,
  },
  {
    id: 'cat_curries',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'Signature Curries',
    description: 'Rich slow-simmered gravies paired with fresh tandoori breads.',
    sortOrder: 4,
    isActive: true,
  },
  {
    id: 'cat_desserts',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'Sweets & Kunafa',
    description: 'Warm baked kunafa, saffron gulab jamun, and pistachio delights.',
    sortOrder: 5,
    isActive: true,
  },
];

export const DEFAULT_FOOD_ITEMS: Omit<FoodItem, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'item_royal_mutton_mandi',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_mandi',
    categoryName: 'Arabian Mandi',
    name: 'Royal Mutton Mandi',
    description:
      'Slow-cooked mutton, fragrant rice, mandi broth & salad.',
    price: 680,
    imageUrl: '/images/dish_dum_biryani_1796888160373.jpg',
    isVeg: false,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: true,
    preparationTimeMins: 25,
    customizations: [
      {
        name: 'Platter Size',
        required: true,
        options: [
          { label: 'Single Platter (1 Pc Mutton)', priceDelta: 0 },
          { label: 'Jumbo Majlis Platter (Serves 3)', priceDelta: 620 },
        ],
      },
      {
        name: 'Add-ons',
        options: [
          { label: 'Standard Mandi Broth & Tomato Chutney', priceDelta: 0 },
          { label: 'Extra Roasted Dry Fruits & Ghee', priceDelta: 65 },
        ],
      },
    ],
  },
  {
    id: 'item_chicken_tikka',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_grill',
    categoryName: 'From the Grill',
    name: 'Chicken Tikka',
    description:
      'Char-grilled boneless chicken skewers marinated in Arabian spices, garlic yogurt, and served with mint chutney.',
    price: 350,
    imageUrl: '/images/dish_tandoori_platter_1796888160905.jpg',
    isVeg: false,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: true,
    preparationTimeMins: 20,
    customizations: [
      {
        name: 'Portion',
        required: true,
        options: [
          { label: 'Half Plate (6 Pcs)', priceDelta: 0 },
          { label: 'Full Family Platter (12 Pcs)', priceDelta: 290 },
        ],
      },
    ],
  },
  {
    id: 'item_warm_kunafa',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_desserts',
    categoryName: 'Sweets & Kunafa',
    name: 'Warm Kunafa',
    description:
      'Crisp golden kataifi pastry layered over sweet melting cream cheese, rosewater syrup, and crushed pistachios.',
    price: 280,
    imageUrl: '/images/dish_gulab_jamun_1796888161257.jpg',
    isVeg: true,
    spiceLevel: 'Mild',
    isAvailable: true,
    isFeatured: true,
    preparationTimeMins: 15,
    customizations: [
      {
        name: 'Topping',
        options: [
          { label: 'Classic Pistachio & Rose Syrup', priceDelta: 0 },
          { label: 'Double Cream & Nutella Drizzle', priceDelta: 60 },
        ],
      },
    ],
  },
  {
    id: 'item_mehfil_chicken_mandi',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_mandi',
    categoryName: 'Arabian Mandi',
    name: 'Al-Faham Chicken Mandi',
    description:
      'Smoky Arabian charcoal-grilled chicken served over spiced saffron mandi rice with garlic toum, broth, and salad.',
    price: 520,
    imageUrl: '/images/dish_dum_biryani_1796888160373.jpg',
    isVeg: false,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 25,
    customizations: [
      {
        name: 'Platter Size',
        options: [
          { label: 'Half Bird Platter', priceDelta: 0 },
          { label: 'Full Bird Family Platter', priceDelta: 420 },
        ],
      },
    ],
  },
  {
    id: 'item_hyderabadi_chicken_biryani',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_biryanis',
    categoryName: 'Royal Biryanis',
    name: 'Hyderabadi Chicken Dum Biryani',
    description:
      'Long-grain basmati layered with marinated chicken, saffron milk, fried onions, and mint with salan and raita.',
    price: 360,
    imageUrl: '/images/dish_dum_biryani_1796888160373.jpg',
    isVeg: false,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 25,
    customizations: [
      {
        name: 'Portion Size',
        options: [
          { label: 'Single Handi', priceDelta: 0 },
          { label: 'Family Handi (Serves 3)', priceDelta: 460 },
        ],
      },
    ],
  },
  {
    id: 'item_murgh_makhani',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_curries',
    categoryName: 'Signature Curries',
    name: 'Old Delhi Murgh Makhani',
    description:
      'Charcoal-roasted chicken simmered in velvety tomato, cultured butter, and roasted fenugreek gravy.',
    price: 380,
    imageUrl: '/images/dish_butter_chicken_1796888159444.jpg',
    isVeg: false,
    spiceLevel: 'Mild',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 20,
    customizations: [
      {
        name: 'Bread Pairing',
        options: [
          { label: 'Curry Only', priceDelta: 0 },
          { label: 'With 2 Garlic Butter Naan', priceDelta: 120 },
        ],
      },
    ],
  },
  {
    id: 'item_paneer_tikka_masala',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_curries',
    categoryName: 'Signature Curries',
    name: 'Charred Paneer Tikka Masala',
    description:
      'Fresh cottage cheese cubes seared in the clay oven and folded into a rich roasted cashew tomato masala.',
    price: 330,
    imageUrl: '/images/dish_paneer_masala_1796888161772.jpg',
    isVeg: true,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 18,
    customizations: [
      {
        name: 'Spice Preference',
        options: [
          { label: 'Balanced House Masala', priceDelta: 0 },
          { label: 'Extra Green Chili Tadka', priceDelta: 15 },
        ],
      },
    ],
  },
  {
    id: 'item_saffron_gulab_jamun',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_desserts',
    categoryName: 'Sweets & Kunafa',
    name: 'Warm Saffron Gulab Jamun',
    description:
      'Hand-rolled khoya dumplings steeped in warm cardamom, saffron, and rosewater syrup with toasted pistachios.',
    price: 160,
    imageUrl: '/images/dish_gulab_jamun_1796888161257.jpg',
    isVeg: true,
    spiceLevel: 'Mild',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 10,
    customizations: [],
  },
  {
    id: 'item_veg_paneer_mandi',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_mandi',
    categoryName: 'Arabian Mandi',
    name: 'Shahi Paneer & Roasted Nut Mandi',
    description:
      'Char-grilled paneer tikka layered over saffron-infused Arabian mandi rice with caramelized onions, cashews, and tomato dakos.',
    price: 440,
    imageUrl: '/images/dish_paneer_masala_1796888161772.jpg',
    isVeg: true,
    spiceLevel: 'Mild',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 22,
    customizations: [
      {
        name: 'Platter Size',
        options: [
          { label: 'Single Platter', priceDelta: 0 },
          { label: 'Family Platter (Serves 3)', priceDelta: 380 },
        ],
      },
    ],
  },
  {
    id: 'item_seekh_kebab_platter',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_grill',
    categoryName: 'From the Grill',
    name: 'Arabian Seekh Kebab Platter',
    description:
      'Hand-minced lamb and chicken seekh kebabs seared over glowing charcoal, served with garlic toum, pickled onions, and warm pita.',
    price: 420,
    imageUrl: '/images/dish_tandoori_platter_1796888160905.jpg',
    isVeg: false,
    spiceLevel: 'Spicy',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 20,
    customizations: [
      {
        name: 'Portion',
        options: [
          { label: 'Regular (6 Skewers)', priceDelta: 0 },
          { label: 'Majlis Grill Platter (12 Skewers)', priceDelta: 360 },
        ],
      },
    ],
  },
  {
    id: 'item_subz_zafrani_biryani',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_biryanis',
    categoryName: 'Royal Biryanis',
    name: 'Subz Zafrani Dum Biryani',
    description:
      'Fragrant basmati rice slow-cooked on dum with spiced paneer, seasonal vegetables, saffron milk, mirchi ka salan, and raita.',
    price: 290,
    imageUrl: '/images/dish_dum_biryani_1796888160373.jpg',
    isVeg: true,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 20,
    customizations: [],
  },
  {
    id: 'item_mutton_rogan_josh',
    restaurantId: DEFAULT_RESTAURANT_ID,
    categoryId: 'cat_curries',
    categoryName: 'Signature Curries',
    name: 'Slow-Braised Mutton Rogan Josh',
    description:
      'Tender bone-in mutton simmered with Kashmiri red chilies, roasted whole spices, and caramelized onion gravy.',
    price: 460,
    imageUrl: '/images/dish_butter_chicken_1796888159444.jpg',
    isVeg: false,
    spiceLevel: 'Medium',
    isAvailable: true,
    isFeatured: false,
    preparationTimeMins: 25,
    customizations: [
      {
        name: 'Bread Pairing',
        options: [
          { label: 'Curry Only', priceDelta: 0 },
          { label: 'With 2 Butter Tandoori Roti', priceDelta: 90 },
        ],
      },
    ],
  },
];

export const DEFAULT_COUPONS: Omit<Coupon, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'coupon_mehfil20',
    restaurantId: DEFAULT_RESTAURANT_ID,
    code: 'MEHFIL20',
    description: '20% off orders above ₹500 (up to ₹200 discount)',
    discountType: 'percent',
    discountValue: 20,
    minOrderAmount: 500,
    maxDiscount: 200,
    isActive: true,
  },
  {
    id: 'coupon_mandi100',
    restaurantId: DEFAULT_RESTAURANT_ID,
    code: 'MANDI100',
    description: 'Flat ₹100 off on Mandi & Platter orders ₹450+',
    discountType: 'flat',
    discountValue: 100,
    minOrderAmount: 450,
    maxDiscount: 100,
    isActive: true,
  },
];

export const DEFAULT_DELIVERY_PERSONS: Omit<DeliveryPerson, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'dp_arjun',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'Arjun Verma',
    phone: '+91 98491 44501',
    email: 'arjun.delivery@mehfilanantapur.com',
    uid: '',
    vehicleNumber: 'AP-02-EF-4821',
    isActive: true,
    isAvailable: true,
  },
  {
    id: 'dp_imran',
    restaurantId: DEFAULT_RESTAURANT_ID,
    name: 'Imran Qureshi',
    phone: '+91 98491 44502',
    email: 'imran.delivery@mehfilanantapur.com',
    uid: '',
    vehicleNumber: 'AP-02-GH-1904',
    isActive: true,
    isAvailable: true,
  },
];
