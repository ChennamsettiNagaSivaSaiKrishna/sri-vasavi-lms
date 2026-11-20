import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { UIProvider } from './context/UIContext.jsx';
import { UIConfigProvider } from './context/UIConfigContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';
import './styles/styles.css';
import './styles/theme.css';
import './styles/builder.css';
import './styles/motion.css';
import './styles/tailwind.css';
import './styles/mobile.css';
import './styles/badges.css';
import './styles/achbadges.css';
import './styles/outlineeditor.css';
import './styles/scholars.css';
import './styles/quizform.css';
import './styles/phonenav.css';
import './styles/today.css';
import './styles/quizpeople.css';
import './styles/qtypes.css';
import { loadAppFonts } from './utils/fonts.js';

loadAppFonts();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
      <UIProvider>
        <AuthProvider>
          <UIConfigProvider><App /></UIConfigProvider>
        </AuthProvider>
      </UIProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
);
