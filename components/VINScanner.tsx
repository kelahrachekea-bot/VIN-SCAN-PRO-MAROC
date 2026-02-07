
"use client";

import React, { useRef, useState, useEffect } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { createWorker } from 'tesseract.js';
import { 
  applyFastFilters, 
  applyUpscale,
  createThumbnail, 
  calculateSharpness,
  applySharpen
} from '../utils/preprocessImage';
import { scanWithCloudAI, ScanResult, decodeWithNHTSA } from '../services/hybridScanService';
import { validateAndCleanVIN } from '../utils/vinValidator';
import { ScanType, BusinessType } from '../types';
import { Button } from './Button';

interface Props {
  mode: ScanType;
  businessType: BusinessType;
  onResult: (result: ScanResult, thumbnail: string) => void; 
  onScanFailed: (canvas: HTMLCanvasElement, imageData: string, error: string, lastAttempt?: string, assistOnFailure?: boolean) => void;
  onClose: () => void;
}

const SHARPNESS_THRESHOLD = 7;

export const VINScanner: React.FC<Props> = ({ mode, businessType, onResult, onScanFailed, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const barcodeReader = useRef(new BrowserMultiFormatReader());
  const scanLoopRef = useRef<number | null>(null);
  
  const [activeTab, setActiveTab] = useState<'camera' | 'upload'>('upload'); 
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [status, setStatus] = useState('Prêt');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [sharpness, setSharpness] = useState(0);

  useEffect(() => {
    if (activeTab === 'camera') startCamera();
    else stopCamera();
    return () => stopCamera();
  }, [activeTab]);

  const stopCamera = () => {
    if (scanLoopRef.current) window.cancelAnimationFrame(scanLoopRef.current);
    const stream = videoRef.current?.srcObject as MediaStream;
    stream?.getTracks().forEach(t => t.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    barcodeReader.current.reset();
    setIsCameraReady(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    setIsCameraReady(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onplaying = () => {
          setIsCameraReady(true);
          setStatus('Visez le VIN ou le code-barres');
          requestAnimationFrame(initScanLoop);
        };
      }
    } catch (err: any) {
      setCameraError("La caméra est inaccessible dans ce mode. Utilisez 'Photo' pour tester.");
      setActiveTab('upload');
    }
  };

  /**
   * Pipeline de traitement hybride : Code-barres -> OCR Local -> IA Cloud
   */
  const processImageHybrid = async (canvas: HTMLCanvasElement) => {
    setIsAnalyzing(true);
    setStatus('Vérification Code-barres...');

    // 1. ZXing (Code-barres)
    try {
      const result = await barcodeReader.current.decodeFromCanvas(canvas);
      if (result && result.getText().length >= 10) {
        const vin = result.getText().toUpperCase();
        setStatus('Décodage NHTSA...');
        const nhtsa = await decodeWithNHTSA(vin);
        handleSuccess({ ...nhtsa, vin, source: 'Scan Code-barres' }, canvas);
        return;
      }
    } catch (e) {}

    // 2. Tesseract.js (OCR Local)
    setStatus('OCR Local (Tesseract)...');
    try {
      const worker = await createWorker('eng');
      // On optimise l'image pour le texte (Contraste + Netteté)
      const processed = applySharpen(applyFastFilters(canvas));
      const { data: { text } } = await worker.recognize(processed);
      await worker.terminate();

      const validated = validateAndCleanVIN(text);
      if (validated.vin && validated.isValid) {
        setStatus('Décodage NHTSA...');
        const nhtsa = await decodeWithNHTSA(validated.vin);
        handleSuccess({ ...nhtsa, vin: validated.vin, source: 'OCR Local' }, canvas);
        return;
      }
    } catch (e) { console.error("Tesseract Error:", e); }

    // 3. IA Cloud (Gemini Vision) - L'ultime recours
    setStatus('IA Cloud (Expertise Vision)...');
    try {
      const optimized = applyFastFilters(canvas);
      const base64 = optimized.toDataURL('image/jpeg', 0.8).split(',')[1];
      const result = await scanWithCloudAI(base64, mode, businessType);
      
      if (result.vin) {
        handleSuccess(result, canvas);
      } else {
        onScanFailed(canvas, optimized.toDataURL('image/jpeg'), result.error || "VIN illisible", result.lastAttempt, true);
      }
    } catch (err: any) {
      alert("Erreur de traitement : " + err.message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const initScanLoop = async () => {
    if (!videoRef.current || isAnalyzing || activeTab !== 'camera') return;
    try {
      const video = videoRef.current;
      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(video, 0, 0);

        const s = calculateSharpness(ctx, video.videoWidth, video.videoHeight);
        setSharpness(s);

        // Si l'image est nette, on tente un scan rapide du code-barres en live
        if (s > SHARPNESS_THRESHOLD) {
           try {
             const result = await barcodeReader.current.decodeFromCanvas(canvas);
             if (result && result.getText().length >= 15) {
               processImageHybrid(canvas);
               return;
             }
           } catch(e) {}
        }
      }
    } catch (e) {}
    if (!isAnalyzing && activeTab === 'camera') scanLoopRef.current = window.requestAnimationFrame(initScanLoop);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext('2d')!.drawImage(img, 0, 0);
        processImageHybrid(canvas);
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleSuccess = (result: any, canvas: HTMLCanvasElement) => {
    setIsAnalyzing(false);
    onResult(result, createThumbnail(canvas));
  };

  return (
    <div className="fixed inset-0 bg-black z-[2000] flex flex-col text-white overflow-hidden">
      <div className="absolute top-0 left-0 right-0 p-4 z-50 bg-gradient-to-b from-black/90 to-transparent">
        <div className="flex justify-between items-center mb-6">
          <button onClick={onClose} className="p-2 px-6 bg-white/10 rounded-2xl font-black uppercase text-[10px] backdrop-blur-2xl border border-white/20">Quitter</button>
          <div className="text-right">
             <span className="text-[10px] font-black uppercase text-blue-400 tracking-widest">Scanner Intelligent</span>
          </div>
        </div>
        
        <div className="flex bg-white/10 p-1.5 rounded-2xl backdrop-blur-3xl border border-white/10 max-w-sm mx-auto shadow-2xl">
          <button onClick={() => setActiveTab('camera')} className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'camera' ? 'bg-white text-black shadow-lg' : 'text-white/60'}`}>Direct</button>
          <button onClick={() => setActiveTab('upload')} className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'upload' ? 'bg-white text-black shadow-lg' : 'text-white/60'}`}>Fichier</button>
        </div>
      </div>

      <div className="flex-1 relative flex items-center justify-center bg-slate-950">
        {activeTab === 'camera' ? (
          <>
            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            {isCameraReady && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                 <div className={`w-[85%] h-[20%] border-2 rounded-[2rem] transition-all duration-700 ${sharpness > SHARPNESS_THRESHOLD ? 'border-green-400 scale-105 shadow-[0_0_80px_rgba(74,222,128,0.5)]' : 'border-white/20 shadow-[0_0_0_5000px_rgba(0,0,0,0.7)]'}`}>
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-pulse"></div>
                 </div>
                 <p className="mt-10 text-[10px] font-black uppercase tracking-[0.3em] text-white/50 bg-black/40 px-4 py-2 rounded-full backdrop-blur-md">Centrez le numéro de châssis</p>
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 bg-slate-900/98 flex flex-col items-center justify-center p-12 text-center z-20">
                <div className="w-20 h-20 bg-red-500/10 rounded-[2rem] flex items-center justify-center mb-8 border border-red-500/20">
                   <svg className="w-10 h-10 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
                </div>
                <p className="text-red-400 font-bold mb-8 text-sm leading-relaxed">{cameraError}</p>
                <Button variant="outline" onClick={() => setActiveTab('upload')} className="px-10">Passer en mode Photo</Button>
              </div>
            )}
          </>
        ) : (
          <div className="p-12 text-center flex flex-col items-center">
            <div className="w-28 h-28 bg-blue-600/10 rounded-[3rem] flex items-center justify-center mb-10 border border-blue-500/20 shadow-inner">
               <svg className="w-12 h-12 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
            </div>
            <h3 className="text-3xl font-black mb-4 uppercase tracking-tighter">Mode Photo</h3>
            <p className="text-slate-500 text-sm mb-12 max-w-xs leading-relaxed font-medium">Capturez une photo nette du pare-brise ou du montant de porte pour une analyse par IA.</p>
            <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
            <Button onClick={() => fileInputRef.current?.click()} className="px-16 py-7 rounded-[2rem] shadow-blue-500/20">Choisir une Image</Button>
          </div>
        )}

        {isAnalyzing && (
          <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center backdrop-blur-3xl z-[60]">
            <div className="relative w-24 h-24 mb-10">
               <div className="absolute inset-0 border-[6px] border-blue-600/10 rounded-full"></div>
               <div className="absolute inset-0 border-[6px] border-blue-500 border-t-transparent rounded-full animate-spin"></div>
               <div className="absolute inset-0 flex items-center justify-center">
                  <svg className="w-8 h-8 text-blue-500 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
               </div>
            </div>
            <p className="font-black uppercase tracking-[0.4em] text-[10px] text-blue-400 animate-pulse">{status}</p>
          </div>
        )}
      </div>

      {activeTab === 'camera' && isCameraReady && !isAnalyzing && (
        <div className="p-12 bg-slate-950 flex flex-col items-center gap-6 border-t border-white/5">
          <button 
            onClick={() => {
               const v = videoRef.current;
               if(v) {
                 const c = document.createElement('canvas');
                 c.width = v.videoWidth; c.height = v.videoHeight;
                 c.getContext('2d')?.drawImage(v, 0, 0);
                 processImageHybrid(c);
               }
            }}
            className="w-24 h-24 rounded-full border-[8px] border-white/20 flex items-center justify-center active:scale-90 transition-all shadow-2xl bg-white/5 group"
          >
            <div className="w-16 h-16 bg-white rounded-full group-active:bg-slate-200"></div>
          </button>
          <p className="text-[10px] font-black uppercase tracking-[0.5em] text-white/20">Capture Manuelle</p>
        </div>
      )}
    </div>
  );
};
