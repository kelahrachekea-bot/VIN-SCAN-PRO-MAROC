
import React, { useState, useEffect } from 'react';
import { FailedScan } from '../types';
import { validateAndCleanVIN } from '../utils/vinValidator';
import { Button } from './Button';

interface Props {
  failedScan: FailedScan;
  onClose: () => void;
  onValidate: (validatedVin: string, originalScan: FailedScan) => void;
}

export const ManualValidation: React.FC<Props> = ({ failedScan, onClose, onValidate }) => {
  const [vin, setVin] = useState(failedScan.lastAttempt || '');
  const [validation, setValidation] = useState({ isValid: false, message: '' });

  useEffect(() => {
    const cleaned = vin.toUpperCase().replace(/[^A-Z0-9]/g, '');
    let message = `${cleaned.length} / 17 caractères.`;
    let isValid = false;
    
    if (cleaned.length === 17) {
      const result = validateAndCleanVIN(cleaned);
      if (result.isValid) {
        message = "VIN valide !";
        isValid = true;
      } else {
        message = "Caractères invalides (I, O, Q interdits).";
      }
    }
    setValidation({ isValid, message });
  }, [vin]);

  const handleValidate = () => {
    if (validation.isValid) {
      onValidate(vin.toUpperCase().replace(/[^A-Z0-9]/g, ''), failedScan);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900 z-[3000] flex flex-col text-white">
      <header className="p-4 flex justify-between items-center bg-slate-800">
        <h2 className="font-bold">Correction Manuelle</h2>
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto">
        <p className="mb-2 text-center text-sm">L'IA a échoué. Corrigez sa tentative ci-dessous.</p>
        <div className="w-full max-w-lg mb-4">
          <img src={failedScan.imageData} className="w-full h-auto object-contain rounded-lg" alt="Scan à corriger" />
        </div>
        
        <div className="w-full max-w-md">
           <label htmlFor="vin-input" className="block text-sm font-medium text-slate-400 mb-2">
            Meilleure tentative de l'IA (modifiable)
          </label>
          <input
            id="vin-input"
            type="text"
            value={vin}
            onChange={(e) => setVin(e.target.value)}
            className="w-full p-4 bg-slate-800 border-2 border-slate-600 rounded-xl text-center text-lg font-mono tracking-widest focus:border-blue-500 focus:outline-none"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck="false"
          />
          <p className={`mt-2 text-center text-sm ${validation.isValid ? 'text-green-400' : 'text-yellow-400'}`}>
            {validation.message}
          </p>
        </div>
      </div>

      <footer className="p-4 bg-slate-800">
        <Button onClick={handleValidate} disabled={!validation.isValid} className="w-full">
          Valider la Correction
        </Button>
      </footer>
    </div>
  );
};
