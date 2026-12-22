import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Mail, Phone, Save, ShieldCheck, User } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { Alert, Badge, Spinner } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { api, extractApiError } from '../lib/api';
import { formatRoleLabel } from '../lib/format';

const staffProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(150),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^\+?[0-9]{10,15}$/.test(v.replace(/[\s\-()]/g, '')),
      'Enter a valid 10-digit phone number'
    ),
  designation: z.string().trim().min(2, 'Enter your designation').max(120),
  department: z.string().trim().max(120).optional().or(z.literal('')),
  shiftInfo: z.string().trim().max(100).optional().or(z.literal('')),
});

export function StaffProfilePage() {
  const { user, reloadProfile } = useAuth();
  const [serverError, setServerError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const staff = user?.staffProfile;
  const isSecurity = user?.role === 'SECURITY';
  const assignedHostels = (staff?.assignments || []).map((a) => a.hostelBlock).filter(Boolean);
  const assignedGates = (staff?.assignments || []).map((a) => a.gate).filter(Boolean);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm({
    resolver: zodResolver(staffProfileSchema),
    defaultValues: {
      fullName: user?.fullName || '',
      phone: user?.phone || '',
      designation: staff?.designation || '',
      department: staff?.department || '',
      shiftInfo: staff?.shiftInfo || '',
    },
  });

  useEffect(() => {
    reset({
      fullName: user?.fullName || '',
      phone: user?.phone || '',
      designation: staff?.designation || '',
      department: staff?.department || '',
      shiftInfo: staff?.shiftInfo || '',
    });
  }, [user, staff, reset]);

  async function onSubmit(values) {
    setServerError('');
    setSuccessMsg('');
    try {
      await api.patch('/auth/me', {
        fullName: values.fullName,
        phone: values.phone.replace(/[\s\-()]/g, ''),
        designation: values.designation,
        department: values.department || '',
        shiftInfo: values.shiftInfo || '',
      });
      await reloadProfile();
      setSuccessMsg('Profile updated.');
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to update profile.'));
    }
  }

  return (
    <AppShell title="Profile">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-5xl">
        {/* Read-only account summary */}
        <section className="card-panel p-6 h-fit space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 shrink-0">
              <User className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-bold text-slate-900 truncate">{user?.fullName}</p>
              <Badge tone="success" className="mt-0.5">
                {formatRoleLabel(user?.role)}
              </Badge>
            </div>
          </div>

          <dl className="pt-3 border-t border-surface-border space-y-3 text-sm">
            <div>
              <dt className="text-xs text-surface-muted flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" />
                Email
              </dt>
              <dd className="font-medium text-slate-900 break-all mt-0.5">{user?.email}</dd>
            </div>

            {staff?.employeeCode && (
              <div>
                <dt className="text-xs text-surface-muted flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Employee ID
                </dt>
                <dd className="font-mono font-semibold text-slate-900 mt-0.5">{staff.employeeCode}</dd>
              </div>
            )}

            <div>
              <dt className="text-xs text-surface-muted flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" />
                {isSecurity ? 'Assigned Gates' : 'Assigned Hostels'}
              </dt>
              <dd className="flex flex-wrap gap-1.5 mt-1">
                {isSecurity ? (
                  assignedGates.length > 0 ? (
                    assignedGates.map((g) => (
                      <Badge key={g.id} tone="info">
                        {g.code}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-surface-muted">All gates</span>
                  )
                ) : assignedHostels.length > 0 ? (
                  assignedHostels.map((h) => (
                    <Badge key={h.id} tone="info">
                      {h.code}
                    </Badge>
                  ))
                ) : (
                  <span className="text-xs text-surface-muted">All hostels</span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* Editable profile form */}
        <section className="card-panel p-6 lg:col-span-2">
          <h2 className="text-base font-semibold text-slate-900 mb-5">Edit Profile</h2>

          {serverError && (
            <Alert tone="error" className="mb-4">
              {serverError}
            </Alert>
          )}
          {successMsg && (
            <Alert tone="success" className="mb-4">
              {successMsg}
            </Alert>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="fullName" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  className="input-field"
                  {...register('fullName')}
                />
                {errors.fullName && (
                  <p className="mt-1 text-xs text-red-700">{errors.fullName.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="phone"
                    type="tel"
                    placeholder="10-digit phone"
                    className="input-field pl-10"
                    {...register('phone')}
                  />
                </div>
                {errors.phone && (
                  <p className="mt-1 text-xs text-red-700">{errors.phone.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="designation" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Designation
                </label>
                <input
                  id="designation"
                  type="text"
                  className="input-field"
                  {...register('designation')}
                />
                {errors.designation && (
                  <p className="mt-1 text-xs text-red-700">{errors.designation.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="department" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Department
                </label>
                <input
                  id="department"
                  type="text"
                  placeholder="Optional"
                  className="input-field"
                  {...register('department')}
                />
              </div>
            </div>

            <div>
              <label htmlFor="shiftInfo" className="block text-sm font-medium text-slate-700 mb-1.5">
                Shift
              </label>
              <input
                id="shiftInfo"
                type="text"
                placeholder="e.g. Morning / Night"
                className="input-field sm:max-w-xs"
                {...register('shiftInfo')}
              />
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={isSubmitting || !isDirty}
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
    </AppShell>
  );
}
