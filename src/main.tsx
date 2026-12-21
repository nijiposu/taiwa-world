import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

/**
 * LINE の中のブラウザでは、入室やマイクがうまく動かないことがある。
 * LINE は URL に openExternalBrowser=1 が付いていると Safari / Chrome で開き直してくれるので、付けて開き直す。
 */
function escapeLineBrowser(): boolean {
  try {
    if (!/ Line\//i.test(navigator.userAgent)) return false;
    const url = new URL(location.href);
    if (url.searchParams.has('openExternalBrowser')) return false;
    url.searchParams.set('openExternalBrowser', '1');
    location.replace(url.toString());
    return true;
  } catch {
    return false;
  }
}


if (!escapeLineBrowser()) createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
