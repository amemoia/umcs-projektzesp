import { z } from 'zod';
import { isValidDateStr, isValidTimeStr } from '../utils/http.js';

const dateStr = z.string().refine(isValidDateStr, 'Wymagana jest poprawna data (RRRR-MM-DD)');
const timeStr = z.string().refine(isValidTimeStr, 'Wymagana jest poprawna godzina (GG:MM)');

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Podaj nazwę użytkownika').transform((v) => v.toLowerCase()),
  password: z.string().min(1, 'Podaj hasło'),
});

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .refine(
      (v) => /^[a-z0-9._-]{3,32}$/.test(v),
      'Nazwa użytkownika musi mieć od 3 do 32 znaków (litery, cyfry, kropki, podkreślenia, myślniki)'
    ),
  fullName: z
    .string()
    .trim()
    .min(2, 'Imię i nazwisko musi mieć od 2 do 100 znaków')
    .max(100, 'Imię i nazwisko musi mieć od 2 do 100 znaków'),
  password: z.string().min(8, 'Hasło musi mieć co najmniej 8 znaków'),
  role: z.enum(['patient', 'doctor', 'admin'], {
    error: 'Typ konta musi być ustawiony jako "patient", "doctor" lub "admin"',
  }),
  rodoConsent: z.literal(true, {
    error: 'Potwierdź uzyskanie zgody RODO na przetwarzanie danych przed utworzeniem konta',
  }),
});

export const assignmentSchema = z.object({
  doctorId: z.coerce.number().int().positive('Wymagane jest wybranie lekarza'),
  patientId: z.coerce.number().int().positive('Wymagane jest wybranie pacjenta'),
});

export const medicationBaseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Nazwa leku jest wymagana (maks. 120 znaków)')
    .max(120, 'Nazwa leku jest wymagana (maks. 120 znaków)'),
  dosage: z
    .string()
    .trim()
    .min(1, 'Dawkowanie jest wymagane (maks. 80 znaków)')
    .max(80, 'Dawkowanie jest wymagane (maks. 80 znaków)'),
  times: z
    .array(z.string().trim().pipe(timeStr))
    .min(1, 'Podaj od 1 do 12 poprawnych godzin przypomnień w formacie GG:MM')
    .max(12, 'Podaj od 1 do 12 poprawnych godzin przypomnień w formacie GG:MM')
    .transform((arr) => [...new Set(arr)].sort()),
  startDate: dateStr,
  endDate: z
    .union([z.null(), z.literal(''), dateStr])
    .optional()
    .transform((v) => (v ? v : null)),
  notes: z
    .string()
    .trim()
    .max(1000, 'Uwagi mogą mieć maksymalnie 1000 znaków')
    .optional()
    .default(''),
  patientId: z.coerce.number().int().positive().optional(),
});

export const medicationCreateSchema = medicationBaseSchema.refine(
  (data) => !data.endDate || data.endDate >= data.startDate,
  { message: 'Data zakończenia nie może być wcześniejsza niż data rozpoczęcia', path: ['endDate'] }
);

export const scheduleQuerySchema = z
  .object({
    from: dateStr,
    to: dateStr,
    patientId: z.coerce.number().int().positive().optional(),
  })
  .refine((q) => q.to >= q.from, {
    message: 'Wymagane są poprawne parametry from i to (RRRR-MM-DD)',
  });

export const doseUpdateSchema = z.object({
  medicationId: z.coerce.number().int().positive('Wymagane jest pole medicationId'),
  scheduledDate: dateStr,
  scheduledTime: timeStr,
  status: z.enum(['taken', 'skipped', 'pending'], {
    error: 'Status musi mieć wartość "taken", "skipped" lub "pending"',
  }),
});

export function parseSchema(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0];
    return { error: first?.message || 'Nieprawidłowe dane wejściowe' };
  }
  return { data: result.data };
}
