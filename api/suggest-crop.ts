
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
    const { image, mimeType = 'image/jpeg' } = body;
    
    if (!process.env.API_KEY) {
      return new Response(JSON.stringify({ error: "Clé API Gemini manquante." }), { status: 500 });
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const prompt = `Analyse cette image d'une partie de véhicule. Ta seule tâche est de localiser la zone la plus probable où se trouve un numéro de châssis (VIN/NIV). Ne tente PAS de lire le texte. Retourne UNIQUEMENT un objet JSON avec les coordonnées du rectangle englobant ce VIN. Les coordonnées doivent être relatives à la taille de l'image (valeurs entre 0.0 et 1.0). Le JSON doit contenir les clés 'x', 'y', 'width', 'height'.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: {
        parts: [
          { inlineData: { mimeType, data: image } },
          { text: prompt }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            x: { type: Type.NUMBER, description: "Coordonnée X du coin supérieur gauche (0.0 à 1.0)" },
            y: { type: Type.NUMBER, description: "Coordonnée Y du coin supérieur gauche (0.0 à 1.0)" },
            width: { type: Type.NUMBER, description: "Largeur du rectangle (0.0 à 1.0)" },
            height: { type: Type.NUMBER, description: "Hauteur du rectangle (0.0 à 1.0)" },
          },
          required: ['x', 'y', 'width', 'height'],
        },
      },
    });

    const resultText = response.text;
    if (!resultText) {
      return new Response(JSON.stringify({ error: "L'IA n'a pas pu suggérer de zone." }), { status: 400 });
    }

    // Le résultat est déjà au format JSON grâce au schéma
    return new Response(resultText, {
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error: any) {
    console.error("Suggest Crop API Error:", error);
    return new Response(JSON.stringify({ error: "Le serveur a rencontré un problème technique lors de la suggestion." }), { 
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
