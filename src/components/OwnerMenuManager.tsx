import { useState } from 'react';
import { Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { CURATED_DISH_IMAGES } from '../data/defaultCatalog';
import { useStore } from '../context/StoreContext';
import {
  removeCategory,
  removeFoodItem,
  sanitizeId,
  saveCategory,
  saveFoodItem,
  toggleFoodAvailability,
  uploadDishImage,
} from '../services/firestoreService';
import {
  CustomizationGroup,
  DEFAULT_RESTAURANT_ID,
  FoodItem,
  MenuCategory,
  SpiceLevel,
} from '../types/mehfil';
import { DishImage } from './DishImage';

interface OwnerMenuManagerProps {
  ownerToken: string;
}

export function OwnerMenuManager({ ownerToken }: OwnerMenuManagerProps) {
  const { categories, foodItems } = useStore();

  const [editingItem, setEditingItem] = useState<FoodItem | null>(null);
  const [showItemForm, setShowItemForm] = useState(false);

  const [itemName, setItemName] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [itemPrice, setItemPrice] = useState('320');
  const [itemImageUrl, setItemImageUrl] = useState(CURATED_DISH_IMAGES[0].url);
  const [itemIsVeg, setItemIsVeg] = useState(false);
  const [itemSpice, setItemSpice] = useState<SpiceLevel>('Medium');
  const [itemPrepMins, setItemPrepMins] = useState('20');
  const [itemAvailable, setItemAvailable] = useState(true);
  const [itemCustomizations, setItemCustomizations] = useState<CustomizationGroup[]>([]);
  const [uploading, setUploading] = useState(false);
  const [savingItem, setSavingItem] = useState(false);
  const [formError, setFormError] = useState('');

  // Category state
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catOrder, setCatOrder] = useState('6');
  const [savingCat, setSavingCat] = useState(false);

  const openNewItemForm = () => {
    setEditingItem(null);
    setItemName('');
    setItemCategoryId(categories[0]?.id || 'cat_biryanis');
    setItemDescription('');
    setItemPrice('320');
    setItemImageUrl(CURATED_DISH_IMAGES[0].url);
    setItemIsVeg(false);
    setItemSpice('Medium');
    setItemPrepMins('20');
    setItemAvailable(true);
    setItemCustomizations([]);
    setFormError('');
    setShowItemForm(true);
  };

  const openEditItemForm = (item: FoodItem) => {
    setEditingItem(item);
    setItemName(item.name);
    setItemCategoryId(item.categoryId);
    setItemDescription(item.description);
    setItemPrice(String(item.price));
    setItemImageUrl(item.imageUrl);
    setItemIsVeg(item.isVeg);
    setItemSpice(item.spiceLevel);
    setItemPrepMins(String(item.preparationTimeMins || 20));
    setItemAvailable(item.isAvailable);
    setItemCustomizations(item.customizations || []);
    setFormError('');
    setShowItemForm(true);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFormError('');
    try {
      const url = await uploadDishImage(file, ownerToken);
      setItemImageUrl(url);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to upload image.');
    } finally {
      setUploading(false);
    }
  };

  const addCustomizationGroup = () => {
    setItemCustomizations((prev) => [
      ...prev,
      {
        name: 'Portion Size',
        options: [
          { label: 'Regular', priceDelta: 0 },
          { label: 'Large', priceDelta: 120 },
        ],
      },
    ]);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const parsedPrice = Number(itemPrice);
    if (!itemName.trim() || Number.isNaN(parsedPrice) || parsedPrice < 0) {
      setFormError('Please provide a valid dish name and price.');
      return;
    }

    const catObj = categories.find((c) => c.id === itemCategoryId);
    const id = editingItem
      ? editingItem.id
      : `item_${sanitizeId(itemName.toLowerCase()).slice(0, 40)}_${Date.now().toString().slice(-4)}`;

    setSavingItem(true);
    try {
      await saveFoodItem(
        {
          id,
          restaurantId: DEFAULT_RESTAURANT_ID,
          categoryId: itemCategoryId || categories[0]?.id || 'cat_biryanis',
          categoryName: catObj?.name || 'Specials',
          name: itemName.trim(),
          description: itemDescription.trim(),
          price: parsedPrice,
          imageUrl: itemImageUrl.trim(),
          isVeg: itemIsVeg,
          spiceLevel: itemSpice,
          isAvailable: itemAvailable,
          isFeatured: true,
          preparationTimeMins: Number(itemPrepMins) || 20,
          customizations: itemCustomizations.filter((g) => g.name.trim() && g.options.length > 0),
        },
        !editingItem,
      );
      setShowItemForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save dish.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setSavingCat(true);
    try {
      const id = `cat_${sanitizeId(catName.toLowerCase()).slice(0, 35)}_${Date.now().toString().slice(-3)}`;
      const payload: Omit<MenuCategory, 'createdAt' | 'updatedAt'> = {
        id,
        restaurantId: DEFAULT_RESTAURANT_ID,
        name: catName.trim(),
        description: catDesc.trim(),
        sortOrder: Number(catOrder) || categories.length + 1,
        isActive: true,
      };
      await saveCategory(payload, true);
      setCatName('');
      setCatDesc('');
    } finally {
      setSavingCat(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Categories Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-4">Menu Categories</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center justify-between gap-3 px-4 py-3 border border-slate-200 rounded-lg bg-slate-50/50"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 truncate">{cat.name}</p>
                <p className="text-xs text-slate-500 font-mono">Order #{cat.sortOrder}</p>
              </div>
              <button
                type="button"
                onClick={() => void removeCategory(cat.id)}
                aria-label={`Delete category ${cat.name}`}
                className="text-slate-400 hover:text-red-600 p-1"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => void handleCreateCategory(e)}
          className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-200"
        >
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="New category name"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <input
            type="text"
            value={catDesc}
            onChange={(e) => setCatDesc(e.target.value)}
            placeholder="Short description"
            className="sm:col-span-2 px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <div className="flex gap-2">
            <input
              type="number"
              value={catOrder}
              onChange={(e) => setCatOrder(e.target.value)}
              className="w-16 px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              aria-label="Sort order"
            />
            <button
              type="submit"
              disabled={savingCat}
              className="flex-1 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 whitespace-nowrap"
            >
              Add Category
            </button>
          </div>
        </form>
      </div>

      {/* Food Items Section */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Menu Dishes ({foodItems.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Changes reflect immediately on the Mehfil customer website.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewItemForm}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Food Item
          </button>
        </div>

        {showItemForm && (
          <form
            onSubmit={(e) => void handleSaveItem(e)}
            className="mb-8 p-6 bg-slate-50 border border-slate-200 rounded-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900">
                {editingItem ? `Edit Dish: ${editingItem.name}` : 'Create New Menu Item'}
              </h4>
              <button
                type="button"
                onClick={() => setShowItemForm(false)}
                className="text-xs text-slate-500 hover:text-slate-900 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Dish Name</label>
                <input
                  type="text"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                <select
                  value={itemCategoryId}
                  onChange={(e) => setItemCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Price (₹)</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
              <textarea
                rows={2}
                value={itemDescription}
                onChange={(e) => setItemDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Spice Level</label>
                <select
                  value={itemSpice}
                  onChange={(e) => setItemSpice(e.target.value as SpiceLevel)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  {(['Mild', 'Medium', 'Spicy', 'Extra Spicy'] as SpiceLevel[]).map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Prep Time (mins)
                </label>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={itemPrepMins}
                  onChange={(e) => setItemPrepMins(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemIsVeg}
                    onChange={(e) => setItemIsVeg(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Vegetarian Dish
                </label>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={itemAvailable}
                    onChange={(e) => setItemAvailable(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  In Stock / Available
                </label>
              </div>
            </div>

            {/* Image Upload & Curated Gallery */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Food Image URL or Upload
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={itemImageUrl}
                    onChange={(e) => setItemImageUrl(e.target.value)}
                    placeholder="/images/..."
                    className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                  <label className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    {uploading ? 'Uploading...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleImageUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Or Choose Mehfil Studio Photo
                </label>
                <select
                  value={itemImageUrl}
                  onChange={(e) => setItemImageUrl(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  {CURATED_DISH_IMAGES.map((img) => (
                    <option key={img.url + img.label} value={img.url}>
                      {img.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Customizations Builder */}
            <div className="pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-600">
                  Customization Groups ({itemCustomizations.length})
                </span>
                <button
                  type="button"
                  onClick={addCustomizationGroup}
                  className="text-xs font-medium text-amber-700 hover:underline"
                >
                  + Add Customization Group
                </button>
              </div>
              {itemCustomizations.map((grp, gIdx) => (
                <div key={gIdx} className="p-3 bg-white border border-slate-200 rounded-lg mb-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={grp.name}
                      onChange={(e) => {
                        const next = [...itemCustomizations];
                        next[gIdx] = { ...grp, name: e.target.value };
                        setItemCustomizations(next);
                      }}
                      placeholder="Group title (e.g. Portion)"
                      className="flex-1 px-2.5 py-1 text-xs border border-slate-200 rounded"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setItemCustomizations((prev) => prev.filter((_, idx) => idx !== gIdx))
                      }
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {grp.options.map((opt, oIdx) => (
                      <div key={oIdx} className="flex gap-1.5">
                        <input
                          type="text"
                          value={opt.label}
                          onChange={(e) => {
                            const next = [...itemCustomizations];
                            const opts = [...grp.options];
                            opts[oIdx] = { ...opt, label: e.target.value };
                            next[gIdx] = { ...grp, options: opts };
                            setItemCustomizations(next);
                          }}
                          placeholder="Option label"
                          className="flex-1 px-2 py-1 text-xs border border-slate-200 rounded"
                        />
                        <input
                          type="number"
                          value={opt.priceDelta}
                          onChange={(e) => {
                            const next = [...itemCustomizations];
                            const opts = [...grp.options];
                            opts[oIdx] = { ...opt, priceDelta: Number(e.target.value) || 0 };
                            next[gIdx] = { ...grp, options: opts };
                            setItemCustomizations(next);
                          }}
                          placeholder="+₹"
                          className="w-20 px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {formError && <p className="text-xs text-red-700">{formError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingItem}
                className="px-5 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60"
              >
                {savingItem ? 'Saving Dish...' : editingItem ? 'Update Food Item' : 'Publish Food Item'}
              </button>
            </div>
          </form>
        )}

        {/* Dense Table of Food Items */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 pr-4">Dish</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Price</th>
                <th className="py-3 px-4">Availability</th>
                <th className="py-3 pl-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {foodItems.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-md overflow-hidden border border-slate-200 shrink-0">
                        <DishImage
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div>
                        <p className="font-medium text-slate-900">{item.name}</p>
                        <p className="text-xs text-slate-500">
                          {item.isVeg ? 'Veg' : 'Non-Veg'} · {item.spiceLevel}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-600">{item.categoryName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                    ₹{item.price}
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => void toggleFoodAvailability(item.id, !item.isAvailable)}
                      className={`text-xs font-medium px-2.5 py-1 rounded border transition-colors ${
                        item.isAvailable
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      {item.isAvailable ? 'Available' : 'Sold Out'}
                    </button>
                  </td>
                  <td className="py-3 pl-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditItemForm(item)}
                        aria-label={`Edit ${item.name}`}
                        className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-md"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeFoodItem(item.id)}
                        aria-label={`Delete ${item.name}`}
                        className="p-1.5 text-slate-500 hover:text-red-700 border border-slate-200 rounded-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
