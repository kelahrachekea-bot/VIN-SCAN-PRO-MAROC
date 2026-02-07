
export type BusinessType = 'VN' | 'VO';
export type UserRole = 'ADMIN' | 'OPERATEUR' | 'GUEST';
export type DuplicatePeriod = 'OFF' | '1H' | '4H' | '24H' | '1W' | '1M';

export interface Operator {
  name: string;
  pass: string;
}

export interface AppSettings {
  companyName: string;
  companyLogo?: string;
  allowedLocations: string[];
  strictLocationMode: boolean;
  businessType: BusinessType;
  adminPin: string;
  operators: Operator[];
  duplicateCheckPeriod: DuplicatePeriod;
}

export interface VehicleInfo {
  id: string;
  vin: string;
  plate?: string;
  make: string;
  model: string;
  year: string;
  ownerName?: string;
  timestamp: string;
  fullDate: string;
  location: string;
  remarks?: string;
  thumbnail?: string;
  createdAt: number;
  status?: 'pending' | 'validated';
  isSent?: boolean;
  operator: string;
}

export type ScanType = 'vin' | 'carte_grise';

export interface GeminiResponse {
  vin?: string;
  plate?: string;
  make?: string;
  model?: string;
  year?: string;
  ownerName?: string;
  error?: string;
}

export interface FailedScan {
  id: string;
  imageData: string;
  thumbnail: string;
  timestamp: string;
  error: string;
  createdAt: number;
  operator: string;
  lastAttempt?: string;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
