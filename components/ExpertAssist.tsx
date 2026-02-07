
import React, { useState, useRef, useEffect } from 'react';
import { FailedScan, CropRect } from '../types';
import { ScanResult, scanWithCloudAI, scanWithAlternativeAI } from '../services/hybridScanService';
import { Button } from './Button';
import { preProcessForExpertAssist } from '../utils/preprocessImage';

interface Props {
  failedScan: FailedScan;
  onClose: () => void;
  onResult: (result: ScanResult, thumbnail: string) => void;
  onFinalFailure: (id: string, error: string) => void;
}

export const ExpertAssist: React.FC<Props> = ({ failedScan, onClose, onResult, onFinalFailure }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [status, setStatus] = useState("L'IA analyse la zone du VIN...");
  const [crop, setCrop] = useState<CropRect>({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 });
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [filters, setFilters] = useState({ brightness: 100, contrast: 100 });

  const imageRef = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragHandleRef = useRef<string | null>(null);

  useEffect(() => {
    const suggestCrop = async () => {
      try {
        const base64Data = failedScan.imageData.split(',')[1];
        const response = await fetch('/api/suggest-crop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: base64Data }),
        });
        if (!response.ok) throw new Error("La suggestion de l'IA a échoué.");
        const suggestedCrop: CropRect = await response.json();
        setCrop(suggestedCrop);
        setStatus("Ajustez l'image et le cadre, puis analysez.");
      } catch (error: any) {
        console.error("Erreur de suggestion de recadrage:", error);
        setStatus("Suggestion IA impossible. Ajustez manuellement.");
      } finally {
        setIsLoading(false);
      }
    };
    suggestCrop();
  }, [failedScan.imageData]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    setImageSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, handle: string) => {
    e.preventDefault(); e.stopPropagation();
    dragHandleRef.current = handle;
    (e.target as HTMLDivElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragHandleRef.current || !containerRef.current) return;
    e.preventDefault(); e.stopPropagation();

    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    setCrop(prev => {
      let newCrop = { ...prev };
      const right = prev.x + prev.width;
      const bottom = prev.y + prev.height;

      switch (dragHandleRef.current) {
        case 'tl': newCrop = { ...newCrop, x, y, width: right - x, height: bottom - y }; break;
        case 'tr': newCrop = { ...newCrop, y, width: x - prev.x, height: bottom - y }; break;
        case 'bl': newCrop = { ...newCrop, x, width: right - x, height: y - prev.y }; break;
        case 'br': newCrop = { ...newCrop, width: x - prev.x, height: y - prev.y }; break;
        case 'move': newCrop = { ...newCrop, x: x - prev.width / 2, y: y - prev.height / 2 }; break;
      }
      
      if (newCrop.width < 0.05) newCrop.width = 0.05;
      if (newCrop.height < 0.05) newCrop.height = 0.05;
      
      return newCrop;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault(); e.stopPropagation();
    dragHandleRef.current = null;
    (e.target as HTMLDivElement).releasePointerCapture(e.pointerId);
  };
  
  const handleAnalyze = async () => {
    if (!imageRef.current || imageSize.width === 0) return;
    setIsProcessing(true);
    setStatus("Application des filtres manuels...");

    const filteredCanvas = document.createElement('canvas');
    filteredCanvas.width = imageSize.width;
    filteredCanvas.height = imageSize.height;
    const filteredCtx = filteredCanvas.getContext('2d')!;
    filteredCtx.filter = `brightness(${filters.brightness}%) contrast(${filters.contrast}%)`;
    filteredCtx.drawImage(imageRef.current, 0, 0, imageSize.width, imageSize.height);
    
    setStatus("Recadrage de la zone optimisée...");
    const croppedCanvas = document.createElement('canvas');
    const sx = crop.x * imageSize.width;
    const sy = crop.y * imageSize.height;
    const sWidth = crop.width * imageSize.width;
    const sHeight = crop.height * imageSize.height;
    croppedCanvas.width = sWidth;
    croppedCanvas.height = sHeight;
    const croppedCtx = croppedCanvas.getContext('2d')!;
    croppedCtx.drawImage(filteredCanvas, sx, sy, sWidth, sHeight, 0, 0, sWidth, sHeight);
    
    setStatus("Amélioration finale de l'image...");
    const enhancedImageData = preProcessForExpertAssist(croppedCanvas);
    const base64ForAI = enhancedImageData.split(',')[1];
    
    setStatus("Analyse ciblée en cours...");
    
    try {
        let result = await scanWithCloudAI(base64ForAI, 'vin', 'VO');
        if (!result.vin) {
            setStatus("IA standard échouée, tentative alternative...");
            result = await scanWithAlternativeAI(base64ForAI);
        }
        
        if (result.vin) {
            onResult(result, failedScan.thumbnail);
        } else {
            onFinalFailure(failedScan.id, result.error || "L'analyse ciblée a aussi échoué.");
        }
    } catch (err: any) {
        onFinalFailure(failedScan.id, err.message || "Erreur critique de l'analyse ciblée.");
    } finally {
        setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900 z-[3000] flex flex-col text-white">
      <header className="p-4 flex justify-between items-center bg-slate-800 border-b border-slate-700">
        <h2 className="font-bold">Laboratoire de Récupération</h2>
        <Button variant="outline" onClick={onClose}>Fermer</Button>
      </header>
      <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto">
        <p className="mb-4 text-center text-sm text-slate-300">{status}</p>
        <div ref={containerRef} className="relative w-full max-w-lg aspect-[4/3] touch-none">
          <img ref={imageRef} src={failedScan.imageData} onLoad={handleImageLoad} className="w-full h-full object-contain" alt="Scan échoué" style={{ filter: `brightness(${filters.brightness}%) contrast(${filters.contrast}%)` }} />
          <div
            className="absolute border-2 border-yellow-400 bg-yellow-400/20 cursor-move"
            style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }}
            onPointerDown={(e) => handlePointerDown(e, 'move')}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}>
            {['tl', 'tr', 'bl', 'br'].map(handle => (
              <div key={handle} className="absolute w-6 h-6 bg-yellow-400 rounded-full border-2 border-white -translate-x-1/2 -translate-y-1/2"
                style={{ top: `${handle.startsWith('t') ? 0 : 100}%`, left: `${handle.endsWith('l') ? 0 : 100}%`, cursor: `${handle === 'tl' || handle === 'br' ? 'nwse-resize' : 'nesw-resize'}` }}
                onPointerDown={(e) => handlePointerDown(e, handle)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp} />
            ))}
          </div>
        </div>
        <div className="w-full max-w-lg p-4 bg-slate-800/50 rounded-2xl mt-4 space-y-3 border border-slate-700">
            <div>
                <label className="text-xs font-bold text-slate-300">Luminosité</label>
                <input type="range" min="50" max="200" value={filters.brightness} onChange={(e) => setFilters(f => ({ ...f, brightness: parseInt(e.target.value, 10) }))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-yellow-400" />
            </div>
            <div>
                <label className="text-xs font-bold text-slate-300">Contraste</label>
                <input type="range" min="50" max="200" value={filters.contrast} onChange={(e) => setFilters(f => ({ ...f, contrast: parseInt(e.target.value, 10) }))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-yellow-400" />
            </div>
        </div>
      </div>
      <footer className="p-4 bg-slate-800 border-t border-slate-700">
        <Button onClick={handleAnalyze} isLoading={isProcessing || isLoading} className="w-full">
          Lancer l'analyse ciblée
        </Button>
      </footer>
    </div>
  );
};