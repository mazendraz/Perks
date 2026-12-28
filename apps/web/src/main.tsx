import './compat.js';
import './validation.js';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './ErrorBoundary.js';
import './styles.css';
import './features.css';
import './design.css';
import './mobile.css';
import './polish.css';
import { installFormMessages } from './form-messages.js';
import { installDialogBehavior } from './dialog-behavior.js';
import { installDigitInput } from './digit-input.js';
installFormMessages();
installDialogBehavior();
installDigitInput();
/** A menu's QR opens the menu alone; every other address opens the app. */
const page = /^\/menu\/[a-f0-9]{32}\/?$/.test(location.pathname)
  ? import('./PublicMenuApp.js').then((m) => m.PublicMenuApp)
  : import('./App.js').then((m) => m.App);
if (!window.__nuqtaUnsupported)
  page.then(
    (Page) =>
      createRoot(document.getElementById('root')!).render(
        <React.StrictMode>
          <ErrorBoundary>
            <Page />
          </ErrorBoundary>
        </React.StrictMode>,
      ),
    () => {
      // A release changed under this page, or the network dropped: one reload, never a loop.
      // Past that, unsupported.js says the page is slow or offline.
      const flag = 'nuqta-entry-reload';
      try {
        if (Date.now() - Number(sessionStorage.getItem(flag) || 0) < 30_000) return;
        sessionStorage.setItem(flag, String(Date.now()));
      } catch {
        return;
      }
      location.reload();
    },
  );
