import { FullPage, Logo } from '../components/ui';
import { MotifBand } from '../components/Motif';

export default function SetupPage() {
  return (
    <FullPage>
      <div className="card w-full max-w-lg overflow-hidden">
        <MotifBand />
        <div className="space-y-4 p-6">
          <Logo />
          <h1 className="text-2xl">Almost there — connect Supabase</h1>
          <p className="text-sm text-muted">
            Convoy needs a Supabase project for accounts, chat and saved videos. Copy <code>.env.example</code> to{' '}
            <code>.env</code> in the repository root, then set:
          </p>
          <pre className="overflow-x-auto rounded-lg bg-ink/5 p-3 text-xs">
            {'VITE_SUPABASE_URL=https://<project>.supabase.co\nVITE_SUPABASE_ANON_KEY=<anon key>'}
          </pre>
          <p className="text-sm text-muted">
            Run <code>supabase/schema.sql</code> in the SQL editor, then restart <code>npm run dev</code>. The README has
            the full walkthrough.
          </p>
        </div>
      </div>
    </FullPage>
  );
}
