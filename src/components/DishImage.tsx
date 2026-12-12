import { useState } from 'react';
import { Utensils } from 'lucide-react';

interface DishImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export function DishImage({ src, alt, className = '' }: DishImageProps) {
  const [failed, setFailed] = useState(false);

  const normalizedSrc = src?.startsWith('/src/assets/images/')
    ? src.replace('/src/assets/images/', '/images/')
    : src;

  if (!normalizedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F3EFE8] to-[#E6DFD3] text-[#6B5B4B] p-4 text-center ${className}`}
      >
        <Utensils className="w-6 h-6 mb-2 opacity-60" strokeWidth={1.5} />
        <span className="font-['Cormorant_Garamond'] text-sm font-semibold leading-snug line-clamp-2">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={normalizedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
