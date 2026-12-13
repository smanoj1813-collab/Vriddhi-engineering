// The parent landing. A parent account is deliberately NOT given the student
// shell: every page there reads a student's own records, and Firestore rules
// admit the student (by verified uid/studentId pairing), never a parent. The
// honest experience is this page plus sign-out — no fabricated data, no
// permission-error console noise.
import { Link } from 'react-router-dom';
import { useAuth } from '@/modules/auth/context/AuthContext';
import { WorkflowHold } from '@/shared/components/WorkflowHold';

export default function ParentPortalHold() {
  const { logout } = useAuth();
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0b1220] px-4 py-10">
      <WorkflowHold workflow="parentPortal" />
      <div className="mx-auto mt-6 flex max-w-xl flex-wrap items-center gap-3">
        <Link to="/" className="text-sm font-medium text-teal-700 underline dark:text-teal-400">
          Back to the home page
        </Link>
        <button
          type="button"
          onClick={() => void logout()}
          className="text-sm font-medium text-slate-600 underline dark:text-slate-300"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
