import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarClock, MapPin, Send, UserCheck } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, ListSkeleton, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import {
  OUTPASS_CATEGORY_OPTIONS,
  applyOutpassSchema,
  combineLocalDateTimeToISO,
} from '../../lib/outpassSchemas';

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function ApplyOutpassPage() {
  const navigate = useNavigate();
  const [student, setStudent] = useState(() => getCached('student:me'));
  const [loadingProfile, setLoadingProfile] = useState(() => !getCached('student:me'));
  const [serverError, setServerError] = useState('');

  const today = getTodayIST();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(applyOutpassSchema),
    defaultValues: {
      category: 'OVERNIGHT_PASS',
      reason: '',
      destination: '',
      departureDate: today,
      departureTime: '09:00',
      remarks: '',
    },
  });

  const selectedCategory = watch('category');

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      if (!getCached('student:me')) setLoadingProfile(true);
      try {
        const res = await api.get('/students/me');
        const profile = res.data?.data || null;
        if (profile) setCached('student:me', profile);
        if (active && profile) {
          setStudent(profile);
        }
      } catch (err) {
        if (active && !getCached('student:me')) {
          setServerError(extractApiError(err, 'Unable to load your student profile.'));
        }
      } finally {
        if (active) setLoadingProfile(false);
      }
    }
    loadProfile();
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(values) {
    setServerError('');
    const departureAt = combineLocalDateTimeToISO(values.departureDate, values.departureTime);
    const depDate = new Date(departureAt);
    let expectedReturnAt;
    if (values.category === 'DAY_PASS') {
      // Same-day outing: clamp to the earlier of hostel curfew (IST) or departure + 10 hours
      const curfewIso = combineLocalDateTimeToISO(
        values.departureDate,
        student?.hostelBlock?.curfewTime || '21:00'
      );
      const maxTenHours = new Date(depDate.getTime() + 10 * 60 * 60 * 1000);
      const curfewDate = new Date(curfewIso);
      expectedReturnAt = (curfewDate < maxTenHours ? curfewDate : maxTenHours).toISOString();
    } else {
      // Home / Emergency: default 7-day validity window without asking student for a return date
      expectedReturnAt = new Date(depDate.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    }

    try {
      const res = await api.post('/outpasses', {
        category: values.category,
        reason: values.reason,
        destination: values.destination,
        departureAt,
        expectedReturnAt,
        remarks: values.remarks || undefined,
      });
      const created = res.data?.data;
      navigate(`/student/applications/${created.id}`, {
        replace: true,
        state: {
          justSubmitted: true,
          warnings: created.warnings || [],
        },
      });
    } catch (err) {
      setServerError(extractApiError(err, 'Failed to submit outpass application.'));
    }
  }

  return (
    <AppShell title="Apply for Outpass">
      {loadingProfile && !student ? (
        <div className="card-panel p-5 max-w-2xl">
          <ListSkeleton rows={5} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Application Form (first on mobile) */}
          <section className="card-panel p-5 lg:col-span-2 lg:order-2">
            <h2 className="text-sm font-semibold text-slate-900 mb-4">Outpass Details</h2>

            {serverError && (
              <Alert tone="error" className="mb-4">
                {serverError}
              </Alert>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">
                  Type
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {OUTPASS_CATEGORY_OPTIONS.map((opt) => {
                    const active = selectedCategory === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setValue('category', opt.value, { shouldValidate: true })}
                        className={`rounded-lg border px-2.5 py-2.5 transition-colors ${
                          active
                            ? 'border-brand-700 bg-brand-50 ring-1 ring-brand-700/30'
                            : 'border-surface-border bg-white hover:border-brand-200'
                        }`}
                      >
                        <p className={`text-xs sm:text-sm font-semibold text-center ${active ? 'text-brand-800' : 'text-slate-800'}`}>
                          {opt.label}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {errors.category && (
                  <p className="mt-1 text-xs text-red-700">{errors.category.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="destination" className="block text-xs font-medium text-slate-700 mb-1">
                  Destination
                </label>
                <div className="relative">
                  <MapPin className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="destination"
                    type="text"
                    placeholder="Enter destination"
                    className="input-field pl-10"
                    {...register('destination')}
                  />
                </div>
                {errors.destination && (
                  <p className="mt-1 text-xs text-red-700">{errors.destination.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-surface-border bg-slate-50/60 p-3.5">
                <div>
                  <label htmlFor="departureDate" className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1">
                    <CalendarClock className="h-3.5 w-3.5 text-brand-700" />
                    <span>Departure date</span>
                  </label>
                  <input id="departureDate" type="date" className="input-field" {...register('departureDate')} />
                  {errors.departureDate && (
                    <p className="mt-1 text-xs text-red-700">{errors.departureDate.message}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="departureTime" className="block text-xs font-medium text-slate-700 mb-1">
                    Departure time
                  </label>
                  <input id="departureTime" type="time" className="input-field" {...register('departureTime')} />
                  {errors.departureTime && (
                    <p className="mt-1 text-xs text-red-700">{errors.departureTime.message}</p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Reason
                </label>
                <textarea
                  id="reason"
                  rows={3}
                  placeholder="Enter reason"
                  className="input-field resize-none"
                  {...register('reason')}
                />
                {errors.reason && (
                  <p className="mt-1 text-xs text-red-700">{errors.reason.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="remarks" className="block text-xs font-medium text-slate-700 mb-1">
                  Remarks <span className="text-surface-muted font-normal">(optional)</span>
                </label>
                <textarea
                  id="remarks"
                  rows={2}
                  placeholder="Optional"
                  className="input-field resize-none"
                  {...register('remarks')}
                />
                {errors.remarks && (
                  <p className="mt-1 text-xs text-red-700">{errors.remarks.message}</p>
                )}
              </div>

              <div className="pt-1 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/student')}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="btn-primary">
                  {isSubmitting ? (
                    <>
                      <Spinner size="sm" className="border-white border-r-transparent" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      <span>Submit</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>

          {/* Compact Student Summary */}
          <aside className="card-panel p-5 h-fit space-y-3 lg:order-1">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-brand-700" />
              <h2 className="text-sm font-semibold text-slate-900">Student</h2>
            </div>
            {student && (
              <dl className="space-y-2 text-sm pt-2 border-t border-surface-border">
                <div className="flex justify-between gap-2">
                  <dt className="text-xs text-surface-muted">Name</dt>
                  <dd className="font-medium text-slate-900 text-right">{student.fullName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-xs text-surface-muted">ID</dt>
                  <dd className="font-medium text-slate-900">{student.rollNumber}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-xs text-surface-muted">Dept</dt>
                  <dd className="font-medium text-slate-900">
                    {student.departmentName} ({student.academicYear})
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-xs text-surface-muted">Hostel</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock
                      ? `${student.hostelBlock.code} · R${student.hostelRoom?.roomNumber || '-'}`
                      : 'Unassigned'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-xs text-surface-muted">Curfew</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock?.curfewTime || '21:00'}
                  </dd>
                </div>
              </dl>
            )}
          </aside>
        </div>
      )}
    </AppShell>
  );
}
