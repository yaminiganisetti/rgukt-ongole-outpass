import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  GraduationCap,
  IdCard,
  Lock,
  Mail,
  Phone,
  Plus,
  ScanLine,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, extractApiError } from '../lib/api';
import { compressIdCardImage, estimateDataUrlKB } from '../lib/imageUtils';
import { extractPhonesFromImage, formatPhoneDisplay, normalizePhoneList } from '../lib/phoneOcr';
import {
  ACADEMIC_YEAR_OPTIONS,
  loginSchema,
  registerStaffSchema,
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
    title: 'Student Login',
    placeholder: 'O220001 or o220001@rguktong.ac.in',
  },
  {
    key: 'WARDEN',
    label: 'Warden',
    icon: ShieldCheck,
    title: 'Warden Login',
    placeholder: 'Email or 10-digit phone',
  },
  {
    key: 'SECURITY',
    label: 'Security',
    icon: ScanLine,
    title: 'Security Login',
    placeholder: 'Email or 10-digit phone',
  },
];

const ADMIN_ROLE_TAB = {
  key: 'ADMIN',
  label: 'Admin',
  icon: Settings,
  title: 'Admin Login',
  placeholder: 'Email or 10-digit phone',
};

const ALL_ROLE_TABS = [...PRIMARY_ROLE_TABS, ADMIN_ROLE_TAB];

