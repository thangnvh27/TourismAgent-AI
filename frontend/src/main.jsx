import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.jsx';
import { startPlanner } from './app/browser-controller.js';
import './styles/base.css';
import './styles/budget.css';
import './features/planner/studio.css';
import './features/account/account.css';
import './features/guide/guide.css';

function Vietjourney() {
  useEffect(() => {
    async function connectBrowserFeatures() {
      startPlanner();
      await import('./features/planner/studio.js');
    }
    connectBrowserFeatures().catch((error) => {
      console.error(error);
      const status = document.getElementById('connection-status');
      if (status)
        status.textContent =
          'Không thể khởi động trình lập kế hoạch. Tải lại trang để thử lại.';
    });
  }, []);
  return <App />;
}

createRoot(document.getElementById('root')).render(<Vietjourney />);
