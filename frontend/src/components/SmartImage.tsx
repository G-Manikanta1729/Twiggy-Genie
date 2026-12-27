import { useState } from "react";

interface SmartImageProps {
  src: string;
  fallbackSrc: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
  hoverZoom?: boolean;
}

export function SmartImage({
  src,
  fallbackSrc,
  alt,
  className = "",
  imgClassName = "",
  eager = false,
  hoverZoom = false,
}: SmartImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  const activeSrc = failedSrc === src ? fallbackSrc : src;
  const isLoaded = loadedSrc === activeSrc || activeSrc === fallbackSrc;

  return (
    <div
      className={`relative overflow-hidden bg-surface-canvas ${className}`}
    >
      {!isLoaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-slate-200/70"
        />
      )}
      <img
        src={activeSrc}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        onLoad={() => setLoadedSrc(activeSrc)}
        onError={() => {
          if (activeSrc !== fallbackSrc) {
            setFailedSrc(src);
          }
        }}
        className={`h-full w-full object-cover transition duration-300 ${
          isLoaded ? "opacity-100" : "opacity-0"
        } ${hoverZoom ? "group-hover:scale-105" : ""} ${imgClassName}`}
      />
    </div>
  );
}
