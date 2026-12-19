import { useEffect, useRef } from "react";
import { attachAutoCoverFx } from "./auto-cover-fx";

export function AutoAnimatedCover({ src, alt = "", className = "" }) {
  const imgRef = useRef(null);

  useEffect(() => {
    let cleanup = () => {};
    if (imgRef.current) {
      attachAutoCoverFx(imgRef.current).then((fn) => {
        cleanup = fn;
      });
    }
    return () => cleanup();
  }, [src]);

  return (
    <div className={className}>
      <img ref={imgRef} src={src} alt={alt} crossOrigin="anonymous" />
    </div>
  );
}
