import './compat.js';
import './validation.js';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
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
if (!window.__nuqtaUnsupported)
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
