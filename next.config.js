module.exports = {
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