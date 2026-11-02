import { useEffect, useState } from 'react';

// True while the media query matches (e.g. useMedia('(max-width: 760px)') for phones); updates when the window is resized or rotated.
export default function useMedia(query) {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query), h = () => setOn(m.matches);
    h(); m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, [query]);
  return on;
}
