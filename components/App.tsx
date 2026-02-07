
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { VINScanner } from './VINScanner';
import { Button } from './Button';
import { ExpertAssist } from './ExpertAssist';
import { ManualValidation } from './ManualValidation';
import { VehicleInfo, UserRole, AppSettings, ScanType, FailedScan, DuplicatePeriod, Operator, BusinessType } from '../types';
import { ScanResult, initializeOCR, decodeVinText, scanWithCloudAI } from '../services/hybridScanService';
import { optimizeImageForAI, createThumbnail } from '../utils/preprocessImage';
import { validateAndCleanVIN } from '../utils/vinValidator';

export const App: React.FC = () => {
  const STORAGE_KEY_HISTORY = 'vin_pro_v15_history';
  const STORAGE_KEY_SETTINGS = 'vin_pro_v15_settings';
  const STORAGE_KEY_AUTH = 'vin_pro_v15_auth';
  const STORAGE_KEY_FAILED = 'vin_pro_v15_failed_scans';
  const STORAGE_KEY_USER = 'vin_pro_v15_user';

  const defaultSettings: AppSettings = { 
    companyName: 'VIN SCAN PRO', 
    companyLogo: '', 
    allowedLocations: ['RÉCEPTION', 'ATELIER', 'STOCK'], 
    strictLocationMode: false, 
    businessType: 'VN', 
    adminPin: '1234', 
    operators: [], 
    duplicateCheckPeriod: '24H' 
  };

  const [settings, setSettings] = useState<AppSettings>(() => JSON.parse(localStorage.getItem(STORAGE_KEY_SETTINGS) || JSON.stringify(defaultSettings)));
  const [history, setHistory] = useState<VehicleInfo[]>(() => JSON.parse(localStorage.getItem(STORAGE_KEY_HISTORY) || '[]'));
  const [failedScans, setFailedScans] = useState<FailedScan[]>(() => JSON.parse(localStorage.getItem(STORAGE_KEY_FAILED) || '[]'));
  const [role, setRole] = useState<UserRole>(() => (localStorage.getItem(STORAGE_KEY_AUTH) as UserRole) || 'GUEST');
  const [currentUser, setCurrentUser] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY_USER));
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  
  const [pendingSearch, setPendingSearch] = useState('');
  const [stockSearch, setStockSearch] = useState('');
  
  const [activeLocation, setActiveLocation] = useState(() => localStorage.getItem('vin_pro_last_loc') || '');
  const [loginInput, setLoginInput] = useState({ user: '', pass: '' });
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isManualLoading, setIsManualLoading] = useState(false);
  const [currentScanMode, setCurrentScanMode] = useState<ScanType>('vin');
  const [manualVINInput, setManualVINInput] = useState('');
  const [expertAssistScan, setExpertAssistScan] = useState<FailedScan | null>(null);
  const [manualValidationScan, setManualValidationScan] = useState<FailedScan | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { initializeOCR(); }, []);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(history));
    localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    localStorage.setItem(STORAGE_KEY_AUTH, role);
    localStorage.setItem(STORAGE_KEY_FAILED, JSON.stringify(failedScans));
    localStorage.setItem('vin_pro_last_loc', activeLocation);
    if(currentUser) localStorage.setItem(STORAGE_KEY_USER, currentUser);
  }, [history, settings, role, activeLocation, failedScans, currentUser]);

  const handleLogin = () => {
    setLoginError(null);
    const user = loginInput.user.trim().toUpperCase();
    const pass = loginInput.pass.trim();
    if (user === 'ADMIN' && pass === settings.adminPin) {
      setRole('ADMIN');
      setCurrentUser('Admin');
      setLoginInput({ user: '', pass: '' });
      return;
    }
    const operator = settings.operators.find(op => op.name.toUpperCase() === user && op.pass === pass);
    if (operator) {
      setRole('OPERATEUR');
      setCurrentUser(operator.name);
      setLoginInput({ user: '', pass: '' });
      return;
    }
    setLoginError("Identifiants incorrects.");
  };

  const handleLogout = () => {
    setRole('GUEST');
    setCurrentUser(null);
    localStorage.removeItem(STORAGE_KEY_AUTH);
    localStorage.removeItem(STORAGE_KEY_USER);
    setShowSettings(false);
  };

  const handleScanResult = (result: ScanResult, thumbnail: string | null = null) => {
    if (!result.vin || !activeLocation) return;
    const validatedVIN = validateAndCleanVIN(result.vin);
    if (!validatedVIN.vin) return;

    const now = new Date();
    setHistory(prev => [{
      id: crypto.randomUUID(),
      vin: validatedVIN.vin!,
      plate: result.plate, 
      make: result.make || 'INCONNU',
      model: result.model || 'INCONNU',
      year: result.year || 'INCONNU',
      timestamp: now.toLocaleString('fr-FR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }),
      fullDate: now.toISOString(),
      location: activeLocation,
      thumbnail: thumbnail || undefined,
      createdAt: now.getTime(),
      status: 'pending',
      operator: currentUser || 'Système'
    }, ...prev]);
  };

  const sendVehicle = async (vehicle: VehicleInfo) => {
    const text = `📋 FICHE VÉHICULE - ${settings.companyName}\n\n` +
                 `🚗 Modèle : ${vehicle.make} ${vehicle.model}\n` +
                 `🔑 VIN : ${vehicle.vin}\n` +
                 `📍 Zone : ${vehicle.location}\n` +
                 `👤 Opérateur : ${vehicle.operator}\n` +
                 `⏰ Date : ${vehicle.timestamp}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `VIN ${vehicle.vin} - ${vehicle.make}`,
          text: text,
        });
        setHistory(prev => prev.map(v => v.id === vehicle.id ? { ...v, isSent: true } : v));
      } else {
        await navigator.clipboard.writeText(text);
        alert("Données copiées ! Collez-les dans l'application de votre choix.");
        setHistory(prev => prev.map(v => v.id === vehicle.id ? { ...v, isSent: true } : v));
      }
    } catch (err) {
      console.error("Erreur de partage:", err);
    }
  };

  const deleteVehicle = (id: string) => {
    if(confirm("Supprimer définitivement ce véhicule ?")) {
        setHistory(prev => prev.filter(v => v.id !== id));
    }
  };

  // Fix: Added the missing validateToStock function to handle moving vehicles from pending to validated status
  const validateToStock = (id: string) => {
    setHistory(prev => prev.map(v => v.id === id ? { ...v, status: 'validated' } : v));
  };

  const exportStockCSV = () => {
    const validatedStock = history.filter(v => v.status === 'validated');
    if (validatedStock.length === 0) {
      alert("Aucun véhicule validé dans le stock à exporter.");
      return;
    }
    const headers = ["NIV (VIN)", "Marque", "Modele", "Emplacement", "Date", "Heure"];
    const rows = validatedStock.map(v => {
      const dateParts = v.timestamp.split(' ');
      const date = dateParts[0] || "";
      const time = dateParts[1] || "";
      return [v.vin, v.make, v.model, v.location, date, time].map(f => `"${f}"`).join(",");
    });
    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `STOCK_${settings.companyName.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.csv`);
    link.click();
  };

  const handleAddFailedScan = (canvas: HTMLCanvasElement | null, imageData: string, error: string, lastAttempt?: string, assistOnFailure = false) => {
    const now = new Date();
    const newScan: FailedScan = {
      id: crypto.randomUUID(),
      imageData,
      thumbnail: canvas ? createThumbnail(canvas) : '',
      timestamp: now.toLocaleString('fr-FR'),
      error,
      createdAt: now.getTime(),
      operator: currentUser || 'Système',
      lastAttempt: lastAttempt?.replace(/[^A-Z0-9]/g, ''),
    };
    setFailedScans(prev => [newScan, ...prev]);
    if (assistOnFailure) {
        setIsScannerOpen(false);
        setExpertAssistScan(newScan);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeLocation) return;
    setIsProcessing(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width; canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        try {
          const optimized = optimizeImageForAI(canvas);
          const thumbnail = createThumbnail(canvas);
          const base64 = optimized.split(',')[1];
          const result = await scanWithCloudAI(base64, currentScanMode, settings.businessType);
          if (result.vin) handleScanResult(result, thumbnail);
          else handleAddFailedScan(canvas, optimized, result.error || "VIN non détecté", result.lastAttempt, true);
        } catch (err: any) {
          alert("Erreur d'analyse : " + err.message);
        } finally {
          setIsProcessing(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleManualVINInput = async (vin: string) => {
    if (!activeLocation) { alert("Veuillez sélectionner une zone."); return; }
    const validated = validateAndCleanVIN(vin);
    if (!validated.vin) { alert("VIN invalide."); return; }
    setIsManualLoading(true);
    try {
        const result = await decodeVinText(validated.vin);
        handleScanResult(result, null);
        setManualVINInput('');
    } catch (e) {
        handleScanResult({ source: 'Manual', vin: validated.vin }, null);
        setManualVINInput('');
    } finally { setIsManualLoading(false); }
  };

  const pendingHistory = useMemo(() => history.filter(v => v.status === 'pending' && v.vin.toLowerCase().includes(pendingSearch.toLowerCase())), [history, pendingSearch]);
  const validatedStock = useMemo(() => history.filter(v => v.status === 'validated' && v.vin.toLowerCase().includes(stockSearch.toLowerCase())), [history, stockSearch]);

  const SettingsPanel = () => {
    const [localSettings, setLocalSettings] = useState<AppSettings>({...settings});
    const [newZone, setNewZone] = useState('');
    const [newOpName, setNewOpName] = useState('');
    const [newOpPass, setNewOpPass] = useState('');

    const handleSave = () => {
        setSettings(localSettings);
        setShowSettings(false);
        alert("Configuration mise à jour avec succès !");
    };

    const addZone = () => {
        const trimmed = newZone.trim().toUpperCase();
        if (!trimmed) return;
        if (localSettings.allowedLocations.length >= 20) {
            alert("Limite de 20 zones atteinte.");
            return;
        }
        if (localSettings.allowedLocations.includes(trimmed)) {
            alert("Cette zone existe déjà.");
            return;
        }
        setLocalSettings({ ...localSettings, allowedLocations: [...localSettings.allowedLocations, trimmed] });
        setNewZone('');
    };

    const removeZone = (index: number) => {
        setLocalSettings({ ...localSettings, allowedLocations: localSettings.allowedLocations.filter((_, i) => i !== index) });
    };

    const addOperator = () => {
      const name = newOpName.trim().toUpperCase();
      const pass = newOpPass.trim();
      if (!name || !pass) {
          alert("Veuillez remplir le nom et le code PIN.");
          return;
      }
      if (localSettings.operators.some(o => o.name === name)) {
          alert("Cet opérateur existe déjà.");
          return;
      }
      setLocalSettings({
          ...localSettings,
          operators: [...localSettings.operators, { name, pass }]
      });
      setNewOpName('');
      setNewOpPass('');
    };

    const removeOperator = (index: number) => {
      setLocalSettings({
          ...localSettings,
          operators: localSettings.operators.filter((_, i) => i !== index)
      });
    };

    return (
      <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-xl z-[100] flex items-end sm:items-center justify-center p-0 sm:p-6">
        <div className="bg-white w-full max-w-2xl h-[95vh] sm:h-auto sm:max-h-[90vh] rounded-t-[3rem] sm:rounded-[3rem] flex flex-col overflow-hidden shadow-2xl relative">
          <div className="px-8 pt-10 pb-6 flex justify-between items-start">
            <div>
                <h2 className="text-2xl font-black text-slate-900 tracking-tighter uppercase leading-none">Configuration</h2>
                <p className="text-[11px] font-black text-blue-600 uppercase tracking-widest mt-2 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 bg-blue-600 rounded-full"></span>
                    Panneau d'administration expert
                </p>
            </div>
            <button onClick={() => setShowSettings(false)} className="p-4 bg-slate-100 rounded-[1.5rem] text-slate-500 hover:bg-slate-200 transition-all active:scale-90">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-8 space-y-10 pb-40 no-scrollbar">
            
            {/* TYPE D'ACTIVITÉ VN/VO */}
            <div className="bg-slate-50 p-6 rounded-[2.5rem] border border-slate-100 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-white rounded-xl shadow-sm border border-slate-200 flex items-center justify-center text-orange-600">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
                </div>
                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Type d'Activité</h3>
              </div>
              <div className="flex bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm">
                  <button 
                    onClick={() => setLocalSettings({...localSettings, businessType: 'VN'})}
                    className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${localSettings.businessType === 'VN' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
                  >
                    VÉHICULES NEUFS (VN)
                  </button>
                  <button 
                    onClick={() => setLocalSettings({...localSettings, businessType: 'VO'})}
                    className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${localSettings.businessType === 'VO' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
                  >
                    OCCASION (VO)
                  </button>
              </div>
              <p className="text-[9px] font-bold text-slate-400 px-2 italic">
                * Le mode VO débloque l'analyse des cartes grises marocaines.
              </p>
            </div>

            <div className="bg-slate-50 p-6 rounded-[2.5rem] border border-slate-100 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-white rounded-xl shadow-sm border border-slate-200 flex items-center justify-center text-blue-600">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
                </div>
                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Identité Concession</h3>
              </div>
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-slate-400 uppercase ml-2 tracking-tighter">Nom commercial</label>
                  <input type="text" value={localSettings.companyName} onChange={e => setLocalSettings({...localSettings, companyName: e.target.value})} className="w-full p-4 bg-white border border-slate-200 rounded-2xl font-bold outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all shadow-sm" placeholder="Nom de l'entreprise" />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-slate-400 uppercase ml-2 tracking-tighter">Code PIN Administrateur</label>
                  <input type="password" value={localSettings.adminPin} onChange={e => setLocalSettings({...localSettings, adminPin: e.target.value})} className="w-full p-4 bg-white border border-slate-200 rounded-2xl font-bold outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all shadow-sm" placeholder="4 chiffres suggérés" />
                </div>
              </div>
            </div>

            <div className="bg-slate-50 p-6 rounded-[2.5rem] border border-slate-100 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-white rounded-xl shadow-sm border border-slate-200 flex items-center justify-center text-emerald-600">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                  </div>
                  <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Gestion des Zones ({localSettings.allowedLocations.length}/20)</h3>
                </div>
              </div>
              <div className="flex gap-2">
                  <input type="text" value={newZone} onChange={e => setNewZone(e.target.value)} placeholder="Ex: PARC A, SHOWROOM..." className="flex-1 p-4 bg-white border border-slate-200 rounded-2xl font-bold text-sm outline-none focus:ring-4 focus:ring-emerald-500/10 focus:border-emerald-500 transition-all shadow-sm" onKeyPress={(e) => e.key === 'Enter' && addZone()} />
                  <button onClick={addZone} className="px-6 bg-emerald-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all shadow-lg shadow-emerald-500/20">Ajouter</button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {localSettings.allowedLocations.map((loc, i) => (
                  <div key={i} className="flex items-center justify-between bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-sm group hover:border-emerald-500/30 transition-colors">
                    <span className="text-[10px] font-black text-slate-700 uppercase truncate pr-2">{loc}</span>
                    <button onClick={() => removeZone(i)} className="text-slate-300 hover:text-red-500 transition-colors">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-slate-50 p-6 rounded-[2.5rem] border border-slate-100 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-white rounded-xl shadow-sm border border-slate-200 flex items-center justify-center text-purple-600">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
                </div>
                <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Équipe Opérationnelle</h3>
              </div>
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input type="text" value={newOpName} onChange={e => setNewOpName(e.target.value)} placeholder="Nom de l'opérateur" className="p-4 bg-white border border-slate-200 rounded-2xl font-bold text-sm outline-none focus:ring-4 focus:ring-purple-500/10 focus:border-purple-500 transition-all shadow-sm" />
                  <div className="flex gap-2">
                      <input type="password" value={newOpPass} onChange={e => setNewOpPass(e.target.value)} placeholder="Code PIN" className="flex-1 p-4 bg-white border border-slate-200 rounded-2xl font-bold text-sm outline-none focus:ring-4 focus:ring-purple-500/10 focus:border-purple-500 transition-all shadow-sm" />
                      <button onClick={addOperator} className="px-6 bg-purple-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest active:scale-95 transition-all shadow-lg shadow-purple-500/20">OK</button>
                  </div>
                </div>
                <div className="space-y-2 mt-4">
                  {localSettings.operators.map((op, i) => (
                    <div key={i} className="flex justify-between items-center p-5 bg-white border border-slate-200 rounded-[2rem] shadow-sm">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 bg-slate-100 rounded-full flex items-center justify-center text-slate-400 font-black text-xs uppercase">{op.name.charAt(0)}</div>
                        <div>
                          <p className="text-xs font-black text-slate-900 uppercase">{op.name}</p>
                          <p className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">Accès: {op.pass}</p>
                        </div>
                      </div>
                      <button onClick={() => removeOperator(i)} className="p-3 text-red-400 hover:bg-red-50 rounded-xl transition-colors">
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="pt-4"><button onClick={handleLogout} className="w-full py-4 text-[10px] font-black text-red-500 uppercase tracking-[0.3em] hover:bg-red-50 rounded-2xl transition-all">Déconnexion Immédiate</button></div>
          </div>
          <div className="absolute bottom-0 left-0 right-0 p-8 bg-gradient-to-t from-white via-white/95 to-transparent backdrop-blur-sm">
             <Button onClick={handleSave} className="w-full py-6 rounded-[2rem] shadow-2xl shadow-blue-600/30 text-xs">Valider et Enregistrer</Button>
          </div>
        </div>
      </div>
    );
  };

  if (role === 'GUEST') {
    return (
      <div className="flex items-center justify-center min-h-screen p-6 bg-slate-900">
        <div className="w-full max-w-sm p-10 bg-white rounded-[3rem] shadow-2xl border border-white/10">
          <div className="text-center mb-10">
            <div className="w-20 h-20 bg-blue-600 rounded-[2rem] mx-auto mb-6 flex items-center justify-center shadow-2xl shadow-blue-600/40 transform -rotate-3">
              <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" /></svg>
            </div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tighter">VIN SCAN PRO</h1>
            <p className="text-blue-600 text-[10px] font-black uppercase tracking-[0.3em] mt-2">Identification IA Native</p>
          </div>
          <div className="space-y-4">
            <input type="text" placeholder="Utilisateur" value={loginInput.user} onChange={e => setLoginInput({...loginInput, user: e.target.value})} className="w-full p-5 bg-slate-50 border border-slate-100 rounded-2xl text-slate-900 font-black focus:ring-4 focus:ring-blue-500/10 outline-none transition-all" />
            <input type="password" placeholder="Code PIN" value={loginInput.pass} onChange={e => setLoginInput({...loginInput, pass: e.target.value})} className="w-full p-5 bg-slate-50 border border-slate-100 rounded-2xl text-slate-900 font-black focus:ring-4 focus:ring-blue-500/10 outline-none transition-all" />
            {loginError && <p className="text-red-500 text-center text-[10px] font-black bg-red-50 py-3 rounded-xl uppercase tracking-widest">{loginError}</p>}
            <Button onClick={handleLogin} className="w-full mt-6 py-6 rounded-2xl text-sm">Se Connecter</Button>
          </div>
        </div>
      </div>
    );
  }

  if (expertAssistScan) return <ExpertAssist failedScan={expertAssistScan} onClose={() => setExpertAssistScan(null)} onResult={(r, t) => { handleScanResult(r, t); setExpertAssistScan(null); setFailedScans(prev => prev.filter(s => s.id !== expertAssistScan.id)); }} onFinalFailure={(id, err) => { alert(err); setExpertAssistScan(null); }} />;
  if (manualValidationScan) return <ManualValidation failedScan={manualValidationScan} onClose={() => setManualValidationScan(null)} onValidate={(v, s) => { handleScanResult({ source: 'Manual', vin: v }, s.thumbnail); setManualValidationScan(null); setFailedScans(prev => prev.filter(sc => sc.id !== s.id)); }} />;
  if (isScannerOpen) return <VINScanner mode={currentScanMode} businessType={settings.businessType} onResult={(r, t) => { handleScanResult(r, t); setIsScannerOpen(false); }} onScanFailed={handleAddFailedScan} onClose={() => setIsScannerOpen(false)} />;

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      <header className="bg-white/80 backdrop-blur-xl px-6 py-5 pt-safe-top border-b border-slate-200 flex justify-between items-center sticky top-0 z-50 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-blue-500/20">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" /></svg>
          </div>
          <div>
            <h1 className="text-md font-black text-slate-900 tracking-tight leading-tight uppercase">{settings.companyName}</h1>
            <p className="text-[9px] font-black text-blue-600 uppercase tracking-[0.2em]">{currentUser} • {settings.businessType}</p>
          </div>
        </div>
        <button onClick={() => setShowSettings(true)} className="p-3 bg-slate-100 rounded-2xl text-slate-500 hover:bg-slate-200 active:scale-90 transition-all">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924-1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
        </button>
      </header>

      {showSettings && <SettingsPanel />}

      <main className="flex-1 p-6 space-y-12 pb-32">
        {/* ÉTAPE 1 : SÉLECTION DE LA ZONE */}
        <section className="bg-white p-8 rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-100 space-y-5">
            <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center text-blue-600">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                </div>
                <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest">Étape 1 : Localisation</h2>
            </div>
            
            <div className="relative group">
                <select 
                    value={activeLocation} 
                    onChange={(e) => setActiveLocation(e.target.value)}
                    className={`w-full p-5 bg-slate-50 border-2 rounded-[1.5rem] text-sm font-black uppercase tracking-wider appearance-none outline-none transition-all cursor-pointer ${activeLocation ? 'border-blue-500 bg-blue-50/20 text-blue-900' : 'border-slate-100 text-slate-400 hover:border-slate-200'}`}
                >
                    <option value="" disabled>-- Sélectionner une zone de travail --</option>
                    {settings.allowedLocations.map(loc => (
                        <option key={loc} value={loc}>{loc}</option>
                    ))}
                </select>
                <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7" /></svg>
                </div>
            </div>
        </section>

        {/* ÉTAPE 2 : ACTIONS DE SCAN */}
        <div className={`space-y-8 transition-all duration-500 ${!activeLocation ? 'opacity-40 grayscale pointer-events-none' : 'opacity-100'}`}>
          
          {/* SECTION VIN (COMMUNE VN/VO) */}
          <section className="space-y-4">
              <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2 flex items-center gap-2">
                <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                Numéro de Châssis (NIV/VIN)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Button onClick={() => { setCurrentScanMode('vin'); setIsScannerOpen(true); }} className="w-full py-7 rounded-[2rem] shadow-blue-500/20 group">
                    <svg className="w-5 h-5 mr-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                    SCANNER VIN
                </Button>
                <Button onClick={() => { setCurrentScanMode('vin'); fileInputRef.current?.click(); }} variant="outline" className="w-full py-7 rounded-[2rem] border-slate-200">
                    <svg className="w-5 h-5 mr-3 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                    IMPORTER VIN
                </Button>
              </div>
              <div className="flex gap-3">
                <input type="text" placeholder="Saisie manuelle VIN..." value={manualVINInput} onChange={(e) => setManualVINInput(e.target.value)} className="flex-1 p-5 bg-white border-2 border-slate-100 rounded-[1.5rem] text-slate-800 font-mono text-xs focus:border-blue-500 outline-none shadow-sm transition-all" />
                <Button onClick={() => handleManualVINInput(manualVINInput)} isLoading={isManualLoading} className="px-8 rounded-[1.5rem]">OK</Button>
              </div>
          </section>

          {/* SECTION CARTE GRISE (UNIQUEMENT VO) */}
          {settings.businessType === 'VO' && (
            <section className="space-y-4 pt-4 border-t border-slate-200">
                <h3 className="text-[10px] font-black text-orange-500 uppercase tracking-widest ml-2 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 bg-orange-500 rounded-full"></span>
                    CARTE GRISE (MAROC)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Button onClick={() => { setCurrentScanMode('carte_grise'); setIsScannerOpen(true); }} className="w-full py-7 rounded-[2rem] bg-orange-600 shadow-orange-500/20 hover:bg-orange-700 border-none">
                        <svg className="w-5 h-5 mr-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                        SCANNER CARTE GRISE
                    </Button>
                    <Button onClick={() => { setCurrentScanMode('carte_grise'); fileInputRef.current?.click(); }} variant="outline" className="w-full py-7 rounded-[2rem] border-orange-100 text-orange-700 bg-orange-50/30">
                        <svg className="w-5 h-5 mr-3 text-orange-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
                        IMPORTER CARTE GRISE
                    </Button>
                </div>
            </section>
          )}

          <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
        </div>

        {/* FILE D'ATTENTE ET STOCK */}
        <section className="space-y-6">
          <div className="flex items-center justify-between px-2">
            <h3 className="text-[11px] font-black text-amber-500 uppercase tracking-widest flex items-center gap-2">
              <span className="w-2.5 h-2.5 bg-amber-500 rounded-full animate-pulse"></span>
              RÉCEPTION EN ATTENTE ({pendingHistory.length})
            </h3>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {pendingHistory.length === 0 ? (
              <div className="md:col-span-2 p-12 text-center bg-slate-100/50 rounded-[2.5rem] border-2 border-dashed border-slate-200">
                <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Aucune réception en attente</p>
              </div>
            ) : pendingHistory.map((v) => (
              <div key={v.id} className="bg-white p-6 rounded-[2.5rem] border-l-[6px] border-amber-400 shadow-xl shadow-slate-200/50 space-y-5 transform hover:scale-[1.01] transition-transform">
                <div className="flex items-center gap-5">
                  <div className="w-20 h-20 bg-slate-100 rounded-[1.5rem] overflow-hidden border border-slate-200 flex-shrink-0 shadow-inner">
                    {v.thumbnail ? <img src={v.thumbnail} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-slate-300"><svg className="w-8 h-8" fill="currentColor" viewBox="0 0 20 20"><path d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z" /></svg></div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-black text-slate-900 tracking-tight truncate uppercase leading-none mb-2">{v.vin}</p>
                    <p className="text-[11px] font-black text-blue-600 uppercase truncate leading-tight">{v.make} <span className="text-slate-800">{v.model}</span></p>
                    <div className="flex items-center gap-3 mt-2">
                      <span className="text-[9px] font-black bg-slate-100 text-slate-500 px-3 py-1 rounded-full uppercase tracking-tighter">{v.timestamp}</span>
                    </div>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => validateToStock(v.id)} className="flex-1 py-4 bg-amber-500 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-amber-500/20 active:scale-95 transition-all">
                    Valider vers le stock
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* STOCK VALIDE */}
        <section className="space-y-6 pt-6">
          <div className="flex items-center justify-between px-2">
            <h3 className="text-[11px] font-black text-emerald-600 uppercase tracking-widest flex items-center gap-2">
              <span className="w-2.5 h-2.5 bg-emerald-500 rounded-full"></span>
              STOCK VALIDÉ ({validatedStock.length})
            </h3>
            <button onClick={exportStockCSV} className="flex items-center gap-2 px-5 py-2.5 bg-white border border-slate-200 text-emerald-600 rounded-full text-[10px] font-black uppercase tracking-widest hover:bg-emerald-50 transition-all shadow-sm">
                Export CSV
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {validatedStock.length === 0 ? (
              <div className="md:col-span-2 p-12 text-center bg-white rounded-[3rem] border border-slate-100 shadow-inner">
                <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Le stock est vide</p>
              </div>
            ) : validatedStock.map((v) => (
              <div key={v.id} className={`bg-white p-6 rounded-[2.5rem] border-l-[6px] shadow-xl shadow-slate-200/50 space-y-5 transition-all ${v.isSent ? 'border-blue-500 bg-blue-50/10' : 'border-emerald-500'}`}>
                <div className="flex items-center gap-5">
                  <div className="w-20 h-20 bg-slate-100 rounded-[1.5rem] overflow-hidden border border-slate-200 flex-shrink-0 relative shadow-inner">
                    {v.thumbnail ? <img src={v.thumbnail} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-slate-300"><svg className="w-8 h-8" fill="currentColor" viewBox="0 0 20 20"><path d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z" /></svg></div>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-sm font-black text-slate-900 tracking-tight truncate uppercase leading-none">{v.vin}</p>
                      <button onClick={() => sendVehicle(v)} className="p-2 bg-blue-50 text-blue-600 rounded-lg"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" /></svg></button>
                    </div>
                    <p className="text-[11px] font-black text-emerald-600 uppercase truncate leading-tight">{v.make} <span className="text-slate-800">{v.model}</span></p>
                    <div className="flex flex-wrap gap-2 mt-2">
                        <span className="text-[8px] font-black bg-emerald-50 text-emerald-600 px-3 py-1 rounded-full uppercase">{v.location}</span>
                        <span className="text-[8px] font-black bg-slate-100 text-slate-400 px-3 py-1 rounded-full uppercase">{v.operator}</span>
                    </div>
                  </div>
                </div>
                <button onClick={() => sendVehicle(v)} className={`w-full py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${v.isSent ? 'bg-blue-100 text-blue-600' : 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/20'}`}>
                  {v.isSent ? "Données Envoyées" : "Partager les données"}
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
};
