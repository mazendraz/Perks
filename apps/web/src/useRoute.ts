import { useEffect, useState } from 'react';
import { applyUpdateOnNavigation } from './update-gate.js';
export function navigate(path: string) {
  if (applyUpdateOnNavigation(path)) return;
  history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}
/** For a page that only forwards: Back must not land on it and be forwarded again. */
export function replaceRoute(path: string) {
  history.replaceState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}
export function useRoute() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const fn = () => setPath(location.pathname);
    addEventListener('popstate', fn);
    return () => removeEventListener('popstate', fn);
  }, []);
  return path;
}
