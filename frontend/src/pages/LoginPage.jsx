import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle2,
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
  areImagesLikelySame,
  formatPhoneDisplay,
  namesMatch,
  normalizePhoneList,
  rollsMatch,
} from '../lib/phoneOcr';
import { scanIdCardSmart, scanUndertakingSmart } from '../lib/documentScanner';
import { CameraCaptureModal } from '../components/ui/CameraCaptureModal';
import { GoogleSignInButton } from '../components/auth/GoogleSignInButton';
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
  const { login, loginWithGoogle, exchangeGoogleCode, registerStudent } = useAuth();
  const [googleLoading, setGoogleLoading] = useState(false);
  const handledGoogleRedirectRef = useRef(false);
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
  const [idCardFront, setIdCardFront] = useState('');
  const [idCardBack, setIdCardBack] = useState('');
  const [undertakingLetter, setUndertakingLetter] = useState('');
  const [idBackPhones, setIdBackPhones] = useState([]);
  const [verifiedFrontMeta, setVerifiedFrontMeta] = useState(null);
  const [verifiedBackMeta, setVerifiedBackMeta] = useState(null);
  const [undertakingPhones, setUndertakingPhones] = useState([]);
  const [scanningDoc, setScanningDoc] = useState(null);
  const [cameraField, setCameraField] = useState(null); // 'front' | 'back' | 'undertaking' | null
  const [docError, setDocError] = useState('');
  const [docNotice, setDocNotice] = useState('');
  const [compressingDoc, setCompressingDoc] = useState(null);
  const fileInputRefs = useRef({});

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
      password: '',
      confirmPassword: '',
    },
  });

  const selectedGender = registerForm.watch('gender');

  useEffect(() => {
    if (!isRegisterMode || !isStudentTab || hostels.length > 0) return;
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
  }, [isRegisterMode, isStudentTab, hostels.length]);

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
    setDocNotice('');
    loginForm.clearErrors();
    registerForm.clearErrors();
    staffRegisterForm.clearErrors();
  }

  async function handleDocUpload(field, file) {
    if (!file) return;
    setDocError('');
    setDocNotice('');
    setCompressingDoc(field);
    try {
      // Compress & validate image format/size first
      const dataUrl = await compressIdCardImage(file);
      setCompressingDoc(null);

      if (field === 'front' || field === 'back') {
        const expectedRoll = registerForm.getValues('rollNumber')?.trim().toUpperCase() || '';
        const expectedName = registerForm.getValues('fullName')?.trim() || '';
        if (!expectedName || !expectedRoll) {
          setDocError('Enter your Full Name and College ID before uploading your ID card.');
          return;
        }

        // Prevent uploading the same photo for both Front and Back
        const otherSideUrl = field === 'front' ? idCardBack : idCardFront;
        if (otherSideUrl && (await areImagesLikelySame(dataUrl, otherSideUrl))) {
          setDocError(
            field === 'front'
              ? 'ID Front cannot be the same photo as ID Back. Upload the Front side.'
              : 'ID Back cannot be the same photo as ID Front. Upload the Back side.'
          );
          return;
        }

        // Strictly verify this is the student's own RGUKT college ID card before accepting it
        setScanningDoc(field);
        try {
          const result = await scanIdCardSmart(file, dataUrl, field, expectedRoll, expectedName);

          if (!result.isValid) {
            if (field === 'front') {
              setIdCardFront('');
              setVerifiedFrontMeta(null);
            } else {
              setIdCardBack('');
              setIdBackPhones([]);
              setVerifiedBackMeta(null);
            }
            setDocError(result.reason || 'Please upload a valid photo of your own RGUKT ID card.');
            return;
          }

          if (field === 'front') {
            setIdCardFront(dataUrl);
            setVerifiedFrontMeta({
              rollNumber: result.cardRollNumber || '',
              fullName: result.cardStudentName || '',
            });
          } else if (!result.parentPhones?.length) {
            setIdCardBack('');
            setIdBackPhones([]);
            setVerifiedBackMeta(null);
            registerForm.setValue('emergencyContact', '', { shouldValidate: false });
            setDocError(
              'Could not read Parent Phone clearly from ID Back. Upload a clearer, close-up, well-lit photo.'
            );
            return;
          } else {
            setIdCardBack(dataUrl);
            setIdBackPhones(result.parentPhones);
            setVerifiedBackMeta({
              rollNumber: result.cardRollNumber || '',
              fullName: result.cardStudentName || '',
            });
            registerForm.setValue('emergencyContact', result.parentPhones[0], { shouldValidate: true });
          }
        } catch {
          if (field === 'front') {
            setIdCardFront('');
            setVerifiedFrontMeta(null);
          } else {
            setIdCardBack('');
            setIdBackPhones([]);
            setVerifiedBackMeta(null);
          }
          setDocError('Could not verify ID card photo. Please upload a clearer photo.');
        } finally {
          setScanningDoc((prev) => (prev === field ? null : prev));
        }
        return;
      }

      // Undertaking letter: verify it is a genuine undertaking letter and extract
      // ONLY parent/guardian numbers (never student phone)
      if (
        (idCardFront && (await areImagesLikelySame(dataUrl, idCardFront))) ||
        (idCardBack && (await areImagesLikelySame(dataUrl, idCardBack)))
      ) {
        setDocError('Undertaking letter cannot be the same photo as your ID card.');
        return;
      }
      setScanningDoc('undertaking');
      try {
        const result = await scanUndertakingSmart(file, dataUrl);
        if (!result.isValid) {
          setUndertakingLetter('');
          setUndertakingPhones([]);
          setDocError(
            result.reason || 'Please upload a valid signed undertaking letter photo.'
          );
          return;
        }
        setUndertakingLetter(dataUrl);
        setUndertakingPhones(result.phones || []);
      } catch {
        setUndertakingLetter('');
        setUndertakingPhones([]);
        setDocError('Could not verify undertaking letter. Please upload a clearer photo.');
      } finally {
        setScanningDoc((prev) => (prev === 'undertaking' ? null : prev));
      }
    } catch (err) {
      setDocError(err?.message || 'Unable to process image.');
      setCompressingDoc(null);
    }
  }

  useEffect(() => {
    if (handledGoogleRedirectRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('google_code');
    const googleError = params.get('google_error');
    if (!code && !googleError) return;
    handledGoogleRedirectRef.current = true;

    window.history.replaceState({}, document.title, window.location.pathname);

    if (googleError) {
      setServerError(googleError);
      return;
    }

    let storedRole = undefined;
    try {
      storedRole = window.sessionStorage.getItem('cp_google_portal_role') || undefined;
      window.sessionStorage.removeItem('cp_google_portal_role');
    } catch {
      storedRole = undefined;
    }

    setGoogleLoading(true);
    setServerError('');
    exchangeGoogleCode({ code, portalRole: storedRole })
      .then((user) => {
        navigate(getRoleHomePath(user.role), { replace: true });
      })
      .catch((err) => {
        setServerError(
          extractApiError(err, 'Unable to sign in with Google. Please try again.')
        );
      })
      .finally(() => {
        setGoogleLoading(false);
      });
  }, [exchangeGoogleCode, navigate]);

  async function handleNativeGoogleCredential(credential) {
    setServerError('');
    setGoogleLoading(true);
    try {
      const user = await loginWithGoogle({
        credential,
        portalRole: selectedRole,
      });
      const from = location.state?.from;
      const target =
        from && from !== '/login' && from !== '/unauthorized'
          ? from
          : getRoleHomePath(user.role);
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(
        extractApiError(err, 'Unable to sign in with Google. Please try again.')
      );
    } finally {
      setGoogleLoading(false);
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
    if (compressingDoc || scanningDoc) {
      setDocError('Please wait while your uploaded document is being verified.');
      return;
    }
    if (!idCardFront || !idCardBack) {
      setDocError('Please upload valid Front and Back photos of your College ID card.');
      return;
    }
    if (await areImagesLikelySame(idCardFront, idCardBack)) {
      setDocError('ID Front and ID Back cannot be the same photo. Please upload both sides.');
      return;
    }
    const submittedRoll = values.rollNumber.trim().toUpperCase();
    const submittedName = values.fullName.trim();
    if (verifiedFrontMeta?.rollNumber && !rollsMatch(submittedRoll, verifiedFrontMeta.rollNumber)) {
      setDocError(
        `ID card number (${verifiedFrontMeta.rollNumber}) does not match your entered College ID (${submittedRoll}). Upload only your own ID card.`
      );
      return;
    }
    if (verifiedFrontMeta?.fullName && !namesMatch(submittedName, verifiedFrontMeta.fullName)) {
      setDocError(
        `ID card name (${verifiedFrontMeta.fullName}) does not match your entered Full Name (${submittedName}). Upload only your own ID card.`
      );
      return;
    }
    if (verifiedBackMeta?.rollNumber && !rollsMatch(submittedRoll, verifiedBackMeta.rollNumber)) {
      setDocError(
        `ID Back number (${verifiedBackMeta.rollNumber}) does not match your entered College ID (${submittedRoll}). Upload only your own ID card.`
      );
      return;
    }
    if (idBackPhones.length === 0) {
      setDocError('Parent Phone must be auto-extracted from your ID Back. Upload a clearer Back photo.');
      return;
    }
    if (values.gender === 'FEMALE' && !undertakingLetter) {
      setDocError('Female students must upload the signed undertaking letter.');
      return;
    }
    try {
      const extractedIdPhones = normalizePhoneList(idBackPhones);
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
          password: values.password,
        },
        { _skipRefresh: true }
      );
      setStaffRegSuccess(
        res.data?.message ||
          (selectedRole === 'WARDEN'
            ? 'Caretaker account created. You can now sign in with your email or phone number.'
            : 'Security account created. You can now sign in with your email or phone number.')
      );
      staffRegisterForm.reset();
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to create account. Please try again.'));
    }
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-white lg:bg-surface-bg">
      {/* Left Institutional Maroon Panel (Desktop) */}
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
          <span className="h-1 w-1 rounded-sm bg-white/40" aria-hidden="true" />
          <span>Warden Approval</span>
          <span className="h-1 w-1 rounded-sm bg-white/40" aria-hidden="true" />
          <span>QR Gate Pass</span>
        </div>
      </div>

      {/* Mobile Native App Header Band */}
      <div
        className={`lg:hidden safe-top bg-gradient-to-b from-brand-800 via-brand-700 to-brand-900 text-white px-6 flex flex-col items-center text-center transition-all ${
          isRegisterMode ? 'pt-5 pb-10' : 'pt-10 pb-14'
        }`}
      >
        <div
          className={`flex items-center justify-center rounded-xl bg-white p-1.5 shadow-md overflow-hidden ${
            isRegisterMode ? 'h-12 w-12 mb-2.5' : 'h-16 w-16 mb-3.5'
          }`}
        >
          <img
            src="/rgukt-logo.jpg"
            alt="RGUKT Ongole Logo"
            className="h-full w-full object-contain rounded-lg"
          />
        </div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-brand-100">
          RGUKT Ongole
        </p>
        <h1 className={`font-extrabold tracking-tight text-white ${isRegisterMode ? 'text-xl mt-0.5' : 'text-2xl mt-1'}`}>
          CampusPass
        </h1>
        {!isRegisterMode && (
          <p className="mt-1.5 text-xs text-brand-100/90">
            Digital Outpass Portal
          </p>
        )}
      </div>

      {/* Right Auth Panel (Mobile Sheet + Desktop Card) */}
      <div className="flex-1 flex flex-col lg:justify-center lg:items-center -mt-6 lg:mt-0 rounded-t-2xl lg:rounded-none bg-white lg:bg-surface-bg overflow-y-auto safe-bottom">
        <div
          className={`w-full flex-1 lg:flex-none flex flex-col justify-between lg:justify-center px-5 pt-6 pb-6 lg:px-0 lg:py-10 lg:mx-auto transition-all ${
            isRegisterMode && isStudentTab ? 'lg:max-w-[520px]' : 'lg:max-w-[420px]'
          }`}
        >
          <div className="lg:rounded-2xl lg:border lg:border-surface-border bg-white lg:p-8 lg:shadow-elevated">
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
                      ? 'Create Caretaker Account'
                      : 'Create Security Account'
                    : 'Create Account'}
                </h2>
              </div>
            ) : (
              <>
                <div className="mb-4 lg:mb-5 lg:text-center">
                  <h2 className="text-lg lg:text-xl font-bold text-slate-900 tracking-tight">
                    {activeTab.title}
                  </h2>
                </div>

                {/* Role Selector */}
                {selectedRole !== 'ADMIN' && (
                  <div
                    role="tablist"
                    aria-label="Campus role selector"
                    className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 mb-6 border border-slate-200/70"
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
                          className={`flex items-center justify-center gap-1.5 rounded-lg min-h-[40px] py-2 px-2 text-xs font-semibold transition-all ${
                            isActive
                              ? 'bg-brand-700 text-white shadow-sm'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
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
                      Full Name <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staffFullName"
                        type="text"
                        required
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

                  <div>
                    <label htmlFor="staffEmail" className="block text-xs font-semibold text-slate-700 mb-1">
                      Email <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staffEmail"
                        type="email"
                        required
                        placeholder="you@example.com"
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
                      Phone Number <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="staffPhone"
                        type="tel"
                        required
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="staffPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                        Password <span className="text-brand-700">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="staffPassword"
                          type={showRegPassword ? 'text' : 'password'}
                          required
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
                        Confirm Password <span className="text-brand-700">*</span>
                      </label>
                      <div className="relative">
                        <input
                          id="staffConfirmPassword"
                          type={showConfirmPassword ? 'text' : 'password'}
                          required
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
                    {selectedRole === 'WARDEN'
                      ? 'Caretakers can sign in immediately with email or phone number. Boys Warden, Girls Warden, and Dean use official emails.'
                      : 'Sign in immediately with your email or phone number.'}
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
                    Full Name <span className="text-brand-700">*</span>
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="fullName"
                      type="text"
                      required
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
                      College ID <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <GraduationCap className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="rollNumber"
                        type="text"
                        required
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
                      Year <span className="text-brand-700">*</span>
                    </label>
                    <select
                      id="academicYear"
                      required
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
                      Gender <span className="text-brand-700">*</span>
                    </label>
                    <select
                      id="gender"
                      required
                      className="input-field py-2"
                      {...registerForm.register('gender')}
                    >
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                    </select>
                    {registerForm.formState.errors.gender && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.gender.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="hostelBlockId" className="block text-xs font-semibold text-slate-700 mb-1">
                      Hostel Block <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <Building2 className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        id="hostelBlockId"
                        required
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
                    {registerForm.formState.errors.hostelBlockId && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.hostelBlockId.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="roomNumber" className="block text-xs font-semibold text-slate-700 mb-1">
                      Hostel Room <span className="text-brand-700">*</span>
                    </label>
                    <input
                      id="roomNumber"
                      type="text"
                      required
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
                      Parent Phone <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="emergencyContact"
                        type="tel"
                        readOnly
                        required
                        placeholder="Auto-filled from ID Back"
                        className="input-field pl-10 py-2 bg-slate-50 text-slate-700 cursor-not-allowed"
                        {...registerForm.register('emergencyContact')}
                      />
                    </div>
                    {registerForm.formState.errors.emergencyContact && (
                      <p className="mt-1 text-xs text-brand-700">{registerForm.formState.errors.emergencyContact.message}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="regEmail" className="block text-xs font-semibold text-slate-700 mb-1">
                      College Email <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="regEmail"
                        type="email"
                        required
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
                  {!docError && docNotice && <Alert tone="warning" className="py-2 text-xs">{docNotice}</Alert>}

                  <div className={`grid grid-cols-1 gap-2.5 ${selectedGender === 'FEMALE' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {[
                      {
                        key: 'front',
                        label: 'ID Front',
                        value: idCardFront,
                        icon: IdCard,
                        clear: () => {
                          setIdCardFront('');
                          setVerifiedFrontMeta(null);
                        },
                      },
                      {
                        key: 'back',
                        label: 'ID Back',
                        value: idCardBack,
                        icon: IdCard,
                        clear: () => {
                          setIdCardBack('');
                          setIdBackPhones([]);
                          setVerifiedBackMeta(null);
                          setDocNotice('');
                          registerForm.setValue('emergencyContact', '', { shouldValidate: false });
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
                      const isBusy = compressingDoc === doc.key || scanningDoc === doc.key;
                      const anyDocBusy = Boolean(compressingDoc || scanningDoc);
                      const busyLabel =
                        compressingDoc === doc.key
                          ? 'Compressing...'
                          : 'Verifying...';
                      return (
                        <div
                          key={doc.key}
                          className={`rounded-lg border border-dashed bg-white p-2 flex flex-col justify-between gap-1.5 transition-colors ${
                            doc.value ? 'border-emerald-300' : isBusy ? 'border-brand-400 bg-brand-50/30' : 'border-slate-300'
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
                            <div className="flex flex-col items-center justify-center py-2 px-1 gap-2">
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                                {isBusy ? (
                                  <Spinner size="sm" />
                                ) : (
                                  <Icon className="h-3.5 w-3.5 text-slate-500" />
                                )}
                                <span>{isBusy ? busyLabel : doc.label}</span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 w-full">
                                <button
                                  type="button"
                                  disabled={anyDocBusy}
                                  onClick={() => {
                                    if (doc.key === 'front' || doc.key === 'back') {
                                      const expectedRoll = registerForm.getValues('rollNumber')?.trim() || '';
                                      const expectedName = registerForm.getValues('fullName')?.trim() || '';
                                      if (!expectedName || !expectedRoll) {
                                        setDocError('Enter your Full Name and College ID before uploading your ID card.');
                                        return;
                                      }
                                    }
                                    setDocError('');
                                    setCameraField(doc.key);
                                  }}
                                  className="inline-flex items-center justify-center gap-1 rounded-md border border-brand-200 bg-brand-50/70 px-1.5 py-1.5 text-[10px] font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                >
                                  <Camera className="h-3 w-3 shrink-0" />
                                  <span>Camera</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={anyDocBusy}
                                  onClick={() => {
                                    if (doc.key === 'front' || doc.key === 'back') {
                                      const expectedRoll = registerForm.getValues('rollNumber')?.trim() || '';
                                      const expectedName = registerForm.getValues('fullName')?.trim() || '';
                                      if (!expectedName || !expectedRoll) {
                                        setDocError('Enter your Full Name and College ID before uploading your ID card.');
                                        return;
                                      }
                                    }
                                    setDocError('');
                                    fileInputRefs.current[doc.key]?.click();
                                  }}
                                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                >
                                  <Upload className="h-3 w-3 shrink-0" />
                                  <span>File</span>
                                </button>
                                <input
                                  ref={(el) => {
                                    fileInputRefs.current[doc.key] = el;
                                  }}
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    e.target.value = '';
                                    if (file) handleDocUpload(doc.key, file);
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Extracted Phone Numbers (Read-only - ID Back parent number + Undertaking mobile numbers) */}
                  {(scanningDoc || idBackPhones.length > 0 || undertakingPhones.length > 0) && (
                    <div className="pt-2 border-t border-surface-border space-y-2">
                      {scanningDoc && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-brand-700">
                          <Spinner size="sm" />
                          <span>
                            {scanningDoc === 'front'
                              ? 'Verifying ID card Front...'
                              : scanningDoc === 'back'
                                ? 'Verifying ID Back & reading parent number...'
                                : 'Verifying Undertaking & reading parent numbers...'}
                          </span>
                        </div>
                      )}

                      {idBackPhones.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase text-surface-muted mr-0.5">
                            Parent (ID Back):
                          </span>
                          {idBackPhones.map((num) => (
                            <span
                              key={`id-${num}`}
                              className="inline-flex items-center gap-1 rounded-md bg-white border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums"
                            >
                              <Phone className="h-3 w-3" />
                              {formatPhoneDisplay(num)}
                            </span>
                          ))}
                        </div>
                      )}

                      {undertakingPhones.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase text-surface-muted mr-0.5">
                            Undertaking:
                          </span>
                          {undertakingPhones.map((num) => (
                            <span
                              key={`und-${num}`}
                              className="inline-flex items-center gap-1 rounded-md bg-white border border-brand-200 px-2.5 py-0.5 text-[11px] font-semibold text-brand-800 tabular-nums"
                            >
                              <Phone className="h-3 w-3" />
                              {formatPhoneDisplay(num)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="regPassword" className="block text-xs font-semibold text-slate-700 mb-1">
                      Password <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="regPassword"
                        type={showRegPassword ? 'text' : 'password'}
                        required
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
                      Confirm Password <span className="text-brand-700">*</span>
                    </label>
                    <div className="relative">
                      <input
                        id="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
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
                  disabled={registerForm.formState.isSubmitting || Boolean(compressingDoc || scanningDoc)}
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
                      className="input-field pl-10 py-2.5 text-[15px] sm:text-sm"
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
                      className="input-field pl-10 pr-10 py-2.5 text-[15px] sm:text-sm"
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
                  disabled={loginForm.formState.isSubmitting || googleLoading}
                  className="btn-primary w-full py-2.5 text-sm font-semibold mt-2"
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

                <GoogleSignInButton
                  portalRole={selectedRole}
                  disabled={loginForm.formState.isSubmitting || googleLoading}
                  onNativeCredential={handleNativeGoogleCredential}
                  onError={(msg) => setServerError(msg)}
                />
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

          <div className="mt-6 lg:mt-4 pt-3 lg:pt-0 flex items-center justify-center gap-4 text-[11px] text-surface-muted">
            <Link to="/privacy" className="hover:text-brand-700 hover:underline">
              Privacy Policy
            </Link>
            <span aria-hidden="true">|</span>
            <Link to="/terms" className="hover:text-brand-700 hover:underline">
              Terms and Conditions
            </Link>
          </div>
        </div>
      </div>

      <CameraCaptureModal
        open={Boolean(cameraField)}
        title={
          cameraField === 'front'
            ? 'Capture ID Front'
            : cameraField === 'back'
              ? 'Capture ID Back'
              : 'Capture Undertaking'
        }
        aspectClass={cameraField === 'undertaking' ? 'aspect-[3/4]' : 'aspect-[16/10]'}
        onCapture={(file) => {
          const targetField = cameraField;
          setCameraField(null);
          if (targetField) handleDocUpload(targetField, file);
        }}
        onClose={() => setCameraField(null)}
      />
    </div>
  );
}
