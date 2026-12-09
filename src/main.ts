import './style.css';
import { startGame } from './core/game';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing game container');
const game = startGame(app);
// Local browser QA uses the exact same world and event pipeline as a child's play session.
if (
  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
  new URLSearchParams(location.search).has('test')
) {
  Object.defineProperty(window, '__robi', { configurable: true, get: () => game.current?.world });
}
if (import.meta.hot) import.meta.hot.dispose(() => game.dispose());
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register('./sw.js')
      .catch((e) => console.warn('Offline play unavailable:', e));
  });
}
