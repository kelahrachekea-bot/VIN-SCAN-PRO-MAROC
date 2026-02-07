
// @google/genai coding guidelines enforcement
import { GoogleGenAI, Type } from "@google/genai";
import { GeminiResponse, ScanType, BusinessType } from "../types";

export const extractVehicleData = async (
  base64Image: string, 
  mode: ScanType = 'vin',
  businessType: BusinessType = 'VO',
  mimeType: string = 'image/jpeg',
  signal?: AbortSignal
): Promise<GeminiResponse> => {
  try {
    // Correctly initialize GoogleGenAI with named parameter apiKey from process.env.API_KEY
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const EXPERT_SYSTEM_PROMPT = `Tu es l'expert mondial en OCR automobile.
    Ta mission : Extraire le VIN (Numéro de châssis) de 17 caractères de l'image.
    
    Instructions :
    1. Retourne UNIQUEMENT le VIN valide (sans I, O, Q).
    2. Identifie la Marque et le Modèle si possible.
    3. Si l'image est floue, utilise ton raisonnement pour corriger les caractères probables.
    4. Réponds strictement au format JSON.`;

    // Use gemini-3-flash-preview for basic text and OCR tasks as per model selection rules
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview', 
      contents: {
        parts: [
          { inlineData: { mimeType, data: base64Image } }, 
          { text: "Extrait le numéro VIN et identifie le véhicule." }
        ]
      },
      config: {
        systemInstruction: EXPERT_SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vin: { type: Type.STRING },
            make: { type: Type.STRING },
            model: { type: Type.STRING },
            year: { type: Type.STRING },
          },
          required: ["vin"],
        },
      },
    });

    // Access .text property directly (not a method) as per SDK extraction rules
    const text = response.text;
    if (!text) throw new Error("L'IA n'a retourné aucun texte.");
    
    return JSON.parse(text);
  } catch (error: any) {
    console.error("Gemini Direct Error:", error);
    throw new Error("L'IA est momentanément indisponible.");
  }
};
