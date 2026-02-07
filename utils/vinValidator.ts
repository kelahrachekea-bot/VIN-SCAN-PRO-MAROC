
export const validateAndCleanVIN = (rawText: string): { vin: string | null; isValid: boolean } => {
  // Nettoyage agressif : tout ce qui n'est pas alphanumérique saute
  let cleaned = rawText.toUpperCase().replace(/[^A-Z0-9]/g, '');

  // Corrections automatiques (I, O, Q n'existent pas en VIN)
  cleaned = cleaned.replace(/I/g, '1').replace(/O/g, '0').replace(/Q/g, '0');

  // Extraction de 17 caractères consécutifs si possible
  const matches = cleaned.match(/[A-HJ-NPR-Z0-9]{17}/);
  if (matches) {
    return { vin: matches[0], isValid: true };
  }

  // Si on a moins de 17 mais plus de 10, on le garde tel quel mais marqué comme invalide
  if (cleaned.length >= 10) {
    return { vin: cleaned.slice(0, 17), isValid: false };
  }

  return { vin: null, isValid: false };
};
