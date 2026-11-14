// Google Fonts are added from script so they never block the first paint (a <link rel="stylesheet"> in index.html does).
// The page shows in the fallback font and swaps when the file arrives (display=swap).
const API = 'https://fonts.googleapis.com/css2?';
const APP = 'family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap';
// only the certificate designer and the certificate renderer use these
const CERT = 'family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,500;0,700;1,500&family=Cinzel:wght@500;700&family=Cormorant+Garamond:ital,wght@0,500;0,700;1,500&family=Great+Vibes&family=Dancing+Script:wght@500;700&family=Montserrat:wght@400;500;600;700&family=Lora:ital,wght@0,500;0,700;1,500&display=swap';

const loaded = new Map();
const add = (query) => {
  if (!loaded.has(query)) {
    loaded.set(query, new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = API + query;
      link.onload = link.onerror = () => resolve(); // offline or blocked: carry on with the fallback fonts
      document.head.appendChild(link);
    }));
  }
  return loaded.get(query);
};

export const loadAppFonts = () => add(APP);
export const loadCertFonts = () => add(CERT);
