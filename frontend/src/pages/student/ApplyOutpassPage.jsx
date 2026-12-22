import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, CalendarClock, IdCard, MapPin, Send, Trash2, Upload, UserCheck } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { compressIdCardImage, estimateDataUrlKB } from '../../lib/imageUtils';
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
  const [student, setStudent] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [serverError, setServerError] = useState('');
  const [idCardFront, setIdCardFront] = useState('');
  const [idCardBack, setIdCardBack] = useState('');
  const [idCardError, setIdCardError] = useState('');
  const [compressingSide, setCompressingSide] = useState(null);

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
      returnDate: today,
      returnTime: '18:00',
      emergencyContact: '',
      remarks: '',
    },
  });

  const selectedCategory = watch('category');
  const isEmergency = selectedCategory === 'EMERGENCY_PASS' || selectedCategory === 'MEDICAL_PASS';

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      setLoadingProfile(true);
      try {
        const res = await api.get('/students/me');
        const profile = res.data?.data || null;
        if (active && profile) {
          setStudent(profile);
          if (profile.emergencyContact) {
            setValue('emergencyContact', profile.emergencyContact);
          } else if (profile.guardians?.[0]?.phone) {
            setValue('emergencyContact', profile.guardians[0].phone);
          }
        }
      } catch (err) {
        if (active) setServerError(extractApiError(err, 'Unable to load your student profile.'));
      } finally {
        if (active) setLoadingProfile(false);
      }
    }
    loadProfile();
    return () => {
      active = false;
    };
  }, [setValue]);

  async function handleIdCardUpload(side, file) {
    if (!file) return;
    setIdCardError('');
    setCompressingSide(side);
    try {
      const dataUrl = await compressIdCardImage(file);
      if (side === 'front') setIdCardFront(dataUrl);
      else setIdCardBack(dataUrl);
    } catch (err) {
      setIdCardError(err?.message || 'Unable to process image.');
    } finally {
      setCompressingSide(null);
    }
  }

  async function onSubmit(values) {
    setServerError('');
    setIdCardError('');
    if (!idCardFront || !idCardBack) {
      setIdCardError('Please upload both Front and Back photos of your College ID card.');
      return;
    }

    const departureAt = combineLocalDateTimeToISO(values.departureDate, values.departureTime);
    const expectedReturnAt = combineLocalDateTimeToISO(values.returnDate, values.returnTime);

    try {
      const res = await api.post('/outpasses', {
        category: values.category,
        reason: values.reason,
        destination: values.destination,
        departureAt,
        expectedReturnAt,
        emergencyContact: values.emergencyContact,
        idCardFrontUrl: idCardFront,
        idCardBackUrl: idCardBack,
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
    <AppShell
      title="Apply for Outpass"
      subtitle="Submit a new digital outpass request for hostel warden approval"
    >
      {loadingProfile ? (
        <div className="py-16 flex justify-center">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Auto-populated Student Details */}
          <aside className="card-panel p-6 h-fit space-y-4">
            <div className="flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-brand-700" />
              <h2 className="text-base font-semibold text-slate-900">Applicant details</h2>
            </div>
            <p className="text-xs text-surface-muted">
              Populated automatically from your institutional record and cannot be altered here.
            </p>
            {student && (
              <dl className="space-y-2.5 text-sm pt-2 border-t border-surface-border">
                <div>
                  <dt className="text-xs text-surface-muted">Full Name</dt>
                  <dd className="font-medium text-slate-900">{student.fullName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Roll Number</dt>
                  <dd className="font-medium text-slate-900">{student.rollNumber}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Department & Year</dt>
                  <dd className="font-medium text-slate-900">
                    {student.departmentName} ({student.academicYear})
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Hostel & Room</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock
                      ? `${student.hostelBlock.code} · Room ${student.hostelRoom?.roomNumber || '—'}`
                      : 'Unassigned'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Hostel Curfew</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock?.curfewTime || '21:00'} IST
                  </dd>
                </div>
              </dl>
            )}
          </aside>

          {/* Application Form */}
          <section className="card-panel p-6 lg:col-span-2">
            <h2 className="text-base font-semibold text-slate-900 mb-1">Outpass request details</h2>
            <p className="text-xs text-surface-muted mb-5">
              Choose whether you are <strong>Going to Home</strong>, taking a <strong>General Outing</strong>, or leaving for an <strong>Emergency</strong>. After submitting, visit your warden — they will call your parent to confirm and generate your separate <strong>OUT</strong> and <strong>IN</strong> QR codes.
            </p>

            {serverError && (
              <Alert tone="error" className="mb-5">
                {serverError}
              </Alert>
            )}

            {isEmergency && (
              <Alert tone="warning" title="Priority emergency notice" className="mb-5">
                <span className="inline-flex items-start gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Emergency requests notify your hostel warden immediately. Use only for genuine urgent situations.
                  </span>
                </span>
              </Alert>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
              {/* 3-Card Category Selector: Going to Home | General Outing | Emergency */}
              <div>
                <span className="block text-sm font-medium text-slate-700 mb-2">
                  Outpass type
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {OUTPASS_CATEGORY_OPTIONS.map((opt) => {
                    const active = selectedCategory === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setValue('category', opt.value, { shouldValidate: true })}
                        className={`text-left rounded-xl border p-3.5 transition-colors ${
                          active
                            ? 'border-brand-700 bg-brand-50 ring-2 ring-brand-700/20'
                            : 'border-surface-border bg-white hover:border-brand-200'
                        }`}
                      >
                        <p className={`text-sm font-bold ${active ? 'text-brand-800' : 'text-slate-900'}`}>
                          {opt.label}
                        </p>
                        <p className="text-[11px] text-surface-muted mt-0.5 leading-snug">
                          {opt.hint}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {errors.category && (
                  <p className="mt-1 text-xs text-red-700">{errors.category.message}</p>
                )}
              </div>

              {/* Destination & Parent Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="destination" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Destination
                  </label>
                  <div className="relative">
                    <MapPin className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="destination"
                      type="text"
                      placeholder="City, hospital, or full destination"
                      className="input-field pl-10"
                      {...register('destination')}
                    />
                  </div>
                  {errors.destination && (
                    <p className="mt-1 text-xs text-red-700">{errors.destination.message}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="emergencyContact" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Parent phone number
                  </label>
                  <input
                    id="emergencyContact"
                    type="tel"
                    placeholder="Warden will call this number"
                    className="input-field"
                    {...register('emergencyContact')}
                  />
                  {errors.emergencyContact && (
                    <p className="mt-1 text-xs text-red-700">{errors.emergencyContact.message}</p>
                  )}
                </div>
              </div>

              {/* Departure & Expected Return */}
              <div className="rounded-lg border border-surface-border bg-slate-50/60 p-4 space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-surface-muted">
                  <CalendarClock className="h-4 w-4 text-brand-700" />
                  <span>Schedule (Asia/Kolkata IST)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="departureDate" className="block text-xs font-medium text-slate-700 mb-1">
                      Departure date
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

                  <div>
                    <label htmlFor="returnDate" className="block text-xs font-medium text-slate-700 mb-1">
                      Expected return date
                    </label>
                    <input id="returnDate" type="date" className="input-field" {...register('returnDate')} />
                    {errors.returnDate && (
                      <p className="mt-1 text-xs text-red-700">{errors.returnDate.message}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="returnTime" className="block text-xs font-medium text-slate-700 mb-1">
                      Expected return time
                    </label>
                    <input id="returnTime" type="time" className="input-field" {...register('returnTime')} />
                    {errors.returnTime && (
                      <p className="mt-1 text-xs text-red-700">{errors.returnTime.message}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Reason */}
              <div>
                <label htmlFor="reason" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Reason for leaving
                </label>
                <textarea
                  id="reason"
                  rows={3}
                  placeholder="Provide a clear reason for your outpass request (minimum 10 characters)"
                  className="input-field resize-none"
                  {...register('reason')}
                />
                {errors.reason && (
                  <p className="mt-1 text-xs text-red-700">{errors.reason.message}</p>
                )}
              </div>

              {/* College ID Card Front & Back Upload */}
              <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-4 space-y-3">
                <div className="flex items-start gap-2">
                  <IdCard className="h-4 w-4 text-brand-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      College ID Card (Front &amp; Back) <span className="text-brand-700">*</span>
                    </p>
                    <p className="text-xs text-surface-muted">
                      Upload clear photos of both sides. The warden verifies the parent phone number printed on your ID card before calling.
                    </p>
                  </div>
                </div>

                {idCardError && <Alert tone="error">{idCardError}</Alert>}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { side: 'front', label: 'Front Side', hint: 'Photo & Student ID', value: idCardFront, clear: () => setIdCardFront('') },
                    { side: 'back', label: 'Back Side', hint: 'Parent phone number', value: idCardBack, clear: () => setIdCardBack('') },
                  ].map((item) => (
                    <div
                      key={item.side}
                      className="rounded-lg border border-dashed border-brand-300 bg-white p-3 flex flex-col justify-between gap-2"
                    >
                      {item.value ? (
                        <>
                          <div className="aspect-[16/10] w-full overflow-hidden rounded-md bg-slate-100">
                            <img
                              src={item.value}
                              alt={`ID card ${item.label}`}
                              className="h-full w-full object-contain"
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">
                              {item.label} <span className="font-normal text-surface-muted">({estimateDataUrlKB(item.value)} KB)</span>
                            </span>
                            <button
                              type="button"
                              onClick={item.clear}
                              className="inline-flex items-center gap-1 font-medium text-red-700 hover:underline"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
                            </button>
                          </div>
                        </>
                      ) : (
                        <label className="flex flex-col items-center justify-center py-5 px-2 text-center cursor-pointer hover:bg-brand-50/40 rounded-md transition-colors">
                          {compressingSide === item.side ? (
                            <Spinner size="sm" />
                          ) : (
                            <Upload className="h-5 w-5 text-brand-700 mb-1.5" />
                          )}
                          <span className="text-xs font-semibold text-slate-800">Upload {item.label}</span>
                          <span className="text-[11px] text-surface-muted mt-0.5">{item.hint}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              handleIdCardUpload(item.side, file);
                            }}
                          />
                        </label>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Additional Remarks */}
              <div>
                <label htmlFor="remarks" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Additional remarks <span className="text-surface-muted font-normal">(optional)</span>
                </label>
                <textarea
                  id="remarks"
                  rows={2}
                  placeholder="Travel details, accompanying person, or supporting notes"
                  className="input-field resize-none"
                  {...register('remarks')}
                />
                {errors.remarks && (
                  <p className="mt-1 text-xs text-red-700">{errors.remarks.message}</p>
                )}
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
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
                      <span>Submit application</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </AppShell>
  );
}
