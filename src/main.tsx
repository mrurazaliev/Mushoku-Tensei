import { createRoot } from 'react-dom/client';
import '@fontsource/kaisei-decol/latin-500.css';
import '@fontsource/kaisei-decol/latin-700.css';
import '@fontsource/noto-sans/latin-500.css';
import '@fontsource/noto-sans/latin-600.css';
import './ui/styles.css';
import { App } from './ui/App';

createRoot(document.getElementById('root')!).render(<App />);
