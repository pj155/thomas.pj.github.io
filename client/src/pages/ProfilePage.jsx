import { ProfileForm } from '../components/ProfileForm';
import { useAuth } from '../context/AuthContext';

export default function ProfilePage() {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-2xl p-4 sm:p-6">
      <div className="card p-6">
        <h1 className="text-3xl">Cultural passport</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Signed in as {user?.email}</p>
        <ProfileForm submitLabel="Save changes" />
      </div>
    </div>
  );
}
