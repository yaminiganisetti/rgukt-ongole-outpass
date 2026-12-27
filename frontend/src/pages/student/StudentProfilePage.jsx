import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FileCheck2, Phone, Save, Upload, UserCircle, X } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { IdCardPreviewGrid } from '../../components/outpass/IdCardPreviewGrid';
import { Alert, Badge, ListSkeleton, Spinner } from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { compressIdCardImage } from '../../lib/imageUtils';
import { ACADEMIC_YEAR_OPTIONS } from '../../lib/authSchemas';
import { contactProfileSchema } from '../../lib/outpassSchemas';
import {
  areImagesLikelySame,
  formatPhoneDisplay,
  namesMatch,
  normalizePhoneList,
} from '../../lib/phoneOcr';
import { scanIdCardSmart, scanUndertakingSmart } from '../../lib/documentScanner';

export function StudentProfilePage() {
  const { reloadProfile } = useAuth();
  const [student, setStudent] = useState(() => getCached('student:me'));
  const [hostels, setHostels] = useState(() => getCached('auth:hostels') || []);
  const [loading, setLoading] = useState(() => !getCached('student:me'));
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Optional document updates
  const [newFront, setNewFront] = useState('');
  const [newFrontMeta, setNewFrontMeta] = useState(null);
  const [newBack, setNewBack] = useState('');
  const [newUndertaking, setNewUndertaking] = useState('');
  const [idPhones, setIdPhones] = useState([]);
  const [undPhones, setUndPhones] = useState([]);
  const [phonesTouched, setPhonesTouched] = useState(false);
  const [scanningDoc, setScanningDoc] = useState(null);
  const [uploadingDoc, setUploadingDoc] = useState(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(contactProfileSchema),
    defaultValues: {
      fullName: '',
      academicYear: 'E1',
      departmentName: 'Engineering',
      hostelBlockId: '',
      roomNumber: '',
      emergencyContact: '',
      homeAddress: '',
    },
  });

  useEffect(() => {
    let active = true;
    async function load() {
      const cachedProfile = getCached('student:me');
      if (cachedProfile) {
        setIdPhones(cachedProfile.extractedIdPhones || []);
        setUndPhones(cachedProfile.extractedUndertakingPhones || []);
        reset({
          fullName: cachedProfile.fullName || '',
          academicYear: cachedProfile.academicYear || 'E1',
          departmentName: cachedProfile.departmentName || 'Engineering',
          hostelBlockId: cachedProfile.hostelBlock?.id || '',
          roomNumber: cachedProfile.hostelRoom?.roomNumber || '',
          emergencyContact: cachedProfile.emergencyContact || '',
          homeAddress: cachedProfile.homeAddress || '',
        });
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const [meRes, hostelRes] = await Promise.all([
          api.get('/students/me'),
          api.get('/auth/hostels', { _skipRefresh: true }).catch(() => ({ data: { data: { hostels: [] } } })),
        ]);
        const profile = meRes.data?.data || null;
        const hostelList = hostelRes.data?.data?.hostels || [];
        if (profile) setCached('student:me', profile);
        if (hostelList.length) setCached('auth:hostels', hostelList);
        if (active) {
          setHostels(hostelList);
          if (profile) {
            setStudent(profile);
            setIdPhones(profile.extractedIdPhones || []);
            setUndPhones(profile.extractedUndertakingPhones || []);
            reset({
              fullName: profile.fullName || '',
              academicYear: profile.academicYear || 'E1',
              departmentName: profile.departmentName || 'Engineering',
              hostelBlockId: profile.hostelBlock?.id || '',
              roomNumber: profile.hostelRoom?.roomNumber || '',
              emergencyContact: profile.emergencyContact || '',
              homeAddress: profile.homeAddress || '',
            });
          }
        }
      } catch (err) {
        if (active && !cachedProfile) setError(extractApiError(err, 'Unable to load your profile.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [reset]);

  async function handleDocUpload(field, file) {
    if (!file) return;
    setError('');
    setUploadingDoc(field);
    try {
      const dataUrl = await compressIdCardImage(file);
      setUploadingDoc(null);

      if (field === 'front' || field === 'back') {
        const otherSideUrl =
          field === 'front'
            ? (newBack || student?.idCardBackUrl || '')
            : (newFront || student?.idCardFrontUrl || '');
        if (otherSideUrl && (await areImagesLikelySame(dataUrl, otherSideUrl))) {
          setError(
            field === 'front'
              ? 'ID Front cannot be the same photo as ID Back. Upload the Front side.'
              : 'ID Back cannot be the same photo as ID Front. Upload the Back side.'
          );
          return;
        }

        setScanningDoc(field);
        try {
          const result = await scanIdCardSmart(
            file,
            dataUrl,
            field,
            student?.rollNumber || '',
            student?.fullName || ''
          );
          if (!result.isValid) {
            setError(result.reason || 'Please upload a valid photo of your own RGUKT ID card.');
            return;
          }
          if (field === 'front') {
            setNewFront(dataUrl);
            setNewFrontMeta({
              rollNumber: result.cardRollNumber || '',
              fullName: result.cardStudentName || '',
            });
          } else {
            setNewBack(dataUrl);
            if (result.parentPhones?.length > 0) {
              setPhonesTouched(true);
              setIdPhones(result.parentPhones);
              setValue('emergencyContact', result.parentPhones[0], { shouldValidate: true });
            } else {
              setSuccess('ID Back verified. Enter exact Parent Phone.');
            }
          }
        } catch {
          setError('Could not verify ID card photo. Please upload a clearer photo.');
        } finally {
          setScanningDoc((prev) => (prev === field ? null : prev));
        }
        return;
      }

      const checkFront = newFront || student?.idCardFrontUrl || '';
      const checkBack = newBack || student?.idCardBackUrl || '';
      if (
        (checkFront && (await areImagesLikelySame(dataUrl, checkFront))) ||
        (checkBack && (await areImagesLikelySame(dataUrl, checkBack)))
      ) {
        setError('Undertaking letter cannot be the same photo as your ID card.');
        return;
      }

      setScanningDoc('undertaking');
      try {
        const result = await scanUndertakingSmart(file, dataUrl);
        if (!result.isValid) {
          setError(
            result.reason || 'Please upload a valid signed undertaking letter photo.'
          );
          return;
        }
        setNewUndertaking(dataUrl);
        if (result.phones?.length > 0) {
          setPhonesTouched(true);
          setUndPhones(result.phones);
        }
      } catch {
        setError('Could not verify undertaking letter. Please upload a clearer photo.');
      } finally {
        setScanningDoc((prev) => (prev === 'undertaking' ? null : prev));
      }
    } catch (err) {
      setError(err?.message || 'Unable to process image.');
      setUploadingDoc(null);
    }
  }

  async function onSubmit(values) {
    setError('');
    setSuccess('');
    try {
      const checkFront = newFront || student?.idCardFrontUrl || '';
      const checkBack = newBack || student?.idCardBackUrl || '';
      if ((newFront || newBack) && checkFront && checkBack && (await areImagesLikelySame(checkFront, checkBack))) {
        setError('ID Front and ID Back cannot be the same photo. Please upload both sides.');
        return;
      }
      if (newFront && newFrontMeta?.fullName && !namesMatch(values.fullName, newFrontMeta.fullName)) {
        setError(
          `ID card name (${newFrontMeta.fullName}) does not match your Full Name (${values.fullName}). Upload only your own ID card.`
        );
        return;
      }

      const payload = {
        fullName: values.fullName,
        academicYear: values.academicYear,
        departmentName: values.departmentName,
        hostelBlockId: values.hostelBlockId || null,
        roomNumber: values.roomNumber?.trim().toUpperCase() || '',
        emergencyContact: values.emergencyContact?.trim() || '',
        homeAddress: values.homeAddress?.trim() || '',
        ...(newFront ? { idCardFrontUrl: newFront } : {}),
        ...(newBack ? { idCardBackUrl: newBack } : {}),
        ...(newUndertaking ? { undertakingLetterUrl: newUndertaking } : {}),
        ...(phonesTouched
          ? {
              extractedIdPhones: normalizePhoneList(idPhones),
              extractedUndertakingPhones: normalizePhoneList(undPhones),
            }
          : {}),
      };

      const res = await api.patch('/students/me', payload);
      const updated = res.data?.data;
      if (updated) {
        setStudent((prev) => {
          const merged = { ...prev, ...updated };
          setCached('student:me', merged);
          return merged;
        });
        setIdPhones(updated.extractedIdPhones || []);
        setUndPhones(updated.extractedUndertakingPhones || []);
      }
      setNewFront('');
      setNewFrontMeta(null);
      setNewBack('');
      setNewUndertaking('');
      setPhonesTouched(false);
      reloadProfile().catch(() => {});
      setSuccess('Profile updated.');
    } catch (err) {
      setError(extractApiError(err, 'Unable to save profile.'));
    }
  }

  const displayFront = newFront || student?.idCardFrontUrl;
  const displayBack = newBack || student?.idCardBackUrl;
  const displayUndertaking = newUndertaking || student?.undertakingLetterUrl;
  const isFemale = student?.gender === 'FEMALE';

  return (
    <AppShell title="Profile">
      {loading && !student ? (
        <div className="card-panel p-5 max-w-2xl">
          <ListSkeleton rows={6} />
        </div>
      ) : student ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-6xl">
          {/* Read-only identity + documents */}
          <section className="card-panel p-6 h-fit space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-brand-700 shrink-0">
                <UserCircle className="h-7 w-7" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">{student.fullName}</h2>
                <p className="text-xs text-surface-muted truncate">{student.email}</p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-sm pt-4 border-t border-surface-border">
              <div>
                <dt className="text-xs text-surface-muted">Roll No</dt>
                <dd className="font-mono font-semibold text-slate-900">{student.rollNumber}</dd>
              </div>
              <div>
                <dt className="text-xs text-surface-muted">Year</dt>
                <dd className="font-medium text-slate-900">{student.academicYear}</dd>
              </div>
              <div>
                <dt className="text-xs text-surface-muted">Hostel</dt>
                <dd className="font-medium text-slate-900">{student.hostelBlock?.code || 'Unassigned'}</dd>
              </div>
              <div>
                <dt className="text-xs text-surface-muted">Room</dt>
                <dd className="font-medium text-slate-900">{student.hostelRoom?.roomNumber || '-'}</dd>
              </div>
              {student.gender && (
                <div>
                  <dt className="text-xs text-surface-muted">Gender</dt>
                  <dd className="font-medium text-slate-900">{isFemale ? 'Female' : 'Male'}</dd>
                </div>
              )}
            </dl>

            {(displayFront || displayBack || displayUndertaking) && (
              <div className="pt-4 border-t border-surface-border">
                <IdCardPreviewGrid
                  frontUrl={displayFront}
                  backUrl={displayBack}
                  undertakingUrl={displayUndertaking}
                  title="Documents"
                />
              </div>
            )}
          </section>

          {/* Editable profile form */}
          <section className="card-panel p-6 lg:col-span-2">
            <h2 className="text-base font-semibold text-slate-900 mb-5">Edit Profile</h2>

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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="fullName" className="block text-sm font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input id="fullName" type="text" className="input-field" {...register('fullName')} />
                  {errors.fullName && (
                    <p className="mt-1 text-xs text-red-700">{errors.fullName.message}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="academicYear" className="block text-sm font-medium text-slate-700 mb-1">
                    Year
                  </label>
                  <select id="academicYear" className="input-field" {...register('academicYear')}>
                    {ACADEMIC_YEAR_OPTIONS.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="departmentName" className="block text-sm font-medium text-slate-700 mb-1">
                    Department
                  </label>
                  <input
                    id="departmentName"
                    type="text"
                    className="input-field"
                    {...register('departmentName')}
                  />
                  {errors.departmentName && (
                    <p className="mt-1 text-xs text-red-700">{errors.departmentName.message}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="hostelBlockId" className="block text-sm font-medium text-slate-700 mb-1">
                    Hostel Block
                  </label>
                  <select id="hostelBlockId" className="input-field" {...register('hostelBlockId')}>
                    <option value="">Select</option>
                    {hostels.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.code}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="roomNumber" className="block text-sm font-medium text-slate-700 mb-1">
                    Room No
                  </label>
                  <input
                    id="roomNumber"
                    type="text"
                    placeholder="e.g. 204"
                    className="input-field uppercase"
                    {...register('roomNumber')}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="emergencyContact" className="block text-sm font-medium text-slate-700 mb-1">
                    Parent Phone
                  </label>
                  <input
                    id="emergencyContact"
                    type="tel"
                    placeholder="10-digit number"
                    className="input-field"
                    {...register('emergencyContact')}
                  />
                  {errors.emergencyContact && (
                    <p className="mt-1 text-xs text-red-700">{errors.emergencyContact.message}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="homeAddress" className="block text-sm font-medium text-slate-700 mb-1">
                    Home Address
                  </label>
                  <input
                    id="homeAddress"
                    type="text"
                    placeholder="Optional"
                    className="input-field"
                    {...register('homeAddress')}
                  />
                  {errors.homeAddress && (
                    <p className="mt-1 text-xs text-red-700">{errors.homeAddress.message}</p>
                  )}
                </div>
              </div>

              {/* Update Documents */}
              <div className="rounded-xl border border-surface-border bg-surface-bg/70 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                  Update Documents
                </p>
                <div className={`grid grid-cols-1 gap-2.5 ${isFemale ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                  {[
                    { key: 'front', label: 'ID Front', updated: Boolean(newFront), icon: Upload },
                    { key: 'back', label: 'ID Back', updated: Boolean(newBack), icon: Upload },
                    ...(isFemale
                      ? [{ key: 'undertaking', label: 'Undertaking', updated: Boolean(newUndertaking), icon: FileCheck2 }]
                      : []),
                  ].map((doc) => {
                    const Icon = doc.icon;
                    return (
                      <label
                        key={doc.key}
                        className={`flex items-center justify-center gap-2 rounded-lg border border-dashed bg-white px-3 py-2.5 text-xs font-medium cursor-pointer transition-colors ${
                          doc.updated
                            ? 'border-emerald-300 text-emerald-700'
                            : 'border-slate-300 text-slate-700 hover:border-brand-400'
                        }`}
                      >
                        {uploadingDoc === doc.key ? (
                          <Spinner size="sm" />
                        ) : (
                          <Icon className="h-4 w-4 shrink-0" />
                        )}
                        <span>{doc.updated ? `${doc.label} ready` : doc.label}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            handleDocUpload(doc.key, file);
                          }}
                        />
                      </label>
                    );
                  })}
                </div>

                {scanningDoc && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-brand-700">
                    <Spinner size="sm" />
                    <span>
                      {scanningDoc === 'front'
                        ? 'Verifying ID card Front...'
                        : scanningDoc === 'back'
                          ? 'Verifying ID Back & reading parent number...'
                          : 'Scanning Undertaking numbers...'}
                    </span>
                  </div>
                )}

                {(idPhones.length > 0 || undPhones.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {idPhones.map((num) => (
                      <Badge key={`id-${num}`} tone="success" className="gap-1">
                        <Phone className="h-3 w-3" />
                        {formatPhoneDisplay(num)}
                        <button
                          type="button"
                          onClick={() => {
                            setPhonesTouched(true);
                            setIdPhones((prev) => prev.filter((p) => p !== num));
                          }}
                          aria-label={`Remove ${num}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                    {undPhones.map((num) => (
                      <Badge key={`und-${num}`} tone="warning" className="gap-1">
                        <Phone className="h-3 w-3" />
                        {formatPhoneDisplay(num)}
                        <button
                          type="button"
                          onClick={() => {
                            setPhonesTouched(true);
                            setUndPhones((prev) => prev.filter((p) => p !== num));
                          }}
                          aria-label={`Remove ${num}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmitting || Boolean(uploadingDoc || scanningDoc)}
                  className="btn-primary"
                >
                  {isSubmitting ? (
                    <>
                      <Spinner size="sm" className="border-white border-r-transparent" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      <span>Save Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
