// What this device can afford. Decided once, before WebGL starts.

export interface Quality {
    mobile: boolean;
    /** iPhone / iPad Safari kills pages that use too much GPU memory (see MOBILE_SAFARI_ISSUE.md) */
    safariMobile: boolean;
    pixelRatio: number;
    /** MSAA samples of the main render target */
    samples: number;
    sphereSegments: number;
    skySize: number;
    stars: number;
    dust: number;
    /** Decorative rocks in the asteroid belt */
    beltScenery: number;
    particles: number;
}

const MAX_PIXEL_RATIO = 2;

export function detectQuality(): Quality {
    const ua = navigator.userAgent;
    // iPadOS pretends to be a Mac, but no Mac has a multi-touch screen
    const iPad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
    const mobile = iPad || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    const safari = /^((?!chrome|android|crios|fxios|edgios).)*safari/i.test(ua);
    const safariMobile = mobile && safari;
    const dpr = window.devicePixelRatio || 1;

    if (safariMobile) {
        return {
            mobile, safariMobile, pixelRatio: Math.min(dpr, 1.5), samples: 0,
            sphereSegments: 32, skySize: 256, stars: 1800, dust: 220, beltScenery: 260, particles: 700,
        };
    }
    if (mobile) {
        return {
            mobile, safariMobile, pixelRatio: Math.min(dpr, 1.5), samples: 0,
            sphereSegments: 40, skySize: 512, stars: 2600, dust: 300, beltScenery: 400, particles: 900,
        };
    }
    return {
        mobile, safariMobile, pixelRatio: Math.min(dpr, MAX_PIXEL_RATIO), samples: 4,
        sphereSegments: 64, skySize: 1024, stars: 5200, dust: 520, beltScenery: 1100, particles: 1600,
    };
}
