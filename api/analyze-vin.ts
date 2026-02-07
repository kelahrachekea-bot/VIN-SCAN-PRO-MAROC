
import { GoogleGenAI, Type } from "@google/genai";

export const config = {
  runtime: 'edge',
  maxDuration: 60,
};

export default async function handler(req: Request) {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Méthode non autorisée' }), { status: 405 });
  }

  try {
    const body = await req.json();
    const { image, manualVin, mode, businessType, mimeType = 'image/jpeg' } = body;
    
    if (!process.env.API_KEY) {
      return new Response(JSON.stringify({ error: "Clé API manquante." }), { status: 500 });
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const EXPERT_SYSTEM_PROMPT = `Tu es l'expert mondial en OCR automobile spécialisé dans le marché Marocain.
    TA MISSION : Extraire avec précision les données du véhicule depuis une photo de VIN ou une Carte Grise Marocaine.
    
    SI MODE = 'vin' :
    - Extrais le VIN (17 caractères, pas de I,O,Q).
    - Identifie la Marque et le Modèle Précis.
    
    SI MODE = 'carte_grise' :
    - Extrais le N° DE CHASSIS (VIN).
    - Extrais l'IMMATRICULATION (ex: 12345-A-1).
    - Extrais la MARQUE et le TYPE (Modèle).
    - Extrais la DATE DE PREMIÈRE MISE EN CIRCULATION.
    
    RÈGLES D'OR :
    1. Réponds UNIQUEMENT en JSON.
    2. Pour le VIN : toujours 17 caractères alphanumériques.
    3. Si une donnée est illisible, mets "INCONNU".`;

    const model = 'gemini-3-flash-preview';

    if (manualVin) {
      const response = await ai.models.generateContent({
        model,
        contents: `DÉCODE CE VIN : ${manualVin}`,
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
            required: ["vin", "make", "model", "year"],
          },
        },
      });
      return new Response(response.text, { headers: { 'Content-Type': 'application/json' } });
    }

    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          { inlineData: { mimeType, data: image } }, 
          { text: mode === 'carte_grise' ? "Analyse cette Carte Grise Marocaine et extrais toutes les données." : "Analyse ce véhicule/étiquette, extrait le VIN et identifie le modèle." }
        ]
      },
      config: {
        systemInstruction: EXPERT_SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vin: { type: Type.STRING },
            plate: { type: Type.STRING, description: "Numéro d'immatriculation si disponible" },
            make: { type: Type.STRING },
            model: { type: Type.STRING },
            year: { type: Type.STRING, description: "Année de mise en circulation" },
          },
          required: ["vin"],
        },
      },
    });

    return new Response(response.text, { headers: { 'Content-Type': 'application/json' } });

  } catch (error: any) {
    console.error("API Error:", error);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }
}
