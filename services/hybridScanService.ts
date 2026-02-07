
// @google/genai compliance and fixing missing exports
import { extractVehicleData } from './geminiService';
import { validateAndCleanVIN } from '../utils/vinValidator';
import { ScanType, BusinessType } from '../types';

export interface ScanResult {
  source: string;
  vin: string | null;
  plate?: string;
  make?: string;
  model?: string;
  year?: string;
  ownerName?: string;
  confidence?: number;
  error?: string;
  lastAttempt?: string;
}

/**
 * Utilise l'API gratuite NHTSA pour décoder un VIN (Service Public US)
 */
export const decodeWithNHTSA = async (vin: string): Promise<Partial<ScanResult>> => {
  try {
    const response = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/${vin}?format=json`);
    if (!response.ok) throw new Error("NHTSA non joignable");
    const data = await response.json();
    const result = data.Results[0];
    
    // Si l'ErrorCode est "0", le décodage est réussi
    if (!result || (result.ErrorCode !== "0" && result.ErrorCode !== "")) {
      return { source: 'NHTSA (Echec)' };
    }

    return {
      make: result.Make,
      model: result.Model,
      year: result.ModelYear,
      source: 'NHTSA Official'
    };
  } catch (e) {
    console.error("NHTSA API Error:", e);
    return {};
  }
};

export async function initializeOCR(): Promise<void> {
  console.log("Pipeline OCR Hybride Initialisé");
  return Promise.resolve();
}

export const decodeVinText = async (vin: string): Promise<ScanResult> => {
  const nhtsa = await decodeWithNHTSA(vin);
  return {
    source: nhtsa.source || 'Saisie Manuelle',
    vin: vin.toUpperCase(),
    make: nhtsa.make || 'Inconnu',
    model: nhtsa.model || 'Inconnu',
    year: nhtsa.year || 'Inconnu',
    confidence: 1.0
  };
};

export const scanWithCloudAI = async (
  base64Image: string,
  mode: ScanType,
  businessType: BusinessType,
  signal?: AbortSignal
): Promise<ScanResult> => {
  try {
    // Appel direct au SDK Gemini (Pas de route /api/)
    const geminiResult: any = await extractVehicleData(base64Image, mode, businessType, 'image/jpeg', signal);
    
    if (geminiResult?.error) return { source: 'IA Error', vin: null, error: geminiResult.error };

    if (geminiResult?.vin) {
      const validated = validateAndCleanVIN(geminiResult.vin);
      if (validated.vin) {
        // Si Gemini n'a pas pu décoder la marque/modèle, on demande à la NHTSA
        const nhtsa = (!geminiResult.make || geminiResult.make === 'INCONNU') 
          ? await decodeWithNHTSA(validated.vin) 
          : {};

        return {
          source: 'Gemini 3 + NHTSA',
          vin: validated.vin,
          plate: geminiResult.plate,
          make: geminiResult.make || nhtsa.make,
          model: geminiResult.model || nhtsa.model,
          year: geminiResult.year || nhtsa.year,
          ownerName: geminiResult.ownerName,
          confidence: 1.0
        };
      }
    }

    return { 
      source: 'IA Error', 
      vin: null, 
      error: "Aucun VIN lisible détecté par l'IA.",
      lastAttempt: geminiResult?.vin 
    };

  } catch (e: any) {
    return { source: 'IA Error', vin: null, error: e.message || "Erreur de connexion IA." };
  }
};

/**
 * Fix: Added missing export for scanWithAlternativeAI used in ExpertAssist.tsx
 */
export const scanWithAlternativeAI = async (base64Image: string): Promise<ScanResult> => {
  try {
    const response = await fetch('/api/analyze-vin-alternative', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: base64Image }),
    });
    if (!response.ok) throw new Error("L'IA alternative a échoué.");
    const data = await response.json();
    if (data.vin) {
      const validated = validateAndCleanVIN(data.vin);
      return {
        source: 'IA Alternative',
        vin: validated.vin,
        confidence: 0.8
      };
    }
    return { source: 'IA Alternative', vin: null, error: "Échec IA alternative" };
  } catch (e: any) {
    return { source: 'IA Alternative', vin: null, error: e.message || "Erreur de connexion IA alternative." };
  }
};
