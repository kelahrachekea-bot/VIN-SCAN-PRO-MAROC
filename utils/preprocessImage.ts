
/**
 * Collection de filtres haute performance pour améliorer la lecture des codes-barres VIN
 */

// 1. Grayscale + Contraste via CSS Filter (Très rapide)
export const applyFastFilters = (source: HTMLCanvasElement): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d')!;
  // On booste le contraste pour les gravures métal
  ctx.filter = 'grayscale(1) contrast(1.8) brightness(1.1) sharpness(1.2)';
  ctx.drawImage(source, 0, 0);
  return canvas;
};

// 2. Filtre de Netteté (Sharpen) via Convolution
export const applySharpen = (source: HTMLCanvasElement): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  const w = source.width;
  const h = source.height;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const output = ctx.createImageData(w, h);
  const outData = output.data;
  
  const kernel = [
     0, -1,  0,
    -1,  5, -1,
     0, -1,  0
  ];

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          for (let kx = -1; kx <= 1; kx++) {
            const idx = ((y + ky) * w + (x + kx)) * 4 + c;
            sum += data[idx] * kernel[(ky + 1) * 3 + (kx + 1)];
          }
        }
        outData[(y * w + x) * 4 + c] = Math.min(255, Math.max(0, sum));
      }
      outData[(y * w + x) * 4 + 3] = 255;
    }
  }
  ctx.putImageData(output, 0, 0);
  return canvas;
};

// 3. Upscaling (Essentiel pour les codes-barres VIN fins)
export const applyUpscale = (source: HTMLCanvasElement, factor = 1.5): HTMLCanvasElement => {
  const canvas = document.createElement('canvas');
  canvas.width = source.width * factor;
  canvas.height = source.height * factor;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
};

// 4. Binarisation Adaptative Localisée
export const applyAdaptiveThreshold = (source: HTMLCanvasElement): HTMLCanvasElement => {
  const w = source.width;
  const h = source.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const grayscale = new Uint8Array(w * h);

  for (let i = 0; i < data.length; i += 4) {
    grayscale[i / 4] = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
  }

  const integralImage = new Int32Array(w * h);
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y < h; y++) {
      sum += grayscale[y * w + x];
      integralImage[y * w + x] = (x === 0) ? sum : integralImage[y * w + (x - 1)] + sum;
    }
  }

  const S = Math.floor(w / 16); 
  const T = 0.15; 
  const output = ctx.createImageData(w, h);
  
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const x1 = Math.max(0, x - S / 2);
      const x2 = Math.min(w - 1, x + S / 2);
      const y1 = Math.max(0, y - S / 2);
      const y2 = Math.min(h - 1, y + S / 2);
      const count = (x2 - x1) * (y2 - y1);
      const sum = integralImage[y2 * w + x2] - integralImage[y1 * w + x2] - integralImage[y2 * w + x1] + integralImage[y1 * w + x1];

      // Fix: used correct variable 'w' instead of undefined 'width'
      const idx = (y * w + x) * 4;
      const val = (grayscale[y * w + x] * count) < (sum * (1.0 - T)) ? 0 : 255;
      output.data[idx] = output.data[idx+1] = output.data[idx+2] = val;
      output.data[idx+3] = 255;
    }
  }
  ctx.putImageData(output, 0, 0);
  return canvas;
};

export const createThumbnail = (sourceCanvas: HTMLCanvasElement, width = 160): string => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const aspectRatio = sourceCanvas.height / sourceCanvas.width;
  const height = width * aspectRatio;
  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(sourceCanvas, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.8);
};

export const optimizeImageForAI = (source: HTMLCanvasElement): string => {
  const canvas = document.createElement('canvas');
  const MAX_W = 1600;
  const scale = Math.min(1, MAX_W / source.width);
  canvas.width = source.width * scale;
  canvas.height = source.height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.filter = 'contrast(1.4) brightness(1.1) saturate(0)';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
};

export const preProcessForExpertAssist = (source: HTMLCanvasElement): string => {
  return optimizeImageForAI(source);
};

export const calculateSharpness = (ctx: CanvasRenderingContext2D, width: number, height: number): number => {
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    let laplacianSum = 0;
    // On echantillonne pour la performance mobile
    for (let i = 0; i < data.length - 16; i += 16) {
      laplacianSum += Math.abs(data[i] - data[i+4]);
    }
    return laplacianSum / (width * height / 4);
};
