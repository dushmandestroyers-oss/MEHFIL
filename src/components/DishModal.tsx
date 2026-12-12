import { useEffect, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { FoodItem } from '../types/mehfil';
import { DishImage } from './DishImage';

interface DishModalProps {
  item: FoodItem | null;
  onClose: () => void;
  onAdded?: () => void;
}

export function DishModal({ item, onClose, onAdded }: DishModalProps) {
  const { addToCart, restaurant } = useStore();
  const [selectedOptions, setSelectedOptions] = useState<Record<string, number>>({});
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (!item) return;
    const defaults: Record<string, number> = {};
    (item.customizations || []).forEach((group) => {
      if (group.options.length > 0) {
        defaults[group.name] = 0;
      }
    });
    setSelectedOptions(defaults);
    setQuantity(1);
  }, [item]);

  if (!item) return null;

  let customizationDelta = 0;
  const chosenLabels: string[] = [];
  (item.customizations || []).forEach((group) => {
    const idx = selectedOptions[group.name] ?? 0;
    const opt = group.options[idx];
    if (opt) {
      customizationDelta += opt.priceDelta;
      chosenLabels.push(`${group.name}: ${opt.label}`);
    }
  });

  const unitPrice = Math.max(0, item.price + customizationDelta);
  const lineTotal = unitPrice * quantity;
  const canOrder = item.isAvailable && restaurant.isAcceptingOrders;

  const handleAdd = () => {
    if (!canOrder) return;
    addToCart({
      itemId: item.id,
      name: item.name,
      price: item.price,
      customizationDelta,
      customizationSummary: chosenLabels.join(' · '),
      quantity,
      imageUrl: item.imageUrl,
      isVeg: item.isVeg,
    });
    onClose();
    onAdded?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-modal-title"
    >
      <div className="bg-white border border-stone-200 rounded-xl max-w-lg w-full overflow-hidden shadow-xl">
        <div className="relative aspect-[4/3] w-full bg-stone-100">
          <DishImage src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dish details"
            className="absolute top-3 right-3 w-9 h-9 rounded-lg bg-white/95 text-[#1C1917] flex items-center justify-center border border-stone-200 hover:bg-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 max-h-[60vh] overflow-y-auto">
          <div className="flex items-center gap-2 text-xs text-stone-500 mb-1.5">
            <span>{item.categoryName}</span>
            <span aria-hidden="true">·</span>
            <span>{item.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}</span>
            <span aria-hidden="true">·</span>
            <span>{item.spiceLevel}</span>
            <span aria-hidden="true">·</span>
            <span>{item.preparationTimeMins} min</span>
          </div>

          <div className="flex items-start justify-between gap-4">
            <h2
              id="dish-modal-title"
              className="font-['Cormorant_Garamond'] text-2xl font-semibold text-[#1C1917]"
            >
              {item.name}
            </h2>
            <span className="font-mono tabular-nums text-base font-semibold text-[#1C1917] shrink-0">
              ₹{item.price}
            </span>
          </div>

          <p className="text-sm text-stone-600 leading-relaxed mt-2">{item.description}</p>

          {(item.customizations || []).length > 0 && (
            <div className="mt-6 space-y-5 border-t border-stone-200 pt-5">
              {item.customizations.map((group) => (
                <div key={group.name}>
                  <p className="text-xs font-semibold uppercase tracking-wider text-stone-500 mb-2.5">
                    {group.name}
                  </p>
                  <div className="space-y-2">
                    {group.options.map((opt, idx) => {
                      const active = (selectedOptions[group.name] ?? 0) === idx;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() =>
                            setSelectedOptions((prev) => ({ ...prev, [group.name]: idx }))
                          }
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-sm transition-colors ${
                            active
                              ? 'border-[#B45309] bg-amber-50/50 text-[#1C1917] font-medium'
                              : 'border-stone-200 text-stone-700 hover:border-stone-300'
                          }`}
                        >
                          <span>{opt.label}</span>
                          <span className="font-mono tabular-nums text-xs text-stone-600">
                            {opt.priceDelta === 0
                              ? 'Included'
                              : opt.priceDelta > 0
                                ? `+₹${opt.priceDelta}`
                                : `-₹${Math.abs(opt.priceDelta)}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 bg-[#FAF9F6] border-t border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center border border-stone-300 rounded-lg bg-white">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="w-10 h-10 flex items-center justify-center text-stone-700 hover:bg-stone-100 rounded-l-lg transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-10 text-center font-mono tabular-nums text-sm font-semibold">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              aria-label="Increase quantity"
              className="w-10 h-10 flex items-center justify-center text-stone-700 hover:bg-stone-100 rounded-r-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!canOrder}
            onClick={handleAdd}
            className="flex-1 py-2.5 px-5 rounded-lg text-sm font-medium bg-[#1C1917] text-white hover:bg-stone-800 disabled:bg-stone-300 disabled:text-stone-600 transition-colors whitespace-nowrap"
          >
            {!restaurant.isAcceptingOrders
              ? 'Kitchen Currently Paused'
              : !item.isAvailable
                ? 'Sold Out'
                : `Add to Bag · ₹${lineTotal}`}
          </button>
        </div>
      </div>
    </div>
  );
}
