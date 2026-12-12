import { useEffect, useState } from 'react';
import { CustomerStorefront } from './components/CustomerStorefront';
import { DeliveryPortal } from './components/DeliveryPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OwnerDashboard } from './components/OwnerDashboard';
import { AuthProvider } from './context/AuthContext';
import { StoreProvider } from './context/StoreContext';

export type AppRoute = '/' | '/owner' | '/owner/login' | '/owner/dashboard' | '/delivery';

function resolveRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/owner/login') return '/owner/login';
  if (clean === '/owner/dashboard') return '/owner/dashboard';
  if (clean.startsWith('/owner')) return '/owner/login';
  if (clean.startsWith('/delivery')) return '/delivery';
  return '/';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => resolveRoute(window.location.pathname));

  useEffect(() => {
    const onPopState = () => {
      setRoute(resolveRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = (target: AppRoute) => {
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const isOwnerRoute =
    route === '/owner' || route === '/owner/login' || route === '/owner/dashboard';

  return (
    <ErrorBoundary>
      <AuthProvider>
        <StoreProvider>
          {isOwnerRoute ? (
            <OwnerDashboard onBackToStorefront={() => navigateTo('/')} />
          ) : route === '/delivery' ? (
            <DeliveryPortal onBackToStorefront={() => navigateTo('/')} />
          ) : (
            <CustomerStorefront />
          )}
        </StoreProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
