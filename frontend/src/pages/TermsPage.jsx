import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function TermsPage() {
  return (
    <div className="min-h-screen bg-surface-bg text-slate-900">
      <header className="bg-white border-t-[3px] border-t-brand-700 border-b border-surface-border">
        <div className="max-w-3xl mx-auto px-5 py-4 flex items-center justify-between gap-4">
          <Link to="/login" className="flex items-center gap-2.5">
            <img
              src="/rgukt-logo.jpg"
              alt="RGUKT Ongole Logo"
              className="h-9 w-9 rounded-lg object-contain border border-surface-border bg-white p-0.5"
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand-700 leading-tight">
                RGUKT Ongole
              </p>
              <p className="text-sm font-bold text-slate-900 leading-tight">CampusPass</p>
            </div>
          </Link>
          <Link to="/login" className="btn-secondary py-1.5 px-3 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to sign in</span>
          </Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-8">
        <article className="card-panel p-6 sm:p-8 space-y-6">
          <div className="border-b border-surface-border pb-4">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Terms and Conditions</h1>
            <p className="mt-1 text-xs text-surface-muted">Last updated: December 25, 2026</p>
          </div>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">1. Authorized Use</h2>
            <p>
              CampusPass is restricted to students, hostel wardens, security personnel, and
              administrators of Rajiv Gandhi University of Knowledge Technologies (RGUKT), Ongole
              Campus. By creating an account or signing in, you agree to follow these terms and all
              university hostel rules.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">2. Accurate Information & Documents</h2>
            <p>
              Students must register using their own college ID, official RGUKT email address, real
              hostel details, and genuine ID card photos (plus a signed undertaking letter where
              required). Uploading altered, fake, or another person&apos;s ID card or contact number
              may result in account suspension and disciplinary action.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">3. Outpass Approval & Parent Confirmation</h2>
            <p>
              Submitting an online outpass request does not guarantee exit permission. Students must
              obtain warden approval, including parent or guardian phone verification where required,
              before leaving campus.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">4. QR Gate Passes</h2>
            <p>
              Approved OUT and IN QR passes are personal, single-use credentials tied to a specific
              student and request. Sharing, duplicating, or misusing a QR pass is prohibited. Both
              exit (OUT QR) and return (IN QR) scans must be recorded at the authorized campus gate.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">5. Account Security</h2>
            <p>
              You are responsible for keeping your login password confidential. Staff accounts
              (warden and security) require administrator activation before first use. Report any
              unauthorized access to the campus administrator immediately.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">6. Service Availability & Updates</h2>
            <p>
              CampusPass is provided to support digital outpass operations. During network or system
              outages, students and security staff must follow the manual hostel register procedure
              directed by the campus administration. These terms may be updated as institutional
              policies change.
            </p>
          </section>

          <div className="pt-4 border-t border-surface-border flex items-center justify-between text-xs text-surface-muted">
            <Link to="/privacy" className="font-medium text-brand-700 hover:underline">
              Privacy Policy
            </Link>
            <span>RGUKT Ongole - CampusPass</span>
          </div>
        </article>
      </main>
    </div>
  );
}
