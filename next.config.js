// Set by tools/itch/build.mjs: plain files that work from any folder
const itch = process.env.ITCH === '1';

module.exports = {
    ...(itch && { output: 'export', assetPrefix: './' }),
    reactStrictMode: true,
    // The badge would sit on top of the in-game buttons
    devIndicators: false,
    // Both write to AGENTS.md whenever the development server starts
    agentRules: false,
    experimental: { agentUpgrade: false },
    images: {
        unoptimized: true,
    },
};