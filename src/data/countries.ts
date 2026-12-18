export interface CountryOption {
  code: string;
  name: string;
  region: 'AR' | 'LATAM' | 'NA' | 'EU' | 'OTHER';
  isEEA?: boolean;
}

export const EEA_CODES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO',
  'GB', 'CH',
]);

export const COUNTRIES: CountryOption[] = [
  // Argentina y Cono Sur
  { code: 'AR', name: 'Argentina', region: 'AR' },
  { code: 'UY', name: 'Uruguay', region: 'LATAM' },
  { code: 'CL', name: 'Chile', region: 'LATAM' },
  { code: 'PY', name: 'Paraguay', region: 'LATAM' },
  { code: 'BO', name: 'Bolivia', region: 'LATAM' },
  { code: 'BR', name: 'Brasil', region: 'LATAM' },
  // Resto de América
  { code: 'CO', name: 'Colombia', region: 'LATAM' },
  { code: 'PE', name: 'Perú', region: 'LATAM' },
  { code: 'EC', name: 'Ecuador', region: 'LATAM' },
  { code: 'VE', name: 'Venezuela', region: 'LATAM' },
  { code: 'MX', name: 'México', region: 'LATAM' },
  { code: 'CR', name: 'Costa Rica', region: 'LATAM' },
  { code: 'PA', name: 'Panamá', region: 'LATAM' },
  { code: 'DO', name: 'República Dominicana', region: 'LATAM' },
  { code: 'GT', name: 'Guatemala', region: 'LATAM' },
  { code: 'SV', name: 'El Salvador', region: 'LATAM' },
  { code: 'HN', name: 'Honduras', region: 'LATAM' },
  { code: 'NI', name: 'Nicaragua', region: 'LATAM' },
  { code: 'PR', name: 'Puerto Rico', region: 'NA' },
  { code: 'US', name: 'Estados Unidos', region: 'NA' },
  { code: 'CA', name: 'Canadá', region: 'NA' },
  // Europa (UE / EEE / UK / Suiza)
  { code: 'ES', name: 'España', region: 'EU', isEEA: true },
  { code: 'IT', name: 'Italia', region: 'EU', isEEA: true },
  { code: 'FR', name: 'Francia', region: 'EU', isEEA: true },
  { code: 'DE', name: 'Alemania', region: 'EU', isEEA: true },
  { code: 'PT', name: 'Portugal', region: 'EU', isEEA: true },
  { code: 'GB', name: 'Reino Unido', region: 'EU', isEEA: true },
  { code: 'CH', name: 'Suiza', region: 'EU', isEEA: true },
  { code: 'NL', name: 'Países Bajos', region: 'EU', isEEA: true },
  { code: 'BE', name: 'Bélgica', region: 'EU', isEEA: true },
  { code: 'AT', name: 'Austria', region: 'EU', isEEA: true },
  { code: 'IE', name: 'Irlanda', region: 'EU', isEEA: true },
  { code: 'SE', name: 'Suecia', region: 'EU', isEEA: true },
  { code: 'NO', name: 'Noruega', region: 'EU', isEEA: true },
  { code: 'DK', name: 'Dinamarca', region: 'EU', isEEA: true },
  { code: 'PL', name: 'Polonia', region: 'EU', isEEA: true },
  { code: 'AD', name: 'Andorra', region: 'EU', isEEA: true },
  { code: 'XX', name: 'Otro país', region: 'OTHER' },
];

export function resolveGeoFromCountryCode(rawCode?: string | null) {
  const code = String(rawCode || '').trim().toUpperCase();
  const match = COUNTRIES.find((c) => c.code === code);
  const countryCode = code && code !== 'XX' && code !== 'T1' ? code : 'AR';
  const countryName = match ? match.name : countryCode === 'AR' ? 'Argentina' : 'Otro país';
  const isEEA = EEA_CODES.has(countryCode) || Boolean(match?.isEEA);
  const defaultCurrency: 'ARS' | 'USD' = countryCode === 'AR' ? 'ARS' : 'USD';

  return {
    countryCode,
    countryName,
    defaultCurrency,
    isEEA,
  };
}