export function LoginPage() {
  const { login, registerStudent } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedRole, setSelectedRole] = useState('STUDENT');
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [showPassword, setShowPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [serverError, setServerError] = useState('');
  const [staffRegSuccess, setStaffRegSuccess] = useState('');
  const [hostels, setHostels] = useState([]);
  const [gates, setGates] = useState([]);
  const [idCardFront, setIdCardFront] = useState('');
  const [idCardBack, setIdCardBack] = useState('');
  const [undertakingLetter, setUndertakingLetter] = useState('');
  const [idFrontPhones, setIdFrontPhones] = useState([]);
  const [idBackPhones, setIdBackPhones] = useState([]);
  const [undertakingPhones, setUndertakingPhones] = useState([]);
  const [scanningDoc, setScanningDoc] = useState(null);
  const [manualPhoneInput, setManualPhoneInput] = useState('');
  const [docError, setDocError] = useState('');
  const [compressingDoc, setCompressingDoc] = useState(null);

  const activeTab = ALL_ROLE_TABS.find((t) => t.key === selectedRole) || PRIMARY_ROLE_TABS[0];
  const isStudentTab = selectedRole === 'STUDENT';
  const isStaffRegisterable = selectedRole === 'WARDEN' || selectedRole === 'SECURITY';
  const isRegisterMode = (isStudentTab || isStaffRegisterable) && mode === 'register';
  const isStaffRegisterMode = isStaffRegisterable && mode === 'register';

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

  const staffRegisterForm = useForm({
    resolver: zodResolver(registerStaffSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      employeeCode: '',
      hostelBlockId: '',
      gateId: '',
      password: '',
      confirmPassword: '',
    },
  });

  const selectedGender = registerForm.watch('gender');

  useEffect(() => {
    if (!isRegisterMode) return;
    let active = true;
    if ((isStudentTab || selectedRole === 'WARDEN') && hostels.length === 0) {
      api
        .get('/auth/hostels', { _skipRefresh: true })
        .then((res) => {
          if (active) setHostels(res.data?.data?.hostels || []);
        })
        .catch(() => {});
    }
    if (selectedRole === 'SECURITY' && gates.length === 0) {
      api
        .get('/auth/gates', { _skipRefresh: true })
        .then((res) => {
          if (active) setGates(res.data?.data?.gates || []);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [isRegisterMode, isStudentTab, selectedRole, hostels.length, gates.length]);

  function switchRole(nextRole) {
    setSelectedRole(nextRole);
    setMode('login');
    setServerError('');
    setStaffRegSuccess('');
    loginForm.clearErrors();
    loginForm.reset({ identifier: '', password: '' });
  }

  function switchMode(nextMode) {
    setMode(nextMode);
    setServerError('');
    setStaffRegSuccess('');
    setDocError('');
    loginForm.clearErrors();
    registerForm.clearErrors();
    staffRegisterForm.clearErrors();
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
      setCompressingDoc(null);

      // Extract phone numbers client-side from original high-res photo (non-blocking)
      setScanningDoc(field);
      try {
        const extracted = await extractPhonesFromImage(file);
        if (field === 'front') {
          setIdFrontPhones(extracted);
        } else if (field === 'back') {
          setIdBackPhones(extracted);
        } else {
          setUndertakingPhones(extracted);
        }
        const currentParent = registerForm.getValues('emergencyContact')?.trim();
        if (!currentParent && extracted.length > 0 && (field === 'back' || field === 'front' || field === 'undertaking')) {
          registerForm.setValue('emergencyContact', extracted[0], { shouldValidate: true });
        }
      } catch {
        // OCR failure should never block account creation
      } finally {
        setScanningDoc((prev) => (prev === field ? null : prev));
      }
    } catch (err) {
      setDocError(err?.message || 'Unable to process image.');
      setCompressingDoc(null);
    }
  }

  function addManualUndertakingPhone() {
    const cleaned = normalizePhoneList([manualPhoneInput]);
    if (!cleaned.length) return;
    setUndertakingPhones((prev) => normalizePhoneList([...prev, ...cleaned]));
    setManualPhoneInput('');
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
      const extractedIdPhones = normalizePhoneList([...idFrontPhones, ...idBackPhones]);
      const extractedUndertakingPhones = normalizePhoneList(undertakingPhones);
      const user = await registerStudent({
        fullName: values.fullName,
        rollNumber: values.rollNumber.trim().toUpperCase(),
        email: values.email?.trim() || undefined,
        academicYear: values.academicYear,
        gender: values.gender,
        hostelBlockId: values.hostelBlockId || undefined,
        roomNumber: values.roomNumber?.trim().toUpperCase() || undefined,
        emergencyContact: values.emergencyContact?.trim() || extractedIdPhones[0] || extractedUndertakingPhones[0] || undefined,
        idCardFrontUrl: idCardFront,
        idCardBackUrl: idCardBack,
        undertakingLetterUrl: values.gender === 'FEMALE' ? undertakingLetter : undefined,
        extractedIdPhones,
        extractedUndertakingPhones,
        password: values.password,
      });
      navigate(getRoleHomePath(user.role), { replace: true });
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to create account. Please try again.'));
    }
  }

  async function onStaffRegisterSubmit(values) {
    setServerError('');
    setStaffRegSuccess('');
    try {
      const res = await api.post(
        '/auth/register-staff',
        {
          role: selectedRole,
          fullName: values.fullName,
          email: values.email,
          phone: values.phone.replace(/[\s\-()]/g, ''),
          employeeCode: values.employeeCode?.trim() || undefined,
          hostelBlockId: selectedRole === 'WARDEN' && values.hostelBlockId ? values.hostelBlockId : undefined,
          gateId: selectedRole === 'SECURITY' && values.gateId ? values.gateId : undefined,
          password: values.password,
        },
        { _skipRefresh: true }
      );
      setStaffRegSuccess(
        res.data?.message ||
          `Account submitted. An Admin must activate your ${selectedRole === 'WARDEN' ? 'Warden' : 'Security'} account before you can sign in.`
      );
      staffRegisterForm.reset();
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to create account. Please try again.'));
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface-bg">
      {/* Left Institutional Maroon Panel */}
      <div className="hidden lg:flex lg:w-[40%] bg-gradient-to-b from-brand-800 via-brand-700 to-brand-900 text-white px-12 py-12 flex-col justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white p-1 shadow-sm overflow-hidden">
            <img
              src="/rgukt-logo.jpg"
              alt="RGUKT Ongole Logo"
              className="h-full w-full object-contain rounded-lg"
            />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-brand-100 leading-tight">
              RGUKT Ongole
            </p>
            <p className="text-sm font-bold tracking-tight text-white">
              Rajiv Gandhi University
            </p>
          </div>
        </div>

        <div className="max-w-sm">
          <h1 className="text-4xl font-extrabold tracking-tight leading-tight text-white">
            CampusPass
          </h1>
          <p className="mt-3 text-base text-brand-100/90 leading-relaxed">
            Digital hostel outpass portal for students, wardens, and gate security.
          </p>
        </div>

        <div className="pt-6 border-t border-white/15 flex items-center gap-6 text-xs font-medium text-brand-100">
          <span>Apply Online</span>
          <span className="h-1 w-1 rounded-full bg-white/40" aria-hidden="true" />
          <span>Warden Approval</span>
          <span className="h-1 w-1 rounded-full bg-white/40" aria-hidden="true" />
          <span>QR Gate Pass</span>
        </div>
      </div>

      {/* Right Auth Panel */}
      <div className="flex-1 flex flex-col justify-center items-center px-5 py-8 sm:p-10 bg-surface-bg overflow-y-auto">
        <div className={`w-full transition-all ${isRegisterMode ? 'max-w-[520px]' : 'max-w-[400px]'}`}>
          <div className="lg:hidden mb-6 flex items-center justify-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white p-1 shadow-sm ring-1 ring-surface-border overflow-hidden">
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

          <div className="rounded-2xl border border-surface-border bg-white p-6 sm:p-8 shadow-elevated">
            {isRegisterMode ? (
              <div className="mb-5">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-surface-muted hover:text-brand-700 mb-3"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to sign in</span>
                </button>
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  {isStaffRegisterMode
                    ? selectedRole === 'WARDEN'
                      ? 'Create Warden Account'
                      : 'Create Security Account'
                    : 'Create Account'}
                </h2>
              </div>
            ) : (
              <>
                <div className="mb-5 text-center">
                  <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                    {activeTab.title}
                  </h2>
                </div>

                {/* Role Selector */}
                {selectedRole !== 'ADMIN' && (
                  <div
                    role="tablist"
                    aria-label="Campus role selector"
                    className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 mb-6"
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
                          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-all ${
                            isActive
                              ? 'bg-brand-700 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {serverError && (
              <Alert tone="error" className="mb-4">
                {serverError}
              </Alert>
            )}

            {isStaffRegisterMode ? (
              staffRegSuccess ? (
                <div className="space-y-4">
                  <Alert tone="success">{staffRegSuccess}</Alert>
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="btn-primary w-full"
                  >
                    Back to sign in
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={staffRegisterForm.handleSubmit(onStaffRegisterSubmit)}
                  className="space-y-3.5"
                  noValidate
                >
                  <div>
                    <label htmlFor="staffFullName" className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staffFullName"
                        type="text"
                        placeholder="Your full name"
                        className="input-field pl-10 py-2"
                        {...staffRegisterForm.register('fullName')}
                      />
                    </div>
                    {staffRegisterForm.formState.errors.fullName && (
                      <p className="mt-1 text-xs text-brand-700">
                        {staffRegisterForm.formState.errors.fullName.message}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="staffEmail" className="block text-xs font-semibold text-slate-700 mb-1">
                        Email
                      </label>
                      <div className="relative">
                        <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="staffEmail"
                          type="email"
                          placeholder="name@rguktong.ac.in"
                          className="input-field pl-10 py-2"
                          {...staffRegisterForm.register('email')}
                        />
                      </div>
                      {staffRegisterForm.formState.errors.email && (
                        <p className="mt-1 text-xs text-brand-700">
                          {staffRegisterForm.formState.errors.email.message}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="staffPhone" className="block text-xs font-semibold text-slate-700 mb-1">
                        Phone Number
                      </label>
                      <div className="relative">
                        <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="staffPhone"
                          type="tel"
                          placeholder="10-digit number"
                          className="input-field pl-10 py-2"
                          {...staffRegisterForm.register('phone')}
                        />
                      </div>
                      {staffRegisterForm.formState.errors.phone && (
                        <p className="mt-1 text-xs text-brand-700">
                          {staffRegisterForm.formState.errors.phone.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="employeeCode" className="block text-xs font-semibold text-slate-700 mb-1">
                        Employee ID (optional)
                      </label>
                      <input
                        id="employeeCode"
                        type="text"
                        placeholder={selectedRole === 'WARDEN' ? 'e.g. WRD-102' : 'e.g. SEC-102'}
                        className="input-field py-2 uppercase"
                        {...staffRegisterForm.register('employeeCode')}
                      />
                    </div>

                    {selectedRole === 'WARDEN' ? (
                      <div>
                        <label htmlFor="staffHostel" className="block text-xs font-semibold text-slate-700 mb-1">
                          Hostel Block
                        </label>
                        <select
                          id="staffHostel"
                          className="input-field py-2"
                          {...staffRegisterForm.register('hostelBlockId')}
                        >
                          <option value="">Select</option>
                          {hostels.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.code}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label htmlFor="staffGate" className="block text-xs font-semibold text-slate-700 mb-1">
                          Assigned Gate
                        </label>
                        <select
                          id="staffGate"
                          className="input-field py-2"
                          {...staffRegisterForm.register('gateId')}
                        >
                          <option value="">Select</option>
                          {gates.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.code} · {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="staffPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="staffPassword"
                          type={showRegPassword ? 'text' : 'password'}
                          placeholder="Strong password"
                          className="input-field py-2 pr-10"
                          {...staffRegisterForm.register('password')}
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
                      {staffRegisterForm.formState.errors.password && (
                        <p className="mt-1 text-xs text-brand-700">
                          {staffRegisterForm.formState.errors.password.message}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="staffConfirmPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <input
                          id="staffConfirmPassword"
                          type={showConfirmPassword ? 'text' : 'password'}
                          placeholder="Re-enter password"
                          className="input-field py-2 pr-10"
                          {...staffRegisterForm.register('confirmPassword')}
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
                      {staffRegisterForm.formState.errors.confirmPassword && (
                        <p className="mt-1 text-xs text-brand-700">
                          {staffRegisterForm.formState.errors.confirmPassword.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-surface-muted">
                    Requires Admin activation before first sign in.
                  </p>

                  <button
                    type="submit"
                    disabled={staffRegisterForm.formState.isSubmitting}
                    className="btn-primary w-full mt-1"
                  >
                    {staffRegisterForm.formState.isSubmitting ? (
                      <>
                        <Spinner size="sm" className="border-white border-r-transparent" />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      'Create account'
                    )}
                  </button>
                </form>
              )
            ) : isRegisterMode ? (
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

                {/* Documents: ID Card Front & Back (+ Undertaking Letter if Female) */}
                <div className="rounded-xl border border-surface-border bg-surface-bg/70 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <IdCard className="h-4 w-4 text-brand-700 shrink-0" />
                    <p className="text-xs font-semibold text-slate-800">
                      College ID Card{selectedGender === 'FEMALE' ? ' & Undertaking' : ''} <span className="text-brand-700">*</span>
                    </p>
                  </div>

                  {docError && <Alert tone="error" className="py-2 text-xs">{docError}</Alert>}

                  <div className={`grid grid-cols-1 gap-2.5 ${selectedGender === 'FEMALE' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {[
                      {
                        key: 'front',
                        label: 'ID Front',
                        value: idCardFront,
                        icon: Upload,
                        clear: () => {
                          setIdCardFront('');
                          setIdFrontPhones([]);
                        },
                      },
                      {
                        key: 'back',
                        label: 'ID Back',
                        value: idCardBack,
                        icon: Upload,
                        clear: () => {
                          setIdCardBack('');
                          setIdBackPhones([]);
                        },
                      },
                      ...(selectedGender === 'FEMALE'
                        ? [
                            {
                              key: 'undertaking',
                              label: 'Undertaking',
                              value: undertakingLetter,
                              icon: FileCheck2,
                              clear: () => {
                                setUndertakingLetter('');
                                setUndertakingPhones([]);
                              },
                            },
                          ]
                        : []),
                    ].map((doc) => {
                      const Icon = doc.icon;
                      return (
                        <div
                          key={doc.key}
                          className={`rounded-lg border border-dashed bg-white p-2 flex flex-col justify-between gap-1.5 transition-colors ${
                            doc.value ? 'border-emerald-300' : 'border-slate-300 hover:border-brand-400'
                          }`}
                        >
                          {doc.value ? (
                            <>
                              <div className="aspect-[16/10] w-full overflow-hidden rounded bg-slate-100">
                                <img src={doc.value} alt={doc.label} className="h-full w-full object-contain" />
                              </div>
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  {doc.label} ({estimateDataUrlKB(doc.value)}KB)
                                </span>
                                <button
                                  type="button"
                                  onClick={doc.clear}
                                  className="text-slate-400 hover:text-red-700"
                                  aria-label={`Remove ${doc.label}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </>
                          ) : (
                            <label className="flex flex-col items-center justify-center py-3 px-1 text-center cursor-pointer rounded transition-colors hover:bg-brand-50/40">
                              {compressingDoc === doc.key ? (
                                <Spinner size="sm" />
                              ) : (
                                <Icon className="h-4 w-4 text-slate-500 mb-1" />
                              )}
                              <span className="text-[11px] font-semibold text-slate-700">{doc.label}</span>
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

                  {/* Extracted Phone Numbers Preview */}
                  {(scanningDoc ||
                    idFrontPhones.length > 0 ||
                    idBackPhones.length > 0 ||
                    undertakingPhones.length > 0 ||
                    (selectedGender === 'FEMALE' && undertakingLetter)) && (
                    <div className="pt-2 border-t border-surface-border space-y-2">
                      {scanningDoc && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-brand-700">
                          <Spinner size="sm" />
                          <span>
                            Extracting numbers from{' '}
                            {scanningDoc === 'front'
                              ? 'ID Front'
                              : scanningDoc === 'back'
                                ? 'ID Back'
                                : 'Undertaking'}
                            ...
                          </span>
                        </div>
                      )}

                      {normalizePhoneList([...idFrontPhones, ...idBackPhones]).length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase text-surface-muted mr-0.5">
                            ID:
                          </span>
                          {normalizePhoneList([...idFrontPhones, ...idBackPhones]).map((num) => (
                            <span
                              key={`id-${num}`}
                              className="inline-flex items-center gap-1 rounded-full bg-white border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                            >
                              <Phone className="h-3 w-3" />
                              {formatPhoneDisplay(num)}
                              <button
                                type="button"
                                onClick={() => {
                                  setIdFrontPhones((prev) => prev.filter((p) => p !== num));
                                  setIdBackPhones((prev) => prev.filter((p) => p !== num));
                                }}
                                aria-label={`Remove ${num}`}
                                className="text-slate-400 hover:text-red-700"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {(undertakingPhones.length > 0 || (selectedGender === 'FEMALE' && undertakingLetter)) && (
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-semibold uppercase text-surface-muted mr-0.5">
                              Undertaking:
                            </span>
                            {undertakingPhones.map((num) => (
                              <span
                                key={`und-${num}`}
                                className="inline-flex items-center gap-1 rounded-full bg-white border border-brand-200 px-2 py-0.5 text-[11px] font-medium text-brand-800"
                              >
                                <Phone className="h-3 w-3" />
                                {formatPhoneDisplay(num)}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setUndertakingPhones((prev) => prev.filter((p) => p !== num))
                                  }
                                  aria-label={`Remove ${num}`}
                                  className="text-slate-400 hover:text-red-700"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="tel"
                              value={manualPhoneInput}
                              onChange={(e) => setManualPhoneInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addManualUndertakingPhone();
                                }
                              }}
                              placeholder="Add missed number"
                              className="input-field py-1 px-2.5 text-[11px] max-w-[160px]"
                            />
                            <button
                              type="button"
                              onClick={addManualUndertakingPhone}
                              className="inline-flex items-center gap-1 rounded-lg border border-surface-border bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Plus className="h-3 w-3" />
                              Add
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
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
                    'Create account'
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="identifier" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isStudentTab ? 'Student ID or Email' : 'Email or Phone'}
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
                    'Sign in'
                  )}
                </button>
              </form>
            )}

            {!isRegisterMode && (
              <div className="mt-6 pt-4 border-t border-surface-border flex items-center justify-between gap-2 text-xs">
                {selectedRole === 'ADMIN' ? (
                  <button
                    type="button"
                    onClick={() => switchRole('STUDENT')}
                    className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to login</span>
                  </button>
                ) : (isStudentTab || isStaffRegisterable) ? (
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-semibold text-brand-700 hover:underline"
                  >
                    Create account
                  </button>
                ) : (
                  <span />
                )}

                {selectedRole !== 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => switchRole('ADMIN')}
                    className="font-medium text-surface-muted hover:text-brand-700 hover:underline"
                  >
                    Admin
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
