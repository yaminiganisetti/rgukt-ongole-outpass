// Official authorized RGUKT Ongole Wardens & Student Welfare authorities.
// Only accounts matching this list are permitted to hold active WARDEN access or sign in.

const AUTHORIZED_WARDENS = Object.freeze([
  // Wardens - Boys Students
  {
    employeeCode: 'WRD-B01',
    fullName: 'Dr. Rohit Kiran',
    email: 'rohitkiran.warden@rguktong.ac.in',
    phone: '9956362780',
    department: 'CIVIL',
    allottedYear: 'E4',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E4)',
  },
  {
    employeeCode: 'WRD-B02',
    fullName: 'M Vijaya Bhaskar',
    email: 'vijayabhaskar.warden@rguktong.ac.in',
    phone: '6303574558',
    department: 'ECE',
    allottedYear: 'E4',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E4)',
  },
  {
    employeeCode: 'WRD-B03',
    fullName: 'Dr. M. Sriramulu Naik',
    email: 'sriramulunaik.warden@rguktong.ac.in',
    phone: '9550400609',
    department: 'EEE',
    allottedYear: 'E3',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E3)',
  },
  {
    employeeCode: 'WRD-B04',
    fullName: 'Dr. C. ChinnaBalu',
    email: 'chinnabalu.warden@rguktong.ac.in',
    phone: '9949076015',
    department: 'Library',
    allottedYear: 'E3',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E3)',
  },
  {
    employeeCode: 'WRD-B05',
    fullName: 'Dr. P V Bhaskar',
    email: 'pvbhaskar.warden@rguktong.ac.in',
    phone: '8688856281',
    department: 'PED',
    allottedYear: 'E2',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E2)',
  },
  {
    employeeCode: 'WRD-B06',
    fullName: 'Mr. G. Malakondaiah',
    email: 'malakondaiah.warden@rguktong.ac.in',
    phone: '9666472856',
    department: 'ECE',
    allottedYear: 'E2',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E2)',
  },
  {
    employeeCode: 'WRD-B07',
    fullName: 'Mr. A Ramesh',
    email: 'aramesh.warden@rguktong.ac.in',
    phone: '9177879590',
    department: 'ECE',
    allottedYear: 'E2',
    studentGender: 'MALE',
    designation: 'Boys Hostel Warden (E2)',
  },

  // Wardens - Girls Students
  {
    employeeCode: 'WRD-G01',
    fullName: 'Mrs. S Suneetha',
    email: 'ssuneetha.warden@rguktong.ac.in',
    phone: '9848559352',
    department: 'ECE',
    allottedYear: 'E3',
    studentGender: 'FEMALE',
    designation: 'Girls Hostel Warden (E3)',
  },
  {
    employeeCode: 'WRD-G02',
    fullName: 'Mrs. P. Lavanya',
    email: 'plavanya.warden@rguktong.ac.in',
    phone: '9949341386',
    department: 'PED',
    allottedYear: 'E4',
    studentGender: 'FEMALE',
    designation: 'Girls Hostel Warden (E4)',
  },
  {
    employeeCode: 'WRD-G03',
    fullName: 'Mrs. G Vijaya Kumari',
    email: 'gvijayakumari.warden@rguktong.ac.in',
    phone: '9949401240',
    department: 'ECE',
    allottedYear: 'E3',
    studentGender: 'FEMALE',
    designation: 'Girls Hostel Warden (E3)',
  },
  {
    employeeCode: 'WRD-G04',
    fullName: 'Ms. D. Havilah',
    email: 'dhavilah.warden@rguktong.ac.in',
    phone: '9963598871',
    department: 'ECE',
    allottedYear: 'E2',
    studentGender: 'FEMALE',
    designation: 'Girls Hostel Warden (E2)',
  },
  {
    employeeCode: 'WRD-G05',
    fullName: 'Mrs. K Gracemary',
    email: 'kgracemary.warden@rguktong.ac.in',
    phone: '9603288591',
    department: 'EEE',
    allottedYear: 'E2',
    studentGender: 'FEMALE',
    designation: 'Girls Hostel Warden (E2)',
  },

  // Student Welfare Leadership
  {
    employeeCode: 'DSW-01',
    fullName: 'Mr. K Samuel',
    email: 'ksamuel.dsw@rguktong.ac.in',
    phone: '8142769252',
    department: 'ENGLISH',
    allottedYear: null,
    studentGender: 'ALL',
    designation: 'Associate Dean Student Welfare (i/c)',
  },
  {
    employeeCode: 'DSW-02',
    fullName: 'Mr. R Dilip',
    email: 'rdilip.dsw@rguktong.ac.in',
    phone: '7386664817',
    department: 'CIVIL',
    allottedYear: null,
    studentGender: 'ALL',
    designation: 'Dean Student Welfare (i/c)',
  },
]);

const HONORIFIC_REGEX = /\b(dr|mr|mrs|ms|miss|prof|smt|sri|kumari)\b/g;

function normalizeWardenName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\./g, ' ')
    .replace(HONORIFIC_REGEX, ' ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

const NAME_INDEX = new Map(
  AUTHORIZED_WARDENS.map((w) => [normalizeWardenName(w.fullName), w])
);

const PHONE_INDEX = new Map(
  AUTHORIZED_WARDENS.map((w) => [normalizePhone10(w.phone), w])
);

function findAuthorizedWardenByName(fullName) {
  const key = normalizeWardenName(fullName);
  if (!key) return null;
  return NAME_INDEX.get(key) || null;
}

function findAuthorizedWardenByPhone(phone) {
  const key = normalizePhone10(phone);
  if (key.length !== 10) return null;
  return PHONE_INDEX.get(key) || null;
}

function isAuthorizedWardenUser(user) {
  if (!user) return false;
  return Boolean(findAuthorizedWardenByName(user.fullName));
}

module.exports = {
  AUTHORIZED_WARDENS,
  normalizeWardenName,
  findAuthorizedWardenByName,
  findAuthorizedWardenByPhone,
  isAuthorizedWardenUser,
};
