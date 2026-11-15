import { useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Clapperboard, LogOut, MessagesSquare, Palette, UserRound } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { isSupabaseConfigured, friendlyError } from './lib/supabase';
import { Badge, MotifBackdrop, MotifBand } from './components/Motif';
import { MotifPicker } from './components/MotifPicker';
import { Modal } from './components/Modal';
import { ErrorNote, FullPage, Logo, Spinner } from './components/ui';
import AuthPage from './pages/AuthPage';
import ChatPage from './pages/ChatPage';
import OnboardingPage from './pages/OnboardingPage';
import ProfilePage from './pages/ProfilePage';
import SetupPage from './pages/SetupPage';
import StudioPage from './pages/StudioPage';

const TABS = [
  { id: 'exchange', label: 'Exchange', icon: MessagesSquare },
  { id: 'studio', label: 'Studio', icon: Clapperboard },
  { id: 'profile', label: 'Passport', icon: UserRound },
];

function Shell() {
  const { profile, signOut } = useAuth();
  const { motifId, setMotif } = useTheme();
  const [tab, setTab] = useState('exchange');
  const [themeOpen, setThemeOpen] = useState(false);

  return (
    <div className="flex h-screen h-[100dvh] flex-col">
      <header className="shrink-0 border-b border-line bg-surface/90 backdrop-blur">
        <MotifBand />
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-3 py-2 sm:gap-4 sm:px-4">
          <Logo />
          <nav aria-label="Main" className="ml-auto flex gap-1 sm:ml-4">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-label={t.label}
                aria-current={tab === t.id ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors sm:px-3 ${
                  tab === t.id ? 'text-accent' : 'text-muted hover:text-ink'
                }`}
              >
                <t.icon size={16} aria-hidden="true" />
                <span className="hidden sm:inline">{t.label}</span>
                {tab === t.id && (
                  <motion.span layoutId="tab-underline" className="absolute inset-x-2 -bottom-2 h-0.5 rounded bg-accent" />
                )}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-1 sm:ml-auto">
            <button type="button" className="btn-quiet" onClick={() => setThemeOpen(true)} aria-label="Change motif" title="Change motif">
              <Palette size={17} aria-hidden="true" />
            </button>
            <span className="hidden items-center gap-2 text-sm md:flex">
              <Badge motifId={profile.cultural_badge} size={28} />
              <span className="max-w-[10rem] truncate font-medium">{profile.username}</span>
            </span>
            <button type="button" className="btn-quiet" onClick={signOut} aria-label="Sign out" title="Sign out">
              <LogOut size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className={`min-h-0 flex-1 ${tab === 'exchange' ? 'overflow-hidden' : 'scroll-thin overflow-y-auto'}`}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            className="h-full"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            {tab === 'exchange' && <ChatPage onOpenStudio={() => setTab('studio')} />}
            {tab === 'studio' && <StudioPage />}
            {tab === 'profile' && <ProfilePage />}
          </motion.div>
        </AnimatePresence>
      </main>

      <AnimatePresence>
        {themeOpen && (
          <Modal title="Choose a motif" onClose={() => setThemeOpen(false)}>
            <p className="mb-3 text-sm text-muted">
              Changes how Convoy looks for you. Your profile badge stays the same — edit it in your Passport.
            </p>
            <MotifPicker value={motifId} onChange={setMotif} compact name="theme" />
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

function Gate() {
  const { status, error, reload, signOut } = useAuth();
  if (status === 'loading') {
    return (
      <FullPage>
        <p className="flex items-center gap-2 text-muted"><Spinner /> Loading Convoy…</p>
      </FullPage>
    );
  }
  if (status === 'error') {
    return (
      <FullPage>
        <div className="card max-w-md space-y-4 p-6">
          <Logo />
          <ErrorNote>{friendlyError(error, 'Could not load your profile.')}</ErrorNote>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" onClick={reload}>Try again</button>
            <button type="button" className="btn-ghost" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </FullPage>
    );
  }
  if (status === 'signedOut') return <AuthPage />;
  if (status === 'needsProfile') return <OnboardingPage />;
  return <Shell />;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <MotifBackdrop />
        {isSupabaseConfigured ? (
          <AuthProvider>
            <Gate />
          </AuthProvider>
        ) : (
          <SetupPage />
        )}
      </ThemeProvider>
    </MotionConfig>
  );
}
