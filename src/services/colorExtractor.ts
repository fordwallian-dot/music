export interface ExtractedColor {
  hex: string;
  rgb: string;
}

const DEFAULT_COLOR: ExtractedColor = {
  hex: '#E5A93C',
  rgb: '229, 169, 60',
};

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((x) => {
        const hex = Math.max(0, Math.min(255, Math.round(x))).toString(16);
        return hex.length === 1 ? '0' + hex : hex;
      })
      .join('')
  );
}

// Boost dark/muddy album colors so accent text & highlights maintain readable contrast on #0A0A0E
function liftForDarkTheme(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  if (max - min < 18) {
    // Near-grayscale album art -> warm brushed gold
    return [229, 169, 60];
  }

  let factor = 1;
  if (lum < 0.45) {
    factor = 0.52 / Math.max(lum, 0.12);
  }
  const nr = Math.min(245, r * factor);
  const ng = Math.min(245, g * factor);
  const nb = Math.min(245, b * factor);
  return [Math.round(nr), Math.round(ng), Math.round(nb)];
}

export async function extractAccentColor(imageUrl?: string): Promise<ExtractedColor> {
  if (!imageUrl) return DEFAULT_COLOR;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 24;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_COLOR);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let bestScore = -1;
        let bestR = 229;
        let bestG = 169;
        let bestB = 60;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const brightness = max / 255;

          if (brightness < 0.18 || brightness > 0.94) continue;
          const score = sat * 2.2 + brightness * 0.6;
          if (score > bestScore) {
            bestScore = score;
            bestR = r;
            bestG = g;
            bestB = b;
          }
        }

        const [lr, lg, lb] = liftForDarkTheme(bestR, bestG, bestB);
        resolve({
          hex: rgbToHex(lr, lg, lb),
          rgb: `${lr}, ${lg}, ${lb}`,
        });
      } catch {
        resolve(DEFAULT_COLOR);
      }
    };

    img.onerror = () => resolve(DEFAULT_COLOR);
    img.src = imageUrl;
  });
}
