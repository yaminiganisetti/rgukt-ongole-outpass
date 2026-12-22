import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save, UserCircle } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { IdCardPreviewGrid } from '../../components/outpass/IdCardPreviewGrid';
import { Alert, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { contactProfileSchema } from '../../lib/outpassSchemas';

export function StudentProfilePage() {
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(contactProfileSchema),
    defaultValues: { emergencyContact: '', homeAddress: '' },
  });

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/students/me');
        const profile = res.data?.data || null;
        if (active && profile) {
          setStudent(profile);
          reset({
            emergencyContact: profile.emergencyContact || '',
            homeAddress: profile.homeAddress || '',
          });
        }
      } catch (err) {
        if (active) setError(extractApiError(err, 'Unable to load your profile.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [reset]);

  async function onSubmit(values) {
    setError('');
    setSuccess('');
    try {
      const res = await api.patch('/students/me', values);
      const updated = res.data?.data;
      setStudent((prev) => ({
        ...prev,
        emergencyContact: updated.emergencyContact,
        homeAddress: updated.homeAddress,
      }));
      setSuccess('Contact details updated successfully.');
    } catch (err) {
      setError(extractApiError(err, 'Unable to save contact details.'));
    }
  }

  return (
    <AppShell
      title="My Profile"
      subtitle="Institutional identity, hostel allocation, and editable contact details"
    >
      {loading ? (
        <div className="py-16 flex justify-center">
          <Spinner size="lg" />
        </div>
      ) : student ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Read-only institutional record */}
          <section className="card-panel p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                <UserCircle className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">{student.fullName}</h2>
                <p className="text-xs text-surface-muted">{student.email}</p>
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pt-4 border-t border-surface-border">
              <div>
                <dt className="text-xs text-surface-muted">Roll Number</dt>
                <dd className="font-semibold text-slate-900">{student.rollNumber}</dd>
              </div>
              <div>
                <dt className="text-xs text-surface-muted">Academic Year</dt>
                <dd className="font-medium text-slate-900">{student.academicYear}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-surface-muted">Department</dt>
                <dd className="font-medium text-slate-900">{student.departmentName}</dd>
              </div>
              <div>
                <dt className="text-xs text-surface-muted">Hostel Block</dt>
                <dd className="font-medium text-slate-900">
                  {student.hostelBlock ? `${student.hostelBlock.code} — ${student.hostelBlock.name}` : 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-surface-muted">Room / Curfew</dt>
                <dd className="font-medium text-slate-900">
                  Room {student.hostelRoom?.roomNumber || '—'} · {student.hostelBlock?.curfewTime || '—'} IST
                </dd>
              </div>
              {student.gender && (
                <div>
                  <dt className="text-xs text-surface-muted">Gender</dt>
                  <dd className="font-medium text-slate-900">{student.gender === 'FEMALE' ? 'Female' : 'Male'}</dd>
                </div>
              )}
            </dl>

            {(student.idCardFrontUrl || student.idCardBackUrl || student.undertakingLetterUrl) && (
              <div className="pt-4 border-t border-surface-border">
                <IdCardPreviewGrid
                  frontUrl={student.idCardFrontUrl}
                  backUrl={student.idCardBackUrl}
                  undertakingUrl={student.undertakingLetterUrl}
                  title="Verification Documents"
                  subtitle="Saved from your registration. Click any photo to zoom."
                />
              </div>
            )}
          </section>

          {/* Editable contact information */}
          <section className="card-panel p-6 h-fit">
            <h2 className="text-base font-semibold text-slate-900">Contact details</h2>
            <p className="text-xs text-surface-muted mt-1 mb-5">
              Institutional fields such as roll number and hostel block can only be modified by an administrator.
            </p>

            {error && (
              <Alert tone="error" className="mb-4">
                {error}
              </Alert>
            )}
            {success && (
              <Alert tone="success" className="mb-4">
                {success}
              </Alert>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div>
                <label htmlFor="emergencyContact" className="block text-sm font-medium text-slate-700 mb-1">
                  Emergency contact number
                </label>
                <input
                  id="emergencyContact"
                  type="tel"
                  className="input-field"
                  {...register('emergencyContact')}
                />
                {errors.emergencyContact && (
                  <p className="mt-1 text-xs text-red-700">{errors.emergencyContact.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="homeAddress" className="block text-sm font-medium text-slate-700 mb-1">
                  Home address
                </label>
                <textarea
                  id="homeAddress"
                  rows={3}
                  className="input-field resize-none"
                  {...register('homeAddress')}
                />
                {errors.homeAddress && (
                  <p className="mt-1 text-xs text-red-700">{errors.homeAddress.message}</p>
                )}
              </div>

              <button type="submit" disabled={isSubmitting} className="btn-primary">
                {isSubmitting ? (
                  <>
                    <Spinner size="sm" className="border-white border-r-transparent" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    <span>Save changes</span>
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
