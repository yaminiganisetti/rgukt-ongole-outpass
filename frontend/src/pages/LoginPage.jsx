import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Building2,
  Eye,
  EyeOff,
  FileCheck2,
  GraduationCap,
  IdCard,
  Lock,
  Mail,
  Phone,
  ScanLine,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, extractApiError } from '../lib/api';
import { compressIdCardImage, estimateDataUrlKB } from '../lib/imageUtils';
import {
  ACADEMIC_YEAR_OPTIONS,
  loginSchema,
  registerStudentSchema,
  studentLoginSchema,
} from '../lib/authSchemas';
import { getRoleHomePath } from '../lib/format';
import { Alert, Spinner } from '../components/ui/Primitives';

const PRIMARY_ROLE_TABS = [
  {
    key: 'STUDENT',
    label: 'Student',
    icon: GraduationCap,
    title: 'Student Portal',
    subtitle: 'All batches · studentid@rguktong.ac.in',
    placeholder: 'O220001 or o220001@rguktong.ac.in',
  },
  {
    key: 'WARDEN',
    label: 'Warden',
    icon: ShieldCheck,
    title: 'Warden Portal',
    subtitle: 'Sign in with email or phone number',
    placeholder: 'warden@college.edu or 10-digit phone',
  },
  {
    key: 'SECURITY',
    label: 'Security',
    icon: ScanLine,
    title: 'Security Gate',
    subtitle: 'Sign in with email or phone number',
    placeholder: 'security@college.edu or 10-digit phone',
  },
];

const ADMIN_ROLE_TAB = {
  key: 'ADMIN',
  label: 'Admin',
  icon: Settings,
  title: 'Admin Portal',
  subtitle: 'Sign in with email or phone number',
  placeholder: 'admin@college.edu or 10-digit phone',
};

const ALL_ROLE_TABS = [...PRIMARY_ROLE_TABS, ADMIN_ROLE_TAB];

