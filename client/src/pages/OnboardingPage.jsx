import { motion } from 'framer-motion';
import { LogOut } from 'lucide-react';
import { ProfileForm } from '../components/ProfileForm';
import { MotifBand } from '../components/Motif';
import { Logo } from '../components/ui';
import { useAuth } from '../context/AuthContext';

export default function OnboardingPage() {
  const { signOut } = useAuth();
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <Logo />
        <button type="button" className="btn-quiet" onClick={signOut}>
          <LogOut size={15} aria-hidden="true" /> Sign out
        </button>
      </div>
      <motion.div className="card overflow-hidden" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <MotifBand />
        <div className="p-6">
          <h1 className="text-3xl">Your cultural passport</h1>
          <p className="mb-6 mt-1 text-sm text-muted">Tell the convoy who is arriving.</p>
          <ProfileForm submitLabel="Enter Convoy" />
        </div>
      </motion.div>
    </div>
  );
}
