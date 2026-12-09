import './styles/main.css';
import { initRouter } from './router.js';

// Manejo global de fallback para imagenes sin atributos inline onerror (compatible con CSP estricta)
document.addEventListener(
  'error',
  (event) => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;
    if (target.hasAttribute('data-brand-logo-img')) {
      target.classList.add('hidden');
      if (target.nextElementSibling) {
        target.nextElementSibling.classList.remove('hidden');
      }
    } else if (target.hasAttribute('data-oven-bg-img')) {
      target.classList.add('hidden');
    }
  },
  true
);

const appRoot = document.getElementById('app');
initRouter(appRoot);