export function LoginPage() {
  const { login, registerStudent } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedRole, setSelectedRole] = useState('STUDENT');
  const [mode, setMode] = useState('login'); // 'login' | 'register' (Student only)
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [serverError, setServerError] = useState('');
  const [hostels, setHostels] = useState([]);
  const [idCardFront, setIdCardFront] = useState('');
  const [idCardBack, setIdCardBack] = useState('');
  const [undertakingLetter, setUndertakingLetter] = useState('');
  const [docError, setDocError] = useState('');
  const [compressingDoc, setCompressingDoc] = useState(null);

  const activeTab = ALL_ROLE_TABS.find((t) => t.key === selectedRole) || PRIMARY_ROLE_TABS[0];
  const isStudentTab = selectedRole === 'STUDENT';
  const isRegisterMode = isStudentTab && mode === 'register';

  const loginForm = useForm({
    resolver: zodResolver(isStudentTab ? studentLoginSchema : loginSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const registerForm = useForm({
    resolver: zodResolver(registerStudentSchema),
    defaultValues: {
      fullName: '',
      rollNumber: '',
      email: '',
      academicYear: 'E1',
      gender: 'MALE',
      hostelBlockId: '',
      roomNumber: '',
      emergencyContact: '',
      password: '',
      confirmPassword: '',
    },
  });

  const selectedGender = registerForm.watch('gender');

  useEffect(() => {
    if (!isRegisterMode || hostels.length > 0) return;
    let active = true;
    api
      .get('/auth/hostels', { _skipRefresh: true })
      .then((res) => {
        if (active) setHostels(res.data?.data?.hostels || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isRegisterMode, hostels.length]);

  function switchRole(nextRole) {
    setSelectedRole(nextRole);
    setMode('login');
    setServerError('');
    loginForm.clearErrors();
    loginForm.reset({ identifier: '', password: '' });
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setServerError('');
    setDocError('');
    loginForm.clearErrors();
    registerForm.clearErrors();
  }

  async function handleDocUpload(field, file) {
    if (!file) return;
    setDocError('');
    setCompressingDoc(field);
    try {
      const dataUrl = await compressIdCardImage(file);
      if (field === 'front') setIdCardFront(dataUrl);
      else if (field === 'back') setIdCardBack(dataUrl);
      else setUndertakingLetter(dataUrl);
    } catch (err) {
      setDocError(err?.message || 'Unable to process image.');
    } finally {
      setCompressingDoc(null);
    }
  }

  async function onLoginSubmit(values) {
    setServerError('');
    try {
      const user = await login({
        identifier: values.identifier,
        password: values.password,
        portalRole: selectedRole,
      });
      const from = location.state?.from;
      const target =
        from && from !== '/login' && from !== '/unauthorized'
          ? from
          : getRoleHomePath(user.role);
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to sign in. Please verify your credentials.'));
    }
  }

  async function onRegisterSubmit(values) {
    setServerError('');
    setDocError('');
    if (!idCardFront || !idCardBack) {
      setDocError('Please upload both Front and Back photos of your College ID card.');
      return;
    }
    if (values.gender === 'FEMALE' && !undertakingLetter) {
      setDocError('Female students must upload the signed undertaking letter.');
      return;
    }
    try {
      const user = await registerStudent({
        fullName: values.fullName,
        rollNumber: values.rollNumber.trim().toUpperCase(),
        email: values.email?.trim() || undefined,
        academicYear: values.academicYear,
        gender: values.gender,
        hostelBlockId: values.hostelBlockId || undefined,
        roomNumber: values.roomNumber?.trim().toUpperCase() || undefined,
        emergencyContact: values.emergencyContact?.trim() || undefined,
        idCardFrontUrl: idCardFront,
        idCardBackUrl: idCardBack,
        undertakingLetterUrl: values.gender === 'FEMALE' ? undertakingLetter : undefined,
        password: values.password,
      });
      navigate(getRoleHomePath(user.role), { replace: true });
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to create account. Please try again.'));
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-white">
      {/* Left Institutional Maroon Panel */}
      <div className="hidden lg:flex lg:w-[44%] bg-gradient-to-b from-brand-800 via-brand-700 to-brand-900 text-white px-12 py-11 flex-col justify-between">
        <div>
          <div className="flex items-center gap-3.5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-sm overflow-hidden">
              <img
                src="/rgukt-logo.jpg"
                alt="RGUKT Ongole Logo"
                className="h-full w-full object-contain rounded-lg"
              />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-100 leading-tight">
                Rajiv Gandhi University of Knowledge Technologies
              </p>
              <p className="text-lg font-extrabold tracking-tight text-white">
                RGUKT ONGOLE
              </p>
            </div>
          </div>

          <div className="mt-10 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-white">
            <ShieldCheck className="h-3.5 w-3.5 text-brand-100" />
            <span>Smart Outpass System</span>
          </div>

          <h1 className="mt-6 text-[2.35rem] font-extrabold tracking-tight leading-[1.12] text-white">
            Digital Permission. Secure Campus. Smarter RGUKT.
          </h1>

          <p className="mt-5 text-[15px] text-brand-100 leading-relaxed max-w-md">
            Paperless hostel outpasses with warden approvals, separate OUT &amp; IN QR verification,
            and live gate tracking.
          </p>
        </div>

        <div className="pt-8 border-t border-white/15 grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
            <p className="text-sm font-bold text-white">Dual QR</p>
            <p className="mt-1 text-[11px] leading-snug text-brand-100">OUT &amp; IN passes</p>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
            <p className="text-sm font-bold text-white">3 Portals</p>
            <p className="mt-1 text-[11px] leading-snug text-brand-100">Student, Warden, Gate</p>
          </div>
          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
            <p className="text-sm font-bold text-white">Audit Log</p>
            <p className="mt-1 text-[11px] leading-snug text-brand-100">Verified timestamps</p>
          </div>
        </div>
      </div>

      {/* Right Auth Card Panel */}
      <div className="flex-1 flex flex-col justify-center items-center px-5 py-8 sm:p-10 bg-white overflow-y-auto">
        <div className={`w-full transition-all ${isRegisterMode ? 'max-w-[540px]' : 'max-w-[440px]'}`}>
          <div className="lg:hidden mb-6 flex items-center justify-center gap-2.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200 overflow-hidden">
              <img
                src="/rgukt-logo.jpg"
                alt="RGUKT Ongole Logo"
                className="h-full w-full object-contain rounded-lg"
              />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-brand-700 leading-tight">
                RGUKT Ongole
              </p>
              <p className="text-base font-extrabold text-slate-900 leading-tight">CampusPass</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8 shadow-elevated">
            <div className="mb-5">
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                {isRegisterMode ? 'Create Student Account' : activeTab.title}
              </h2>
              <p className="mt-0.5 text-xs text-surface-muted">
                {isRegisterMode
                  ? 'Register with your RGUKT Student ID (all batches)'
                  : activeTab.subtitle}
              </p>
            </div>

            {/* 3-Role Primary Selector */}
            <div
              role="tablist"
              aria-label="Campus role selector"
              className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 mb-5"
            >
              {PRIMARY_ROLE_TABS.map(({ key, label, icon: Icon }) => {
                const isActive = key === selectedRole;
                return (
                  <button
                    key={key}
                    role="tab"
                    type="button"
                    aria-selected={isActive}
                    onClick={() => switchRole(key)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-brand-700 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {serverError && (
              <Alert tone="error" className="mb-4">
                {serverError}
              </Alert>
            )}

            {isRegisterMode ? (
              <form onSubmit={registerForm.handleSubmit(onRegisterSubmit)} className="space-y-3.5" noValidate>
                <div>
                  <label htmlFor="fullName" className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="fullName"
                      type="text"
                      placeholder="Your full name"
                      className="input-field pl-10 py-2"
                      {...registerForm.register('fullName')}
                    />
                  </div>
                  {registerForm.formState.errors.fullName && (
                    <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.fullName.message}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="rollNumber" className="block text-xs font-semibold text-slate-700 mb-1">
                      College ID
                    </label>
                    <div className="relative">
                      <GraduationCap className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="rollNumber"
                        type="text"
                        placeholder="O220001"
                        className="input-field pl-10 py-2 uppercase"
                        {...registerForm.register('rollNumber')}
                      />
                    </div>
                    {registerForm.formState.errors.rollNumber && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.rollNumber.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="academicYear" className="block text-xs font-semibold text-slate-700 mb-1">
                      Year
                    </label>
                    <select
                      id="academicYear"
                      className="input-field py-2"
                      {...registerForm.register('academicYear')}
                    >
                      {ACADEMIC_YEAR_OPTIONS.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                    {registerForm.formState.errors.academicYear && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.academicYear.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="gender" className="block text-xs font-semibold text-slate-700 mb-1">
                      Gender
                    </label>
                    <select
                      id="gender"
                      className="input-field py-2"
                      {...registerForm.register('gender')}
                    >
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="hostelBlockId" className="block text-xs font-semibold text-slate-700 mb-1">
                      Hostel Block
                    </label>
                    <div className="relative">
                      <Building2 className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        id="hostelBlockId"
                        className="input-field pl-9 py-2"
                        {...registerForm.register('hostelBlockId')}
                      >
                        <option value="">Select</option>
                        {hostels.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.code}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="roomNumber" className="block text-xs font-semibold text-slate-700 mb-1">
                      Hostel Room
                    </label>
                    <input
                      id="roomNumber"
                      type="text"
                      placeholder="e.g. 204"
                      className="input-field py-2 uppercase"
                      {...registerForm.register('roomNumber')}
                    />
                    {registerForm.formState.errors.roomNumber && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.roomNumber.message}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="emergencyContact" className="block text-xs font-semibold text-slate-700 mb-1">
                      Parent Phone
                    </label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="emergencyContact"
                        type="tel"
                        placeholder="10-digit number"
                        className="input-field pl-10 py-2"
                        {...registerForm.register('emergencyContact')}
                      />
                    </div>
                    {registerForm.formState.errors.emergencyContact && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.emergencyContact.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="regEmail" className="block text-xs font-semibold text-slate-700 mb-1">
                      Email (optional)
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="regEmail"
                        type="email"
                        placeholder="o220001@rguktong.ac.in"
                        className="input-field pl-10 py-2"
                        {...registerForm.register('email')}
                      />
                    </div>
                    {registerForm.formState.errors.email && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.email.message}</p>
                    )}
                  </div>
                </div>

                {/* Verification Documents: ID Card Front & Back (+ Undertaking Letter if Female) */}
                <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <IdCard className="h-4 w-4 text-brand-700 shrink-0" />
                    <p className="text-xs font-semibold text-slate-900">
                      College ID Card (Front &amp; Back){selectedGender === 'FEMALE' ? ' + Undertaking Letter' : ''} <span className="text-brand-700">*</span>
                    </p>
                  </div>

                  {docError && <Alert tone="error" className="py-2 text-xs">{docError}</Alert>}

                  <div className={`grid grid-cols-1 gap-2.5 ${selectedGender === 'FEMALE' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {[
                      { key: 'front', label: 'ID Front', value: idCardFront, icon: Upload, clear: () => setIdCardFront('') },
                      { key: 'back', label: 'ID Back', value: idCardBack, icon: Upload, clear: () => setIdCardBack('') },
                      ...(selectedGender === 'FEMALE'
                        ? [{ key: 'undertaking', label: 'Undertaking', value: undertakingLetter, icon: FileCheck2, clear: () => setUndertakingLetter('') }]
                        : []),
                    ].map((doc) => {
                      const Icon = doc.icon;
                      return (
                        <div
                          key={doc.key}
                          className="rounded-lg border border-dashed border-brand-300 bg-white p-2 flex flex-col justify-between gap-1.5"
                        >
                          {doc.value ? (
                            <>
                              <div className="aspect-[16/10] w-full overflow-hidden rounded bg-slate-100">
                                <img src={doc.value} alt={doc.label} className="h-full w-full object-contain" />
                              </div>
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="font-semibold text-slate-700">
                                  {doc.label} ({estimateDataUrlKB(doc.value)}KB)
                                </span>
                                <button
                                  type="button"
                                  onClick={doc.clear}
                                  className="inline-flex items-center gap-0.5 text-red-700 hover:underline font-medium"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </>
                          ) : (
                            <label className="flex flex-col items-center justify-center py-3 px-1 text-center cursor-pointer hover:bg-brand-50/40 rounded transition-colors">
                              {compressingDoc === doc.key ? (
                                <Spinner size="sm" />
                              ) : (
                                <Icon className="h-4 w-4 text-brand-700 mb-1" />
                              )}
                              <span className="text-[11px] font-semibold text-slate-800">{doc.label}</span>
                              <span className="text-[10px] text-surface-muted">Upload photo</span>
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
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="regPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="regPassword"
                        type={showRegPassword ? 'text' : 'password'}
                        placeholder="Strong password"
                        className="input-field py-2 pr-10"
                        {...registerForm.register('password')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                      >
                        {showRegPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {registerForm.formState.errors.password && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.password.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="confirmPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <input
                        id="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Re-enter password"
                        className="input-field py-2 pr-10"
                        {...registerForm.register('confirmPassword')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {registerForm.formState.errors.confirmPassword && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.confirmPassword.message}</p>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={registerForm.formState.isSubmitting}
                  className="btn-primary w-full mt-1"
                >
                  {registerForm.formState.isSubmitting ? (
                    <>
                      <Spinner size="sm" className="border-white border-r-transparent" />
                      <span>Creating account...</span>
                    </>
                  ) : (
                    'Create Student Account'
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="identifier" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isStudentTab ? 'Student ID or RGUKT Email' : 'Email or Phone number'}
                  </label>
                  <div className="relative">
                    {isStudentTab ? (
                      <GraduationCap className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    ) : (
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    )}
                    <input
                      id="identifier"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      placeholder={activeTab.placeholder}
                      className="input-field pl-10"
                      {...loginForm.register('identifier')}
                    />
                  </div>
                  {loginForm.formState.errors.identifier && (
                    <p className="mt-1 text-xs text-brand-700">{loginForm.formState.errors.identifier.message}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <Link
                      to="/forgot-password"
                      className="text-xs font-medium text-brand-700 hover:underline"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      className="input-field pl-10 pr-10"
                      {...loginForm.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-brand-700">{loginForm.formState.errors.password.message}</p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting}
                  className="btn-primary w-full mt-1"
                >
                  {loginForm.formState.isSubmitting ? (
                    <>
                      <Spinner size="sm" className="border-white border-r-transparent" />
                      <span>Signing in...</span>
                    </>
                  ) : (
                    `Sign in as ${activeTab.label}`
                  )}
                </button>
              </form>
            )}

            <div className="mt-5 pt-4 border-t border-surface-border flex items-center justify-between gap-2 text-xs text-surface-muted">
              {isStudentTab ? (
                <button
                  type="button"
                  onClick={() => switchMode(isRegisterMode ? 'login' : 'register')}
                  className="font-semibold text-brand-700 hover:underline"
                >
                  {isRegisterMode ? 'Already have an account? Sign in' : 'Create account'}
                </button>
              ) : (
                <span>RGUKT Ongole</span>
              )}

              <button
                type="button"
                onClick={() => switchRole(selectedRole === 'ADMIN' ? 'STUDENT' : 'ADMIN')}
                className="font-semibold text-slate-600 hover:text-brand-700 hover:underline"
              >
                {selectedRole === 'ADMIN' ? 'Portal login' : 'Admin sign in'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
