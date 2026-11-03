import { Button } from './components/Button.js';
import { useAuth } from './hooks/useAuth.js';

export default function App() {
  useAuth();
  return Button();
}

