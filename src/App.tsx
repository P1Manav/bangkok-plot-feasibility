import { Suspense, lazy, useEffect } from 'react';
import { resolveInitialView, useAppStore } from './store/useAppStore';
import LandingPage from './components/LandingPage';

const LazyWorkbenchShell = lazy(() => import('./components/WorkbenchShell'));

export function App() {
  const view = useAppStore((s) => s.view);
  const siteData = useAppStore((s) => s.siteData);
  const siteLoading = useAppStore((s) => s.siteLoading);
  const loadSiteData = useAppStore((s) => s.loadSiteData);
  const initFromUrlHash = useAppStore((s) => s.initFromUrlHash);
  const openAppView = useAppStore((s) => s.openAppView);
  const openLandingView = useAppStore((s) => s.openLandingView);
  const undo = useAppStore((s) => s.undo);
  const redo = useAppStore((s) => s.redo);
  const showToast = useAppStore((s) => s.showToast);

  // Sync URL hash + popstate (Back/Forward between '/' landing and '#app' / '#bkk1_...')
  useEffect(() => {
    const syncFromLocation = (fromPopState = false) => {
      if (typeof window === 'undefined') return;
      const hash = window.location.hash;
      const target = resolveInitialView(hash, window.location.search);
      if (hash && hash.startsWith('#bkk1_')) {
        initFromUrlHash(hash);
      } else if (target === 'app') {
        openAppView({ pushHistory: false });
      } else if (fromPopState || useAppStore.getState().view !== target) {
        openLandingView(false);
      }
    };

    syncFromLocation(false);
    const onHashChange = () => syncFromLocation(false);
    const onPopState = () => syncFromLocation(true);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onPopState);
    };
  }, [initFromUrlHash, openAppView, openLandingView]);

  // Toggle scrollable body mode on landing vs fullscreen lock inside 3D workbench
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (view === 'landing') {
      document.documentElement.classList.add('is-landing');
    } else {
      document.documentElement.classList.remove('is-landing');
    }
  }, [view]);

  // Fetch heavy GeoJSON site context only once user enters the 3D workbench
  useEffect(() => {
    if (view === 'app' && !siteData && !siteLoading) {
      void loadSiteData();
    }
  }, [view, siteData, siteLoading, loadSiteData]);

  // Global keyboard shortcuts (Ctrl/Cmd+Z, Ctrl+Shift+Z, Ctrl+Y, Esc) when in workbench
  useEffect(() => {
    if (view !== 'app') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        const st = useAppStore.getState();
        if (st.introPlaying) {
          st.skipIntro();
          showToast('Skipped globe intro');
          return;
        }
        if (st.showPrintSummary) {
          st.togglePrintSummary();
          return;
        }
        if (st.cancelDrawHandler?.()) {
          showToast('Cancelled plot drawing');
          return;
        }
      }

      if (isEditable) return;
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        const st = useAppStore.getState();
        if (st.drawVertexUndoHandler?.()) {
          showToast('Removed last draw vertex');
          return;
        }
        undo();
      } else if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, undo, redo, showToast]);

  if (view === 'landing') {
    return <LandingPage />;
  }

  return (
    <Suspense
      fallback={
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 13,
            color: 'var(--text-muted)',
          }}
        >
          Loading 3D feasibility workbench…
        </div>
      }
    >
      <LazyWorkbenchShell />
    </Suspense>
  );
}

export default App;
