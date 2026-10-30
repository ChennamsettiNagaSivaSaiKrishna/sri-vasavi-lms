// SheetJS is loaded on demand from the CDN (keeps it out of the main bundle).
let loading;
export function loadXLSX() {
  loading ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = () => res(window.XLSX); s.onerror = rej; document.head.appendChild(s);
  });
  return loading;
}
