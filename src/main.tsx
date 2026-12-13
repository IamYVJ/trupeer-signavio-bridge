import { createRoot } from 'react-dom/client';
import 'bpmn-js/dist/assets/diagram-js.css';
import './styles.css';
import { App } from './ui/App';

createRoot(document.getElementById('root')!).render(<App />);
