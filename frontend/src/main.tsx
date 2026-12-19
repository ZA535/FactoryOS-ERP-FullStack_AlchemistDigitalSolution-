import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'react-hot-toast';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './lib/auth';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './styles.css';

// Static hosts without rewrite rules (e.g. Render static sites) use hash URLs: /#/reports
const Router = import.meta.env.VITE_ROUTER === 'hash' ? HashRouter : BrowserRouter;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router>
      <AuthProvider>
        <App />
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 4000,
            style: { borderRadius: 3, fontFamily: 'var(--font-body)', fontSize: 14, color: '#1c2b36', border: '1px solid #d5dad8' },
            success: { iconTheme: { primary: '#1f8a4c', secondary: '#fff' } },
            error: { duration: 6000, iconTheme: { primary: '#c3352b', secondary: '#fff' } },
          }}
        />
      </AuthProvider>
    </Router>
  </StrictMode>,
);
