
import { GoogleGenAI } from "@google/genai";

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
    const { image, mimeType = 'image/jpeg' } = body;
    
    if (!process.env.API_KEY) {
      return new Response(JSON.stringify({ error: "Clé API Gemini manquante." }), { status: 500 });
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    // Prompt "Brute Force" amélioré avec le contexte d'expert.
    const prompt = `En tant qu'expert en vision par ordinateur, ta seule et unique tâche est d'extraire le numéro de châssis (VIN/NIV) de 17 caractères de cette image, même s'il est difficile à lire. Ignore absolument tout le reste. Ne renvoie AUCUN autre texte, formatage, ou explication. Juste le VIN.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview', // On utilise le modèle rapide pour ce fallback.
      contents: {
        parts: [
          { inlineData: { mimeType, data: image } },
          { text: prompt }
        ]
      },
      // Pas de schéma JSON ici, on attend du texte brut pour une flexibilité maximale.
    });

    const resultText = response.text;
    if (!resultText) {
      return new Response(JSON.stringify({ error: "L'IA alternative n'a rien pu extraire." }), { status: 400 });
    }

    // On renvoie le texte brut. Le client se chargera de la validation finale.
    return new Response(JSON.stringify({ vin: resultText.trim() }), {
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error: any) {
    console.error("Alternative AI API Error:", error);
    return new Response(JSON.stringify({ error: "Le serveur a rencontré un problème technique sur l'IA alternative." }), { 
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
