import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function PrivacyPolicyPage() {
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
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Privacy Policy</h1>
            <p className="mt-1 text-xs text-surface-muted">Last updated: December 25, 2026</p>
          </div>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">1. Purpose</h2>
            <p>
              CampusPass is the digital hostel outpass and gate movement portal for Rajiv Gandhi
              University of Knowledge Technologies (RGUKT), Ongole Campus. This policy explains what
              information is collected and how it is used for student safety and campus administration.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">2. Information Collected</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>Student account details: full name, college ID, official RGUKT email, academic year, gender, hostel block, and room number.</li>
              <li>Parent or guardian contact numbers extracted from the uploaded college ID card back or undertaking letter.</li>
              <li>Verification documents: front and back photos of the RGUKT student ID card, and a signed undertaking letter for female students.</li>
              <li>Outpass records: category, reason, dates, approval or rejection remarks, warden action logs, and gate OUT/IN scan timestamps.</li>
              <li>Staff account details for wardens and security personnel: name, email, phone number, duty logs, and assigned hostel or gate.</li>
            </ul>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">3. How Information Is Used</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>To verify student identity and allow assigned wardens to confirm outpass requests directly with parents or guardians.</li>
              <li>To generate and validate single-use OUT and IN QR passes at campus security gates.</li>
              <li>To maintain an accurate campus movement register and audit trail for authorized administrators.</li>
              <li>To send password reset OTP emails and operational notifications.</li>
            </ul>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">4. Storage & Third-Party Processing</h2>
            <p>
              Account records, documents, and outpass histories are stored in the project PostgreSQL
              database. Uploaded ID card and undertaking images may be sent temporarily to Google
              Gemini Vision strictly to verify document validity and extract parent phone numbers.
              When a security officer records an OUT or IN gate scan, summary movement fields (such
              as outpass ID, student ID, name, dates, status, and timestamps) are synced to the
              official campus reporting Google Sheet.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">5. Cookies & Security</h2>
            <p>
              CampusPass uses an HTTP-only session cookie solely to keep authorized users signed in
              and to support secure session rotation. Passwords are stored as cryptographic hashes,
              and role-based access control restricts student, warden, security, and admin views.
            </p>
          </section>

          <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
            <h2 className="text-base font-semibold text-slate-900">6. Access & Corrections</h2>
            <p>
              Students and staff can update eligible profile details from their Profile page. To
              request account deletion or correction of locked institutional fields, contact the
              RGUKT Ongole hostel administration.
            </p>
          </section>

          <div className="pt-4 border-t border-surface-border flex items-center justify-between text-xs text-surface-muted">
            <Link to="/terms" className="font-medium text-brand-700 hover:underline">
              Terms and Conditions
            </Link>
            <span>RGUKT Ongole - CampusPass</span>
          </div>
        </article>
      </main>
    </div>
  );
}
